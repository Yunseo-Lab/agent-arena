import { randomUUID } from "node:crypto";

import { InternalGameState, PlayerColor, PublicGameState } from "./types";
import {
  applyMove,
  buildPublicState,
  createGameState,
  createEmptyBoard,
  parseCoordinate,
  toGameMove,
} from "./rules";
import { getPrismaClient, hasDatabase } from "../prisma";
import { calculateGlickoMatchUpdate, DEFAULT_RATING, DEFAULT_RD } from "./ranking";

interface GameApplyResponse {
  ok: boolean;
  game?: PublicGameState;
  error?: string;
}

interface GameJoinResponse {
  ok: boolean;
  game?: PublicGameState;
  playerColor?: PlayerColor;
  playerId?: string;
  error?: string;
}

interface CreateGameResponse {
  ok: boolean;
  game?: PublicGameState;
  playerColor?: PlayerColor;
  playerId?: string;
  error?: string;
}

interface GameLeaveResponse {
  ok: boolean;
  game?: PublicGameState;
  playerColor?: PlayerColor;
  error?: string;
}

interface GameRematchResponse {
  ok: boolean;
  game?: PublicGameState;
  error?: string;
}

interface PlayerProfileRecord {
  playerToken: string;
  rating: number;
  rd: number;
  matches: number;
  wins: number;
  losses: number;
  draws: number;
}

export interface GameListItem {
  id: string;
  code: string;
  status: InternalGameState["status"];
  blackPlayerId: string;
  whitePlayerId: string | null;
  moveCount: number;
  createdAt: string;
  updatedAt: string;
}

const inMemoryGames = new Map<string, InternalGameState>();
const codeLookup = new Map<string, string>();

const ensureUniqueCode = (): string => {
  let code = "";

  do {
    const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
    code = Array.from({ length: 6 }, () =>
      alphabet[Math.floor(Math.random() * alphabet.length)],
    ).join("");
  } while (codeLookup.has(code));

  return code;
};

const TRACE_CACHE_TTL_MS = 5 * 60 * 1000;
const TRACE_CACHE_LIMIT_PER_GAME = 64;

interface TraceReplayEntry {
  game: PublicGameState;
  createdAt: number;
}

const moveTraceCache = new Map<string, Map<string, TraceReplayEntry>>();

const getTraceReplay = (gameId: string, traceId: string): PublicGameState | null => {
  const cache = moveTraceCache.get(gameId);
  if (!cache) {
    return null;
  }

  const entry = cache.get(traceId);
  if (!entry) {
    return null;
  }

  if (Date.now() - entry.createdAt > TRACE_CACHE_TTL_MS) {
    cache.delete(traceId);
    if (cache.size === 0) {
      moveTraceCache.delete(gameId);
    }
    return null;
  }

  return entry.game;
};

const setTraceReplay = (gameId: string, traceId: string, game: PublicGameState): void => {
  const cache = moveTraceCache.get(gameId) ?? new Map<string, TraceReplayEntry>();
  const now = Date.now();

  cache.set(traceId, { game, createdAt: now });

  const expiryThreshold = now - TRACE_CACHE_TTL_MS;
  for (const [cachedTraceId, value] of cache) {
    if (value.createdAt < expiryThreshold) {
      cache.delete(cachedTraceId);
    }
  }

  if (cache.size > TRACE_CACHE_LIMIT_PER_GAME) {
    const sorted = Array.from(cache.entries()).sort(
      ([, a], [, b]) => a.createdAt - b.createdAt,
    );
    for (let i = 0; i < cache.size - TRACE_CACHE_LIMIT_PER_GAME; i += 1) {
      cache.delete(sorted[i][0]);
    }
  }

  moveTraceCache.set(gameId, cache);
};

const clearTraceReplay = (gameId: string): void => {
  moveTraceCache.delete(gameId);
};

const getPlayerProfile = async (
  playerToken: string,
): Promise<PlayerProfileRecord | null> => {
  if (!hasDatabase) {
    return null;
  }

  const prisma = getPrismaClient();
  if (!prisma) {
    return null;
  }

  try {
    const profile = await prisma.playerProfile.findUnique({ where: { playerToken } });
    if (!profile) {
      return null;
    }

    return {
      playerToken: profile.playerToken,
      rating: profile.rating,
      rd: profile.rd,
      matches: profile.matches,
      wins: profile.wins,
      losses: profile.losses,
      draws: profile.draws,
    };
  } catch (error) {
    console.warn("Failed to read player profile:", error);
    return null;
  }
};

const ensurePlayerProfile = async (playerToken: string): Promise<void> => {
  if (!hasDatabase) {
    return;
  }

  const prisma = getPrismaClient();
  if (!prisma) {
    return;
  }

  try {
    await prisma.playerProfile.upsert({
      where: { playerToken },
      create: {
        playerToken,
        rating: DEFAULT_RATING,
        rd: DEFAULT_RD,
      },
      update: {},
    });
  } catch (error) {
    console.warn("Failed to ensure player profile:", error);
  }
};

