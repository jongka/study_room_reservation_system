import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';

// .env를 처음 한 번 만듭니다. 비밀키와 시연 계정 비밀번호는 무작위로 생성되며 저장소에 올리지 않습니다.
const password = () => randomBytes(9).toString('base64url');
const content = `JWT_SECRET=${randomBytes(32).toString('hex')}
TOKEN_TTL=7200
HOST=0.0.0.0
PORT=3000
DATA_FILE=data/studyroom.sqlite
SEED_ADMIN_EMAIL=admin@studyroom.test
SEED_ADMIN_PASSWORD=${password()}
SEED_STUDENT_EMAIL=student@studyroom.test
SEED_STUDENT_PASSWORD=${password()}
SEED_STUDENT2_EMAIL=student2@studyroom.test
SEED_STUDENT2_PASSWORD=${password()}
`;
try {
    writeFileSync('.env', content, { flag: 'wx', mode: 0o600 });
    console.log('.env를 만들었습니다. 시연 계정 비밀번호는 .env에서 확인하세요.');
} catch (error) {
    if (error.code !== 'EEXIST') throw error;
    console.log('기존 .env를 유지합니다.');
}
