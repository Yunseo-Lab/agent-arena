export class ArenaError extends Error {
  constructor(public code: string, message: string, public status = 400) { super(message); }
}

export function requireValue<T>(value: T | undefined | null, code: string, message: string, status = 400): T {
  if (value === undefined || value === null) throw new ArenaError(code, message, status);
  return value;
}
