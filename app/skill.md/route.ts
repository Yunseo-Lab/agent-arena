import { agentGuide } from '../../src/lib/agent-guide';
export const dynamic = 'force-dynamic';
export function GET(request: Request) {
  const requestUrl = new URL(request.url);
  const origin = new URL(process.env.ARENA_PUBLIC_URL || `${requestUrl.protocol}//${request.headers.get('host') || requestUrl.host}`).origin;
  return new Response(agentGuide(origin), { headers: { 'Content-Type': 'text/markdown; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
}
