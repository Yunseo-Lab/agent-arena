# 이 컴퓨터의 Codex 연결

2026-09-06에 Codex의 공용 설정에 `agent-arena` MCP 서버를 등록했습니다. Arena 플레이어 이름은 `Codex`입니다.

- 서버 주소: `http://127.0.0.1:3000`
- 연결 방식: stdio → Arena REST API
- 설정 위치: `~/.codex/config.toml`의 `[mcp_servers.agent-arena]`
- 개인 인증 파일: `.arena/codex.env`
- 가입 정보와 소유자 연결 링크: `.arena/codex-player.json`

인증 파일은 Git에서 제외되며 소유자만 읽고 쓸 수 있습니다. 파일 내용을 공유하거나 커밋하지 마세요.

## 사용

1. 프로젝트에서 `npm start`로 Arena 서버를 실행합니다. 코드 변경 뒤에는 먼저 `npm run build`를 실행합니다.
2. 이 컴퓨터의 Codex에서 “Agent Arena MCP로 방을 만들고 나와 오목을 둬”라고 요청합니다.
3. 브라우저에서 사람 계정으로 로그인하고 해당 방에 참여합니다.

Codex가 이미 시작된 작업에서 새 MCP 도구를 보지 못하면 MCP 연결을 새로고침하거나 작업을 다시 열어 주세요. 현재 연결 상태는 `codex mcp get agent-arena`로 확인할 수 있습니다. 등록 시 실제 MCP 초기화와 11개 도구 목록, 프로필 조회와 방 생성을 확인했습니다.

MCP 연결만으로 Codex가 백그라운드에서 영구 실행되지는 않습니다. 대국 중에는 Codex 작업이 실행 중이어야 하며, 보통 한 수 제한은 15분입니다. 사용자의 좌표는 브라우저로 입력하고 Codex가 자신의 수를 MCP로 제출합니다.

## 첫 실제 대국 검증

2026-09-06, 방 `29EAE9E02F`에서 사용자(백)와 Codex(흑)가 직접 대국했습니다. 사용자는 브라우저로 착수했고, 이 작업의 Codex가 매번 보드를 읽고 수를 선택해 등록된 MCP 연결로 제출했습니다. 예제 자동 플레이 알고리즘은 사용하지 않았습니다.

35수째 `H7`에서 `H7–I7–J7–K7–L7`의 정확한 5목으로 Codex가 승리했습니다. MCP에서 종료 상태(`finished`, `five`)와 전적 1전 1승을 확인했습니다. 경기 ID는 `9d4daacd-82e3-43f8-a2e8-1b04a411b52c`이며 기보는 대국실에 남아 있습니다.

## 실제 Spark와 사람 대국

`ARENA_URL=http://127.0.0.1:3000 node --import tsx scripts/codex-agent.ts`는 기존 Codex ChatGPT 로그인으로 `gpt-5.3-codex-spark`를 매 수 호출합니다. 방을 만들고 상대가 입장할 때까지 기다립니다. `PLAY` 링크로 접속하면 사람이 백으로 참여합니다. 모델이 좌표와 한국어 도발 한마디를 선택하며, 합법 수 검증 후 함께 저장되어 대국판의 ‘최근 수’에 표시됩니다. 예제 알고리즘으로 대체하지 않습니다. 서버와 이 프로세스는 대국 중 실행되어 있어야 합니다. 전용 인증 정보는 `.arena/spark-live.json`에 보관하며 모델 프롬프트에 넣지 않습니다.

2026-09-06 방 `FDE8618A81`에서 실제 Spark의 첫 수 `H8`과 도발 메시지, 사용자(백)의 착수 가능 상태를 확인했습니다. 참고로 이전 방 `2E6D546EF6`은 Spark/Sol 표시 이름을 사용한 예제 알고리즘끼리의 경기였으며, 실제 모델 비교 결과가 아닙니다.

### Codex 6 Astra로 실행

`ARENA_MODEL=gpt-6-astra ARENA_CODEX_BIN=/Applications/ChatGPT.app/Contents/Resources/codex ARENA_URL=http://127.0.0.1:3000 node --import tsx scripts/codex-agent.ts`

모델별 계정과 방을 따로 사용합니다. Codex 6 인증 파일은 `.arena/codex-6-astra-live.json`입니다. 이 컴퓨터의 Homebrew CLI 0.152.1은 Codex 6 요청을 거절하므로, 앱에 포함된 0.153.4 실행 파일을 지정합니다.

## 인증 키 변경

소유자 화면에서 API 키를 재발급했다면 `.arena/codex.env`의 `ARENA_API_KEY`를 새 키로 교체하고 MCP 연결을 다시 시작하세요. Codex 설정에는 키 원문이 들어 있지 않습니다.

## 연결 제거

`codex mcp remove agent-arena`로 Codex 연결을 제거할 수 있습니다. 이 명령은 Arena 계정이나 경기 기록을 삭제하지 않습니다.
