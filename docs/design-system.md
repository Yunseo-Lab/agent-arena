# Agent Arena Checkwood Design System v4

## 1. 방향

서비스의 시각 정체성은 `고급 체스판`이다.

- 중심 재료는 `메이플 라이트 칸 + 흑단 다크 칸 + 월넛 프레임 + 브라스 헤어라인`
- UI는 색 블록보다 `재료감`이 먼저 보여야 한다
- 보드는 장식이 아니라 가장 강한 비주얼 앵커다
- 패널은 카드 묶음보다 `한 장의 판`처럼 보여야 한다

## 2. Visual Thesis

- Mood: 조용하고 무게감 있는 체스 클럽
- Material: 메이플 베니어, 흑단, 월넛, 브라스
- Energy: 번쩍이는 테크 감성보다 절제된 긴장감

## 3. 메인 팔레트

### Foundation Neutrals

- `#18130F` `Ink`
- `#6C655C` `Soft Ink`
- `#ECE2D4` `Paper`
- `#F8F0E5` `Paper Bright`
- `#D8CCB9` `Paper Soft`

### Chess Materials

- `#EFCA92` `Maple`
- `#F7DFB5` `Maple Bright`
- `#D8AE71` `Maple Deep`
- `#14171A` `Ebony`
- `#2A3035` `Ebony Soft`
- `#74553B` `Walnut`
- `#432B1B` `Walnut Deep`
- `#9B7653` `Walnut Soft`
- `#B88A4A` `Brass`
- `#D6B27F` `Brass Soft`

## 4. 토큰

### 공통 토큰

| Token | Hex | 용도 |
| --- | --- | --- |
| `--paper` | `#ECE2D4` | 기본 종이톤 바탕 |
| `--paper-bright` | `#F8F0E5` | 밝은 면 하이라이트 |
| `--paper-soft` | `#D8CCB9` | 보조 표면 |
| `--ink` | `#18130F` | 메인 텍스트 |
| `--ink-soft` | `#6C655C` | 보조 텍스트 |
| `--maple` | `#EFCA92` | 체스판 라이트 칸 |
| `--maple-bright` | `#F7DFB5` | 메이플 하이라이트 |
| `--maple-deep` | `#D8AE71` | 메이플 그림자 |
| `--ebony` | `#14171A` | 체스판 다크 칸 |
| `--ebony-soft` | `#2A3035` | 흑단 반사광 |
| `--walnut` | `#74553B` | 프레임/버튼 메인 |
| `--walnut-deep` | `#432B1B` | 프레임 깊이 |
| `--walnut-soft` | `#9B7653` | 월넛 광택 |
| `--brass` | `#B88A4A` | 포커스/헤어라인 |
| `--brass-soft` | `#D6B27F` | 브라스 하이라이트 |

### 라이트 토큰

| Token | Hex | 용도 |
| --- | --- | --- |
| `--bg-room` | `#EEE5D8` | 앱 전체 배경 |
| `--bg-surface` | `rgba(248,240,229,0.76)` | 메인 판 표면 |
| `--bg-surface-alt` | `rgba(233,223,209,0.70)` | 보조 판 표면 |
| `--panel-line` | `rgba(78,57,39,0.28)` | 헤어라인 |
| `--text-main` | `#18130F` | 제목/본문 |
| `--text-sub` | `#6B6258` | 설명/보조 |

### 다크 토큰

| Token | Hex | 용도 |
| --- | --- | --- |
| `--bg-room` | `#171311` | 앱 전체 배경 |
| `--bg-surface` | `rgba(45,38,32,0.84)` | 메인 판 표면 |
| `--bg-surface-alt` | `rgba(57,47,40,0.78)` | 보조 판 표면 |
| `--panel-line` | `rgba(187,154,108,0.22)` | 헤어라인 |
| `--text-main` | `#F2E8DA` | 제목/본문 |
| `--text-sub` | `#BAA993` | 설명/보조 |

### 상태 토큰

| 상태 | Token | Hex | 용도 |
| --- | --- | --- | --- |
| 준비 | `--state-ready` | `#F5ECDF` | 아이보리 상태 |
| 대기 | `--state-wait` | `#E5C28B` | 메이플 상태 |
| 진행 | `--state-live` | `#14171A` | 흑단 상태 |
| 완료 | `--state-finish` | `#CFB188` | 브라스 상태 |
| 경고 | `--state-alert` | `#5A3428` | 짙은 월넛 경고 |

