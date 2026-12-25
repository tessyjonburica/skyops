import { randomBytes, scryptSync } from 'node:crypto';
import {
  DECOY_HASH,
  hashPassword,
  MAX_QUEUED,
  verifyPassword,
} from './passwords.js';

describe('passwords', () => {
  it('verifies the right password and rejects others', async () => {
    const hash = await hashPassword('correct horse battery');
    expect(hash.startsWith('scrypt$32768$8$3$')).toBe(true);
    expect(await verifyPassword('correct horse battery', hash)).toBe(true);
    expect(await verifyPassword('correct horse batterY', hash)).toBe(false);
  });

  it('salts every hash', async () => {
    expect(await hashPassword('same')).not.toBe(await hashPassword('same'));
  });

  it('never matches an unknown format', async () => {
    expect(await verifyPassword('x', 'plain-text')).toBe(false);
  });

  it('still checks hashes made with the older parameters', async () => {
    const salt = randomBytes(16);
    const key = scryptSync('old password', salt, 32, {
      N: 2 ** 17,
      r: 8,
      p: 1,
      maxmem: 2 ** 28,
    });
    const old = [
      'scrypt',
      2 ** 17,
      8,
      1,
      salt.toString('base64url'),
      key.toString('base64url'),
    ].join('$');
    expect(await verifyPassword('old password', old)).toBe(true);
  });

  it('turns a flood away with a 503 instead of running out of memory', async () => {
    const results = await Promise.allSettled(
      Array.from({ length: MAX_QUEUED + 5 }, () =>
        verifyPassword('guess', DECOY_HASH),
      ),
    );
    const refused = results.filter((r) => r.status === 'rejected');
    expect(refused).toHaveLength(5);
    expect(refused[0]!.reason).toMatchObject({ response: { status: 503 } });
    // The queue empties, so the next sign-in works again.
    expect(await verifyPassword('guess', DECOY_HASH)).toBe(false);
    // Nine real hashes in turn: slow on a busy machine.
  }, 60_000);
});
