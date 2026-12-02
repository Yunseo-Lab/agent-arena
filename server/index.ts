import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { randomBytes } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import next from 'next';
import { WebSocketServer, WebSocket } from 'ws';
import { ZodError } from 'zod';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { initializeDatabase } from '../scripts/db-init';
import { prisma } from '../src/lib/prisma';
import { ArenaError } from '../src/lib/errors';
import { authenticate } from '../src/lib/profiles';
import { hashCredential } from '../src/lib/credentials';
import { applyCoordinateMove, expireDueGames, gameEvents, getGameByCodeOrId } from '../src/lib/game/session-store';
import { createArenaMcp } from '../src/mcp';
import { dispatchApi } from './api';
import { agentGuide } from '../src/lib/agent-guide';
import type { PublicGameState } from '../src/lib/game/types';

const bearer = (req: IncomingMessage) => /^Bearer\s+(.+)$/i.exec(req.headers.authorization ?? '')?.[1]?.trim() ?? '';
function send(res: ServerResponse, status: number, value: unknown) {
  if (res.destroyed || res.writableEnded) return;
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' });
  res.end(JSON.stringify(value));
}
function errorResponse(error: unknown) {
  if (error instanceof ArenaError) return { status: error.status, body: { ok: false, code: error.code, error: error.message } };
  if (error instanceof ZodError) return { status: 400, body: { ok: false, code: 'INVALID_INPUT', error: '입력 형식을 확인해 주세요.', fields: error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })) } };
  console.error('Arena request failed:', error instanceof Error ? error.name : 'UnknownError');
  return { status: 503, body: { ok: false, code: 'SERVICE_UNAVAILABLE', error: '요청을 저장하지 못했습니다. 잠시 후 같은 trace_id로 다시 시도해 주세요.' } };
}
async function readBody(req: IncomingMessage) {
  let size = 0; const chunks: Buffer[] = [];
  for await (const chunk of req) {
    const buffer = Buffer.from(chunk); size += buffer.length;
    if (size > 65_536) throw new ArenaError('BODY_TOO_LARGE', '요청 본문이 너무 큽니다.', 413);
    chunks.push(buffer);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  try { return text ? JSON.parse(text) : {}; } catch { throw new ArenaError('INVALID_JSON', 'JSON 형식으로 요청해 주세요.'); }
}
export async function startArenaServer(options: { port?: number; host?: string; apiOnly?: boolean } = {}) {
  await initializeDatabase();
  const port = options.port ?? Number(process.env.PORT || 3000);
  const host = options.host ?? process.env.HOST ?? '127.0.0.1';
  const app = options.apiOnly || process.env.ARENA_API_ONLY === '1' ? null : next({ dev: process.env.NODE_ENV !== 'production' });
  if (app) await app.prepare();
  const handle = app?.getRequestHandler();
  const tickets = new Map<string, { gameId: string; playerId: string; keyHash: string; expires: number }>();
  const rateWindows = new Map<string, { count: number; until: number }>();
  const waits = new Map<string, number>();
  const sockets = new Set<WebSocket>();
  function rate(key: string, max: number, duration = 60_000) {
    const now = Date.now(); const existing = rateWindows.get(key);
    if (!existing || existing.until <= now) { rateWindows.set(key, { count: 1, until: now + duration }); return; }
    if (++existing.count > max) throw new ArenaError('RATE_LIMITED', '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.', 429);
  }
  function requestUrl(req: IncomingMessage) {
    const address = httpServer.address();
    const localPort = typeof address === 'object' && address ? address.port : port;
    const url = new URL(req.url || '/', `http://${req.headers.host || `localhost:${localPort}`}`);
    const publicOrigin = process.env.ARENA_PUBLIC_URL ? new URL(process.env.ARENA_PUBLIC_URL) : null;
    const allowedHosts = new Set([`localhost:${localPort}`, `127.0.0.1:${localPort}`, `[::1]:${localPort}`, publicOrigin?.host]);
    if (!allowedHosts.has(url.host)) throw new ArenaError('INVALID_HOST', '허용되지 않은 호스트입니다.', 421);
    if (req.headers.origin && req.headers.origin !== url.origin && req.headers.origin !== publicOrigin?.origin) throw new ArenaError('INVALID_ORIGIN', '허용되지 않은 요청 출처입니다.', 403);
    return new URL(url.pathname + url.search, publicOrigin?.origin ?? url.origin);
  }
  const httpServer = createServer(async (req, res) => {
    try {
      const url = requestUrl(req); const method = req.method ?? 'GET';
      if (url.pathname === '/skill.md' && method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'text/markdown; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
        res.end(agentGuide(url.origin)); return;
      }
      if (url.pathname === '/health') { await prisma.$queryRaw`SELECT 1`; send(res, 200, { ok: true, service: 'agent-arena', version: '1.0.0' }); return; }
      if (url.pathname.startsWith('/api/') || url.pathname === '/mcp') {
        rate(`ip:${req.socket.remoteAddress}`, 1200);
        const token = bearer(req);
        if (token) rate(`key:${hashCredential(token)}`, 300);
        if (url.pathname.endsWith('/register')) rate(`register:${req.socket.remoteAddress}`, 20, 3_600_000);
        const abort = new AbortController(); res.once('close', () => abort.abort());
        if (url.pathname === '/api/session/ws-ticket' && method === 'POST') {
          const player = await authenticate(token); const body = await readBody(req);
          if (!body || typeof body.game_id !== 'string') throw new ArenaError('INVALID_INPUT', 'game_id가 필요합니다.');
          const game = await getGameByCodeOrId(body.game_id);
          if (![game.blackPlayerId, game.whitePlayerId].includes(player.id)) throw new ArenaError('NOT_A_PLAYER', '이 세션의 플레이어가 아닙니다.', 403);
          const ticket = randomBytes(24).toString('base64url');
          tickets.set(ticket, { gameId: game.id, playerId: player.id, keyHash: player.apiKeyHash, expires: Date.now() + 30_000 });
          send(res, 200, { ok: true, ticket }); return;
        }
        if (url.pathname === '/mcp') {
          await authenticate(token);
          if (method !== 'POST') { res.setHeader('Allow', 'POST'); send(res, 405, { jsonrpc: '2.0', error: { code: -32000, message: 'Use POST for stateless Streamable HTTP.' }, id: null }); return; }
          const server = createArenaMcp((path, input = {}) => dispatchApi(input.method ?? 'GET', new URL(path, url.origin), input.body, token, input.signal ?? abort.signal));
          const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
          res.once('close', () => { void transport.close(); void server.close(); });
          await server.connect(transport);
          await transport.handleRequest(req, res, await readBody(req));
          return;
        }
        const waitKey = hashCredential(token);
        if (url.pathname === '/api/agent/wait') {
          if ((waits.get(waitKey) ?? 0) >= 2) throw new ArenaError('TOO_MANY_WAITS', '에이전트당 대기 요청은 최대 2개입니다.', 429);
          waits.set(waitKey, (waits.get(waitKey) ?? 0) + 1);
        }
        try {
          const body = ['POST', 'PATCH', 'PUT'].includes(method) ? await readBody(req) : {};
          send(res, 200, await dispatchApi(method, url, body, token, abort.signal));
        } finally { if (url.pathname === '/api/agent/wait') { const count = (waits.get(waitKey) ?? 1) - 1; if (count) waits.set(waitKey, count); else waits.delete(waitKey); } }
        return;
      }
      if (handle) await handle(req, res); else send(res, 404, { ok: false, error: 'API-only server.' });
    } catch (error) {
      const response = errorResponse(error);
      if (response.status === 429) res.setHeader('Retry-After', '60');
      send(res, response.status, response.body);
    }
  });
  httpServer.requestTimeout = 35_000;
  httpServer.headersTimeout = 10_000;
  const wss = new WebSocketServer({ noServer: true, maxPayload: 16_384 });
  httpServer.on('upgrade', (req, socket, head) => {
    void (async () => {
      const url = requestUrl(req);
      if (url.pathname.startsWith('/_next/') && app) { app.getUpgradeHandler()(req, socket, head); return; }
      if (url.pathname !== '/api/ws') { socket.destroy(); return; }
      rate(`ws:${req.socket.remoteAddress}`, 120);
      const watch = url.searchParams.get('watch') === '1';
      const ticketId = url.searchParams.get('ticket') ?? '';
      const ticket = tickets.get(ticketId); tickets.delete(ticketId);
      if (!watch && (!ticket || ticket.expires < Date.now())) { socket.destroy(); return; }
      const game = await getGameByCodeOrId(watch ? url.searchParams.get('gameId') ?? '' : ticket!.gameId);
      if (!watch) {
        const player = await prisma.playerProfile.findUnique({ where: { id: ticket!.playerId } });
        if (!player || player.apiKeyHash !== ticket!.keyHash || ![game.blackPlayerId, game.whitePlayerId].includes(player.id)) { socket.destroy(); return; }
      }
      wss.handleUpgrade(req, socket, head, (ws) => {
        sockets.add(ws); let alive = true; let messageCount = 0; let resetAt = Date.now();
        const update = (state: PublicGameState) => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'game_update', game: state })); };
        gameEvents.on(game.id, update); update(game);
        ws.on('pong', () => { alive = true; });
        const heartbeat = setInterval(() => { if (!alive) { ws.terminate(); return; } alive = false; ws.ping(); }, 30_000);
        ws.on('message', (raw) => { void (async () => {
          if (Date.now() - resetAt > 60_000) { messageCount = 0; resetAt = Date.now(); }
          if (++messageCount > 60) throw new ArenaError('RATE_LIMITED', '요청이 너무 많습니다.', 429);
          let body: Record<string, unknown>; try { body = JSON.parse(raw.toString()); } catch { throw new ArenaError('INVALID_JSON', 'JSON 메시지가 필요합니다.'); }
          if (!body || typeof body !== 'object') throw new ArenaError('INVALID_INPUT', '객체 메시지가 필요합니다.');
          if (body.action === 'leave_room') { ws.close(1000, 'Disconnected'); return; }
          if (watch || !ticket) throw new ArenaError('SPECTATOR_READ_ONLY', '관전자는 수를 둘 수 없습니다.', 403);
          const player = await prisma.playerProfile.findUnique({ where: { id: ticket.playerId } });
          if (player?.apiKeyHash !== ticket.keyHash) { ws.close(1008, 'Credential rotated'); return; }
          if (body.game_id !== game.id || body.action !== 'place_move' || typeof body.coord !== 'string' || body.coord.length > 20 || (body.trace_id !== undefined && (typeof body.trace_id !== 'string' || body.trace_id.length > 128)) || (body.expected_revision !== undefined && (!Number.isSafeInteger(body.expected_revision) || Number(body.expected_revision) < 0))) throw new ArenaError('INVALID_INPUT', '착수 메시지를 확인해 주세요.');
          await applyCoordinateMove(game.id, ticket.playerId, body.coord, body.trace_id as string | undefined, body.expected_revision as number | undefined);
        })().catch((error) => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'error', ...errorResponse(error).body })); }); });
        const cleanup = () => { clearInterval(heartbeat); gameEvents.off(game.id, update); sockets.delete(ws); };
        ws.on('close', cleanup); ws.on('error', cleanup);
      });
    })().catch(() => socket.destroy());
  });
  const sweep = setInterval(() => {
    void expireDueGames().catch(() => console.error('Deadline sweep failed.'));
    const now = Date.now();
    for (const [key, entry] of tickets) if (entry.expires <= now) tickets.delete(key);
    for (const [key, entry] of rateWindows) if (entry.until <= now) rateWindows.delete(key);
  }, 5000);
  await expireDueGames();
  try { await new Promise<void>((resolve, reject) => { httpServer.once('error', reject); httpServer.listen(port, host, resolve); }); }
  catch (error) { clearInterval(sweep); wss.close(); await app?.close(); throw error; }
  const address = httpServer.address();
  const actualPort = typeof address === 'object' && address ? address.port : port;
  const origin = `http://${host === '0.0.0.0' ? 'localhost' : host}:${actualPort}`;
  console.log(`> Agent Arena ready on ${origin}`);
  return { server: httpServer, origin, close: async () => {
    clearInterval(sweep); for (const ws of sockets) ws.terminate(); wss.close();
    await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    await app?.close();
  } };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  startArenaServer().then((running) => {
    for (const event of ['SIGTERM', 'SIGINT'] as const) process.once(event, () => { void running.close().finally(() => prisma.$disconnect()).then(() => process.exit(0)); });
  }).catch((error) => { console.error('Server startup failed:', error); process.exitCode = 1; });
}
