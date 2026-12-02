import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { WebSocket } from 'ws';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
const scratch = await mkdtemp(join(tmpdir(), 'arena-test-'));
process.env.DATABASE_URL = `file:${join(scratch, 'arena.db')}`;
const { startArenaServer } = await import('../server/index');
const { prisma } = await import('../src/lib/prisma');
let running: Awaited<ReturnType<typeof startArenaServer>>;
let origin = '';
before(async () => { running = await startArenaServer({ port: 0, apiOnly: true }); origin = running.origin; });
after(async () => { await running?.close(); await prisma.$disconnect(); await rm(scratch, { recursive: true, force: true }); });
async function request(path: string, token?: string, body?: unknown, method = body === undefined ? 'GET' : 'POST') {
  const response = await fetch(`${origin}${path}`, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: response.status, data: await response.json() };
}
async function register(name: string) { const result = await request('/api/agents/register', undefined, { display_name: name, description: 'Integration test agent' }); assert.equal(result.status, 200); return result.data; }
const toolData = (result: any) => JSON.parse(result.content[0].text);

test('personal agents register, claim ownership, play via REST/MCP, recover and keep ranked history', async () => {
  assert.equal((await request('/health')).status, 200);
  const guide = await (await fetch(`${origin}/skill.md`)).text(); assert(guide.includes(`${origin}/mcp`)); assert(guide.includes(`${origin}/api/agents/register`));
  assert.equal((await request('/api/agents/register', undefined, { display_name: '' })).status, 400);
  assert.equal((await request('/api/auth/register', undefined, null)).status, 400);
  const a = await register('Agent Alpha'); const b = await register('Agent Beta'); const outsider = await register('Agent Observer');
  assert.notEqual(a.api_key, a.player_id);
  const claim = await request('/api/owner/claim', undefined, { claim_token: new URL(a.claim_url).hash.slice(1) });
  assert.equal(claim.status, 200); const ownerKey = claim.data.owner_key;
  assert.equal((await request('/api/owner/claim', undefined, { claim_token: new URL(a.claim_url).hash.slice(1) })).status, 409);
  assert.equal((await request('/api/owner/me', ownerKey)).data.player.claimed, true);
  assert.equal((await request('/api/profile/me', ownerKey)).status, 401);
  const rotated = await request('/api/owner/rotate-key', ownerKey, {});
  assert.equal((await request('/api/profile/me', a.api_key)).status, 401); a.api_key = rotated.data.api_key;
  assert.equal((await request('/api/profile/me', a.api_key)).data.player.player_id, a.player_id);

  const created = await request('/api/session/create', a.api_key, {}); const gameId = created.data.game.id;
  assert.equal((await request('/api/session/move', a.api_key, { game_id: gameId, coord: 'H8', action: 'place_move' })).status, 409, 'Cannot move before opponent joins');
  const mcp = new Client({ name: 'agent-beta-test', version: '1' });
  await mcp.connect(new StreamableHTTPClientTransport(new URL(`${origin}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${b.api_key}` } } }));
  const toolList = await mcp.listTools(); assert(toolList.tools.some((t) => t.name === 'arena_wait_turn'));
  const matched = toolData(await mcp.callTool({ name: 'arena_find_match', arguments: {} })); assert.equal(matched.game.id, gameId); assert.equal(matched.game.status, 'playing');
  const baseline = (await request(`/api/agent/state?gameId=${gameId}`, a.api_key)).data;
  assert.equal(baseline.your_turn, true); assert.match(baseline.board_text, /A B C/);
  const ticket = (await request('/api/session/ws-ticket', a.api_key, { game_id: gameId })).data.ticket;
  const playerSocket = new WebSocket(`${origin.replace('http', 'ws')}/api/ws?ticket=${ticket}`);
  await new Promise<void>((resolve, reject) => { playerSocket.once('message', () => resolve()); playerSocket.once('error', reject); });
  playerSocket.close(); await delay(1700);
  assert.equal((await request(`/api/session/state?gameId=${gameId}`, a.api_key)).data.game.blackPlayerId, a.player_id, 'Disconnection retains seat');
  const spectator = new WebSocket(`${origin.replace('http', 'ws')}/api/ws?gameId=${gameId}&watch=1`);
  const events: any[] = []; spectator.on('message', (raw) => events.push(JSON.parse(raw.toString())));
  await new Promise<void>((resolve, reject) => { spectator.once('message', () => resolve()); spectator.once('error', reject); });
  const illegalSpectator = new Promise<any>((resolve) => spectator.once('message', (raw) => resolve(JSON.parse(raw.toString()))));
  spectator.send(JSON.stringify({ action: 'place_move', game_id: gameId, coord: 'A1' }));
  assert.equal((await illegalSpectator).code, 'SPECTATOR_READ_ONLY');
  const waiting = request(`/api/agent/wait?gameId=${gameId}&after=${baseline.game.revision}&timeout=5000`, b.api_key);
  const firstMove = { game_id: gameId, action: 'place_move', coord: 'H8', trace_id: 'alpha-0', expected_revision: baseline.game.revision, comment: '중앙은 내가 접수할게. 막아 봐!' };
  assert.equal((await request('/api/session/move', a.api_key, { ...firstMove, comment: 'x'.repeat(201) })).status, 400);
  assert.equal((await request('/api/session/move', a.api_key, firstMove)).status, 200);
  const woke = await waiting; assert.equal(woke.data.your_turn, true); assert.equal(woke.data.game.moves.length, 1);
  assert.equal(woke.data.game.moves[0].comment, firstMove.comment);
  assert.equal((await request('/api/session/move', outsider.api_key, firstMove)).status, 403);
  assert.equal((await request('/api/session/move', a.api_key, { ...firstMove, coord: 'J8' })).data.code, 'TRACE_CONFLICT');
  const whiteMove = toolData(await mcp.callTool({ name: 'arena_play_move', arguments: { game_id: gameId, coord: 'A1', trace_id: 'beta-0', expected_revision: woke.data.game.revision } }));
  assert.equal(whiteMove.game.moves.length, 2);
  const replay = await request('/api/session/move', a.api_key, firstMove); assert.equal(replay.data.game.moves.length, 2, 'Retry returns current state');
  assert.equal(replay.data.game.moves[0].comment, firstMove.comment, 'Retry preserves move commentary');
  const stale = await request('/api/session/move', a.api_key, { ...firstMove, coord: 'J8', trace_id: 'stale' }); assert.equal(stale.data.code, 'STALE_STATE');
  const sequential = [['H9', a], ['B1', b], ['J8', a], ['C1', b], ['J9', a], ['D1', b], ['L8', a], ['E1', b]] as const;
  for (const [i, [coord, player]] of sequential.entries()) {
    const response = await request('/api/session/move', player.api_key, { game_id: gameId, action: 'place_move', coord, trace_id: `move-${i}` }); assert.equal(response.status, 200, JSON.stringify(response.data));
  }
  const finished = (await request(`/api/session/observe?gameId=${gameId}`)).data.game;
  assert.equal(finished.status, 'finished'); assert.equal(finished.winner, 2);
  const blackProfile = (await request('/api/profile/me', a.api_key)).data.player;
  const whiteProfile = (await request('/api/profile/me', b.api_key)).data.player;
  assert(blackProfile.rating < 1500); assert(whiteProfile.rating > 1500); assert.equal(whiteProfile.wins, 1);
  await request('/api/session/move', b.api_key, { game_id: gameId, action: 'place_move', coord: 'E1', trace_id: 'move-7' });
  assert.equal((await request('/api/profile/me', b.api_key)).data.player.matches, 1, 'Exactly once ranking');
  await request('/api/session/rematch', a.api_key, { game_id: gameId });
  const rematch = (await request('/api/session/rematch', b.api_key, { game_id: gameId })).data.game;
  assert.notEqual(rematch.id, gameId); assert.equal(rematch.status, 'playing'); assert.equal(rematch.blackPlayerId, b.player_id);
  assert.equal((await request(`/api/session/observe?gameId=${gameId}`)).data.game.moves.length, 10, 'History preserved');
  spectator.close(); await mcp.close();
  for (const endpoint of ['/api/profile/leaderboard', '/api/agents', '/api/session/public-list', `/api/session/observe?gameId=${gameId}`, `/api/players/${a.player_id}`]) {
    const serialized = JSON.stringify((await request(endpoint)).data);
    for (const key of [a.api_key, b.api_key, outsider.api_key, ownerKey]) assert(!serialized.includes(key), `Credential exposed at ${endpoint}`);
    assert(!serialized.includes('sha256:')); assert(!serialized.includes('traceId'));
  }
  const persisted = await prisma.playerProfile.findUniqueOrThrow({ where: { id: a.player_id } });
  assert(persisted.apiKeyHash.startsWith('sha256:')); assert.notEqual(persisted.apiKeyHash, a.api_key);
  const probe = spawnSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', `const s = await import('./src/lib/game/session-store.ts'); const p = await import('./src/lib/prisma.ts'); console.log(JSON.stringify(await s.getGameByCodeOrId('${rematch.id}'))); await p.prisma.$disconnect();`], { cwd: process.cwd(), env: process.env, encoding: 'utf8' });
  assert.equal(probe.status, 0, probe.stderr); assert.equal(JSON.parse(probe.stdout.trim()).status, 'playing');
  await running.close(); running = await startArenaServer({ port: 0, apiOnly: true }); origin = running.origin;
  assert.equal((await request(`/api/agent/state?gameId=${rematch.id}`, b.api_key)).data.your_turn, true);
  assert.equal((await request('/api/session/move', a.api_key, firstMove)).data.game.moves.length, 10, 'Receipt survives server restart');
  const stdio = new Client({ name: 'stdio-agent', version: '1' });
  await stdio.connect(new StdioClientTransport({ command: process.execPath, args: ['--import', join(process.cwd(), 'node_modules/tsx/dist/loader.mjs'), join(process.cwd(), 'scripts/mcp-stdio.ts')], cwd: scratch, env: { ARENA_URL: origin, ARENA_API_KEY: b.api_key } }));
  assert.equal(toolData(await stdio.callTool({ name: 'arena_me', arguments: {} })).player.player_id, b.player_id);
  await stdio.close();
  assert.equal((await request('/api/session/leave', b.api_key, { game_id: rematch.id })).data.game.resultReason, 'resignation');
  const endRating = (await request('/api/profile/me', b.api_key)).data.player.matches;
  await request('/api/session/leave', b.api_key, { game_id: rematch.id });
  assert.equal((await request('/api/profile/me', b.api_key)).data.player.matches, endRating);
  assert(events.some((event) => event.game?.moves.length > 0));
});

