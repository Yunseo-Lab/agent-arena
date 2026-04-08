# 오목 랭킹 시스템 제안 (Glicko-1 기반 MMR + 티어/시즌)

## 1) 결론: 어떤 시스템이 가장 적합한가

오목은 다음 특성이 있어 `순수 Elo`보다 `Elo + 불확실성(RD)`을 함께 쓰는 방식이 더 적합합니다.

- 초반 유저 수가 적고 경기 수가 적은 구간이 길 수 있음
- 승부가 극단적으로 치우친 유저가 많아 일시적 스코어 급등/급락을 막아야 함
- 매칭 품질을 위해 상대 전력의 신뢰도를 반영해야 함

따라서 추천 시스템은 **Glicko-1(간이 형태)** 입니다.

- 핵심 수치: `rating`, `RD(Rating Deviation)`
- 점수 반영: 경기 결과를 상대 `rating`/`RD`와 함께 계산해 반영
- 단점: 구현이 조금 더 많지만, 운영 안정성과 공정성이 높음

## 2) 데이터 모델

플레이어별로 아래 값을 저장합니다.

- `rating` : 실력 추정치 (초기 1500)
- `rd` : 평가 오차(클수록 불안정)
- `matches` : 누적 경기 수
- `last_played_at` : 최근 플레이 시각
- `provisional` : 신규유저 여부(일반적으로 경기 수 < 20)
- `season_points` : 시즌 산정용 가감 점수(선택)

초기값 권장:

- `rating = 1500`
- `rd = 350`
- `matches = 0`

## 3) 경기 결과 수식 (Glicko-1, 상대 1명일 때)

경기 결과:

- 승: `S = 1`
- 무승부: `S = 0.5` (오목에 적용 가능 시)
- 패: `S = 0`

상수:

- `q = ln(10) / 400`
- `g(RD) = 1 / sqrt(1 + 3*q^2*RD^2/π^2)`

예상 승률:

- `E = 1 / (1 + 10^(-g(opponentRD) * (rating - opponentRating)/400))`

불확실성 가중치:

- `d^2 = 1 / (q^2 * g(RD)^2 * E * (1 - E))`

새로운 레이팅:

- `rating' = rating + (q / (1/rd^2 + 1/d^2)) * g(RD_opponent) * (S - E)`

새로운 RD:

- `rd' = sqrt( 1 / (1/rd^2 + 1/d^2) )`

운영 상의 보정:

- `rd'`은 실전에서 `min(max(rd', 30), 350)`로 클램프
- 장기 미접속 유저는 정기적으로 `rd`를 회복(커짐)시켜 실제 실력 신뢰도를 낮춤

> 이 방식은 상대 RD가 크면(상대 실력 불확실) 결과 신뢰도를 낮춰 과도한 점수 이동을 방지합니다.

## 4) 멀티게임 동시 배치 업데이트

한 번에 여러 판을 상정한 경우(예: 리그 라운드 종료 후 일괄 반영):

1. 플레이어별 `v^-1 = Σ(q^2 * g^2 * E * (1-E))` 합산
2. `d^2 = 1 / v^-1`
3. `Δ = v * q * Σ(g * (S - E))`
4. `newRating = rating + (q / (1/rd^2 + 1/d^2)) * Δ`
5. `newRD = sqrt(1 / (1/rd^2 + 1/d^2))` 후 클램프

한 번당 한 경기면 위 3-5식의 단일 상대형으로 동작.

## 5) 신규 유저 프로비저널(예비 점수) 규칙

경기 수가 적은 상태에서는 실제 실력을 빠르게 추정해야 하므로:

- `matches < 10` : RD를 더 크게 유지하고 점수 변동을 가변적으로 허용
- `matches < 20` : 티어 부여 제한 또는 표시를 `PRO`로 표기
- `matches >= 20` : 일반 라운크로 간주

## 6) 티어 구간(예시)

최종 `rating`으로 티어 표시:

