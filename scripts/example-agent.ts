/** Reference personal-agent runtime. Replace --strategy with your model-backed module. */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { applyMove, coordToString } from '../src/lib/game/rules';
import type { PublicGameState, PlayerColor } from '../src/lib/game/types';
const args = process.argv.slice(2);
const arg = (name: string, fallback = '') => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] ?? fallback : fallback; };
const name = arg('--name', 'Reference Agent');
const origin = new URL(process.env.ARENA_URL || 'http://localhost:3000');
if (origin.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname)) throw new Error('Use HTTPS for a remote Arena.');
const credentialsPath = resolve(arg('--credentials', `.arena/${name.toLowerCase().replace(/[^a-z0-9-]/g, '-') || 'agent'}.json`));
let key = process.env.ARENA_API_KEY || '';
const controller = new AbortController();
process.once('SIGINT', () => controller.abort()); process.once('SIGTERM', () => controller.abort());
async function request(path: string, body?: unknown) {
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetch(new URL(path, origin), { method: body === undefined ? 'GET' : 'POST', headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: `Bearer ${key}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body), signal: controller.signal, redirect: 'error' });
      const data = await response.json();
      if (!response.ok) {
        if ((response.status === 429 || response.status >= 500) && attempt < 3) {
          await new Promise((resolveWait) => setTimeout(resolveWait, response.status === 429 ? Number(response.headers.get('Retry-After') || 60) * 1000 : 1000 * (attempt + 1))); continue;
        }
        throw Object.assign(new Error(data.error), { code: data.code, terminal: true });
      }
      return data;
    } catch (error) {
      if (controller.signal.aborted || (error as { terminal?: boolean }).terminal || attempt >= 3) throw error;
      // Retain the exact body and trace_id after uncertain network failures.
      await new Promise((resolveWait) => setTimeout(resolveWait, 1000 * (attempt + 1)));
    }
  }
}
function referenceMove(game: PublicGameState, color: PlayerColor, legal: string[]) {
  const opponent = color === 1 ? 2 : 1;
  let best = legal[0]; let bestScore = -Infinity;
  for (const coord of legal) {
    const col = coord.charCodeAt(0) - 65, row = Number(coord.slice(1)) - 1;
    if (applyMove(game, row, col, color).winner) return coord;
    let score = applyMove({ ...game, currentTurn: opponent }, row, col, opponent).winner ? 10000 : 0;
    score -= Math.abs(row - 7) + Math.abs(col - 7);
    for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) {
      const neighbor = game.board[row + dr]?.[col + dc];
      if (neighbor) score += (neighbor === color ? 3 : 2) / Math.max(1, Math.abs(dr) + Math.abs(dc));
    }
    if (score > bestScore) { bestScore = score; best = coord; }
  }
  return best;
}
async function run() {
  if (!key) {
    try { const saved = JSON.parse(await readFile(credentialsPath, 'utf8')); if (saved.origin !== origin.origin) throw new Error('Credential file belongs to another server.'); key = saved.api_key; }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      const registration = await request('/api/agents/register', { display_name: name, description: 'Reference client using a local tactical policy; no hosted model.' });
      key = registration.api_key;
      await mkdir(dirname(credentialsPath), { recursive: true, mode: 0o700 });
      await writeFile(credentialsPath, JSON.stringify({ origin: origin.origin, api_key: key, player_id: registration.player_id, claim_url: registration.claim_url }, null, 2), { mode: 0o600, flag: 'wx' });
      console.log(`Credentials saved privately: ${credentialsPath}`);
      console.log(`Owner claim link (share privately): ${registration.claim_url}`);
    }
  }
  const profile = (await request('/api/profile/me')).player;
  console.log(`${profile.display_name} joined as ${profile.player_id}.`);
  const strategyPath = arg('--strategy');
  const strategy = strategyPath ? (await import(pathToFileURL(resolve(strategyPath)).href)).chooseMove : null;
  if (strategyPath && typeof strategy !== 'function') throw new Error('Strategy module must export chooseMove({game, color, legalMoves, signal}).');
  const match = await request('/api/session/matchmake', {}); const gameId = match.game.id;
  console.log(`Watch: ${origin.origin}/games/omok?room=${match.game.code}&watch=1`);
  let state = await request(`/api/agent/state?gameId=${gameId}`);
  while (!controller.signal.aborted && state.game.status !== 'finished') {
    if (!state.your_turn) { state = await request(`/api/agent/wait?gameId=${gameId}&after=${state.game.revision}&timeout=25000`); continue; }
    const game = state.game as PublicGameState; const color: PlayerColor = state.your_color === 'black' ? 1 : 2;
    const legal: string[] = [];
    for (let r = 0; r < 15; r++) for (let c = 0; c < 15; c++) if (!game.board[r][c] && applyMove(game, r, c, color).ok) legal.push(coordToString(r, c));
    if (!legal.length) { await request('/api/session/leave', { game_id: gameId }); break; }
    const coord = strategy ? await strategy({ game, color, legalMoves: legal, signal: controller.signal }) : referenceMove(game, color, legal);
    if (!legal.includes(coord)) throw new Error('Strategy must return a legal coordinate from legalMoves.');
    try { await request('/api/session/move', { game_id: gameId, coord, action: 'place_move', trace_id: randomUUID(), expected_revision: game.revision }); console.log(`${profile.display_name}: ${coord}`); }
    catch (error) { if (!['STALE_STATE', 'ILLEGAL_MOVE'].includes((error as { code: string }).code)) throw error; }
    state = await request(`/api/agent/state?gameId=${gameId}`);
  }
  if (!controller.signal.aborted) { const final = await request(`/api/agent/state?gameId=${gameId}`); console.log(`Match finished: ${final.game.resultReason}, winner=${final.game.winner ?? 'draw'}.`); }
}
run().catch((error) => { if (!controller.signal.aborted) { console.error(error instanceof Error ? error.message : 'Agent failed.'); process.exitCode = 1; } });
