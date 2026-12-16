import { createApp, ref, reactive, computed, watch, onMounted } from '/vendor/vue.js';

const kstToday = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' });
const kstHourNow = () => Number(new Date().toLocaleString('en-US', { timeZone: 'Asia/Seoul', hour: 'numeric', hourCycle: 'h23' }));

createApp({
    setup() {
        // 토큰은 탭을 닫으면 사라지는 sessionStorage에 둡니다. 새로고침해도 로그인이 유지됩니다.
        const token = ref(sessionStorage.getItem('token'));
        const me = ref(null);
        const tab = ref('book');
        const busy = ref(false);
        const error = ref('');
        const notice = ref('');
        const signupMode = ref(false);
        const authForm = reactive({ email: '', name: '', password: '' });

        const today = kstToday();
        const date = ref(today);
        const hours = Array.from({ length: 13 }, (_, i) => 9 + i); // 9–21시 시작
        const rooms = ref([]);
        const schedule = ref([]);
        const mine = ref([]);
        const manageList = ref([]);
        const form = reactive({ roomId: null, date: today, startHour: 9, hours: 1, people: 1 });
        const editingId = ref(null);
        const roomForm = reactive({ id: null, name: '', capacity: 4 });
        const statusLabel = { RESERVED: '예약', CANCELED: '취소', COMPLETED: '이용 완료', NO_SHOW: '노쇼' };
        const activeRooms = computed(() => rooms.value.filter(r => r.active));
        const selectedRoom = computed(() => rooms.value.find(r => r.id === form.roomId));
        const upcoming = computed(() => mine.value.filter(r => r.status === 'RESERVED').reverse());
        const history = computed(() => mine.value.filter(r => r.status !== 'RESERVED'));
        const countBy = status => manageList.value.filter(r => r.status === status).length;
        const asDate = d => new Date(`${d}T00:00:00Z`);
        const weekday = d => '일월화수목금토'[asDate(d).getUTCDay()];
        const monthLabel = d => `${Number(d.slice(5, 7))}월`;
        const dateLabel = d => d ? `${Number(d.slice(5, 7))}월 ${Number(d.slice(8))}일 (${weekday(d)})` : '';
        // 성공 알림은 3초 뒤 자동으로 사라집니다. 오류는 사용자가 닫을 때까지 남깁니다.
        watch(notice, v => v && setTimeout(() => { if (notice.value === v) notice.value = ''; }, 3000));

        async function request(path, options = {}) {
            const headers = { 'Content-Type': 'application/json' };
            if (token.value) headers.Authorization = `Bearer ${token.value}`;
            const response = await fetch('/api' + path, { ...options, headers });
            if (response.status === 204) return null;
            const data = await response.json();
            if (response.status === 401 && token.value) clearLogin();
            if (!response.ok) throw new Error(data.message ?? '요청에 실패했습니다.');
            return data;
        }
        async function run(action) {
            if (busy.value) return; // 처리 중 버튼 연타로 같은 요청이 두 번 가지 않게 합니다.
            busy.value = true;
            error.value = '';
            notice.value = '';
            try { await action(); }
            catch (err) { error.value = err.message; }
            finally { busy.value = false; }
        }
        const body = data => JSON.stringify(data);

        // ── 로그인 ──
        function clearLogin() {
            token.value = null;
            me.value = null;
            sessionStorage.removeItem('token');
        }
        const submitAuth = () => run(async () => {
            if (signupMode.value) {
                await request('/auth/signup', { method: 'POST', body: body(authForm) });
            }
            const result = await request('/auth/login', {
                method: 'POST', body: body({ email: authForm.email, password: authForm.password }),
            });
            token.value = result.accessToken;
            sessionStorage.setItem('token', result.accessToken);
            authForm.password = '';
            signupMode.value = false;
            await start(result.user);
        });
        function logout() {
            clearLogin();
            notice.value = '로그아웃했습니다.';
        }
        async function start(user) {
            me.value = user;
            rooms.value = await request('/rooms');
            form.roomId = activeRooms.value[0]?.id ?? null;
            tab.value = user.role === 'ADMIN' ? 'manage' : 'book';
            await refreshTab();
        }
        async function refreshTab() {
            if (tab.value === 'book') schedule.value = await request(`/schedule?date=${date.value}`);
            if (tab.value === 'mine') mine.value = await request('/reservations/mine');
            if (tab.value === 'manage') manageList.value = await request(`/reservations?date=${date.value}`);
            if (tab.value === 'rooms') rooms.value = await request('/rooms');
        }
        const go = name => run(async () => { tab.value = name; await refreshTab(); });
        const loadSchedule = () => run(refreshTab);
        const loadMine = () => run(refreshTab);
        const loadManage = () => run(refreshTab);

        // ── 학생: 시간표·예약 ──
        function cellClass(roomId, hour) {
            const hit = schedule.value.find(s => s.roomId === roomId && s.startHour <= hour && hour < s.startHour + s.hours);
            if (hit) return hit.mine ? 'mine' : 'taken';
            if (date.value < today || (date.value === today && hour <= kstHourNow())) return 'past';
            return 'free';
        }
        function pick(roomId, hour) {
            Object.assign(form, { roomId, date: date.value, startHour: hour, hours: Math.min(form.hours, 22 - hour) });
        }
        function resetForm() {
            editingId.value = null;
            Object.assign(form, { date: date.value, hours: 1, people: 1 });
        }
        const saveReservation = () => run(async () => {
            const id = editingId.value;
            await request(id ? `/reservations/${id}` : '/reservations', {
                method: id ? 'PATCH' : 'POST', body: body(form),
            });
            notice.value = id ? `예약 #${id}을 변경했습니다.` : '예약했습니다. 내 예약에서 확인할 수 있습니다.';
            date.value = form.date;
            resetForm();
            await refreshTab();
        });
        function editReservation(r) {
            editingId.value = r.id;
            Object.assign(form, { roomId: r.roomId, date: r.date, startHour: r.startHour, hours: r.hours, people: r.people });
            date.value = r.date;
            go('book');
        }
        const cancelReservation = r => run(async () => {
            if (!confirm(`예약 #${r.id}을 취소할까요?`)) return;
            await request(`/reservations/${r.id}/cancel`, { method: 'POST' });
            notice.value = `예약 #${r.id}을 취소했습니다.`;
            await refreshTab();
        });
        const isSelected = (roomId, hour) => form.roomId === roomId && form.date === date.value &&
            hour >= form.startHour && hour < form.startHour + form.hours;
        const shiftDate = days => run(async () => {
            const d = asDate(date.value);
            d.setUTCDate(d.getUTCDate() + days);
            date.value = d.toISOString().slice(0, 10);
            await refreshTab();
        });

        // ── 관리자 ──
        const closeReservation = (r, action) => run(async () => {
            await request(`/reservations/${r.id}/${action}`, { method: 'POST' });
            notice.value = `예약 #${r.id}을 ${action === 'complete' ? '이용 완료' : '노쇼'}로 처리했습니다.`;
            await refreshTab();
        });
        function resetRoomForm() {
            Object.assign(roomForm, { id: null, name: '', capacity: 4 });
        }
        function editRoom(room) {
            Object.assign(roomForm, { id: room.id, name: room.name, capacity: room.capacity });
        }
        const saveRoom = () => run(async () => {
            const { id, name, capacity } = roomForm;
            await request(id ? `/rooms/${id}` : '/rooms', { method: id ? 'PATCH' : 'POST', body: body({ name, capacity }) });
            notice.value = id ? '스터디룸을 수정했습니다.' : '스터디룸을 추가했습니다.';
            resetRoomForm();
            await refreshTab();
        });
        const toggleRoom = room => run(async () => {
            await request(`/rooms/${room.id}`, { method: 'PATCH', body: body({ active: !room.active }) });
            notice.value = room.active ? '비활성화했습니다. 새 예약을 받지 않습니다.' : '다시 활성화했습니다.';
            await refreshTab();
        });
        const deleteRoom = room => run(async () => {
            if (!confirm(`${room.name}을(를) 삭제할까요?`)) return;
            await request(`/rooms/${room.id}`, { method: 'DELETE' });
            notice.value = '스터디룸을 삭제했습니다.';
            await refreshTab();
        });

        onMounted(() => {
            if (token.value) run(async () => start(await request('/me')));
        });
        return {
            me, tab, busy, error, notice, signupMode, authForm, today, date, hours, rooms, activeRooms,
            schedule, mine, manageList, form, editingId, roomForm, statusLabel,
            submitAuth, logout, go, loadSchedule, loadMine, loadManage, cellClass, pick, resetForm,
            saveReservation, editReservation, cancelReservation, closeReservation,
            selectedRoom, upcoming, history, countBy, weekday, monthLabel, dateLabel, isSelected, shiftDate,
            resetRoomForm, editRoom, saveRoom, toggleRoom, deleteRoom,
        };
    },
}).mount('#app');