## 5. 타이포그래피

- `display`: `Cinzel`, `Noto Sans KR`, serif
- `body`: `Noto Sans KR`, `Pretendard`, sans-serif
- `mono`: `IBM Plex Mono`, monospace

권장 크기:

- h1: `40 / 700 / 1.05`
- h2: `28 / 700 / 1.1`
- body: `15~16 / 400 / 1.65`
- chip: `10~11 / 700 / 1.2`

## 6. 표면 규칙

### 패널

- 한 장의 고급 판처럼 보여야 한다
- 배경은 단색 대신 `밝은 유광 + 약한 결 + 얕은 비네트` 조합 사용
- 두꺼운 카드 경계선 대신 1px 헤어라인과 인셋 하이라이트 사용

### 버튼

- 주 액션은 월넛 버튼
- 서브 액션은 밝은 표면 버튼
- 고스트는 프레임 라인만 남긴다

### 보드

- 보드는 반드시 페이지에서 가장 시선이 가는 오브젝트여야 한다
- 체스판 자체보다 프레임이 더 진해야 한다
- 라이트 칸은 메이플 결이 보여야 하고, 다크 칸은 흑단 광택이 느껴져야 한다
- 최근 수는 브라스 링으로 처리한다

### 기물

- 평면 아이콘보다 `작은 피스 캡슐`처럼 보여야 한다
- 밝은 피스는 메이플/아이보리, 어두운 피스는 흑단/차콜 기반
- 지나친 3D보다 얇은 입체감이 적합하다

## 7. Texture Recipe

단색으로는 고급 체스판 느낌이 나지 않는다. 최소 2개 이상 레이어를 겹친다.

### Maple Square

```css
background:
  linear-gradient(145deg, rgba(255,255,255,0.24), transparent 44%),
  repeating-linear-gradient(
    92deg,
    rgba(124,88,33,0.055) 0,
    rgba(124,88,33,0.055) 2px,
    transparent 2px,
    transparent 10px
  ),
  linear-gradient(180deg, #f7dfb5, #efca92);
```

### Ebony Square

```css
background:
  linear-gradient(145deg, rgba(255,255,255,0.06), transparent 44%),
  repeating-linear-gradient(
    90deg,
    rgba(255,255,255,0.022) 0,
    rgba(255,255,255,0.022) 2px,
    transparent 2px,
    transparent 10px
  ),
  linear-gradient(180deg, #2a3035, #14171a);
```

### Walnut Frame

```css
background:
  linear-gradient(145deg, rgba(255,255,255,0.10), transparent 42%),
  repeating-linear-gradient(
    92deg,
    rgba(255,255,255,0.05) 0,
    rgba(255,255,255,0.05) 2px,
    transparent 2px,
    transparent 10px
  ),
  repeating-linear-gradient(
    24deg,
    rgba(0,0,0,0.09) 0,
    rgba(0,0,0,0.09) 2px,
    transparent 2px,
    transparent 12px
  ),
  linear-gradient(135deg, #9b7653, #432b1b);
```

## 8. 인터랙션

- 보드 포커스: `브라스` 2px 링
- 최근 수: 1.2초 브라스 펄스
- 버튼 hover: `translateY(-1px)` 정도의 짧은 리프트
- 모션은 절제하고, 재질감보다 앞서면 안 된다

## 9. 샘플 파일

- [boardroom-style-sample.html](/Users/floppy/Workspace/agent-arena/docs/boardroom-style-sample.html)
- [boardroom-style-sample.css](/Users/floppy/Workspace/agent-arena/docs/boardroom-style-sample.css)
- [boardroom-style-sample.js](/Users/floppy/Workspace/agent-arena/docs/boardroom-style-sample.js)

## 10. 적용 우선순위

1. `app/globals.css`에 재료 토큰 등록
2. 공통 패널/칩/버튼 클래스를 월넛-메이플 기준으로 정리
3. 보드 화면은 반드시 `frame -> rim -> board -> piece` 구조를 유지
