import { HttpError } from './input.js';

// 업무 규칙 상수. 보고서의 "규칙 표"와 같은 값입니다.
export const RULES = {
    OPEN_HOUR: 9,             // 운영 시작 09:00
    CLOSE_HOUR: 22,           // 운영 종료 22:00
    MAX_DAYS_AHEAD: 14,       // 오늘부터 14일 이내만 예약
    MAX_ACTIVE: 2,            // 1인당 진행 중(RESERVED) 예약 최대 2건
    CHANGE_DEADLINE_MIN: 60,  // 시작 60분 전까지만 변경·취소
    NO_SHOW_LIMIT: 2,         // 최근 30일 노쇼 2회면 신규 예약 제한
    NO_SHOW_DAYS: 30,
};

const HOUR = 3600_000;
const DAY = 24 * HOUR;
const conflict = (code, message) => new HttpError(409, code, message);

// 예약 시각은 항상 한국 시간으로 해석합니다. 서버 시간대(UTC 등)와 무관합니다.
export function startTime({ date, startHour }) {
    return Date.parse(`${date}T${String(startHour).padStart(2, '0')}:00:00+09:00`);
}

export function endTime(r) {
    return startTime(r) + r.hours * HOUR;
}

export function overlaps(a, b) {
    return a.date === b.date &&
        a.startHour < b.startHour + b.hours &&
        b.startHour < a.startHour + a.hours;
}

/** 신청·변경 공통: 운영 시간, 지난 시간, 예약 가능 기간 */
export function checkBookingTime(r, now) {
    if (r.startHour < RULES.OPEN_HOUR || r.startHour + r.hours > RULES.CLOSE_HOUR) {
        throw new HttpError(400, 'OUT_OF_HOURS', '운영 시간(09:00–22:00) 안에서만 예약할 수 있습니다.');
    }
    const start = startTime(r);
    if (start <= now) throw conflict('PAST_TIME', '이미 지난 시간은 예약할 수 없습니다.');
    if (start - now > RULES.MAX_DAYS_AHEAD * DAY) {
        throw conflict('TOO_FAR', `오늘부터 ${RULES.MAX_DAYS_AHEAD}일 이내만 예약할 수 있습니다.`);
    }
}

/** 변경·취소: 예약 상태이고 시작 60분 전이어야 함 */
export function checkChangeable(r, now) {
    if (r.status !== 'RESERVED') {
        throw conflict('INVALID_STATE', '예약 상태인 건만 변경하거나 취소할 수 있습니다.');
    }
    if (startTime(r) - now < RULES.CHANGE_DEADLINE_MIN * 60_000) {
        throw conflict('DEADLINE_PASSED', '시작 1시간 전부터는 변경하거나 취소할 수 없습니다.');
    }
}

/** 이용 완료·노쇼 처리: 예약 상태이고 시작 시각이 지나야 함 */
export function checkClosable(r, now) {
    if (r.status !== 'RESERVED') {
        throw conflict('INVALID_STATE', '이미 처리가 끝난 예약입니다.');
    }
    if (now < startTime(r)) {
        throw conflict('NOT_STARTED', '이용 시작 시각 이후에만 처리할 수 있습니다.');
    }
}

/** 신규 예약 자격: 노쇼 제한, 1인 최대 건수 */
export function checkEligibility(myReservations, now) {
    const since = now - RULES.NO_SHOW_DAYS * DAY;
    const noShows = myReservations.filter(r => r.status === 'NO_SHOW' && startTime(r) >= since);
    if (noShows.length >= RULES.NO_SHOW_LIMIT) {
        throw new HttpError(403, 'NO_SHOW_BLOCKED',
            `최근 ${RULES.NO_SHOW_DAYS}일 노쇼 ${RULES.NO_SHOW_LIMIT}회로 예약이 제한되었습니다.`);
    }
    const active = myReservations.filter(r => r.status === 'RESERVED' && endTime(r) > now);
    if (active.length >= RULES.MAX_ACTIVE) {
        throw conflict('LIMIT_REACHED', `진행 중인 예약은 최대 ${RULES.MAX_ACTIVE}건입니다.`);
    }
}

export function slotsOf(r) {
    return Array.from({ length: r.hours }, (_, i) => ({
        reservationId: r.id, roomId: r.roomId, date: r.date, hour: r.startHour + i,
    }));
}