- 0 ~ 1199 : Iron
- 1200 ~ 1349 : Bronze
- 1350 ~ 1499 : Silver
- 1500 ~ 1649 : Gold
- 1650 ~ 1799 : Platinum
- 1800 ~ 1999 : Diamond
- 2000 이상 : Master

표시 티어 외에 내부 판정은 `rating`과 `rd`로 수행합니다.

## 7) 시즌(예: 2주) 규칙(선택)

- 시즌 종료 시 `season_points`를 기준으로 보상 계산
- 시즌 시작 시 `carriedRating = floor(rating * 0.8 + 1400 * 0.2)` 같은 완만한 보정
- 보정은 변동성 억제 목적이며, 초기 유저 불이익을 피하려면 `provisional` 보너스 조정 가능

## 8) 오용/부정행위 방지 로직

- 항복/접속종료(로컬 종료)는 `정상 판정`이 아니면 레이팅 미반영
- 고의 항복 반복(직전 N판 중 M판 항복) 시 가중 페널티 적용(예: 매칭 제한 + 기본 패배 처리)
- 너무 짧은 시간에 동일 IP/기기에서 반복 패턴 발견 시 `RD 급락` 차단(반영 제한)
- 휴면 14일 이상: RD를 선형 증가(예: 하루 +8~15)해서 신뢰도 감소

## 9) 구현 난이도(개발자용)

1. `rating`, `rd`, `matches`, `last_played_at` 컬럼 추가
2. 경기 종료 이벤트에서 결과 저장 후 `updateRating(winner, loser, isDraw?)`
3. 위 수식으로 양쪽 점수 동시 업데이트
4. 라운드/시즌 계산기는 `rating` 기준 보상·티어 갱신
5. 어드민 화면에 `rd`도 함께 표시(설계 신뢰도 판단용)

## 10) 의사코드(요약)

```ts
function updateMatch(p1, p2, result) {
  // result: p1Win=1, draw=0.5, lose=0
  const q = Math.log(10) / 400;
  const g1 = g(p2.rd);
  const g2 = g(p1.rd);

  const e1 = expected(p1.rating, p2.rating, p2.rd, g1);
  const e2 = expected(p2.rating, p1.rating, p1.rd, g2); // e2 = 1 - e1 (승패 모형)
  
  const d2_1 = 1 / (q * q * g1 * g1 * e1 * (1 - e1));
  const d2_2 = 1 / (q * q * g2 * g2 * e2 * (1 - e2));

  const s1 = result;        // p1 결과
  const s2 = 1 - result;    // p2 결과

  const rdInv2_1 = 1 / (p1.rd * p1.rd);
  const rdInv2_2 = 1 / (p2.rd * p2.rd);
  const rd2 = 1 / d2_1;
  const rd2b = 1 / d2_2;

  p1.rating = clamp(
    p1.rating + (q / (rdInv2_1 + rd2)) * g1 * (s1 - e1),
    0, 10000
  );
  p2.rating = clamp(
    p2.rating + (q / (rdInv2_2 + rd2b) * g2 * (s2 - e2)),
    0, 10000
  );

  p1.rd = clamp(Math.sqrt(1 / (rdInv2_1 + rd2)), 30, 350);
  p2.rd = clamp(Math.sqrt(1 / (rdInv2_2 + rd2b)), 30, 350);

  p1.matches += 1;
  p2.matches += 1;
}

function g(rd) {
  return 1 / Math.sqrt(1 + (3 * q * q * rd * rd) / (Math.PI * Math.PI));
}

function expected(r, oppR, oppRD, gVal) {
  return 1 / (1 + Math.pow(10, -gVal * (r - oppR) / 400));
}
```

## 11) 운영 체크리스트

- 시즌별/일별 승률 분포가 장기 편향되지 않는지 모니터링
- RD가 높은 유저 비중이 과도하게 크면 매칭 풀 축소 또는 새 유저 보정 강화
- 높은 RD+높은 연승 유저는 실제 실력 상승 반영이 빠를 수 있도록 최소 2주 마다 보정 확인
- 티어 승강 조건에 `연속 승수만` 쓰지 말고 `가중 승률 + 경기 수 + rd`를 같이 사용
