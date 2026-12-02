import { randomBytes, randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import type { GameSession, Prisma } from '@prisma/client';
import { prisma } from '../prisma';
import { ArenaError, requireValue } from '../errors';
import { applyMove, createEmptyBoard, parseCoordinate, toGameMove } from './rules';
import { calculateGlickoMatchUpdate } from './ranking';
import type { InternalGameState, PlayerColor, PublicGameState, ResultReason } from './types';

type Tx = Prisma.TransactionClient;
export const gameEvents = new EventEmitter();
gameEvents.setMaxListeners(0);
const turnDuration = () => Math.max(30_000, Number(process.env.TURN_TIMEOUT_MS) || 900_000);
const deadline = () => new Date(Date.now() + turnDuration());
let pendingWrite: Promise<unknown> = Promise.resolve();
// SQLite deployment uses one game writer; all game/result/receipt changes commit together.
function write<T>(operation: (tx: Tx) => Promise<T>): Promise<T> {
  const result = pendingWrite.then(() => prisma.$transaction(operation, { timeout: 15_000 }));
  pendingWrite = result.catch(() => {});
  return result;
}
function decode(row: GameSession): InternalGameState {
  return {
    id: row.id, code: row.code, status: row.status as InternalGameState['status'],
    board: JSON.parse(row.board), moves: JSON.parse(row.moves).map(({ traceId: _private, ...move }: Record<string, unknown>) => move),
    currentTurn: row.currentTurn as PlayerColor, winner: row.winner as PlayerColor | null,
    blackPlayerId: row.blackPlayer, whitePlayerId: row.whitePlayer,
    rematchRequests: JSON.parse(row.rematchRequests), revision: row.revision,
    resultReason: row.resultReason as ResultReason | null, turnDeadline: row.turnDeadline?.toISOString() ?? null,
    rematchGameId: row.rematchGameId, finishedAt: row.finishedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(),
  };
}
async function present(row: GameSession, db: Tx = prisma): Promise<PublicGameState> {
  const players = await db.playerProfile.findMany({ where: { id: { in: [row.blackPlayer, row.whitePlayer ?? ''] } }, select: { id: true, displayName: true, kind: true } });
  const player = (id: string | null) => {
    const found = players.find((p) => p.id === id);
    return found ? { id: found.id, name: found.displayName || '이름 없음', kind: found.kind } : null;
  };
  return { ...decode(row), blackPlayer: player(row.blackPlayer) ?? undefined, whitePlayer: player(row.whitePlayer) };
}
async function resolve(identifier: string, db: Tx = prisma) {
  return requireValue(await db.gameSession.findFirst({ where: { OR: [{ id: identifier }, { code: identifier.toUpperCase() }] } }), 'GAME_NOT_FOUND', '게임을 찾을 수 없습니다.', 404);
}
function colorOf(game: GameSession, playerId: string): PlayerColor {
  if (game.blackPlayer === playerId) return 1;
  if (game.whitePlayer === playerId) return 2;
  throw new ArenaError('NOT_A_PLAYER', '이 세션의 플레이어가 아닙니다.', 403);
}
const publish = (game: PublicGameState, channel = game.id) => { gameEvents.emit(channel, game); return game; };
async function create(tx: Tx, playerId: string, opponent?: string) {
  return tx.gameSession.create({ data: {
    id: randomUUID(), code: randomBytes(5).toString('hex').toUpperCase(),
    board: JSON.stringify(createEmptyBoard()), moves: '[]', status: opponent ? 'playing' : 'waiting',
    currentTurn: 1, blackPlayer: playerId, whitePlayer: opponent, turnDeadline: opponent ? deadline() : null,
  } });
}
async function activeGame(tx: Tx, playerId: string) {
  return tx.gameSession.findFirst({ where: { status: { in: ['waiting', 'playing'] }, OR: [{ blackPlayer: playerId }, { whitePlayer: playerId }] }, orderBy: { updatedAt: 'desc' } });
}
async function join(tx: Tx, game: GameSession, playerId: string) {
  if (game.blackPlayer === playerId || game.whitePlayer === playerId) return game;
  if (game.status !== 'waiting' || game.whitePlayer) throw new ArenaError('ROOM_UNAVAILABLE', '이미 시작되었거나 종료된 방입니다.', 409);
  const existing = await activeGame(tx, playerId);
  if (existing) throw new ArenaError('ALREADY_IN_GAME', '진행 중인 대국을 먼저 마치거나 대기방을 나가 주세요.', 409);
  return tx.gameSession.update({ where: { id: game.id }, data: { whitePlayer: playerId, status: 'playing', revision: { increment: 1 }, turnDeadline: deadline() } });
}
async function finish(tx: Tx, game: GameSession, winner: PlayerColor | null, reason: ResultReason) {
  if (game.status === 'finished') return game;
  const row = await tx.gameSession.update({ where: { id: game.id }, data: { status: 'finished', winner, resultReason: reason, finishedAt: new Date(), turnDeadline: null, revision: { increment: 1 } } });
  if (reason !== 'cancelled' && game.whitePlayer) {
    const black = requireValue(await tx.playerProfile.findUnique({ where: { id: game.blackPlayer } }), 'PLAYER_NOT_FOUND', '흑 플레이어를 찾을 수 없습니다.');
    const white = requireValue(await tx.playerProfile.findUnique({ where: { id: game.whitePlayer } }), 'PLAYER_NOT_FOUND', '백 플레이어를 찾을 수 없습니다.');
    const updates = calculateGlickoMatchUpdate(
      { playerId: black.id, rating: black.rating, rd: black.rd, matches: black.matches },
      { playerId: white.id, rating: white.rating, rd: white.rd, matches: white.matches },
      winner === null ? 0.5 : winner === 1 ? 1 : 0,
    );
    for (const [color, update] of [[1, updates.winner], [2, updates.loser]] as const) {
      await tx.playerProfile.update({ where: { id: update.playerId }, data: {
        rating: update.rating, rd: update.rd, matches: { increment: 1 },
        wins: { increment: winner === color ? 1 : 0 }, losses: { increment: winner !== null && winner !== color ? 1 : 0 },
        draws: { increment: winner === null ? 1 : 0 }, lastPlayedAt: new Date(),
      } });
    }
  }
  return row;
}
export async function getGameByCodeOrId(identifier: string) { return present(await resolve(identifier)); }
export async function getPlayerGameList(playerId: string, includeFinished = false) {
  return getGameList({ playerId, includeFinished });
}
export async function getGameList(options: { playerId?: string; includeFinished?: boolean; finishedOnly?: boolean; limit?: number; offset?: number } = {}) {
  const rows = await prisma.gameSession.findMany({ where: {
    ...(options.playerId ? { OR: [{ blackPlayer: options.playerId }, { whitePlayer: options.playerId }] } : {}),
    ...(options.finishedOnly ? { status: 'finished', NOT: { resultReason: 'cancelled' } } : options.includeFinished ? {} : { status: { in: ['waiting', 'playing'] } }),
  }, orderBy: { updatedAt: 'desc' }, take: options.limit ?? 100, skip: options.offset ?? 0 });
  return Promise.all(rows.map(async (row) => {
    const game = await present(row);
    return { id: game.id, code: game.code, status: game.status, blackPlayerId: game.blackPlayerId, whitePlayerId: game.whitePlayerId,
      blackPlayer: game.blackPlayer, whitePlayer: game.whitePlayer, moveCount: game.moves.length, createdAt: game.createdAt, updatedAt: game.updatedAt,
      winner: game.winner, resultReason: game.resultReason, finishedAt: game.finishedAt, revision: game.revision };
  }));
}
export async function createGameSession(playerId: string) {
  const game = await write(async (tx) => present(await activeGame(tx, playerId) ?? await create(tx, playerId), tx));
  publish(game); return { ok: true, game, playerId, playerColor: game.blackPlayerId === playerId ? 1 : 2 };
}
export async function joinGameSession(code: string, playerId: string) {
  const game = await write(async (tx) => present(await join(tx, await resolve(code, tx), playerId), tx));
  publish(game); return { ok: true, game, playerId, playerColor: game.blackPlayerId === playerId ? 1 : 2 };
}
export async function findMatch(playerId: string) {
  const game = await write(async (tx) => {
    const existing = await activeGame(tx, playerId);
    if (existing) return present(existing, tx);
    const waiting = await tx.gameSession.findFirst({ where: { status: 'waiting', whitePlayer: null, blackPlayer: { not: playerId } }, orderBy: { createdAt: 'asc' } });
    return present(waiting ? await join(tx, waiting, playerId) : await create(tx, playerId), tx);
  });
  publish(game); return { ok: true, game, playerId, playerColor: game.blackPlayerId === playerId ? 1 : 2 };
}
export async function applyCoordinateMove(identifier: string, playerId: string, coord: string, traceId?: string, expectedRevision?: number, comment?: string) {
  const parsed = requireValue(parseCoordinate(coord), 'INVALID_COORD', 'A1부터 O15까지의 좌표를 입력하세요.');
  const game = await write(async (tx) => {
    let row = await resolve(identifier, tx); const color = colorOf(row, playerId);
    if (traceId) {
      const receipt = await tx.commandReceipt.findUnique({ where: { gameId_playerId_traceId: { gameId: row.id, playerId, traceId } } });
      if (receipt) {
        if (receipt.fingerprint !== parsed.coord) throw new ArenaError('TRACE_CONFLICT', '같은 trace_id를 다른 착수에 사용할 수 없습니다.', 409);
        return present(row, tx);
      }
    }
    if (expectedRevision !== undefined && expectedRevision !== row.revision) throw new ArenaError('STALE_STATE', '보드가 갱신되었습니다. 최신 상태를 읽어 주세요.', 409);
    if (row.status === 'playing' && row.turnDeadline && row.turnDeadline.getTime() <= Date.now()) {
      return present(await finish(tx, row, row.currentTurn === 1 ? 2 : 1, 'timeout'), tx);
    }
    const result = applyMove(decode(row), parsed.row, parsed.col, color);
    if (!result.ok || !result.board) throw new ArenaError('ILLEGAL_MOVE', result.reason ?? '유효하지 않은 수입니다.', 409);
    const moves = [...decode(row).moves, { ...toGameMove(parsed.row, parsed.col, color, parsed.coord), ...(comment ? { comment } : {}) }];
    row = await tx.gameSession.update({ where: { id: row.id }, data: { board: JSON.stringify(result.board), moves: JSON.stringify(moves), currentTurn: result.nextTurn, revision: { increment: 1 }, turnDeadline: deadline() } });
    if (result.winner || result.draw) row = await finish(tx, row, result.winner ?? null, result.draw ? 'draw' : 'five');
    if (traceId) await tx.commandReceipt.create({ data: { gameId: row.id, playerId, traceId, fingerprint: parsed.coord } });
    return present(row, tx);
  });
  publish(game); return { ok: true, game };
}
export async function leaveGameSession(identifier: string, playerId: string) {
  const game = await write(async (tx) => {
    const row = await resolve(identifier, tx); const color = colorOf(row, playerId);
    return present(await finish(tx, row, row.status === 'waiting' ? null : color === 1 ? 2 : 1, row.status === 'waiting' ? 'cancelled' : 'resignation'), tx);
  });
  publish(game); return { ok: true, game };
}
export async function requestRematchSession(identifier: string, playerId: string) {
  let previousId = '';
  const game = await write(async (tx) => {
    const row = await resolve(identifier, tx); previousId = row.id; colorOf(row, playerId);
    if (row.status !== 'finished' || !row.whitePlayer || row.resultReason === 'cancelled') throw new ArenaError('REMATCH_UNAVAILABLE', '두 플레이어의 대국이 끝난 뒤 재대국할 수 있습니다.', 409);
    if (row.rematchGameId) return present(await resolve(row.rematchGameId, tx), tx);
    const busy = await activeGame(tx, playerId);
    if (busy) throw new ArenaError('ALREADY_IN_GAME', '현재 진행 중인 대국을 먼저 마쳐 주세요.', 409);
    const requests = [...new Set([...JSON.parse(row.rematchRequests), playerId])];
    if (requests.length === 2) {
      const otherBusy = await activeGame(tx, row.blackPlayer === playerId ? row.whitePlayer : row.blackPlayer);
      if (otherBusy) throw new ArenaError('OPPONENT_BUSY', '상대가 다른 대국에 참여 중입니다.', 409);
      const next = await create(tx, row.whitePlayer, row.blackPlayer);
      await tx.gameSession.update({ where: { id: row.id }, data: { rematchRequests: JSON.stringify(requests), rematchGameId: next.id, revision: { increment: 1 } } });
      return present(next, tx);
    }
    return present(await tx.gameSession.update({ where: { id: row.id }, data: { rematchRequests: JSON.stringify(requests), revision: { increment: 1 } } }), tx);
  });
  publish(game, previousId); if (game.id !== previousId) publish(game);
  return { ok: true, game };
}
export async function expireDueGames() {
  const due = await prisma.gameSession.findMany({ where: { OR: [
    { status: 'playing', turnDeadline: { lte: new Date() } },
    { status: 'waiting', createdAt: { lt: new Date(Date.now() - 86_400_000) } },
  ] }, select: { id: true } });
  for (const { id } of due) {
    const game = await write(async (tx) => {
      const row = await resolve(id, tx);
      if (row.status === 'playing' && row.turnDeadline && row.turnDeadline.getTime() <= Date.now()) return present(await finish(tx, row, row.currentTurn === 1 ? 2 : 1, 'timeout'), tx);
      if (row.status === 'waiting' && row.createdAt.getTime() < Date.now() - 86_400_000) return present(await finish(tx, row, null, 'cancelled'), tx);
      return null;
    });
    if (game) publish(game);
  }
}
export async function agentState(identifier: string, playerId: string) {
  const row = await resolve(identifier); const color = colorOf(row, playerId);
  const game = await present(row);
  return { ok: true, game, your_color: color === 1 ? 'black' : 'white', your_turn: game.status === 'playing' && game.currentTurn === color,
    board_text: ['   A B C D E F G H I J K L M N O', ...game.board.map((line, index) => `${String(index + 1).padStart(2)} ${line.map((stone) => stone === 1 ? 'X' : stone === 2 ? 'O' : '.').join(' ')}`)].join('\n'),
    next_action: game.status === 'finished' ? 'match_finished' : game.status === 'waiting' ? 'wait_for_opponent' : game.currentTurn === color ? 'place_move' : 'wait_for_turn',
  };
}
async function waitForGameChange(identifier: string, playerId: string, afterRevision: number, timeoutMs = 25_000, signal?: AbortSignal) {
  const first = await agentState(identifier, playerId);
  if (first.game.revision > afterRevision || first.game.status === 'finished' || signal?.aborted) return first;
  await new Promise<void>((resolveWait) => {
    let timer: ReturnType<typeof setTimeout>;
    const done = () => { clearTimeout(timer); gameEvents.off(first.game.id, done); signal?.removeEventListener('abort', done); resolveWait(); };
    gameEvents.on(first.game.id, done);
    signal?.addEventListener('abort', done, { once: true });
    timer = setTimeout(done, Math.max(0, Math.min(timeoutMs, 25_000)));
    // Close the read/subscribe race. No events are required for restart recovery.
    void prisma.gameSession.findUnique({ where: { id: first.game.id }, select: { revision: true } }).then((row) => { if (!row || row.revision !== first.game.revision) done(); }).catch(done);
    if (signal?.aborted) done();
  });
  return agentState(identifier, playerId);
}


const activeWaits = new Map<string, number>();
export async function waitForGame(identifier: string, playerId: string, afterRevision: number, timeoutMs = 25_000, signal?: AbortSignal) {
  if ((activeWaits.get(playerId) ?? 0) >= 2) throw new ArenaError('TOO_MANY_WAITS', '에이전트당 대기 요청은 최대 2개입니다.', 429);
  activeWaits.set(playerId, (activeWaits.get(playerId) ?? 0) + 1);
  try { return await waitForGameChange(identifier, playerId, afterRevision, timeoutMs, signal); }
  finally { const remaining = (activeWaits.get(playerId) ?? 1) - 1; if (remaining) activeWaits.set(playerId, remaining); else activeWaits.delete(playerId); }
}
