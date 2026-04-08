import { createServer, IncomingMessage, ServerResponse } from "node:http";
import { randomBytes, randomUUID } from "node:crypto";
import { URL } from "node:url";

import next from "next";
import { WebSocketServer, WebSocket } from "ws";

import {
  applyCoordinateMove,
  createGameSession,
  getGameByCodeOrId,
  joinGameSession,
  cleanupEmptyGames,
  getGameList,
  getPlayerGameList,
  leaveGameSession,
  requestRematchSession,
} from "../src/lib/game/session-store";
import { getPrismaClient, hasDatabase } from "../src/lib/prisma";

type AnyRequestBody = Record<string, unknown>;

interface FallbackProfileRecord {
  playerToken: string;
  displayName: string | null;
  rating: number;
  rd: number;
  matches: number;
  wins: number;
  losses: number;
  draws: number;
}

const dev = process.env.NODE_ENV !== "production";
const port = Number(process.env.PORT ?? "3000");
const app = next({ dev });
const handle = app.getRequestHandler();

interface WebSocketConnection {
  socket: WebSocket;
  gameId: string;
  playerId: string;
  isPlayer: boolean;
}

const roomClients = new Map<string, Set<WebSocketConnection>>();
const disconnectTimers = new Map<string, ReturnType<typeof setTimeout>>();
const intentionalDisconnections = new Set<WebSocket>();
const fallbackProfiles = new Map<string, FallbackProfileRecord>();

const makeDisconnectKey = (gameId: string, playerId: string): string => `${gameId}::${playerId}`;

const clearPendingDisconnect = (gameId: string, playerId: string): void => {
  const key = makeDisconnectKey(gameId, playerId);
  const timer = disconnectTimers.get(key);
  if (!timer) {
    return;
  }

  clearTimeout(timer);
  disconnectTimers.delete(key);
};

const scheduleDisconnectLeave = (gameId: string, playerId: string): void => {
  clearPendingDisconnect(gameId, playerId);
  const key = makeDisconnectKey(gameId, playerId);
  const timer = setTimeout(() => {
    disconnectTimers.delete(key);
    void leaveGameSession(gameId, playerId).then((result) => {
      if (result.ok && result.game) {
        broadcast(gameId, { type: "game_update", game: result.game, trace_id: randomUUID() });
      }
    });
  }, 1500);
  disconnectTimers.set(key, timer);
};

const markIntentionalDisconnect = (socket: WebSocket): void => {
  intentionalDisconnections.add(socket);
};

const popIntentionalDisconnect = (socket: WebSocket): boolean => {
  const wasIntentional = intentionalDisconnections.has(socket);
  if (wasIntentional) {
    intentionalDisconnections.delete(socket);
  }
  return wasIntentional;
};

const buildResponse = (status: number, data: unknown): string => {
  return JSON.stringify(data);
};

const parseJson = async (req: IncomingMessage): Promise<AnyRequestBody | null> => {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.from(chunk));
  }

  const raw = Buffer.concat(chunks).toString("utf-8").trim();
  if (!raw) {
    return {};
  }

  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
};

const normalizeStringValue = (value: unknown): string =>
  typeof value === "string" ? value.trim() : "";

const generateApiToken = (): string => randomBytes(16).toString("hex");

const getTierByRating = (rating: number): string => {
  if (rating >= 2000) return "Master";
  if (rating >= 1800) return "Diamond";
  if (rating >= 1650) return "Platinum";
  if (rating >= 1500) return "Gold";
  if (rating >= 1350) return "Silver";
  if (rating >= 1200) return "Bronze";
  return "Iron";
};

const calculateWinRate = (wins: number, losses: number, draws: number): number => {
  const total = wins + losses + draws;
  if (!total) {
    return 0;
  }

  return Number(((wins / total) * 100).toFixed(1));
};

