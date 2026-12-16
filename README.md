# 스터디룸 예약 서비스

**학생은 스터디룸의 빈 시간을 예약·변경·취소하고, 관리자는 이용 완료·노쇼를 처리하고 스터디룸을 관리하는 서비스**입니다.

- 프론트엔드: Vue 3 (빌드 없이 ES 모듈, 3주차 실습 구조)
- 백엔드: Node.js 22+ · Express 5
- DB: SQLite(sql.js) · TypeORM EntitySchema + 마이그레이션
- 인증: JWT(HS256) + scrypt 비밀번호 해시 (JWT 실습 코드 확장)
- 테스트: `node:test` (단위 + 실제 HTTP 통합 테스트)

## 실행 (로컬)

```sh
npm ci          # 의존성 설치
npm run setup   # .env 생성: JWT 비밀키와 시연 계정 비밀번호를 무작위로 만듭니다
npm run seed    # DB 초기화(마이그레이션) + 시연 계정 3개 + 스터디룸 3개
npm start       # http://127.0.0.1:3000
```

시연 계정 이메일과 비밀번호는 `.env`의 `SEED_*` 항목에 있습니다. `.env`는 저장소에 올리지 않습니다.

| 역할 | 이메일 | 할 수 있는 일 |
|---|---|---|
| 관리자 | admin@studyroom.test | 날짜별 예약 조회, 이용 완료·노쇼 처리, 스터디룸 추가·수정·비활성화·삭제 |
| 학생 | student@studyroom.test, student2@studyroom.test | 시간표 조회, 예약 신청·변경·취소, 내 예약 조회 |

화면의 회원가입으로 만든 계정은 항상 학생 역할입니다.

## 환경변수

`.env.example`에 항목과 설명이 있습니다.

| 이름 | 설명 | 기본값 |
|---|---|---|
| JWT_SECRET | JWT 서명 키(64자리 16진수). 필수 | - |
| TOKEN_TTL | 토큰 유효 시간(초) | 7200 |
| HOST / PORT | 서버 주소와 포트 | 0.0.0.0 / 3000 |
| DATA_FILE | SQLite 파일 경로 | data/studyroom.sqlite |
| SEED_*_EMAIL / SEED_*_PASSWORD | `npm run seed`가 만드는 시연 계정 | - |

## DB 초기화

- 서버나 seed를 실행하면 아직 적용하지 않은 마이그레이션(`server/migration.js`)만 적용합니다(`synchronize: false`).
- 처음부터 다시 시작하려면 서버를 끄고 `data/studyroom.sqlite`를 다른 이름으로 옮긴 뒤 `npm run seed`를 실행합니다.

## 테스트

```sh
npm test
```

메모리 DB와 가짜 시계로 23개 테스트를 실행합니다. 정상 처리, 인증·권한 위반, 입력·상태 오류, 동시 중복 요청, 트랜잭션 롤백, 재시작 후 데이터 유지를 검증합니다.

## JCloud 배포

### 방법 A: Node 직접 실행

```sh
git clone <저장소 주소> && cd studyroom-reservation
npm ci --omit=dev
npm run setup && npm run seed
nohup npm start > server.log 2>&1 &
```

### 방법 B: Docker

```sh
npm run setup                      # .env 생성
docker build -t studyroom .
docker run --rm --env-file .env -e DATA_FILE=/app/data/studyroom.sqlite -v studyroom-data:/app/data studyroom node scripts/seed.js
docker run -d --name studyroom --restart unless-stopped --env-file .env \
  -e DATA_FILE=/app/data/studyroom.sqlite -v studyroom-data:/app/data -p 3000:3000 studyroom
```

볼륨(`studyroom-data`)에 DB를 두어 컨테이너를 다시 만들어도 데이터가 남습니다.

배포 후 확인할 것: 다른 컴퓨터의 브라우저에서 `http://<JCloud 주소>:<포트>`로 접속해 로그인부터 예약까지 진행합니다. 화면은 상대 경로 `/api`를 호출하므로 localhost가 아닌 배포 서버의 API를 사용합니다. JCloud에서 외부 포트를 열고 포트포워딩을 설정해야 합니다.

