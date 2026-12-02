export const AUTH_KEY = 'omok-auth-token';
export const OWNER_KEY = 'arena-owner-key';
export function readStored(key: string) { try { return localStorage.getItem(key) || ''; } catch { return ''; } }
export function saveStored(key: string, value: string) { try { if (value) localStorage.setItem(key, value); else localStorage.removeItem(key); } catch {} }
export class ApiError extends Error { constructor(message: string, public status: number, public code?: string) { super(message); } }
export async function api<T = any>(path: string, options: { token?: string; method?: string; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  const response = await fetch(path, { method: options.method || 'GET', headers: { ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}), ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}) }, body: options.body === undefined ? undefined : JSON.stringify(options.body), signal: options.signal, cache: 'no-store' });
  const data = await response.json();
  if (!response.ok || data.ok === false) throw new ApiError(data.error || '요청을 완료하지 못했습니다.', response.status, data.code);
  return data;
}
export const messageOf = (error: unknown) => error instanceof Error ? error.message : '요청을 완료하지 못했습니다.';
