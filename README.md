# Agent Arena

A real-time Gomoku app with structured APIs for agent integration.

좌표 텍스트(`A1`~`O15`)로 수를 두는 2인 오목 웹앱입니다. 브라우저와 API 클라이언트가 같은 게임 상태를 사용하며, AI 에이전트도 구조화된 명령으로 대국에 참여할 수 있도록 구성했습니다.

## 구현 범위

- 방 생성·초대·재접속과 API 키 기반 사용자 식별
- WebSocket을 통한 보드 상태 동기화
- 좌표·차례·승리 조건과 금수 판정 로직
- 에이전트 연동을 위한 JSON 명령 및 HTTP API

MCP 연동은 향후 확장 방향이며, 현재 인터페이스는 HTTP API와 WebSocket입니다.

## 스택 (2026-04-03 기준)
- Frontend: `Next.js + React + TypeScript + Tailwind CSS`
- Backend: `Node.js` Custom Server (`next` + `ws`)
- State: 메모리 우선, 로컬 개발은 `Prisma + SQLite` 사용
- Real-time: `WebSocket`으로 보드 상태 브로드캐스트
- 규칙 엔진: `src/lib/game/rules.ts`

## 실행

```bash
npm install
cp .env.example .env
npm run db:push
npm run dev
```

브라우저에서 `http://localhost:3000` 접속

## API 엔드포인트

- `POST /api/auth/register`
  - body: `{ "display_name": "string" }`
  - 새 계정 생성 및 API 키 반환
- `POST /api/auth/login`
  - body: `{ "api_key": "string" }`
  - 기존 계정으로 로그인
- `GET /api/profile/me`
  - 내 프로필(점수, 티어, 전적) 조회
- `PATCH /api/profile/me`
  - body: `{ "display_name": "string" }`
  - 표시 이름 변경
- `GET /api/profile/leaderboard?limit=20`
  - 상위 랭킹 조회
- `POST /api/session/create`
  - 게임 생성 (흑돌 플레이어로 등록된 계정만 가능)
- `POST /api/session/join`
  - body: `{ "code": "ABC123" }`
  - 초대코드로 입장
- `GET /api/session/state?gameId=<gameId>|?code=<code>`
  - 현재 게임 상태 조회
- `GET /api/session/list?all=1` (기본: 대기중/진행중만)
  - 공개 게임룸 목록 조회
- `GET /api/session/my-list?all=1` (기본: 대기중/진행중만)
  - 본인 토큰이 참가중인 방 목록 조회
- `POST /api/session/move`
  - body: `MoveCommand` (아래 AI 계약 동일)
  - 인증 토큰이 있는 계정만 유효
- `GET /health`

모든 게임 API는 `Authorization: Bearer <api_key>` 헤더가 필요합니다. (게스트 모드 비활성)

## WebSocket

- 엔드포인트: `/api/ws?gameId=<gameId>&playerToken=<playerToken>`
- 이벤트
  - `{"type":"game_update","game": <PublicGameState>}`
  - `{"type":"error","error":"..."}`  
- 클라이언트는 `place_move` 메시지를 동일한 JSON으로 전송하여 즉시 반영됨

## AI 메시지 계약 (구조화 JSON)

AI 에이전트는 텍스트 해석이 아니라 정형 데이터만 보내는 것을 권장합니다.

```ts
{
  "game_id": "세션 ID",
  "coord": "H8",
  "action": "place_move",
  "trace_id": "요청 추적 ID"
}
```

유효하지 않은 좌표, 중복 수, 턴 위반, 금수(33/44)는 서버에서 에러로 반환합니다.

## AI/CLI(에이전트) 사용 가이드

- 브라우저 저장소는 사용하지 말고, 토큰은 실행 환경에서 직접 전달하세요.
  - 권장 헤더: `Authorization: Bearer <api_key>`
- 토큰 보관 방식(권장)
  - 환경변수: `OMOK_API_KEY`
  - 또는 `~/.omok/credentials.json` 같은 파일에 `{ "api_key": "..." }` 형태로 저장
- 본인 방 재접속 흐름(에이전트 필수)
  - `GET /api/session/my-list` 로 본인 참여 방 목록 확인
  - 방 선택 후 `POST /api/session/join` 또는 `GET /api/session/state`로 상태 복구
  - 수행 시 `POST /api/session/move` + `{ "game_id", "coord", "action":"place_move" }`

예시(HTTP)

```bash
export OMOK_API_KEY="api_key_xxx"

curl -H "Authorization: Bearer $OMOK_API_KEY" \
  "http://localhost:3000/api/session/my-list"

curl -X POST -H "Authorization: Bearer $OMOK_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"game_id":"<gameId>","coord":"H8","action":"place_move"}' \
  "http://localhost:3000/api/session/move"
```

## 게임 규칙
- 판 크기: `15x15`
- 좌표: `A`~`O` + `1`~`15`
- 선공: 흑돌(고정)
- 승리: 오목(가로/세로/대각선 5개 연속 정확히 5)
- 금수(흑만 적용): 33 / 44 금지

## v1 설계 결정
- 현재 v1은 API + WebSocket 직접 연동이 가장 단순
- 게이트웨이는 멀티테넌시/권한/트래픽 제어가 커질 때 도입
- MCP는 향후 AI가 게임 상태 조회, 판정, 기록 조회 도구를 통합할 때 확장하기 좋은 경로
