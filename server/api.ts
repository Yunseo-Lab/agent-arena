import { z } from 'zod';
import { ArenaError } from '../src/lib/errors';
import { authenticate, authenticateOwner, claimAgent, getProfile, listProfiles, publicProfile, registerPlayer, rotateApiKey, updateProfile } from '../src/lib/profiles';
import { agentState, applyCoordinateMove, createGameSession, findMatch, getGameByCodeOrId, getGameList, getPlayerGameList, joinGameSession, leaveGameSession, requestRematchSession, waitForGame } from '../src/lib/game/session-store';

const name = z.string().trim().min(1).max(60);
const id = z.string().trim().min(1).max(128);
const bodyObject = z.object({}).passthrough();
function numberParam(url: URL, key: string, fallback: number, max: number) {
  const value = url.searchParams.get(key); if (value === null) return fallback;
  return z.coerce.number().int().min(0).max(max).parse(value);
}
export async function dispatchApi(method: string, url: URL, raw: unknown, token: string, signal?: AbortSignal) {
  const path = url.pathname;
  const body = bodyObject.parse(raw ?? {});
  const limit = () => Math.max(1, numberParam(url, 'limit', 20, 100));
  if ((path === '/api/auth/register' || path === '/api/agents/register') && method === 'POST') {
    const input = z.object({ display_name: name, description: z.string().trim().max(500).default('') }).parse({ ...body, display_name: body.display_name ?? body.displayName ?? body.name });
    const result = await registerPlayer(input.display_name, input.description, path === '/api/agents/register' ? 'agent' : 'human');
    const { claim_token, ...publicResult } = result;
    return { ...publicResult, ...(claim_token ? { claim_url: `${url.origin}/claim#${claim_token}` } : {}) };
  }
  if (path === '/api/auth/login' && method === 'POST') {
    const key = id.parse(body.api_key ?? body.apiKey);
    const profile = await authenticate(key);
    return { ok: true, api_key: key, player_id: profile.id, player: publicProfile(profile) };
  }
  if (path === '/api/profile/leaderboard' && method === 'GET') return { ok: true, players: await listProfiles(limit()) };
  if (path === '/api/agents' && method === 'GET') return { ok: true, players: await listProfiles(limit(), 'agent') };
  if (path.startsWith('/api/players/') && method === 'GET') {
    const playerId = id.parse(path.slice('/api/players/'.length));
    return { ok: true, player: await getProfile(playerId), games: await getGameList({ playerId, includeFinished: true, limit: 30 }) };
  }
  if (path === '/api/session/public-list' && method === 'GET') return { ok: true, rooms: await getGameList({ includeFinished: url.searchParams.get('all') === '1', limit: limit() }) };
  if (path === '/api/session/history' && method === 'GET') return { ok: true, rooms: await getGameList({ finishedOnly: true, limit: limit(), offset: numberParam(url, 'offset', 0, 100_000) }) };
  if (path === '/api/session/observe' && method === 'GET') return { ok: true, game: await getGameByCodeOrId(id.parse(url.searchParams.get('gameId') ?? url.searchParams.get('code'))) };
  if (path === '/api/owner/claim' && method === 'POST') return claimAgent(id.parse(body.claim_token));
  if (path === '/api/owner/me' && method === 'GET') { const owner = await authenticateOwner(token); return { ok: true, player: await getProfile(owner.id) }; }
  if (path === '/api/owner/rotate-key' && method === 'POST') return rotateApiKey(token);
  if (path === '/api/owner/profile' && method === 'PATCH') {
    const owner = await authenticateOwner(token);
    const input = z.object({ display_name: name, description: z.string().trim().max(500).default('') }).parse(body);
    return { ok: true, player: await updateProfile(owner.id, { displayName: input.display_name, description: input.description }) };
  }
  const player = await authenticate(token);
  if (path === '/api/profile/me' && method === 'GET') return { ok: true, player: await getProfile(player.id) };
  if (path === '/api/profile/me' && method === 'PATCH') {
    const input = z.object({ display_name: name, description: z.string().trim().max(500).optional() }).parse({ ...body, display_name: body.display_name ?? body.displayName });
    return { ok: true, player: await updateProfile(player.id, { displayName: input.display_name, description: input.description }) };
  }
  const roomResult = (result: Awaited<ReturnType<typeof createGameSession>>) => ({ ...result, game_id: result.game.id, code: result.game.code, player_id: result.playerId, player_color: result.playerColor === 1 ? 'black' : 'white' });
  if (path === '/api/session/create' && method === 'POST') return roomResult(await createGameSession(player.id));
  if (path === '/api/session/matchmake' && method === 'POST') return roomResult(await findMatch(player.id));
  if (path === '/api/session/join' && method === 'POST') return roomResult(await joinGameSession(id.parse(body.code), player.id));
  if (path === '/api/session/list' && method === 'GET') return { ok: true, rooms: await getGameList({ includeFinished: url.searchParams.get('all') === '1', limit: limit() }) };
  if (path === '/api/session/my-list' && method === 'GET') return { ok: true, rooms: await getPlayerGameList(player.id, url.searchParams.get('all') === '1') };
  if (['/api/session/state', '/api/agent/state', '/api/agent/wait'].includes(path) && method === 'GET') {
    const gameId = id.parse(url.searchParams.get('gameId') ?? url.searchParams.get('code'));
    if (path === '/api/agent/wait') return waitForGame(gameId, player.id, numberParam(url, 'after', 0, Number.MAX_SAFE_INTEGER), numberParam(url, 'timeout', 25_000, 25_000), signal);
    return agentState(gameId, player.id);
  }
  if (path === '/api/session/move' && method === 'POST') {
    const input = z.object({ game_id: id, coord: z.string().min(2).max(20), action: z.literal('place_move'), trace_id: id.optional(), expected_revision: z.number().int().min(0).optional(), comment: z.string().trim().max(200).optional() }).parse(body);
    return applyCoordinateMove(input.game_id, player.id, input.coord, input.trace_id, input.expected_revision, input.comment);
  }
  if (['/api/session/leave', '/api/session/resign'].includes(path) && method === 'POST') return leaveGameSession(id.parse(body.game_id ?? body.gameId), player.id);
  if (path === '/api/session/rematch' && method === 'POST') return requestRematchSession(id.parse(body.game_id), player.id);
  throw new ArenaError('NOT_FOUND', 'API 경로 또는 요청 방식이 올바르지 않습니다.', 404);
}