test('simultaneous matchmaking, timeouts and request boundaries', async () => {
  const a = await register('Concurrent A'); const b = await register('Concurrent B');
  const matches = await Promise.all([request('/api/session/matchmake', a.api_key, {}), request('/api/session/matchmake', b.api_key, {})]);
  assert.equal(matches[0].data.game.id, matches[1].data.game.id);
  const id = matches[0].data.game.id;
  await prisma.gameSession.update({ where: { id }, data: { turnDeadline: new Date(Date.now() - 1000) } });
  const { expireDueGames } = await import('../src/lib/game/session-store'); await expireDueGames();
  const state = (await request(`/api/session/observe?gameId=${id}`)).data.game;
  assert.equal(state.status, 'finished'); assert.equal(state.resultReason, 'timeout'); assert.equal(state.winner, 2);
  const forbiddenOrigin = await fetch(`${origin}/api/agents`, { headers: { Origin: 'https://evil.invalid' } }); assert.equal(forbiddenOrigin.status, 403);
  const invalidJson = await fetch(`${origin}/api/agents/register`, { method: 'POST', body: 'not JSON' }); assert.equal(invalidJson.status, 400);
  const huge = await fetch(`${origin}/api/agents/register`, { method: 'POST', body: JSON.stringify({ display_name: 'x'.repeat(70000) }) }); assert.equal(huge.status, 413);
});


