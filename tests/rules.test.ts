import test from 'node:test';
import assert from 'node:assert/strict';
import { applyMove, createEmptyBoard, parseCoordinate } from '../src/lib/game/rules';
import type { InternalGameState } from '../src/lib/game/types';
const game = (): InternalGameState => ({ id: 'g', code: 'C', status: 'playing', board: createEmptyBoard(), currentTurn: 1, winner: null, blackPlayerId: 'a', whitePlayerId: 'b', moves: [], rematchRequests: [], revision: 0, resultReason: null, turnDeadline: null, finishedAt: null, rematchGameId: null, createdAt: '', updatedAt: '' });
test('coordinate, bounds, turn and occupancy validation', () => {
  assert.deepEqual(parseCoordinate(' h 8 '), { row: 7, col: 7, coord: 'H8' });
  for (const coord of ['A0', 'A16', 'P1', '11', 'A01']) assert.equal(parseCoordinate(coord), null);
  const state = game(); assert.equal(applyMove(state, 0, 0, 2).ok, false); assert.equal(applyMove(state, -1, 0, 1).ok, false);
  assert.equal(applyMove(state, 0.5, 0, 1).ok, false); state.board[0][0] = 1; assert.equal(applyMove(state, 0, 0, 1).ok, false);
  state.status = 'waiting'; assert.equal(applyMove(state, 0, 1, 1).ok, false);
});
test('five in all four directions, no mutation, black overline rejected, white overline not a win', () => {
  for (const [dr, dc] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
    const state = game(); for (let i = 0; i < 4; i++) state.board[5 + i * dr][5 + i * dc] = 1;
    assert.equal(applyMove(state, 5 + 4 * dr, 5 + 4 * dc, 1).winner, 1); assert.equal(state.board[5 + 4 * dr][5 + 4 * dc], 0);
  }
  const state = game(); for (const c of [0, 1, 2, 4, 5]) state.board[7][c] = 1;
  assert.equal(applyMove(state, 7, 3, 1).ok, false);
  state.currentTurn = 2; state.board[7] = state.board[7].map((v) => v === 1 ? 2 : 0);
  assert.equal(applyMove(state, 7, 3, 2).winner, undefined); assert.equal(applyMove(state, 7, 3, 2).ok, true);
});
test('double three, broken three and closed/broken double fours', () => {
  const three = game(); for (const [r, c] of [[7, 6], [7, 8], [6, 7], [8, 7]]) three.board[r][c] = 1;
  assert.match(applyMove(three, 7, 7, 1).reason!, /33/);
  const broken = game(); for (const [r, c] of [[7, 5], [7, 8], [5, 7], [8, 7]]) broken.board[r][c] = 1;
  assert.match(applyMove(broken, 7, 7, 1).reason!, /33/);
  const four = game(); for (const [r, c] of [[7, 4], [7, 5], [7, 6], [4, 7], [5, 7], [6, 7]]) four.board[r][c] = 1;
  four.board[7][3] = 2; four.board[3][7] = 2;
  assert.match(applyMove(four, 7, 7, 1).reason!, /44/);
  const singleFour = game(); for (const c of [5, 6, 8]) singleFour.board[7][c] = 1;
  assert.equal(applyMove(singleFour, 7, 7, 1).ok, true, 'Two ends of the same four count once');
});
test('a filled board without exact five is a draw', () => {
  const state = game(); state.currentTurn = 2;
  state.board = state.board.map((line, r) => line.map((_, c) => ((Math.floor(c / 2) + r) % 2 ? 1 : 2)));
  state.board[14][14] = 0;
  const result = applyMove(state, 14, 14, 2); assert.equal(result.ok, true); assert.equal(result.draw, true);
});
