import { EntitySchema } from 'typeorm';

const id = { type: Number, primary: true, generated: true };
const createdAt = { type: 'datetime', createDate: true };
const updatedAt = { type: 'datetime', updateDate: true };

export const User = new EntitySchema({
    name: 'User',
    tableName: 'users',
    columns: {
        id,
        email: { type: 'text', unique: true },
        name: { type: 'text' },
        passwordHash: { type: 'text' },
        role: { type: 'text' }, // STUDENT | ADMIN
        createdAt,
    },
});

export const Room = new EntitySchema({
    name: 'Room',
    tableName: 'rooms',
    columns: {
        id,
        name: { type: 'text', unique: true },
        capacity: { type: 'integer' },
        active: { type: 'boolean' },
        createdAt,
        updatedAt,
    },
});

export const Reservation = new EntitySchema({
    name: 'Reservation',
    tableName: 'reservations',
    columns: {
        id,
        userId: { type: 'integer' },
        roomId: { type: 'integer' },
        date: { type: 'text' }, // YYYY-MM-DD (한국 시간)
        startHour: { type: 'integer' },
        hours: { type: 'integer' },
        people: { type: 'integer' },
        status: { type: 'text' }, // RESERVED | CANCELED | COMPLETED | NO_SHOW
        createdAt,
        updatedAt,
    },
});

// 예약이 차지하는 1시간 칸. (roomId, date, hour) 유니크 제약이 DB 차원의 중복 예약 방지선입니다.
export const ReservationSlot = new EntitySchema({
    name: 'ReservationSlot',
    tableName: 'reservation_slots',
    columns: {
        id,
        reservationId: { type: 'integer' },
        roomId: { type: 'integer' },
        date: { type: 'text' },
        hour: { type: 'integer' },
    },
});
