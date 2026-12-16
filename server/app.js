import express from 'express';
import { fileURLToPath } from 'node:url';
import { createWriter } from './database.js';
import { createAuth } from './auth.js';
import { createUserService } from './users.service.js';
import { createRoomService } from './rooms.service.js';
import { createReservationService } from './reservations.service.js';
import { createRouter } from './routes.js';
import { HttpError } from './input.js';

// 테스트에서 메모리 DB와 가짜 시계(now)를 넣을 수 있도록 앱을 함수로 만듭니다.
export function createApp({ db, secret, ttl = 7200, now = Date.now }) {
    const write = createWriter(db);
    const users = createUserService(db, write);
    const services = {
        users,
        auth: createAuth({ secret, ttl, users }),
        rooms: createRoomService(db, write),
        reservations: createReservationService(db, write, now),
    };

    const app = express();
    app.use(express.json({ limit: '10kb' }));
    app.use('/api', (req, res, next) => {
        res.set('Cache-Control', 'no-store');
        next();
    });
    // JWT 실습의 로그인 시도 제한(IP당 1분에 20회). 비밀번호 해시가 무거운 회원가입도 함께 제한합니다.
    const attempts = new Map();
    app.use(['/api/auth/login', '/api/auth/signup'], (req, res, next) => {
        const t = Date.now();
        let item = attempts.get(req.ip);
        if (!item || t - item.since > 60_000) item = { since: t, count: 0 };
        attempts.set(req.ip, item);
        if (++item.count > 20) throw new HttpError(429, 'TOO_MANY_ATTEMPTS', '잠시 후 다시 시도하세요.');
        next();
    });
    app.use('/api', createRouter(services));
    app.get('/vendor/vue.js', (req, res) => {
        res.sendFile(fileURLToPath(
            new URL('../node_modules/vue/dist/vue.esm-browser.prod.js', import.meta.url),
        ), { dotfiles: 'allow' });
    });
    app.use(express.static(fileURLToPath(new URL('../public', import.meta.url))));
    app.use((req, res, next) => next(new HttpError(404, 'NOT_FOUND', '경로를 찾을 수 없습니다.')));
    app.use((err, req, res, next) => {
        const status = Number.isInteger(err.status) && err.status >= 400 && err.status <= 599
            ? err.status : 500;
        if (status >= 500) console.error(err);
        const code = status >= 500 ? 'SERVER_ERROR' : err.code ?? 'BAD_REQUEST';
        const message = status >= 500 ? '서버 처리 중 오류가 발생했습니다. 변경 내용은 저장되지 않았습니다.'
            : err.type === 'entity.parse.failed' ? '올바른 JSON이 필요합니다.' : err.message;
        if (status === 401) res.set('WWW-Authenticate', 'Bearer');
        res.status(status).json({ statusCode: status, code, message });
    });
    return app;
}
