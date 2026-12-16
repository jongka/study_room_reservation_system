import { Router } from 'express';
import { HttpError, readId, readDate, readSignup, readLogin, readRoom, readReservation } from './input.js';

// 모든 API 경로. 서버 검사 순서: 인증(requireAuth) → 권한(requireRole/소유자) → 상태·조건(service) → 저장
export function createRouter({ auth, users, rooms, reservations }) {
    const router = Router();
    const { requireAuth, requireRole, issueToken } = auth;
    const admin = [requireAuth, requireRole('ADMIN')];
    const student = [requireAuth, requireRole('STUDENT')];
    router.param('id', (req, res, next, value) => {
        req.id = readId(value);
        next();
    });

    // ── 회원 ──
    router.post('/auth/signup', async (req, res) => {
        res.status(201).json(await users.signup(readSignup(req.body)));
    });
    router.post('/auth/login', async (req, res) => {
        const { email, password } = readLogin(req.body);
        const user = await users.verifyLogin(email, password);
        if (!user) throw new HttpError(401, 'INVALID_CREDENTIALS', '이메일 또는 비밀번호가 올바르지 않습니다.');
        res.json({ accessToken: issueToken(user), user });
    });
    router.get('/me', requireAuth, (req, res) => res.json(req.user));

    // ── 스터디룸 (조회: 로그인 사용자, 관리: 관리자) ──
    router.get('/rooms', requireAuth, async (req, res) => res.json(await rooms.list()));
    router.post('/rooms', admin, async (req, res) => {
        const room = await rooms.create(readRoom(req.body));
        res.status(201).location(`/api/rooms/${room.id}`).json(room);
    });
    router.patch('/rooms/:id', admin, async (req, res) => {
        res.json(await rooms.update(req.id, readRoom(req.body, true)));
    });
    router.delete('/rooms/:id', admin, async (req, res) => {
        await rooms.remove(req.id);
        res.status(204).end();
    });

    // ── 예약 ──
    router.get('/schedule', requireAuth, async (req, res) => {
        res.json(await reservations.schedule(req.user, readDate(req.query.date)));
    });
    router.get('/reservations/mine', requireAuth, async (req, res) => {
        res.json(await reservations.mine(req.user));
    });
    router.get('/reservations', admin, async (req, res) => {
        res.json(await reservations.byDate(readDate(req.query.date)));
    });
    router.post('/reservations', student, async (req, res) => {
        const saved = await reservations.create(req.user, readReservation(req.body));
        res.status(201).location(`/api/reservations/${saved.id}`).json(saved);
    });
    router.patch('/reservations/:id', student, async (req, res) => {
        res.json(await reservations.change(req.user, req.id, readReservation(req.body, true)));
    });
    router.post('/reservations/:id/cancel', student, async (req, res) => {
        res.json(await reservations.cancel(req.user, req.id));
    });
    router.post('/reservations/:id/complete', admin, async (req, res) => {
        res.json(await reservations.close(req.id, 'COMPLETED'));
    });
    router.post('/reservations/:id/no-show', admin, async (req, res) => {
        res.json(await reservations.close(req.id, 'NO_SHOW'));
    });
    return router;
}
