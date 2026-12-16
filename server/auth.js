import jwt from 'jsonwebtoken';
import { HttpError } from './input.js';

// JWT_Basic_Lab/auth.mjs를 가져와 역할 검사(requireRole)를 추가했습니다.
export function createAuth({ secret, ttl, users }) {
    if (!/^[0-9a-f]{64}$/i.test(secret ?? '')) {
        throw new Error('JWT_SECRET이 없습니다. npm run setup으로 .env를 만드세요.');
    }
    const key = Buffer.from(secret, 'hex');
    const options = { issuer: 'studyroom', audience: 'studyroom-api' };

    function issueToken(user) {
        return jwt.sign({}, key, {
            algorithm: 'HS256', subject: String(user.id), expiresIn: ttl, ...options,
        });
    }

    function readBearer(req) {
        const match = /^Bearer ([^\s]+)$/.exec(req.get('Authorization') ?? '');
        return match ? match[1] : null;
    }

    // 토큰을 검증한 뒤 DB에서 사용자를 다시 읽어 최신 역할을 사용합니다.
    async function requireAuth(req, res, next) {
        const token = readBearer(req);
        if (!token) throw new HttpError(401, 'TOKEN_REQUIRED', '로그인이 필요합니다.');
        let payload;
        try {
            payload = jwt.verify(token, key, { algorithms: ['HS256'], ...options });
        } catch (error) {
            throw error.name === 'TokenExpiredError'
                ? new HttpError(401, 'TOKEN_EXPIRED', '로그인이 만료되었습니다. 다시 로그인하세요.')
                : new HttpError(401, 'INVALID_TOKEN', '다시 로그인하세요.');
        }
        const user = /^[1-9]\d*$/.test(payload.sub ?? '') && await users.findPublic(Number(payload.sub));
        if (!user) throw new HttpError(401, 'INVALID_TOKEN', '다시 로그인하세요.');
        req.user = user;
        next();
    }

    const requireRole = role => (req, res, next) => {
        if (req.user.role !== role) {
            throw new HttpError(403, 'FORBIDDEN', '이 작업을 할 권한이 없습니다.');
        }
        next();
    };

    return { issueToken, requireAuth, requireRole };
}
