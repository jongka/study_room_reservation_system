// 실제 HTTP 요청으로 인증·권한·상태·중복·트랜잭션을 검증하는 통합 테스트
// 메모리 DB와 가짜 시계를 사용해 시간 조건(시작 1시간 전, 시작 이후)을 재현합니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDatabase } from '../server/database.js';
import { createApp } from '../server/app.js';
import { User, Room } from '../server/entities.js';
import { hashPassword } from '../server/password.js';

const kst = iso => Date.parse(`${iso}+09:00`);

test('스터디룸 예약 API', async t => {
    let clock = kst('2026-12-16T10:00:00');
    const db = await createDatabase();
    const app = createApp({ db, secret: randomBytes(32).toString('hex'), now: () => clock });
    const server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    t.after(() => new Promise(resolve => server.close(resolve)));
    const base = `http://127.0.0.1:${server.address().port}/api`;

    async function call(method, path, token, body) {
        const headers = { 'Content-Type': 'application/json' };
        if (token) headers.Authorization = `Bearer ${token}`;
        const res = await fetch(base + path, { method, headers, body: body && JSON.stringify(body) });
        return { status: res.status, data: res.status === 204 ? null : await res.json() };
    }
    const login = async (email, password) => (await call('POST', '/auth/login', null, { email, password })).data.accessToken;
    const count = async sql => (await db.query(sql))[0].n;
    const reservationCount = () => count('SELECT COUNT(*) AS n FROM reservations');

    // 준비: 관리자는 DB에 직접, 학생은 회원가입 API로 만듭니다.
    await db.getRepository(User).save({ email: 'admin@t.test', name: '관리자', role: 'ADMIN',
        passwordHash: await hashPassword('admin-pass-1') });
    const admin = await login('admin@t.test', 'admin-pass-1');
    const tokens = {};
    for (const name of ['s1', 's2', 's3', 's4']) {
        const r = await call('POST', '/auth/signup', null, { email: `${name}@t.test`, name, password: 'student-pass' });
        assert.equal(r.status, 201);
        tokens[name] = await login(`${name}@t.test`, 'student-pass');
    }
    const { s1, s2, s3, s4 } = tokens;
    const roomA = (await call('POST', '/rooms', admin, { name: 'A', capacity: 4 })).data.id;
    const roomB = (await call('POST', '/rooms', admin, { name: 'B', capacity: 6 })).data.id;
    const book = (token, date, startHour, extra = {}) =>
        call('POST', '/reservations', token, { roomId: roomA, date, startHour, hours: 1, people: 2, ...extra });
    let first, second;

    await t.test('회원가입: 비밀번호는 해시로 저장, 중복 이메일·짧은 비밀번호 거절', async () => {
        const row = await db.getRepository(User).findOneBy({ email: 's1@t.test' });
        assert.notEqual(row.passwordHash, 'student-pass');
        assert.match(row.passwordHash, /^[0-9a-f]{32}:[0-9a-f]{128}$/);
        const dup = await call('POST', '/auth/signup', null, { email: 'S1@t.test', name: 'x', password: 'student-pass' });
        assert.equal(dup.status, 409); assert.equal(dup.data.code, 'EMAIL_TAKEN');
        assert.equal((await call('POST', '/auth/signup', null, { email: 'n@t.test', name: 'x', password: 'short' })).status, 400);
        // 회원가입으로 관리자 역할을 지정할 수 없음
        assert.equal((await call('POST', '/auth/signup', null, { email: 'n@t.test', name: 'x', password: 'student-pass', role: 'ADMIN' })).status, 400);
    });

    await t.test('인증: 토큰 없음·잘못된 비밀번호는 401', async () => {
        assert.equal((await call('GET', '/reservations/mine')).data.code, 'TOKEN_REQUIRED');
        assert.equal((await call('POST', '/auth/login', null, { email: 's1@t.test', password: 'wrong-pass' })).status, 401);
        assert.equal((await call('GET', '/me', 'abc.def.ghi')).data.code, 'INVALID_TOKEN');
    });

    await t.test('정상 예약: 저장되고 시간표·내 예약에 표시', async () => {
        const r = await book(s1, '2026-12-17', 10, { hours: 2, people: 3 });
        assert.equal(r.status, 201); assert.equal(r.data.status, 'RESERVED');
        first = r.data.id;
        assert.equal((await call('GET', '/reservations/mine', s1)).data[0].id, first);
        const sched = (await call('GET', '/schedule?date=2026-12-17', s2)).data;
        assert.deepEqual(sched, [{ roomId: roomA, startHour: 10, hours: 2, mine: false }]); // 다른 사람 정보 숨김
        assert.equal(await count('SELECT COUNT(*) AS n FROM reservation_slots'), 2);
    });

    await t.test('시간 중복: 같은 방의 겹치는 시간은 409, 데이터 변화 없음', async () => {
        const before = await reservationCount();
        const r = await book(s2, '2026-12-17', 11);
        assert.equal(r.status, 409); assert.equal(r.data.code, 'TIME_TAKEN');
        assert.equal(await reservationCount(), before);
        assert.equal((await book(s2, '2026-12-17', 12)).status, 201); // 끝 시각에 바로 이어서는 가능
    });

    await t.test('중복 요청: 같은 예약을 동시에 두 번 보내도 1건만 저장', async () => {
        const req = () => book(s4, '2026-12-17', 15, { roomId: roomB });
        const results = await Promise.all([req(), req()]);
        assert.deepEqual(results.map(r => r.status).sort(), [201, 409]);
        assert.equal(await count(`SELECT COUNT(*) AS n FROM reservations WHERE roomId = ${roomB} AND startHour = 15`), 1);
    });

    await t.test('같은 사람이 같은 시간에 다른 방을 예약하면 409', async () => {
        const r = await book(s1, '2026-12-17', 11, { roomId: roomB });
        assert.equal(r.data.code, 'USER_OVERLAP');
    });

    await t.test('입력·시간 오류: 실패 이유를 안내하고 저장하지 않음', async () => {
        const before = await reservationCount();
        const cases = [
            [book(s3, '2026-12-17', 21, { hours: 2 }), 400, 'OUT_OF_HOURS'],
            [book(s3, '2026-12-16', 9), 409, 'PAST_TIME'],
            [book(s3, '2026-12-31', 10), 409, 'TOO_FAR'],
            [book(s3, '2026-12-18', 10, { people: 5 }), 409, 'OVER_CAPACITY'],
            [book(s3, '2026-02-30', 10), 400, 'BAD_INPUT'],
            [book(s3, '2026-13-01', 10), 400, 'BAD_INPUT'],
            [call('GET', '/schedule?date=2026-12-32', s3), 400, 'BAD_INPUT'],
            [call('POST', '/reservations', s3, { roomId: roomA, date: '2026-12-18' }), 400, 'BAD_INPUT'],
            [book(s3, '2026-12-18', 10, { status: 'COMPLETED' }), 400, 'BAD_INPUT'],
            [book(s3, '2026-12-18', 10, { roomId: 999 }), 404, 'ROOM_NOT_FOUND'],
        ];
        for (const [promise, status, code] of cases) {
            const r = await promise;
            assert.equal(r.status, status, code); assert.equal(r.data.code, code); assert.ok(r.data.message);
        }
        assert.equal(await reservationCount(), before);
    });

    await t.test('권한: 다른 사람 예약 취소, 학생의 완료 처리, 관리자의 예약 신청은 거절', async () => {
        const r = await call('POST', `/reservations/${first}/cancel`, s2);
        assert.equal(r.status, 403); assert.equal(r.data.code, 'NOT_OWNER');
        assert.equal((await call('PATCH', `/reservations/${first}`, s2, { people: 1 })).status, 403);
        assert.equal((await call('POST', `/reservations/${first}/complete`, s1)).status, 403);
        assert.equal((await call('GET', '/reservations?date=2026-12-17', s1)).status, 403);
        assert.equal((await call('POST', '/rooms', s1, { name: 'X', capacity: 2 })).status, 403);
        assert.equal((await book(admin, '2026-12-18', 10)).status, 403);
        const mine = (await call('GET', '/reservations/mine', s1)).data;
        assert.equal(mine.find(x => x.id === first).status, 'RESERVED'); // 기존 데이터 유지
    });

    await t.test('1인 최대 2건', async () => {
        const r = await book(s1, '2026-12-18', 9);
        assert.equal(r.status, 201); second = r.data.id;
        assert.equal((await book(s1, '2026-12-19', 9)).data.code, 'LIMIT_REACHED');
    });

    await t.test('예약 변경: 성공 시 시간 칸 교체, 겹치면 거절하고 원래 예약 유지', async () => {
        const ok = await call('PATCH', `/reservations/${second}`, s1, { startHour: 15 });
        assert.equal(ok.status, 200); assert.equal(ok.data.startHour, 15);
        const hours = (await db.query(`SELECT hour FROM reservation_slots WHERE reservationId = ${second}`)).map(r => r.hour);
        assert.deepEqual(hours, [15]);
        const bad = await call('PATCH', `/reservations/${second}`, s1, { roomId: roomB, date: '2026-12-17', startHour: 15 });
        assert.equal(bad.data.code, 'TIME_TAKEN');
        const kept = (await call('GET', '/reservations/mine', s1)).data.find(x => x.id === second);
        assert.deepEqual([kept.roomId, kept.date, kept.startHour], [roomA, '2026-12-18', 15]);
    });

    await t.test('취소: 칸이 반납되어 다른 사람이 예약 가능, 취소된 건은 다시 변경 불가', async () => {
        const r = await call('POST', `/reservations/${second}/cancel`, s1);
        assert.equal(r.status, 200); assert.equal(r.data.status, 'CANCELED');
        assert.equal(await count(`SELECT COUNT(*) AS n FROM reservation_slots WHERE reservationId = ${second}`), 0);
        assert.equal((await call('POST', `/reservations/${second}/cancel`, s1)).data.code, 'INVALID_STATE');
        assert.equal((await call('PATCH', `/reservations/${second}`, s1, { people: 1 })).data.code, 'INVALID_STATE');
        assert.equal((await book(s3, '2026-12-18', 15)).status, 201);
    });

    await t.test('트랜잭션: 저장 도중 실패하면 예약 행도 함께 되돌림', async () => {
        // 검사를 통과한 뒤 다른 요청이 칸을 먼저 차지한 상황을 직접 만듭니다.
        await db.query(`INSERT INTO reservation_slots (reservationId, roomId, date, hour) VALUES (${first}, ${roomB}, '2026-12-19', 10)`);
        const before = await reservationCount();
        const r = await book(s4, '2026-12-19', 10, { roomId: roomB });
        assert.equal(r.status, 409); assert.equal(r.data.code, 'TIME_TAKEN');
        assert.equal(await reservationCount(), before); // 예약 행이 남지 않음
        await db.query(`DELETE FROM reservation_slots WHERE roomId = ${roomB} AND date = '2026-12-19'`);
    });

    await t.test('노쇼: 시작 전 처리 불가, 노쇼 2회면 새 예약 제한', async () => {
        const a = (await book(s3, '2026-12-16', 14)).data.id;
        assert.equal((await call('POST', `/reservations/${a}/no-show`, admin)).data.code, 'NOT_STARTED');
        clock = kst('2026-12-16T14:10:00');
        assert.equal((await call('POST', `/reservations/${a}/no-show`, admin)).data.status, 'NO_SHOW');
        const b = (await book(s3, '2026-12-16', 16)).data.id;
        clock = kst('2026-12-16T16:10:00');
        assert.equal((await call('POST', `/reservations/${b}/no-show`, admin)).data.status, 'NO_SHOW');
        const blocked = await book(s3, '2026-12-20', 10);
        assert.equal(blocked.status, 403); assert.equal(blocked.data.code, 'NO_SHOW_BLOCKED');
    });

    await t.test('시작 1시간 전부터 취소 불가, 시작 후 관리자가 이용 완료 처리', async () => {
        clock = kst('2026-12-17T09:30:00');
        assert.equal((await call('POST', `/reservations/${first}/cancel`, s1)).data.code, 'DEADLINE_PASSED');
        assert.equal((await call('POST', `/reservations/${first}/complete`, admin)).data.code, 'NOT_STARTED');
        clock = kst('2026-12-17T10:30:00');
        assert.equal((await call('POST', `/reservations/${first}/complete`, admin)).data.status, 'COMPLETED');
        assert.equal((await call('POST', `/reservations/${first}/no-show`, admin)).data.code, 'INVALID_STATE');
        const list = (await call('GET', '/reservations?date=2026-12-17', admin)).data;
        assert.ok(list.every(r => r.userName && r.roomName));
    });

    await t.test('스터디룸: 비활성 방은 예약 불가, 예약 기록 있는 방은 삭제 대신 비활성화', async () => {
        assert.equal((await call('POST', '/rooms', admin, { name: 'A', capacity: 3 })).data.code, 'ROOM_NAME_TAKEN');
        assert.equal((await call('PATCH', `/rooms/${roomB}`, admin, { active: false })).data.active, false);
        assert.equal((await book(s4, '2026-12-20', 10, { roomId: roomB })).data.code, 'ROOM_INACTIVE');
        assert.equal((await call('DELETE', `/rooms/${roomA}`, admin)).data.code, 'ROOM_IN_USE');
        const c = (await call('POST', '/rooms', admin, { name: 'C', capacity: 2 })).data.id;
        assert.equal((await call('DELETE', `/rooms/${c}`, admin)).status, 204);
        assert.equal(await db.getRepository(Room).countBy({ id: c }), 0);
    });
});

test('파일 DB: 서버를 다시 시작해도 저장 내용 유지', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'studyroom-'));
    try {
        const file = join(dir, 'test.sqlite');
        const first = await createDatabase(file);
        await first.getRepository(Room).save({ name: '유지 확인', capacity: 3, active: true });
        await first.destroy();
        const second = await createDatabase(file);
        assert.equal((await second.getRepository(Room).findOneBy({ name: '유지 확인' }))?.capacity, 3);
        await second.destroy();
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