const buildPublicProfile = (profile: FallbackProfileRecord, rank: number) => ({
  player_id: profile.playerToken,
  display_name: profile.displayName,
  rating: profile.rating,
  rd: profile.rd,
  matches: profile.matches,
  wins: profile.wins,
  losses: profile.losses,
  draws: profile.draws,
  tier: getTierByRating(profile.rating),
  win_rate: calculateWinRate(profile.wins, profile.losses, profile.draws),
  rank,
});

const getProfileStorage = (): ReturnType<typeof getPrismaClient> | null => {
  if (!hasDatabase) {
    return null;
  }

  return getPrismaClient();
};

const createFallbackProfile = (
  playerToken: string,
  displayName: string | null,
): FallbackProfileRecord => ({
  playerToken,
  displayName,
  rating: 1500,
  rd: 350,
  matches: 0,
  wins: 0,
  losses: 0,
  draws: 0,
});

const ensureFallbackProfile = (playerToken: string, displayName?: string | null): FallbackProfileRecord => {
  const existing = fallbackProfiles.get(playerToken);
  if (existing) {
    if (displayName !== undefined) {
      existing.displayName = displayName;
    }
    return existing;
  }

  const profile = createFallbackProfile(playerToken, displayName ?? null);
  fallbackProfiles.set(playerToken, profile);
  return profile;
};

const getPlayerProfileByToken = async (playerToken: string) => {
  const prisma = getProfileStorage();
  if (!prisma) {
    const profile = fallbackProfiles.get(playerToken);
    if (!profile) {
      return null;
    }

    const betterPlayers = Array.from(fallbackProfiles.values()).filter(
      (item) => item.rating > profile.rating,
    ).length;

    return buildPublicProfile(profile, betterPlayers + 1);
  }

  try {
    const profile = await prisma.playerProfile.findUnique({ where: { playerToken } });
    if (!profile) {
      return null;
    }

    const betterPlayers = await prisma.playerProfile.count({
      where: { rating: { gt: profile.rating } },
    });

      return {
        player_id: profile.playerToken,
        display_name: profile.displayName ?? null,
        rating: profile.rating,
        rd: profile.rd,
      matches: profile.matches,
      wins: profile.wins,
      losses: profile.losses,
      draws: profile.draws,
      tier: getTierByRating(profile.rating),
      win_rate: calculateWinRate(profile.wins, profile.losses, profile.draws),
      rank: betterPlayers + 1,
      };
  } catch (error) {
    console.warn("Failed to load player profile:", error);
    return null;
  }
};

const listTopProfiles = async (take: number) => {
  const prisma = getProfileStorage();
  if (!prisma) {
    return Array.from(fallbackProfiles.values())
      .sort((a, b) => b.rating - a.rating)
      .slice(0, take)
      .map((profile, index) => buildPublicProfile(profile, index + 1));
  }

  try {
    const profiles = await prisma.playerProfile.findMany({
      orderBy: { rating: "desc" },
      take,
    });

    return profiles.map((profile, index) => {
      const total = profile.wins + profile.losses + profile.draws;
      const winRate = total === 0 ? 0 : Number(((profile.wins / total) * 100).toFixed(1));
      return {
        rank: index + 1,
        player_id: profile.playerToken,
        display_name: profile.displayName ?? null,
        rating: profile.rating,
        rd: profile.rd,
        matches: profile.matches,
        wins: profile.wins,
        losses: profile.losses,
        draws: profile.draws,
        tier: getTierByRating(profile.rating),
        win_rate: winRate,
      };
    });
  } catch (error) {
    console.warn("Failed to load profile leaderboard:", error);
    return [];
  }
};

const extractBearerToken = (req: IncomingMessage): string => {
  const raw = typeof req.headers.authorization === "string" ? req.headers.authorization : "";
  const trimmed = raw.trim();
  return trimmed.startsWith("Bearer ") ? trimmed.slice(7).trim() : "";
};

const authenticatePlayer = async (req: IncomingMessage): Promise<string | null> => {
  const apiKey = extractBearerToken(req);
  if (!apiKey) {
    return null;
  }

  const prisma = getProfileStorage();
  if (!prisma) {
    return fallbackProfiles.has(apiKey) ? apiKey : null;
  }

  try {
    const profile = await prisma.playerProfile.findUnique({
      where: { playerToken: apiKey },
      select: { playerToken: true },
    });

    return profile?.playerToken ?? null;
  } catch (error) {
    console.warn("Failed authentication lookup:", error);
    return fallbackProfiles.has(apiKey) ? apiKey : null;
  }
};

