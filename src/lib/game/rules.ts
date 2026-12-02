import { BOARD_SIZE, type GameMove, type InternalGameState, type PlayerColor, type Stone } from './types';
export const BOARD_COLUMNS = 'ABCDEFGHIJKLMNO';
const DIRECTIONS = [[1, 0], [0, 1], [1, 1], [1, -1]] as const;
export const createEmptyBoard = (): Stone[][] => Array.from({ length: BOARD_SIZE }, () => Array<Stone>(BOARD_SIZE).fill(0));
export const isInsideBoard = (row: number, col: number) => Number.isInteger(row) && Number.isInteger(col) && row >= 0 && row < BOARD_SIZE && col >= 0 && col < BOARD_SIZE;
export const coordToString = (row: number, col: number) => `${BOARD_COLUMNS[col]}${row + 1}`;
export function parseCoordinate(raw: string) {
  const coord = raw.trim().toUpperCase().replace(/\s+/g, '');
  const match = /^([A-O])([1-9]|1[0-5])$/.exec(coord);
  return match ? { row: Number(match[2]) - 1, col: BOARD_COLUMNS.indexOf(match[1]), coord } : null;
}
function lineLength(board: Stone[][], row: number, col: number, player: PlayerColor, dr: number, dc: number) {
  let total = 1;
  for (const sign of [-1, 1]) {
    let r = row + dr * sign, c = col + dc * sign;
    while (isInsideBoard(r, c) && board[r][c] === player) { total++; r += dr * sign; c += dc * sign; }
  }
  return total;
}
const hasFive = (board: Stone[][], row: number, col: number, player: PlayerColor) => DIRECTIONS.some(([dr, dc]) => lineLength(board, row, col, player, dr, dc) === 5);
const hasOverline = (board: Stone[][], row: number, col: number) => DIRECTIONS.some(([dr, dc]) => lineLength(board, row, col, 1, dr, dc) > 5);

// A four is a set of four stones that can become exact five, not a count of open ends.
function fourGroups(board: Stone[][], row: number, col: number) {
  const groups = new Set<string>();
  for (const [dr, dc] of DIRECTIONS) for (let start = -4; start <= 0; start++) {
    const stones: string[] = []; let empty: [number, number] | null = null; let valid = true;
    for (let i = 0; i < 5; i++) {
      const r = row + (start + i) * dr, c = col + (start + i) * dc;
      if (!isInsideBoard(r, c) || board[r][c] === 2) { valid = false; break; }
      if (board[r][c] === 1) stones.push(`${r},${c}`);
      else if (empty) { valid = false; break; } else empty = [r, c];
    }
    if (!valid || stones.length !== 4 || !empty) continue;
    const [r, c] = empty; board[r][c] = 1;
    if (lineLength(board, row, col, 1, dr, dc) === 5 && !hasOverline(board, r, c)) groups.add(stones.sort().join(';'));
    board[r][c] = 0;
  }
  return groups.size;
}
function threeGroups(board: Stone[][], row: number, col: number): number {
  const groups = new Set<string>();
  for (const [dr, dc] of DIRECTIONS) for (let start = -3; start <= 0; start++) {
    const before = [row + (start - 1) * dr, col + (start - 1) * dc];
    const after = [row + (start + 4) * dr, col + (start + 4) * dc];
    if (!isInsideBoard(before[0], before[1]) || !isInsideBoard(after[0], after[1]) || board[before[0]][before[1]] || board[after[0]][after[1]]) continue;
    const stones: string[] = []; let empty: [number, number] | null = null; let valid = true;
    for (let i = 0; i < 4; i++) {
      const r = row + (start + i) * dr, c = col + (start + i) * dc;
      if (board[r][c] === 2) { valid = false; break; }
      if (board[r][c] === 1) stones.push(`${r},${c}`);
      else if (empty) { valid = false; break; } else empty = [r, c];
    }
    if (!valid || stones.length !== 3 || !empty) continue;
    const [r, c] = empty; board[r][c] = 1;
    // An open three must have a legal continuation. Recursion only adds stones.
    const legal = !forbiddenBlack(board, r, c);
    board[r][c] = 0;
    if (legal) groups.add(stones.sort().join(';'));
  }
  return groups.size;
}
function forbiddenBlack(board: Stone[][], row: number, col: number): string | null {
  if (hasOverline(board, row, col)) return '흑은 6목 이상을 만들 수 없습니다.';
  if (hasFive(board, row, col, 1)) return null;
  if (fourGroups(board, row, col) >= 2) return '금수 위반: 44(이중 사)';
  if (threeGroups(board, row, col) >= 2) return '금수 위반: 33(이중 삼)';
  return null;
}
export function applyMove(state: InternalGameState, row: number, col: number, player: PlayerColor) {
  if (state.status !== 'playing' || !state.blackPlayerId || !state.whitePlayerId) return { ok: false, reason: state.status === 'finished' ? '이미 종료된 게임입니다.' : '상대가 입장할 때까지 기다려 주세요.' };
  if (state.currentTurn !== player) return { ok: false, reason: '차례가 아닙니다.' };
  if (!isInsideBoard(row, col)) return { ok: false, reason: '범위를 벗어난 좌표입니다.' };
  if (state.board[row][col] !== 0) return { ok: false, reason: '이미 돌이 있는 자리입니다.' };
  const board = state.board.map((line) => [...line]); board[row][col] = player;
  const forbidden = player === 1 ? forbiddenBlack(board, row, col) : null;
  if (forbidden) return { ok: false, reason: forbidden };
  const winner = hasFive(board, row, col, player) ? player : undefined;
  return { ok: true, board, winner, draw: !winner && board.every((line) => line.every(Boolean)), nextTurn: (winner ? player : player === 1 ? 2 : 1) as PlayerColor };
}
export const toGameMove = (row: number, col: number, player: PlayerColor, coord: string): GameMove => ({ row, col, player, coord, at: new Date().toISOString() });