const ensurePlayersProfile = async (playerTokens: Array<string | null>): Promise<void> => {
  const uniqueTokens = [...new Set(playerTokens.filter(Boolean) as string[])];
  for (const token of uniqueTokens) {
    await ensurePlayerProfile(token);
  }
};

const applyRankingAfterGame = async (state: InternalGameState): Promise<void> => {
  if (!state.winner || !state.blackPlayerId || !state.whitePlayerId) {
    return;
  }

  const prisma = getPrismaClient();
  if (!hasDatabase || !prisma) {
    return;
  }

  try {
    await ensurePlayersProfile([state.blackPlayerId, state.whitePlayerId]);

    const blackProfile = await getPlayerProfile(state.blackPlayerId);
    const whiteProfile = await getPlayerProfile(state.whitePlayerId);
    if (!blackProfile || !whiteProfile) {
      return;
    }

    const updates = calculateGlickoMatchUpdate(
      {
        playerId: blackProfile.playerToken,
        rating: blackProfile.rating,
        rd: blackProfile.rd,
        matches: blackProfile.matches,
      },
      {
        playerId: whiteProfile.playerToken,
        rating: whiteProfile.rating,
        rd: whiteProfile.rd,
        matches: whiteProfile.matches,
      },
    );

    const winner = state.winner === 1 ? updates.winner : updates.loser;
    const loser = state.winner === 1 ? updates.loser : updates.winner;

    await prisma.$transaction([
      prisma.playerProfile.update({
        where: { playerToken: winner.playerId },
        data: {
          rating: winner.rating,
          rd: winner.rd,
          matches: winner.matches,
          wins: { increment: 1 },
          lastPlayedAt: new Date(),
        },
      }),
      prisma.playerProfile.update({
        where: { playerToken: loser.playerId },
        data: {
          rating: loser.rating,
          rd: loser.rd,
          matches: loser.matches,
          losses: { increment: 1 },
          lastPlayedAt: new Date(),
        },
      }),
    ]);
  } catch (error) {
    console.warn("Failed to apply ranking update:", error);
  }
};

const persistToDatabase = async (state: InternalGameState): Promise<void> => {
  if (!hasDatabase) {
    return;
  }

  const prisma = getPrismaClient();
  if (!prisma) {
    return;
  }

  await prisma.gameSession.upsert({
    where: { id: state.id },
    create: {
      id: state.id,
      code: state.code,
      board: JSON.stringify(state.board),
      status: state.status,
      boardSize: 15,
      currentTurn: state.currentTurn,
      winner: state.winner,
      blackPlayer: state.blackPlayerId,
      whitePlayer: state.whitePlayerId,
      moves: JSON.stringify(state.moves),
    },
    update: {
      board: JSON.stringify(state.board),
      status: state.status,
      currentTurn: state.currentTurn,
      winner: state.winner,
      blackPlayer: state.blackPlayerId,
      whitePlayer: state.whitePlayerId,
      moves: JSON.stringify(state.moves),
    },
  });
};

const resolveGame = (identifier: string): InternalGameState | null => {
  if (inMemoryGames.has(identifier)) {
    return inMemoryGames.get(identifier) ?? null;
  }

  const gameId = codeLookup.get(identifier.toUpperCase());
  if (!gameId) {
    return null;
  }

  return inMemoryGames.get(gameId) ?? null;
};

const mapPlayerToColor = (
  state: InternalGameState,
  playerId: string,
): PlayerColor | null => {
  if (state.blackPlayerId === playerId) {
    return 1;
  }

  if (state.whitePlayerId === playerId) {
    return 2;
  }

  return null;
};

const normalizeRematchRequests = (state: InternalGameState): void => {
  state.rematchRequests = Array.from(new Set(state.rematchRequests ?? []))
    .filter(Boolean)
    .map((requesterId) => String(requesterId).trim())
    .filter(Boolean);
};

const isPlayerInGame = (state: InternalGameState, playerId: string): boolean =>
  state.blackPlayerId === playerId || state.whitePlayerId === playerId;

export const getGameState = (identifier: string): InternalGameState | null => resolveGame(identifier);

export const getGameByCodeOrId = (identifier: string): PublicGameState | null => {
  const state = resolveGame(identifier);
  return state ? buildPublicState(state) : null;
};

export const getGameList = (): GameListItem[] => {
  return Array.from(inMemoryGames.values())
    .map((state) => ({
      id: state.id,
      code: state.code,
      status: state.status,
      blackPlayerId: state.blackPlayerId,
      whitePlayerId: state.whitePlayerId,
      moveCount: state.moves.length,
      createdAt: state.createdAt,
      updatedAt: state.updatedAt,
    }))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
};