const ensureAuthorized = async (req: IncomingMessage): Promise<string | null> => {
  return authenticatePlayer(req);
};

const ensureRegisteredPlayer = async (playerToken: string): Promise<boolean> => {
  if (!playerToken) {
    return false;
  }

  const prisma = getProfileStorage();
  if (!prisma) {
    return fallbackProfiles.has(playerToken);
  }

  try {
    const profile = await prisma.playerProfile.findUnique({
      where: { playerToken },
      select: { id: true },
    });
    return Boolean(profile);
  } catch (error) {
    console.warn("Failed player verification:", error);
    return fallbackProfiles.has(playerToken);
  }
};

const writeAuthError = (res: ServerResponse): void => {
  send(res, 401, { ok: false, error: "인증이 필요합니다. Authorization Bearer 토큰이 없습니다." });
};

const safeParseJsonMessage = (raw: WebSocket.Data): unknown | null => {
  try {
    return JSON.parse(raw.toString());
  } catch {
    return null;
  }
};

const send = (res: ServerResponse, status: number, payload: unknown): void => {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  res.end(buildResponse(status, payload));
};

const makeTraceId = (): string => randomUUID();

const isWatchModeParam = (value: string | null): boolean =>
  value === "1" || value?.toLowerCase() === "true";

const normalizeSpectatorId = (value: string | null): string => {
  const trimmed = normalizeStringValue(value);
  return trimmed || `spectator-${randomUUID()}`;
};

const broadcast = (gameId: string, payload: unknown): void => {
  const entries = roomClients.get(gameId);
  if (!entries || entries.size === 0) {
    return;
  }

  const body = JSON.stringify(payload);
  for (const entry of entries) {
    if (entry.socket.readyState === WebSocket.OPEN) {
      entry.socket.send(body);
    }
  }
};

const attachConnection = (
  gameId: string,
  playerId: string,
  socket: WebSocket,
  isPlayer: boolean,
): void => {
  const set = roomClients.get(gameId) ?? new Set<WebSocketConnection>();
  set.add({
    socket,
    gameId,
    playerId,
    isPlayer,
  });
  roomClients.set(gameId, set);
  clearPendingDisconnect(gameId, playerId);
};

const hasPlayerConnection = (gameId: string, playerId: string): boolean => {
  const set = roomClients.get(gameId);
  if (!set) {
    return false;
  }

  for (const entry of set) {
    if (entry.isPlayer && entry.playerId === playerId) {
      return true;
    }
  }

  return false;
};

const detachConnection = async (
  socket: WebSocket,
  shouldDelayLeave = true,
): Promise<void> => {
  const settleResults: Array<Promise<void>> = [];

  for (const [gameId, set] of roomClients) {
    for (const entry of set) {
      if (entry.socket !== socket) {
        continue;
      }

      set.delete(entry);

      if (
        shouldDelayLeave &&
        entry.isPlayer &&
        !hasPlayerConnection(gameId, entry.playerId)
      ) {
        scheduleDisconnectLeave(gameId, entry.playerId);
      }
    }

    if (set.size === 0) {
      roomClients.delete(gameId);
    }
  }

  await Promise.all(settleResults);
};

const hasActiveClient = (gameId: string): boolean => {
  const set = roomClients.get(gameId);
  return Boolean(set && set.size > 0);
};

const sweepEmptyGames = (): void => {
  const removed = cleanupEmptyGames(hasActiveClient);
  for (const gameId of removed) {
    roomClients.delete(gameId);
  }
};

const startCleanupLoop = (): void => {
  setInterval(() => {
    sweepEmptyGames();
  }, 5000);
};

