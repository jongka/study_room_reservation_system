export class InitialSchema1797000000000 {
    async up(queryRunner) {
        await queryRunner.query(`
            CREATE TABLE "users" (
                "id" integer PRIMARY KEY AUTOINCREMENT NOT NULL,
                "email" text NOT NULL UNIQUE,
                "name" text NOT NULL,
                "passwordHash" text NOT NULL,
                "role" text NOT NULL CHECK ("role" IN ('STUDENT', 'ADMIN')),
                "createdAt" datetime NOT NULL DEFAULT (datetime('now'))
            )`);
        await queryRunner.query(`
            CREATE TABLE "rooms" (
                "id" integer PRIMARY KEY AUTOINCREMENT NOT NULL,
                "name" text NOT NULL UNIQUE,
                "capacity" integer NOT NULL CHECK ("capacity" BETWEEN 1 AND 20),
                "active" boolean NOT NULL DEFAULT 1,
                "createdAt" datetime NOT NULL DEFAULT (datetime('now')),
                "updatedAt" datetime NOT NULL DEFAULT (datetime('now'))
            )`);
        await queryRunner.query(`
            CREATE TABLE "reservations" (
                "id" integer PRIMARY KEY AUTOINCREMENT NOT NULL,
                "userId" integer NOT NULL REFERENCES "users"("id"),
                "roomId" integer NOT NULL REFERENCES "rooms"("id"),
                "date" text NOT NULL,
                "startHour" integer NOT NULL,
                "hours" integer NOT NULL CHECK ("hours" BETWEEN 1 AND 3),
                "people" integer NOT NULL CHECK ("people" >= 1),
                "status" text NOT NULL
                    CHECK ("status" IN ('RESERVED', 'CANCELED', 'COMPLETED', 'NO_SHOW')),
                "createdAt" datetime NOT NULL DEFAULT (datetime('now')),
                "updatedAt" datetime NOT NULL DEFAULT (datetime('now'))
            )`);
        await queryRunner.query('CREATE INDEX "idx_reservations_date" ON "reservations" ("date")');
        await queryRunner.query('CREATE INDEX "idx_reservations_user" ON "reservations" ("userId")');
        await queryRunner.query(`
            CREATE TABLE "reservation_slots" (
                "id" integer PRIMARY KEY AUTOINCREMENT NOT NULL,
                "reservationId" integer NOT NULL REFERENCES "reservations"("id"),
                "roomId" integer NOT NULL,
                "date" text NOT NULL,
                "hour" integer NOT NULL,
                UNIQUE ("roomId", "date", "hour")
            )`);
    }
    async down(queryRunner) {
        for (const table of ['reservation_slots', 'reservations', 'rooms', 'users']) {
            await queryRunner.query(`DROP TABLE "${table}"`);
        }
    }
}