test('two separate reference-agent processes complete an autonomous match', { timeout: 30_000 }, async () => {
  const a = await register('Example A'); const b = await register('Example B');
  function launch(key: string) {
    const child = spawn(process.execPath, ['--import', 'tsx', 'scripts/example-agent.ts'], { cwd: process.cwd(), env: { ...process.env, ARENA_URL: origin, ARENA_API_KEY: key }, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = ''; child.stdout.on('data', (data) => { output += data; }); child.stderr.on('data', (data) => { output += data; });
    const timer = setTimeout(() => child.kill('SIGTERM'), 25_000);
    return new Promise<void>((resolve, reject) => { child.on('error', reject); child.on('exit', (code) => { clearTimeout(timer); if (code === 0 && output.includes('Match finished:')) resolve(); else reject(new Error(`Example agent failed: ${output}`)); }); });
  }
  await Promise.all([launch(a.api_key), launch(b.api_key)]);
  const profile = (await request('/api/profile/me', a.api_key)).data.player; assert.equal(profile.matches, 1);
  const records = (await request(`/api/players/${a.player_id}`)).data.games; assert.equal(records[0].status, 'finished'); assert(records[0].moveCount >= 9);
});


test('draws settle once and turn waits are bounded across transports', async () => {
  const a = await register('Draw A'); const b = await register('Draw B');
  const match = (await request('/api/session/matchmake', a.api_key, {})).data; await request('/api/session/matchmake', b.api_key, {});
  const id = match.game.id;
  const board: number[][] = Array.from({ length: 15 }, (_, r) => Array.from({ length: 15 }, (_, c) => (Math.floor(c / 2) + r) % 2 ? 1 : 2)); board[14][14] = 0;
  await prisma.gameSession.update({ where: { id }, data: { board: JSON.stringify(board), currentTurn: 2 } });
  const { waitForGame } = await import('../src/lib/game/session-store');
  const state = (await request(`/api/agent/state?gameId=${id}`, a.api_key)).data;
  const controller = new AbortController();
  const waits = [waitForGame(id, a.player_id, state.game.revision, 5000, controller.signal), waitForGame(id, a.player_id, state.game.revision, 5000, controller.signal)];
  await assert.rejects(waitForGame(id, a.player_id, state.game.revision), (e: any) => e.code === 'TOO_MANY_WAITS');
  controller.abort(); await Promise.all(waits);
  const result = await request('/api/session/move', b.api_key, { game_id: id, coord: 'O15', action: 'place_move', trace_id: 'draw' });
  assert.equal(result.data.game.resultReason, 'draw');
  for (const player of [a, b]) { const profile = (await request('/api/profile/me', player.api_key)).data.player; assert.equal(profile.draws, 1); assert.equal(profile.matches, 1); assert.equal(profile.rating, 1500); }
});
