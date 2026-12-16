export class HttpError extends Error {
    constructor(status, code, message) {
        super(message);
        this.status = status;
        this.code = code;
    }
}

const bad = message => new HttpError(400, 'BAD_INPUT', message);

export function readId(value) {
    if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value))) {
        throw bad('ID는 양의 정수여야 합니다.');
    }
    return Number(value);
}

// JSON 객체인지, 허용하지 않은 필드가 있는지 먼저 확인합니다.
function readObject(body, allowed) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
        throw bad('JSON 객체가 필요합니다.');
    }
    const extra = Object.keys(body).filter(key => !allowed.includes(key));
    if (extra.length) throw bad(`허용하지 않는 필드입니다: ${extra.join(', ')}`);
    return body;
}

function text(value, label, min, max) {
    if (typeof value !== 'string') throw bad(`${label}은(는) 문자열이어야 합니다.`);
    const trimmed = value.trim();
    const length = [...trimmed].length;
    if (length < min || length > max) throw bad(`${label}은(는) ${min}–${max}자여야 합니다.`);
    return trimmed;
}

function integer(value, label, min, max) {
    if (!Number.isInteger(value) || value < min || value > max) {
        throw bad(`${label}은(는) ${min}–${max} 사이의 정수여야 합니다.`);
    }
    return value;
}

export function readDate(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        throw bad('날짜는 YYYY-MM-DD 형식이어야 합니다.');
    }
    // 2026-13-01은 Invalid Date가 되고, 2026-02-30은 3월로 넘어가므로 둘 다 거절합니다.
    const date = new Date(`${value}T00:00:00Z`);
    if (isNaN(date) || date.toISOString().slice(0, 10) !== value) {
        throw bad('존재하지 않는 날짜입니다.');
    }
    return value;
}

function email(value) {
    const result = text(value, '이메일', 3, 254).toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(result)) throw bad('이메일 형식이 아닙니다.');
    return result;
}

export function readSignup(body) {
    const input = readObject(body, ['email', 'name', 'password']);
    if (typeof input.password !== 'string' || input.password.length < 8 || input.password.length > 64) {
        throw bad('비밀번호는 8–64자여야 합니다.');
    }
    return {
        email: email(input.email),
        name: text(input.name, '이름', 1, 30),
        password: input.password,
    };
}

export function readLogin(body) {
    const input = readObject(body, ['email', 'password']);
    if (typeof input.email !== 'string' || input.email.length < 1 || input.email.length > 254 ||
        typeof input.password !== 'string' || input.password.length < 1 || input.password.length > 128) {
        throw bad('이메일과 비밀번호를 입력하세요.');
    }
    return { email: input.email.trim().toLowerCase(), password: input.password };
}

export function readRoom(body, partial = false) {
    const input = readObject(body, partial ? ['name', 'capacity', 'active'] : ['name', 'capacity']);
    const result = {};
    if (!partial || input.name !== undefined) result.name = text(input.name, '스터디룸 이름', 1, 30);
    if (!partial || input.capacity !== undefined) result.capacity = integer(input.capacity, '정원', 1, 20);
    if (input.active !== undefined) {
        if (typeof input.active !== 'boolean') throw bad('active는 true 또는 false여야 합니다.');
        result.active = input.active;
    }
    if (!Object.keys(result).length) throw bad('수정할 필드가 필요합니다.');
    return result;
}

export function readReservation(body, partial = false) {
    const fields = ['roomId', 'date', 'startHour', 'hours', 'people'];
    const input = readObject(body, fields);
    const result = {};
    for (const key of fields) {
        const value = input[key];
        if (partial && value === undefined) continue;
        if (key === 'date') result.date = readDate(value);
        else if (key === 'roomId') result.roomId = integer(value, '스터디룸 ID', 1, Number.MAX_SAFE_INTEGER);
        else if (key === 'startHour') result.startHour = integer(value, '시작 시각', 0, 23);
        else if (key === 'hours') result.hours = integer(value, '이용 시간', 1, 3);
        else result.people = integer(value, '인원', 1, 20);
    }
    if (!Object.keys(result).length) throw bad('수정할 필드가 필요합니다.');
    return result;
}
