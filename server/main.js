import { createDatabase } from './database.js';
import { createApp } from './app.js';

const db = await createDatabase(process.env.DATA_FILE ?? 'data/studyroom.sqlite');
const app = createApp({
    db,
    secret: process.env.JWT_SECRET,
    ttl: Number(process.env.TOKEN_TTL ?? 7200),
});
const host = process.env.HOST ?? '0.0.0.0';
const port = Number(process.env.PORT ?? 3000);
app.listen(port, host, () => {
    console.log(`스터디룸 예약: http://${host === '0.0.0.0' ? '127.0.0.1' : host}:${port}`);
});