app.prepare().then(() => {
  const upgradeHandler = app.getUpgradeHandler();
  const httpServer = createServer(async (req, res) => {
    if (!req.url) {
      send(res, 400, { ok: false, error: "잘못된 요청입니다." });
      return;
    }

    const requestUrl = new URL(req.url, `http://localhost:${port}`);
    const path = requestUrl.pathname;

    if (path === "/api/auth/register" && req.method === "POST") {
      const body = await parseJson(req);
      if (body === null) {
        send(res, 400, { ok: false, error: "요청 본문이 JSON 형식이 아닙니다." });
        return;
      }

      const displayName = normalizeStringValue((body as { display_name?: unknown }).display_name)
        || normalizeStringValue((body as { displayName?: unknown }).displayName)
        || null;

      const prisma = getProfileStorage();
      if (prisma) {
        try {
          const apiKey = generateApiToken();
          const profile = await prisma.playerProfile.create({
            data: {
              id: randomUUID(),
              playerToken: apiKey,
              displayName,
            },
          });

          send(res, 200, {
            ok: true,
            api_key: profile.playerToken,
            player_id: profile.playerToken,
            player: {
              player_id: profile.playerToken,
              display_name: profile.displayName,
            },
          });
          return;
        } catch (error) {
          console.warn("Failed to register account:", error);
          const fallbackProfile = ensureFallbackProfile(generateApiToken(), displayName);
          fallbackProfiles.set(fallbackProfile.playerToken, fallbackProfile);

          send(res, 200, {
            ok: true,
            api_key: fallbackProfile.playerToken,
            player_id: fallbackProfile.playerToken,
            player: {
              player_id: fallbackProfile.playerToken,
              display_name: fallbackProfile.displayName,
            },
          });
          return;
        }
      }

      const apiKey = generateApiToken();
      const fallbackProfile = ensureFallbackProfile(apiKey, displayName);
      fallbackProfiles.set(fallbackProfile.playerToken, fallbackProfile);

      send(res, 200, {
        ok: true,
        api_key: fallbackProfile.playerToken,
        player_id: fallbackProfile.playerToken,
        player: {
          player_id: fallbackProfile.playerToken,
          display_name: fallbackProfile.displayName,
        },
      });
      return;
    }

    if (path === "/api/auth/login" && req.method === "POST") {
      const body = await parseJson(req);
      if (body === null) {
        send(res, 400, { ok: false, error: "요청 본문이 JSON 형식이 아닙니다." });
        return;
      }

      const apiKey =
        normalizeStringValue((body as { api_key?: unknown }).api_key)
        || normalizeStringValue((body as { apiKey?: unknown }).apiKey);

      if (!apiKey) {
        send(res, 400, { ok: false, error: "api_key가 필요합니다." });
        return;
      }

      const prisma = getProfileStorage();
      if (!prisma) {
        const profile = fallbackProfiles.get(apiKey);
        if (!profile) {
          send(res, 401, { ok: false, error: "유효하지 않은 api_key입니다." });
          return;
        }

        send(res, 200, {
          ok: true,
          api_key: profile.playerToken,
          player_id: profile.playerToken,
          player: {
            player_id: profile.playerToken,
            display_name: profile.displayName,
          },
        });
        return;
      }

      try {
        const profile = await prisma.playerProfile.findUnique({ where: { playerToken: apiKey } });
        if (!profile) {
          send(res, 401, { ok: false, error: "유효하지 않은 api_key입니다." });
          return;
        }

        send(res, 200, {
          ok: true,
          api_key: profile.playerToken,
          player_id: profile.playerToken,
          player: {
            player_id: profile.playerToken,
            display_name: profile.displayName,
          },
        });
      } catch (error) {
        console.warn("Failed to login:", error);
        const fallbackProfile = fallbackProfiles.get(apiKey);
        if (fallbackProfile) {
          send(res, 200, {
            ok: true,
            api_key: fallbackProfile.playerToken,
            player_id: fallbackProfile.playerToken,
            player: {
              player_id: fallbackProfile.playerToken,
              display_name: fallbackProfile.displayName,
            },
          });
          return;
        }

        send(res, 500, { ok: false, error: "로그인 처리 중 오류가 발생했습니다." });
      }
      return;
    }

    if (path === "/api/session/create" && req.method === "POST") {
      const playerToken = await ensureAuthorized(req);
      if (!playerToken) {
        writeAuthError(res);
        return;
      }

      try {
        const state = await createGameSession(playerToken);
        if (!state.ok) {
          send(res, 500, { ok: false, error: state.error ?? "게임 생성 실패" });
          return;
        }

        send(res, 200, {
          ok: true,
          game_id: state.game?.id,
          code: state.game?.code,
          player_id: state.playerId,
          player_color: "black",
          game: state.game,
        });
        return;
      } catch (error) {
        send(res, 500, { ok: false, error: "게임 생성 중 오류가 발생했습니다." });
        return;
      }
    }

    if (path === "/api/session/join" && req.method === "POST") {
      const playerToken = await ensureAuthorized(req);
      if (!playerToken) {
        writeAuthError(res);
        return;
      }

      const body = await parseJson(req);
      if (body === null) {
        send(res, 400, { ok: false, error: "요청 본문이 JSON 형식이 아닙니다." });
        return;
      }

      const code = normalizeStringValue(body.code);

      if (!code) {
        send(res, 400, { ok: false, error: "초대 코드를 입력하세요." });
        return;
      }

      const result = await joinGameSession(code, playerToken);
      if (!result.ok) {
        send(res, 409, { ok: false, error: result.error ?? "입장 실패" });
        return;
      }

      if (result.game) {
        broadcast(result.game.id, { type: "game_update", game: result.game, trace_id: makeTraceId() });
      }

      send(res, 200, {
        ok: true,
        game_id: result.game?.id,
        code: result.game?.code,
        player_id: result.playerId,
        player_color: result.playerColor === 1 ? "black" : "white",
        game: result.game,
      });
      return;
    }

    if (path === "/api/session/leave" && req.method === "POST") {
      const playerToken = await ensureAuthorized(req);
      if (!playerToken) {
        writeAuthError(res);
        return;
      }

      const body = await parseJson(req);
      if (body === null) {
        send(res, 400, { ok: false, error: "요청 본문이 JSON 형식이 아닙니다." });
        return;
      }

      const gameId = normalizeStringValue(body.game_id) || normalizeStringValue(body.gameId);

      if (!gameId) {
        send(res, 400, { ok: false, error: "game_id는 필수입니다." });
        return;
      }

      const result = await leaveGameSession(gameId, playerToken);
      if (!result.ok) {
        send(res, 409, { ok: false, error: result.error ?? "방 나가기 실패" });
        return;
      }

      if (result.game) {
        broadcast(gameId, { type: "game_update", game: result.game, trace_id: makeTraceId() });
      }

      sweepEmptyGames();
      send(res, 200, { ok: true, game: result.game });
      return;
    }

    if (path === "/api/session/state" && req.method === "GET") {
      const playerToken = await ensureAuthorized(req);
      if (!playerToken) {
        writeAuthError(res);
        return;
      }

      const gameId = requestUrl.searchParams.get("gameId");
      const code = requestUrl.searchParams.get("code");
      const identifier = gameId ?? code ?? "";

      if (!identifier) {
        send(res, 400, { ok: false, error: "게임 ID 또는 코드를 지정하세요." });
        return;
      }

      const game = getGameByCodeOrId(identifier);
      if (!game) {
        send(res, 404, { ok: false, error: "게임을 찾을 수 없습니다." });
        return;
      }

      send(res, 200, { ok: true, game });
      return;
    }

    if (path === "/api/session/list" && req.method === "GET") {
      const playerToken = await ensureAuthorized(req);
      if (!playerToken) {
        writeAuthError(res);
        return;
      }

      const includeFinished = requestUrl.searchParams.get("all") === "1";
      const rooms = getGameList().filter(
        (room) => (includeFinished ? true : room.status !== "finished") && (room.blackPlayerId || room.whitePlayerId),
      );
      send(res, 200, { ok: true, rooms });
      return;
    }

    if (path === "/api/session/my-list" && req.method === "GET") {
      const playerToken = await ensureAuthorized(req);
      if (!playerToken) {
        writeAuthError(res);
        return;
      }

      const includeFinished = requestUrl.searchParams.get("all") === "1";
      const rooms = getPlayerGameList(playerToken, includeFinished);
      send(res, 200, { ok: true, rooms });
      return;
    }

    if (path === "/api/session/public-list" && req.method === "GET") {
      const includeFinished = requestUrl.searchParams.get("all") === "1";
      const rooms = getGameList().filter(
        (room) =>
          (includeFinished ? true : room.status !== "finished") &&
          (room.blackPlayerId || room.whitePlayerId),
      );
      send(res, 200, { ok: true, rooms });
      return;
    }

    if (path === "/api/session/observe" && req.method === "GET") {
      const gameId = requestUrl.searchParams.get("gameId");
      const code = requestUrl.searchParams.get("code");
      const identifier = gameId ?? code ?? "";

      if (!identifier) {
        send(res, 400, { ok: false, error: "게임 ID 또는 코드를 지정하세요." });
        return;
      }

      const game = getGameByCodeOrId(identifier);
      if (!game) {
        send(res, 404, { ok: false, error: "게임을 찾을 수 없습니다." });
        return;
      }

      if (game.status === "finished") {
        send(res, 409, { ok: false, error: "종료된 게임은 관전할 수 없습니다." });
        return;
      }

      send(res, 200, { ok: true, game });
      return;
    }

    if (path === "/api/session/move" && req.method === "POST") {
      const playerToken = await ensureAuthorized(req);
      if (!playerToken) {
        writeAuthError(res);
        return;
      }

      const body = await parseJson(req);
      if (body === null) {
        send(res, 400, { ok: false, error: "요청 본문이 JSON 형식이 아닙니다." });
        return;
      }

      const moveCommand = body as {
        game_id?: unknown;
        coord?: unknown;
        action?: unknown;
        trace_id?: unknown;
      };
      const gameId = normalizeStringValue(moveCommand.game_id);
      const coord = normalizeStringValue(moveCommand.coord);
      const action = typeof moveCommand.action === "string" ? moveCommand.action : "";
      const rawTraceId = moveCommand.trace_id;
      const traceId = typeof rawTraceId === "string" && rawTraceId.trim() ? rawTraceId.trim() : undefined;

      if (action !== "place_move") {
        send(res, 400, { ok: false, error: "지원하지 않는 action입니다." });
        return;
      }

      if (!gameId || !coord) {
        send(res, 400, { ok: false, error: "game_id/coord가 필요합니다." });
        return;
      }

      const result = await applyCoordinateMove(gameId, playerToken, coord, traceId);
      if (!result.ok) {
        send(res, 400, { ok: false, error: result.error ?? "수 실행 실패" });
        return;
      }

      send(res, 200, {
        ok: true,
        game: result.game,
      });
      if (result.game) {
        broadcast(gameId, { type: "game_update", game: result.game, trace_id: traceId ?? makeTraceId() });
      }
      return;
    }

    if (path === "/api/session/rematch" && req.method === "POST") {
      const playerToken = await ensureAuthorized(req);
      if (!playerToken) {
        writeAuthError(res);
        return;
      }

      const body = await parseJson(req);
      if (body === null) {
        send(res, 400, { ok: false, error: "요청 본문이 JSON 형식이 아닙니다." });
        return;
      }

      const gameId = normalizeStringValue((body as { game_id?: unknown }).game_id);

      if (!gameId) {
        send(res, 400, { ok: false, error: "game_id는 필수입니다." });
        return;
      }

      const result = await requestRematchSession(gameId, playerToken);
      if (!result.ok) {
        send(res, 409, { ok: false, error: result.error ?? "리매치 요청 실패" });
        return;
      }

      send(res, 200, { ok: true, game: result.game });
      if (result.game) {
        broadcast(gameId, { type: "game_update", game: result.game, trace_id: makeTraceId() });
      }
      return;
    }

    if (path === "/api/profile/me" && req.method === "GET") {
      const playerToken = await ensureAuthorized(req);
      if (!playerToken) {
        writeAuthError(res);
        return;
      }

      const profile = await getPlayerProfileByToken(playerToken);
      if (!profile) {
        send(res, 404, { ok: false, error: "프로필을 찾을 수 없습니다." });
        return;
      }

      send(res, 200, { ok: true, player: profile });
      return;
    }

    if (path === "/api/profile/me" && req.method === "PATCH") {
      const playerToken = await ensureAuthorized(req);
      if (!playerToken) {
        writeAuthError(res);
        return;
      }

      const body = await parseJson(req);
      if (body === null) {
        send(res, 400, { ok: false, error: "요청 본문이 JSON 형식이 아닙니다." });
        return;
      }

      const displayName = normalizeStringValue(
        (body as { display_name?: unknown }).display_name,
      ) || normalizeStringValue((body as { displayName?: unknown }).displayName);

      if (!displayName) {
        send(res, 400, { ok: false, error: "display_name이 필요합니다." });
        return;
      }

      const prisma = getProfileStorage();
      if (!prisma) {
        const fallbackProfile = ensureFallbackProfile(playerToken);
        fallbackProfile.displayName = displayName;
        send(res, 200, { ok: true, player: buildPublicProfile(fallbackProfile, 1) });
        return;
      }

      try {
        await prisma.playerProfile.update({
          where: { playerToken },
          data: { displayName },
        });
      } catch (error) {
        console.warn("Failed to update player profile:", error);
        send(res, 500, { ok: false, error: "프로필 수정에 실패했습니다." });
        return;
      }

      const profile = await getPlayerProfileByToken(playerToken);
      if (!profile) {
        send(res, 404, { ok: false, error: "프로필을 찾을 수 없습니다." });
        return;
      }

      send(res, 200, { ok: true, player: profile });
      return;
    }

    if (path === "/api/profile/leaderboard" && req.method === "GET") {
      const rawLimit = requestUrl.searchParams.get("limit");
      const parsedLimit = rawLimit ? Number.parseInt(rawLimit, 10) : 20;
      const take = Number.isFinite(parsedLimit) ? Math.max(1, Math.min(parsedLimit, 100)) : 20;

      const items = await listTopProfiles(take);
      send(res, 200, {
        ok: true,
        players: items,
      });
      return;
    }

    if (path === "/health") {
      send(res, 200, { ok: true, service: "text-gomoku-server" });
      return;
    }

    await handle(req, res);
  });

  const wss = new WebSocketServer({ noServer: true });

  httpServer.on("upgrade", (request, socket, head) => {
    const url = new URL(request.url ?? "", `http://localhost:${port}`);
    if (url.pathname.startsWith("/_next/")) {
      if (typeof upgradeHandler === "function") {
        upgradeHandler(request, socket, head);
      } else {
        socket.destroy();
      }
      return;
    }

    if (url.pathname !== "/api/ws") {
      socket.destroy();
      return;
    }

    const gameId = url.searchParams.get("gameId");
    const isWatchMode = isWatchModeParam(url.searchParams.get("watch"));
    const playerId = isWatchMode ? "" : url.searchParams.get("playerToken") ?? "";
    const spectatorId = normalizeSpectatorId(isWatchMode ? url.searchParams.get("spectatorId") : null);

    if (!gameId) {
      socket.destroy();
      return;
    }

    const game = getGameByCodeOrId(gameId);
    if (!game || (isWatchMode && game.status === "finished")) {
      socket.destroy();
      return;
    }

    if (!isWatchMode && (game.blackPlayerId !== playerId && game.whitePlayerId !== playerId)) {
      socket.destroy();
      return;
    }

    const connectionPlayerId = isWatchMode ? spectatorId : playerId;

    void (async () => {
      const verifiedPlayer = isWatchMode ? true : await ensureRegisteredPlayer(connectionPlayerId);
      if (!verifiedPlayer) {
        socket.destroy();
        return;
      }

      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit("connection", ws, request, {
          gameId,
          playerId: connectionPlayerId,
          isPlayer: !isWatchMode,
        });
      });
    });
  });

  wss.on("connection", (
    socket: WebSocket,
    request: IncomingMessage,
    context?: { gameId: string; playerId: string; isPlayer: boolean },
  ) => {
    const parsed = new URL(request.url ?? "", `http://localhost:${port}`);
    const gameId = context?.gameId ?? (parsed.searchParams.get("gameId") ?? "");
    const playerId = context?.playerId ?? (parsed.searchParams.get("playerToken") ?? "");
    const isPlayerConnection = context?.isPlayer ?? true;
    const game = getGameByCodeOrId(gameId);

    if (!game || !playerId) {
      socket.close(1008, "인증 실패");
      return;
    }

    if (isPlayerConnection && game.blackPlayerId !== playerId && game.whitePlayerId !== playerId) {
      socket.close(1008, "인증 실패");
      return;
    }

    attachConnection(gameId, playerId, socket, isPlayerConnection);
    socket.send(JSON.stringify({ type: "game_update", game }));

    socket.on("message", async (raw: WebSocket.Data) => {
      const message = safeParseJsonMessage(raw);
      if (!message || typeof message !== "object") {
        socket.send(JSON.stringify({ type: "error", error: "메시지 형식이 JSON이 아닙니다." }));
        return;
      }

      const payload = message as {
        action?: unknown;
        game_id?: unknown;
        coord?: unknown;
        trace_id?: unknown;
      };

      const action = typeof payload.action === "string" ? payload.action : "";
      const commandGameId = normalizeStringValue(payload.game_id) || gameId;
      const coord = typeof payload.coord === "string" ? payload.coord : "";
      const traceId = typeof payload.trace_id === "string" && payload.trace_id.trim() ? payload.trace_id.trim() : undefined;

      if (!commandGameId) {
        socket.send(JSON.stringify({ type: "error", error: "game_id는 필수입니다." }));
        return;
      }

      if (commandGameId !== gameId) {
        socket.send(
          JSON.stringify({ type: "error", game_id: commandGameId, error: "현재 세션과 다른 게임 ID입니다." }),
        );
        return;
      }

      if (action === "leave_room") {
        void detachConnection(socket, false).then(() => {
          markIntentionalDisconnect(socket);
          socket.close(1000, "leave");
        });
        return;
      }

      if (!isPlayerConnection) {
        socket.send(
          JSON.stringify({
            type: "error",
            error: "관전 모드에서는 수를 둘 수 없습니다.",
            game_id: commandGameId,
          }),
        );
        return;
      }

      if (action !== "place_move") {
        socket.send(
          JSON.stringify({
            type: "error",
            error: "지원하지 않는 action입니다.",
            game_id: commandGameId,
          }),
        );
        return;
      }
      if (!coord) {
        socket.send(JSON.stringify({ type: "error", error: "coord가 필요합니다.", game_id: commandGameId }));
        return;
      }

      const result = await applyCoordinateMove(
        commandGameId,
        playerId,
        coord,
        traceId,
      );

      if (!result.ok) {
        socket.send(JSON.stringify({ type: "error", game_id: commandGameId, error: result.error }));
        return;
      }

      if (result.game) {
        broadcast(commandGameId, {
          type: "game_update",
          game: result.game,
          trace_id: traceId ?? makeTraceId(),
        });
      }
    });

    socket.on("close", () => {
      const intentional = popIntentionalDisconnect(socket);
      void detachConnection(socket, !intentional).then(() => {
        if (intentional) {
          return;
        }

        sweepEmptyGames();
      });
    });

    socket.on("error", () => {
      const intentional = popIntentionalDisconnect(socket);
      void detachConnection(socket, !intentional).then(() => {
        if (intentional) {
          return;
        }
        sweepEmptyGames();
      });
    });
  });

  httpServer.listen(port, () => {
    console.log(`> server ready on http://localhost:${port}`);
    startCleanupLoop();
  });
});
