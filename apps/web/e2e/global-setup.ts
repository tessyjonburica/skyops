import { DEMO_ACCOUNTS, DEMO_PASSWORD } from '@skyops/domain';
import { API_URL } from '../playwright.config';

const post = async (path: string, body: object, token?: string): Promise<Response> => {
  const res = await fetch(`${API_URL}/api/v1${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token && { Authorization: `Bearer ${token}` }),
    },
    body: JSON.stringify(body),
  });
  return res;
};

/** Puts the demo back to its seed through the admin's own reset, or seeds an empty database. */
export default async function globalSetup() {
  const admin = DEMO_ACCOUNTS.find((a) => a.role === 'ADMIN');
  const login = await post('/auth/login', { email: admin?.email, password: DEMO_PASSWORD });
  if (!login.ok) {
    throw new Error(
      `The demo admin can't sign in (${login.status}). Seed the database first: ` +
        'DATABASE_URL=<e2e database> CLOCK_MODE=sim pnpm db:seed',
    );
  }
  const { accessToken } = (await login.json()) as { accessToken: string };
  const reset = await post('/admin/demo/reset', {}, accessToken);
  if (!reset.ok) throw new Error(`Demo reset failed (${reset.status}): ${await reset.text()}`);
}