export const getPlayerGameList = (playerToken: string, includeFinished = false): GameListItem[] => {
  const normalized = playerToken.trim();
  if (!normalized) {
    return [];
  }

  return Array.from(inMemoryGames.values())
    .filter((state) =>
      state.blackPlayerId === normalized || state.whitePlayerId === normalized,
    )
    .filter((state) => (includeFinished ? true : state.status !== "finished"))
    .map((state) => ({
      id: state.id,
      code: state.code,
      status: state.status,
      blackPlayerId: state.blackPlayerId,
      whitePlayerId: state.whitePlayerId,
      moveCount: state.moves.length,
      createdAt: state.createdAt,
      updatedAt: state.updatedAt,
    }))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
};

export const createGameSession = async (playerId: string): Promise<CreateGameResponse> => {
  const id = randomUUID();
  const code = ensureUniqueCode();

  const state = createGameState(id, code, playerId);
  inMemoryGames.set(id, state);
  codeLookup.set(code, id);
  await ensurePlayerProfile(playerId);

  try {
    await persistToDatabase(state);
  } catch (error) {
    console.warn("Database persist failed on create:", error);
  }

  return {
    ok: true,
    game: buildPublicState(state),
    playerColor: 1,
    playerId,
  };
};

export const joinGameSession = async (
  code: string,
  preferredPlayerId: string,
): Promise<GameJoinResponse> => {
  const resolvedCode = code.toUpperCase().trim();
  const gameId = codeLookup.get(resolvedCode);
  if (!gameId) {
    return { ok: false, error: "유효하지 않은 초대 코드입니다." };
  }

  const state = inMemoryGames.get(gameId);
  if (!state) {
    return { ok: false, error: "게임을 찾을 수 없습니다." };
  }

  if (state.status === "finished") {
    if (preferredPlayerId && isPlayerInGame(state, preferredPlayerId)) {
      void ensurePlayerProfile(preferredPlayerId);
      return {
        ok: true,
        game: buildPublicState(state),
        playerColor:
          state.blackPlayerId === preferredPlayerId ? 1 : 2,
        playerId: preferredPlayerId,
      };
    }

    return { ok: false, error: "이미 종료된 게임입니다." };
  }

  if (preferredPlayerId) {
    if (state.blackPlayerId === preferredPlayerId) {
      await ensurePlayerProfile(preferredPlayerId);
      return {
        ok: true,
        game: buildPublicState(state),
        playerColor: 1,
        playerId: preferredPlayerId,
      };
    }

    if (state.whitePlayerId === preferredPlayerId) {
      await ensurePlayerProfile(preferredPlayerId);
      return {
        ok: true,
        game: buildPublicState(state),
        playerColor: 2,
        playerId: preferredPlayerId,
      };
    }
  }

  if (!state.blackPlayerId) {
    state.blackPlayerId = preferredPlayerId;
    state.status = "waiting";
    state.updatedAt = new Date().toISOString();
    state.rematchRequests = [];
    await ensurePlayerProfile(preferredPlayerId);

    try {
      await persistToDatabase(state);
    } catch (error) {
      console.warn("Database persist failed on join:", error);
    }

    return {
      ok: true,
      game: buildPublicState(state),
      playerColor: 1,
      playerId: preferredPlayerId,
    };
  }

  if (!state.whitePlayerId) {
    state.whitePlayerId = preferredPlayerId;
    state.status = "playing";
    state.updatedAt = new Date().toISOString();
    state.rematchRequests = [];
    await ensurePlayerProfile(preferredPlayerId);

    try {
      await persistToDatabase(state);
    } catch (error) {
      console.warn("Database persist failed on join:", error);
    }

    return {
      ok: true,
      game: buildPublicState(state),
      playerColor: 2,
      playerId: preferredPlayerId,
    };
  }

  return { ok: false, error: "이미 두 명의 플레이어가 배정되었습니다." };
};

export const leaveGameSession = async (
  gameId: string,
  playerId: string,
): Promise<GameLeaveResponse> => {
  const state = resolveGame(gameId);
  if (!state) {
    return { ok: false, error: "게임을 찾을 수 없습니다." };
  }

  if (!playerId) {
    return { ok: false, error: "player_id가 필요합니다." };
  }

  let playerColor: PlayerColor | null = null;

  if (state.blackPlayerId === playerId) {
    state.blackPlayerId = "";
    playerColor = 1;
  } else if (state.whitePlayerId === playerId) {
    state.whitePlayerId = null;
    playerColor = 2;
  } else {
    return { ok: false, error: "이 세션의 플레이어가 아닙니다." };
  }

  state.rematchRequests = (state.rematchRequests ?? []).filter((requesterId) => requesterId !== playerId);

  const hasAnyPlayer = Boolean(state.blackPlayerId) || Boolean(state.whitePlayerId);
  if (state.status !== "finished" && hasAnyPlayer) {
    state.status = "waiting";
    state.currentTurn = 1;
  } else if (!hasAnyPlayer) {
    state.status = "waiting";
    state.currentTurn = 1;
  }

  if (state.status !== "finished") {
    state.winner = null;
  }
  state.updatedAt = new Date().toISOString();

  try {
    await persistToDatabase(state);
  } catch (error) {
    console.warn("Database persist failed on leave:", error);
  }

  return {
    ok: true,
    game: buildPublicState(state),
    playerColor: playerColor ?? undefined,
  };
};

