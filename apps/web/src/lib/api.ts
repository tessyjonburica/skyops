/** Base URL of the NestJS API. Set NEXT_PUBLIC_API_URL in .env.local and on Vercel. */
export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';

export async function apiGet<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: { Accept: 'application/json', ...init?.headers },
  });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} for ${path}`);
  return (await res.json()) as T;
}

/**
 * The free API and its database sleep when idle. Call this as soon as a visitor looks likely to
 * need them: `/ready` wakes both.
 */
export function wakeApi() {
  fetch(`${API_URL}/ready`, { cache: 'no-store' }).catch(() => undefined);
}
