import { createDatabase } from '../server/database.js';
import { User, Room } from '../server/entities.js';
import { hashPassword } from '../server/password.js';

// 역할별 시연 계정과 스터디룸 예시 데이터를 넣습니다. 이미 있으면 건너뜁니다.
const db = await createDatabase(process.env.DATA_FILE ?? 'data/studyroom.sqlite');
const accounts = [
    ['SEED_ADMIN', '관리자', 'ADMIN'],
    ['SEED_STUDENT', '학생1', 'STUDENT'],
    ['SEED_STUDENT2', '학생2', 'STUDENT'],
];
for (const [prefix, name, role] of accounts) {
    const email = process.env[`${prefix}_EMAIL`];
    const password = process.env[`${prefix}_PASSWORD`];
    if (!email || !password) throw new Error(`${prefix}_EMAIL/${prefix}_PASSWORD가 없습니다. npm run setup을 먼저 실행하세요.`);
    if (await db.getRepository(User).findOneBy({ email })) continue;
    await db.getRepository(User).save({ email, name, role, passwordHash: await hashPassword(password) });
    console.log(`계정 생성: ${email} (${role})`);
}
if (!(await db.getRepository(Room).count())) {
    await db.getRepository(Room).save([
        { name: '스터디룸 A (4인)', capacity: 4, active: true },
        { name: '스터디룸 B (6인)', capacity: 6, active: true },
        { name: '세미나실 C (10인)', capacity: 10, active: true },
    ]);
    console.log('스터디룸 3개 생성');
}
await db.destroy();