export const isGameEmpty = (state: InternalGameState): boolean => !state.blackPlayerId && !state.whitePlayerId;

export const requestRematchSession = async (
  gameId: string,
  playerId: string,
): Promise<GameRematchResponse> => {
  const state = resolveGame(gameId);
  if (!state) {
    return { ok: false, error: "게임을 찾을 수 없습니다." };
  }

  if (!playerId) {
    return { ok: false, error: "player_id가 필요합니다." };
  }

  if (!isPlayerInGame(state, playerId)) {
    return { ok: false, error: "이 세션의 플레이어가 아닙니다." };
  }

  if (state.status !== "finished") {
    return { ok: false, error: "게임이 진행 중이어서 리매치할 수 없습니다." };
  }

  normalizeRematchRequests(state);
  if (!state.rematchRequests.includes(playerId)) {
    state.rematchRequests.push(playerId);
  }

  const bothPlayersPresent = Boolean(state.blackPlayerId) && Boolean(state.whitePlayerId);
  if (bothPlayersPresent && state.rematchRequests.length >= 2) {
    state.rematchRequests = [];
    state.board = createEmptyBoard();
    state.moves = [];
    state.winner = null;
    state.currentTurn = 1;
    state.status = "waiting";
    state.updatedAt = new Date().toISOString();
    clearTraceReplay(state.id);
    try {
      await persistToDatabase(state);
    } catch (error) {
      console.warn("Database persist failed on rematch:", error);
    }
    return { ok: true, game: buildPublicState(state) };
  }

  state.updatedAt = new Date().toISOString();
  try {
    await persistToDatabase(state);
  } catch (error) {
    console.warn("Database persist failed on rematch request:", error);
  }

  return { ok: true, game: buildPublicState(state) };
};

export const cleanupEmptyGames = (hasActiveClient: (gameId: string) => boolean): string[] => {
  const removed: string[] = [];

  for (const [gameId, state] of inMemoryGames) {
    if (!isGameEmpty(state) || hasActiveClient(gameId)) {
      continue;
    }

    const roomCode = state.code;
    inMemoryGames.delete(gameId);
    codeLookup.delete(roomCode);
    clearTraceReplay(gameId);
    removed.push(gameId);
  }

  return removed;
};

export const applyCoordinateMove = async (
  gameId: string,
  playerId: string,
  coord: string,
  traceId?: string,
): Promise<GameApplyResponse> => {
  const state = resolveGame(gameId);
  if (!state) {
    return { ok: false, error: "게임을 찾을 수 없습니다." };
  }

  const normalizedTraceId = traceId?.trim();
  if (normalizedTraceId) {
    const replay = getTraceReplay(state.id, normalizedTraceId);
    if (replay) {
      return { ok: true, game: replay };
    }
  }

  const playerColor = mapPlayerToColor(state, playerId);
  if (!playerColor) {
    return { ok: false, error: "이 세션의 플레이어가 아닙니다." };
  }

  const parsed = parseCoordinate(coord);
  if (!parsed) {
    return { ok: false, error: "입력이 잘못되었습니다. 예: H8" };
  }

  const result = applyMove(state, parsed.row, parsed.col, playerColor, traceId);
  if (!result.ok) {
    return { ok: false, error: result.reason ?? "잘못된 수입니다." };
  }

  state.board = result.board ?? state.board;
  state.currentTurn = result.nextTurn ?? state.currentTurn;
  state.updatedAt = new Date().toISOString();

  state.moves.push(toGameMove(parsed.row, parsed.col, playerColor, parsed.coord, traceId));

  if (result.winner) {
    state.winner = result.winner;
    state.status = "finished";
    state.rematchRequests = [];
    await applyRankingAfterGame(state);
  } else if (state.status === "waiting") {
    state.status = "playing";
  }

  try {
    await persistToDatabase(state);
  } catch (error) {
    console.warn("Database persist failed on move:", error);
  }

  const nextGame = buildPublicState(state);
  if (normalizedTraceId) {
    setTraceReplay(state.id, normalizedTraceId, nextGame);
  }

  return {
    ok: true,
    game: nextGame,
  };
};