## API

서버는 모든 요청을 **인증 → 권한(역할·소유자) → 상태·조건 → 저장** 순서로 검사합니다. 오류 응답 형식은 `{ statusCode, code, message }`입니다.

| 기능 | Method · URL | 권한 | 성공 |
|---|---|---|---|
| 회원가입 | POST /api/auth/signup | 누구나 | 201 |
| 로그인 | POST /api/auth/login | 누구나 | 200 `{accessToken, user}` |
| 내 정보 | GET /api/me | 로그인 | 200 |
| 스터디룸 목록 | GET /api/rooms | 로그인 | 200 |
| 스터디룸 추가 | POST /api/rooms | 관리자 | 201 |
| 스터디룸 수정·비활성화 | PATCH /api/rooms/:id | 관리자 | 200 |
| 스터디룸 삭제 | DELETE /api/rooms/:id | 관리자 (예약 기록 없을 때) | 204 |
| 날짜별 시간표 | GET /api/schedule?date= | 로그인 | 200 (다른 사람 정보 숨김) |
| 내 예약 | GET /api/reservations/mine | 로그인 | 200 |
| 날짜별 전체 예약 | GET /api/reservations?date= | 관리자 | 200 |
| 예약 신청 | POST /api/reservations | 학생 | 201 |
| 예약 변경 | PATCH /api/reservations/:id | 학생 본인 | 200 |
| 예약 취소 | POST /api/reservations/:id/cancel | 학생 본인 | 200 |
| 이용 완료 | POST /api/reservations/:id/complete | 관리자 | 200 |
| 노쇼 처리 | POST /api/reservations/:id/no-show | 관리자 | 200 |

예약은 삭제 API가 없습니다. 이용 기록과 노쇼 이력을 남기기 위해 **취소 상태로 바꿉니다**. 예약 기록이 있는 스터디룸도 삭제하지 않고 **비활성화합니다**.

## 상태 전이와 업무 규칙

```
            학생 취소(시작 1시간 전까지)
RESERVED ───────────────────────────────▶ CANCELED
   │  관리자(시작 시각 이후)
   ├──────────────▶ COMPLETED
   └──────────────▶ NO_SHOW
종료 상태(CANCELED/COMPLETED/NO_SHOW)에서는 더 이상 변경할 수 없습니다.
```

| 행동 | 주체 | 조건 (서버 검사) |
|---|---|---|
| 신청 | 로그인한 학생 | 운영 시간 09–22시, 1–3시간, 지난 시간 불가, 14일 이내, 정원 이하, 활성화된 방, 같은 방 시간 겹침 불가, 본인의 다른 예약과 시간 겹침 불가, 진행 중 예약 최대 2건, 최근 30일 노쇼 2회 이상이면 불가 |
| 변경 | 예약한 학생 본인 | RESERVED 상태, 시작 1시간 전까지, 바꾼 내용도 신청 조건을 만족 |
| 취소 | 예약한 학생 본인 | RESERVED 상태, 시작 1시간 전까지 |
| 이용 완료 / 노쇼 | 관리자 | RESERVED 상태, 시작 시각 이후 |

예약 1건은 1시간 단위 칸(`reservation_slots`)을 차지합니다. `(roomId, date, hour)` 유니크 제약이 DB 차원의 중복 예약 방지선입니다. 예약 행과 칸 행은 항상 한 트랜잭션으로 저장·교체·삭제합니다.

## 알려진 제한

- sql.js는 단일 서버 프로세스용입니다. 쓰기는 프로세스 안에서 한 줄로 세워 처리하므로 서버를 여러 대 띄우는 구성은 지원하지 않습니다.
- 토큰은 만료(기본 2시간) 전까지 유효합니다. 로그아웃은 브라우저에서 토큰을 지우는 방식입니다.
- 알림, 반복 예약, 비밀번호 변경은 구현 범위에 포함하지 않습니다.
