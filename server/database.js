import 'reflect-metadata';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DataSource } from 'typeorm';
import { User, Room, Reservation, ReservationSlot } from './entities.js';
import { InitialSchema1797000000000 } from './migration.js';

// location이 없으면 메모리 DB(테스트용), 있으면 파일에 저장합니다.
export async function createDatabase(location) {
    if (location) mkdirSync(dirname(location), { recursive: true });
    const db = new DataSource({
        type: 'sqljs',
        location,
        autoSave: Boolean(location),
        entities: [User, Room, Reservation, ReservationSlot],
        synchronize: false,
        migrations: [InitialSchema1797000000000],
        migrationsRun: true,
    });
    await db.initialize();
    await db.query('PRAGMA foreign_keys = ON');
    return db;
}

// sql.js는 연결이 하나뿐이라 트랜잭션 두 개를 동시에 열 수 없습니다.
// 쓰기 작업을 한 줄로 세워 순서대로 실행하고, 각각을 하나의 트랜잭션으로 묶습니다.
// onUnique: { table, error } — 그 테이블의 유니크 제약 위반을 사용자에게 보여줄 오류로 바꿉니다.
export function createWriter(db) {
    let tail = Promise.resolve();
    return function write(work, onUnique) {
        const run = tail.then(() => db.transaction(work)).catch(error => {
            if (onUnique && String(error?.message).includes(`UNIQUE constraint failed: ${onUnique.table}.`)) {
                throw onUnique.error;
            }
            throw error;
        });
        tail = run.catch(() => {});
        return run;
    };
}
