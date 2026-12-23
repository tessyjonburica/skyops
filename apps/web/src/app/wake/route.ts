import { connection } from 'next/server';
import { API_URL } from '@/lib/api';

/**
 * Wakes the API. Vercel calls this each morning (`crons` in vercel.json), and again after lunch in
 * case the API went to sleep; from there the API keeps itself awake until night.
 */
export async function GET() {
  await connection();
  const awake = await fetch(`${API_URL}/health`, {
    cache: 'no-store',
    signal: AbortSignal.timeout(100_000),
  })
    .then((res) => res.ok)
    .catch(() => false);
  return Response.json({ awake }, { status: awake ? 200 : 502 });
}
