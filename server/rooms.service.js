import { Room, Reservation } from './entities.js';
import { HttpError } from './input.js';

const notFound = () => new HttpError(404, 'ROOM_NOT_FOUND', '스터디룸을 찾을 수 없습니다.');
const nameTaken = { table: 'rooms', error: new HttpError(409, 'ROOM_NAME_TAKEN', '같은 이름의 스터디룸이 있습니다.') };

export function createRoomService(db, write) {
    const rooms = db.getRepository(Room);

    return {
        list() {
            return rooms.find({ order: { id: 'ASC' } });
        },
        create(input) {
            return write(m => m.save(Room, m.create(Room, { ...input, active: true })), nameTaken);
        },
        // 이름·정원 수정과 비활성화(active=false)를 함께 처리합니다.
        update(id, input) {
            return write(async m => {
                const room = await m.findOneBy(Room, { id });
                if (!room) throw notFound();
                Object.assign(room, input);
                return m.save(Room, room);
            }, nameTaken);
        },
        // 예약 기록이 있는 방은 기록 보존을 위해 삭제하지 않고 비활성화하도록 안내합니다.
        remove(id) {
            return write(async m => {
                const room = await m.findOneBy(Room, { id });
                if (!room) throw notFound();
                if (await m.countBy(Reservation, { roomId: id })) {
                    throw new HttpError(409, 'ROOM_IN_USE',
                        '예약 기록이 있는 스터디룸은 삭제할 수 없습니다. 비활성화하세요.');
                }
                await m.delete(Room, { id });
            });
        },
    };
}
