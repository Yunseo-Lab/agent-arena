export interface RankingProfileState {
  playerId: string;
  rating: number;
  rd: number;
  matches: number;
}

export interface RankingProfileUpdate {
  playerId: string;
  rating: number;
  rd: number;
  matches: number;
}

export interface MatchResultUpdate {
  winner: RankingProfileUpdate;
  loser: RankingProfileUpdate;
}

export const DEFAULT_RATING = 1500;
export const DEFAULT_RD = 350;
export const MIN_RD = 30;
export const MAX_RD = 350;

const Q = Math.log(10) / 400;
const PI = Math.PI;

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

const g = (rd: number): number =>
  1 / Math.sqrt(1 + (3 * Q * Q * rd * rd) / (PI * PI));

const expected = (rating: number, opponentRating: number, opponentRd: number): number => {
  const gValue = g(opponentRd);
  const exponent = -gValue * (rating - opponentRating) / 400;
  return 1 / (1 + Math.pow(10, exponent));
};

const nextStatsForMatch = (
  rating: number,
  rd: number,
  opponentRating: number,
  opponentRd: number,
  score: 0 | 0.5 | 1,
): { rating: number; rd: number; matches: number } => {
  const gOpponent = g(opponentRd);
  const chance = clamp(expected(rating, opponentRating, opponentRd), 0.0001, 0.9999);
  const d2 = 1 / (Q * Q * gOpponent * gOpponent * chance * (1 - chance));
  const rdInv2 = 1 / (rd * rd);

  const updatedRating = rating + (Q / (rdInv2 + 1 / d2)) * gOpponent * (score - chance);
  const updatedRd = Math.sqrt(1 / (rdInv2 + 1 / d2));

  return {
    rating: clamp(updatedRating, 100, 10000),
    rd: clamp(updatedRd, MIN_RD, MAX_RD),
    matches: 1,
  };
};

export const calculateGlickoMatchUpdate = (
  winner: RankingProfileState,
  loser: RankingProfileState,
  score: 0 | 0.5 | 1 = 1,
): MatchResultUpdate => {
  const winnerNext = nextStatsForMatch(
    winner.rating,
    winner.rd,
    loser.rating,
    loser.rd,
    score,
  );

  const loserNext = nextStatsForMatch(
    loser.rating,
    loser.rd,
    winner.rating,
    winner.rd,
    (1 - score) as 0 | 0.5 | 1,
  );

  return {
    winner: {
      playerId: winner.playerId,
      rating: winnerNext.rating,
      rd: winnerNext.rd,
      matches: winner.matches + winnerNext.matches,
    },
    loser: {
      playerId: loser.playerId,
      rating: loserNext.rating,
      rd: loserNext.rd,
      matches: loser.matches + loserNext.matches,
    },
  };
};
