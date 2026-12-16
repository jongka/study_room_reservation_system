import { Room, Reservation, ReservationSlot } from './entities.js';
import { HttpError } from './input.js';
import {
    checkBookingTime, checkChangeable, checkClosable, checkEligibility, overlaps, slotsOf,
} from './rules.js';

const slotTaken = { table: 'reservation_slots', error: new HttpError(409, 'TIME_TAKEN', '이미 예약된 시간입니다.') };

const listSql = `
    SELECT r.id, r.userId, r.roomId, rm.name AS roomName, r.date, r.startHour, r.hours,
           r.people, r.status, u.name AS userName, u.email AS userEmail
    FROM reservations r
    JOIN rooms rm ON rm.id = r.roomId
    JOIN users u ON u.id = r.userId`;

export function createReservationService(db, write, now) {
    // 시간 칸 유니크 제약에 걸리면 트랜잭션 전체가 되돌려지고 409로 안내합니다.
    const writing = work => write(work, slotTaken);

    async function load(m, id) {
        const reservation = await m.findOneBy(Reservation, { id });
        if (!reservation) throw new HttpError(404, 'RESERVATION_NOT_FOUND', '예약을 찾을 수 없습니다.');
        return reservation;
    }

    function checkOwner(reservation, user) {
        if (reservation.userId !== user.id) {
            throw new HttpError(403, 'NOT_OWNER', '본인 예약만 변경하거나 취소할 수 있습니다.');
        }
    }

    // 방 상태·정원·시간 겹침 검사. 변경할 때는 자기 자신(excludeId)을 빼고 비교합니다.
    async function checkAvailable(m, userId, r, excludeId) {
        const room = await m.findOneBy(Room, { id: r.roomId });
        if (!room) throw new HttpError(404, 'ROOM_NOT_FOUND', '스터디룸을 찾을 수 없습니다.');
        if (!room.active) throw new HttpError(409, 'ROOM_INACTIVE', '현재 이용할 수 없는 스터디룸입니다.');
        if (r.people > room.capacity) {
            throw new HttpError(409, 'OVER_CAPACITY', `이 스터디룸의 정원은 ${room.capacity}명입니다.`);
        }
        const sameDay = (await m.findBy(Reservation, { date: r.date, status: 'RESERVED' }))
            .filter(other => other.id !== excludeId && overlaps(other, r));
        if (sameDay.some(other => other.roomId === r.roomId)) {
            throw new HttpError(409, 'TIME_TAKEN', '이미 예약된 시간입니다.');
        }
        if (sameDay.some(other => other.userId === userId)) {
            throw new HttpError(409, 'USER_OVERLAP', '같은 시간에 이미 다른 예약이 있습니다.');
        }
    }

    return {
        /** 학생: 예약 신청. 예약 1건 + 시간 칸 N개를 하나의 트랜잭션으로 저장 */
        create(user, input) {
            return writing(async m => {
                const t = now();
                checkBookingTime(input, t);
                checkEligibility(await m.findBy(Reservation, { userId: user.id }), t);
                await checkAvailable(m, user.id, input);
                const saved = await m.save(Reservation,
                    m.create(Reservation, { ...input, userId: user.id, status: 'RESERVED' }));
                await m.insert(ReservationSlot, slotsOf(saved));
                return saved;
            });
        },

        /** 학생: 본인 예약 변경(방·날짜·시간·인원). 기존 칸 삭제와 새 칸 저장을 함께 처리 */
        change(user, id, input) {
            return writing(async m => {
                const t = now();
                const reservation = await load(m, id);
                checkOwner(reservation, user);
                checkChangeable(reservation, t);
                const next = { ...reservation, ...input };
                checkBookingTime(next, t);
                await checkAvailable(m, user.id, next, id);
                await m.delete(ReservationSlot, { reservationId: id });
                const saved = await m.save(Reservation, next);
                await m.insert(ReservationSlot, slotsOf(saved));
                return saved;
            });
        },

        /** 학생: 본인 예약 취소. 상태 변경과 시간 칸 반납을 함께 처리 */
        cancel(user, id) {
            return writing(async m => {
                const reservation = await load(m, id);
                checkOwner(reservation, user);
                checkChangeable(reservation, now());
                reservation.status = 'CANCELED';
                await m.delete(ReservationSlot, { reservationId: id });
                return m.save(Reservation, reservation);
            });
        },

        /** 관리자: 이용 완료(COMPLETED) 또는 노쇼(NO_SHOW) 처리 */
        close(id, status) {
            return writing(async m => {
                const reservation = await load(m, id);
                checkClosable(reservation, now());
                reservation.status = status;
                return m.save(Reservation, reservation);
            });
        },

        mine(user) {
            return db.query(`${listSql} WHERE r.userId = ? ORDER BY r.date DESC, r.startHour DESC`, [user.id]);
        },

        byDate(date) {
            return db.query(`${listSql} WHERE r.date = ? ORDER BY r.startHour, rm.name`, [date]);
        },

        /** 시간표: 다른 사람의 이름은 숨기고 차지한 칸과 본인 여부만 보여줍니다 */
        async schedule(user, date) {
            const rows = await db.query(
                `SELECT roomId, startHour, hours, userId FROM reservations
                 WHERE date = ? AND status IN ('RESERVED', 'COMPLETED', 'NO_SHOW')`, [date]);
            return rows.map(({ userId, ...row }) => ({ ...row, mine: userId === user.id }));
        },
    };
}
