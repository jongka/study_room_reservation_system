// 업무 규칙 함수 단위 테스트 (DB·HTTP 없이 경계값 확인)
import test from 'node:test';
import assert from 'node:assert/strict';
import { startTime, overlaps, checkBookingTime, checkChangeable, checkClosable, checkEligibility } from '../server/rules.js';

const at = iso => Date.parse(iso);
const NOW = at('2026-12-16T10:00:00+09:00');
const code = fn => { try { fn(); return 'OK'; } catch (e) { return e.code; } };

test('예약 시각은 서버 시간대와 상관없이 한국 시간으로 계산', () => {
    assert.equal(startTime({ date: '2026-12-16', startHour: 9 }), at('2026-12-16T00:00:00Z'));
});

test('시간 겹침: 끝과 시작이 맞닿으면 겹치지 않음', () => {
    const a = { date: '2026-12-17', startHour: 10, hours: 2 };
    assert.equal(overlaps(a, { date: '2026-12-17', startHour: 11, hours: 1 }), true);
    assert.equal(overlaps(a, { date: '2026-12-17', startHour: 12, hours: 1 }), false);
    assert.equal(overlaps(a, { date: '2026-12-17', startHour: 9, hours: 1 }), false);
    assert.equal(overlaps(a, { date: '2026-12-18', startHour: 10, hours: 2 }), false);
});

test('운영 시간·지난 시간·14일 경계', () => {
    const r = (date, startHour, hours = 1) => code(() => checkBookingTime({ date, startHour, hours }, NOW));
    assert.equal(r('2026-12-17', 21, 1), 'OK');
    assert.equal(r('2026-12-17', 21, 2), 'OUT_OF_HOURS');
    assert.equal(r('2026-12-17', 8, 1), 'OUT_OF_HOURS');
    assert.equal(r('2026-12-16', 10), 'PAST_TIME');
    assert.equal(r('2026-12-16', 11), 'OK');
    assert.equal(r('2026-12-30', 10), 'OK');       // 정확히 14일 뒤
    assert.equal(r('2026-12-30', 11), 'TOO_FAR');
});

test('변경·취소는 시작 60분 전까지, 예약 상태에서만', () => {
    const r = { date: '2026-12-16', startHour: 11, hours: 1, status: 'RESERVED' };
    assert.equal(code(() => checkChangeable(r, NOW)), 'OK');
    assert.equal(code(() => checkChangeable(r, NOW + 60_000)), 'DEADLINE_PASSED');
    assert.equal(code(() => checkChangeable({ ...r, status: 'CANCELED' }, NOW)), 'INVALID_STATE');
});

test('완료·노쇼 처리는 시작 이후, 예약 상태에서만', () => {
    const r = { date: '2026-12-16', startHour: 10, hours: 1, status: 'RESERVED' };
    assert.equal(code(() => checkClosable(r, NOW - 1)), 'NOT_STARTED');
    assert.equal(code(() => checkClosable(r, NOW)), 'OK');
    assert.equal(code(() => checkClosable({ ...r, status: 'COMPLETED' }, NOW)), 'INVALID_STATE');
});

test('노쇼 2회 제한과 1인 2건 제한', () => {
    const past = { date: '2026-12-10', startHour: 10, hours: 1, status: 'NO_SHOW' };
    const old = { ...past, date: '2026-11-01' };
    const active = { date: '2026-12-17', startHour: 10, hours: 1, status: 'RESERVED' };
    assert.equal(code(() => checkEligibility([past, old], NOW)), 'OK');  // 30일 지난 노쇼는 세지 않음
    assert.equal(code(() => checkEligibility([past, past], NOW)), 'NO_SHOW_BLOCKED');
    assert.equal(code(() => checkEligibility([active], NOW)), 'OK');
    assert.equal(code(() => checkEligibility([active, active], NOW)), 'LIMIT_REACHED');
});
