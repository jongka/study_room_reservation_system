import { User } from './entities.js';
import { HttpError } from './input.js';
import { hashPassword, verifyPassword } from './password.js';

const emailTaken = { table: 'users', error: new HttpError(409, 'EMAIL_TAKEN', '이미 가입된 이메일입니다.') };
const publicUser = ({ id, email, name, role }) => ({ id, email, name, role });

export function createUserService(db, write) {
    const users = db.getRepository(User);
    // 없는 계정도 같은 시간만큼 해시를 계산해 계정 존재 여부가 응답 시간으로 드러나지 않게 합니다.
    const dummyHash = hashPassword('not-a-real-password');

    return {
        async signup({ email, name, password }, role = 'STUDENT') {
            const passwordHash = await hashPassword(password);
            const user = await write(m => m.save(User, m.create(User, { email, name, passwordHash, role })), emailTaken);
            return publicUser(user);
        },
        async verifyLogin(email, password) {
            const user = await users.findOneBy({ email });
            const valid = await verifyPassword(password, user?.passwordHash ?? await dummyHash);
            return user && valid ? publicUser(user) : null;
        },
        async findPublic(id) {
            const user = await users.findOneBy({ id });
            return user ? publicUser(user) : null;
        },
    };
}
