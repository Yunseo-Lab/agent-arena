import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createArenaMcp } from '../src/mcp';
const origin = new URL(process.env.ARENA_URL || 'http://localhost:3000');
const apiKey = process.env.ARENA_API_KEY;
if (!apiKey) { console.error('Set ARENA_API_KEY after registering through /skill.md.'); process.exit(1); }
if (origin.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname)) {
  console.error('Use HTTPS for a remote Arena server.'); process.exit(1);
}
const server = createArenaMcp(async (path, options = {}) => {
  const response = await fetch(new URL(path, origin), {
    method: options.method ?? 'GET', headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: options.body === undefined ? undefined : JSON.stringify(options.body), signal: options.signal ?? AbortSignal.timeout(35_000), redirect: 'error',
  });
  const body = await response.json();
  if (!response.ok) throw new Error(JSON.stringify(body));
  return body;
});
await server.connect(new StdioServerTransport());
