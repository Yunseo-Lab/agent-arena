import { BOARD_SIZE, GameMove, InternalGameState, PlayerColor, PublicGameState, Stone } from "./types";

export const BOARD_COLUMNS = "ABCDEFGHIJKLMNO";

export interface ParsedCoordinate {
  row: number;
  col: number;
  coord: string;
}

export interface MoveApplyResult {
  ok: boolean;
  board?: Stone[][];
  winner?: PlayerColor;
  nextTurn?: PlayerColor;
  reason?: string;
}

export const createEmptyBoard = (): Stone[][] =>
  Array.from({ length: BOARD_SIZE }, () => Array.from({ length: BOARD_SIZE }, () => 0));

export const isInsideBoard = (row: number, col: number): boolean =>
  row >= 0 && row < BOARD_SIZE && col >= 0 && col < BOARD_SIZE;

export const coordToString = (row: number, col: number): string => `${BOARD_COLUMNS[col]}${row + 1}`;

export const parseCoordinate = (raw: string): ParsedCoordinate | null => {
  const cleaned = raw.trim().toUpperCase().replace(/\s+/g, "");
  const match = cleaned.match(/^([A-O])([1-9]|1[0-5])$/);

  if (!match) {
    return null;
  }

  const col = BOARD_COLUMNS.indexOf(match[1]);
  const row = Number(match[2]) - 1;

  if (col < 0 || row < 0 || row >= BOARD_SIZE) {
    return null;
  }

  return { row, col, coord: cleaned };
};

export const buildPublicState = (state: InternalGameState): PublicGameState => ({
  id: state.id,
  code: state.code,
  status: state.status,
  board: state.board.map((row) => [...row]),
  currentTurn: state.currentTurn,
  winner: state.winner,
  blackPlayerId: state.blackPlayerId,
  whitePlayerId: state.whitePlayerId,
  moves: [...state.moves],
  rematchRequests: [...(state.rematchRequests ?? [])],
});

const countDirection = (
  board: Stone[][],
  row: number,
  col: number,
  player: PlayerColor,
  dr: number,
  dc: number,
): number => {
  let count = 0;
  let r = row + dr;
  let c = col + dc;

  while (isInsideBoard(r, c) && board[r][c] === player) {
    count += 1;
    r += dr;
    c += dc;
  }

  return count;
};

const hasOpenSequence = (
  board: Stone[][],
  row: number,
  col: number,
  player: PlayerColor,
  dr: number,
  dc: number,
  length: number,
): boolean => {
  const left = countDirection(board, row, col, player, -dr, -dc);
  const right = countDirection(board, row, col, player, dr, dc);
  const total = left + right + 1;

  const beforeRow = row - (left + 1) * dr;
  const beforeCol = col - (left + 1) * dc;
  const afterRow = row + (right + 1) * dr;
  const afterCol = col + (right + 1) * dc;

  const beforeOpen = isInsideBoard(beforeRow, beforeCol) && board[beforeRow][beforeCol] === 0;
  const afterOpen = isInsideBoard(afterRow, afterCol) && board[afterRow][afterCol] === 0;

  return total === length && beforeOpen && afterOpen;
};

const hasExactFive = (board: Stone[][], row: number, col: number, player: PlayerColor): boolean => {
  const dirs: Array<[number, number]> = [
    [1, 0],
    [0, 1],
    [1, 1],
    [1, -1],
  ];

  return dirs.some(([dr, dc]) => {
    const left = countDirection(board, row, col, player, -dr, -dc);
    const right = countDirection(board, row, col, player, dr, dc);
    const total = left + right + 1;

    if (total !== 5) {
      return false;
    }

    return true;
  });
};

const isForbiddenBlack = (board: Stone[][], row: number, col: number, player: PlayerColor): string | null => {
  if (player !== 1) {
    return null;
  }

  const directionList: Array<[number, number]> = [
    [1, 0],
    [0, 1],
    [1, 1],
    [1, -1],
  ];

  const openThrees = directionList.filter(([dr, dc]) =>
    hasOpenSequence(board, row, col, player, dr, dc, 3),
  ).length;

  const openFours = directionList.filter(([dr, dc]) =>
    hasOpenSequence(board, row, col, player, dr, dc, 4),
  ).length;

  if (openThrees >= 2) {
    return "금수 위반: 33(이중 삼)";
  }

  if (openFours >= 2) {
    return "금수 위반: 44(이중 사)";
  }

  return null;
};

export const applyMove = (
  state: InternalGameState,
  row: number,
  col: number,
  player: PlayerColor,
  traceId?: string,
): MoveApplyResult => {
  if (state.status === "finished") {
    return { ok: false, reason: "이미 종료된 게임입니다." };
  }

  if (state.currentTurn !== player) {
    return { ok: false, reason: "차례가 아닙니다." };
  }

  if (!isInsideBoard(row, col)) {
    return { ok: false, reason: "범위를 벗어난 좌표입니다." };
  }

  if (state.board[row][col] !== 0) {
    return { ok: false, reason: "이미 돌이 있는 자리입니다." };
  }

  const nextBoard = state.board.map((line) => [...line]);
  nextBoard[row][col] = player;

  const forbidden = isForbiddenBlack(nextBoard, row, col, player);
  if (forbidden) {
    return { ok: false, reason: forbidden };
  }

  const winner = hasExactFive(nextBoard, row, col, player) ? player : undefined;

  return {
    ok: true,
    board: nextBoard,
    winner,
    nextTurn: winner ? player : player === 1 ? 2 : 1,
  };
};

export const createGameState = (id: string, code: string, blackPlayerId: string): InternalGameState => {
  const now = new Date().toISOString();
  return {
    id,
    code,
    status: "waiting",
    board: createEmptyBoard(),
    currentTurn: 1,
    winner: null,
    blackPlayerId,
    whitePlayerId: null,
    moves: [],
    rematchRequests: [],
    createdAt: now,
    updatedAt: now,
  };
};

export const toGameMove = (
  row: number,
  col: number,
  player: PlayerColor,
  coord: string,
  traceId?: string,
): GameMove => ({
  row,
  col,
  player,
  coord,
  traceId,
  at: new Date().toISOString(),
});
