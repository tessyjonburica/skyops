import { ServiceUnavailableException } from '@nestjs/common';
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(scrypt) as (
  password: string,
  salt: Buffer,
  keylen: number,
  options: { N: number; r: number; p: number; maxmem: number },
) => Promise<Buffer>;

/**
 * scrypt parameters, stored with the hash so they can change. OWASP rates N=2^15, r=8, p=3 as strong
 * as N=2^17, r=8, p=1, and it needs 32 MB per hash instead of 128 MB: the free host has 512 MB in all.
 */
const PARAMS = { N: 2 ** 15, r: 8, p: 3 };
const KEY_LENGTH = 32;
const maxmem = (n: number, r: number) => 256 * n * r;

/** Hashes that may run or wait at once. Past this, the caller is asked to try again. */
export const MAX_QUEUED = 8;
let queued = 0;
let last: Promise<unknown> = Promise.resolve();

/** Runs hashes one at a time, so a burst of sign-ins can't use up the server's memory. */
async function inTurn<T>(hash: () => Promise<T>): Promise<T> {
  if (queued >= MAX_QUEUED) {
    throw new ServiceUnavailableException({
      status: 503,
      title: 'Too many sign-ins right now',
      detail: 'Wait a few seconds and try again.',
    });
  }
  queued += 1;
  const turn = last.then(hash);
  last = turn.catch(() => undefined);
  try {
    return await turn;
  } finally {
    queued -= 1;
  }
}

const format = (salt: Buffer, key: Buffer): string =>
  [
    'scrypt',
    PARAMS.N,
    PARAMS.r,
    PARAMS.p,
    salt.toString('base64url'),
    key.toString('base64url'),
  ].join('$');

/** A hash nothing matches. Checking it takes as long as a real one, so unknown emails don't show. */
export const DECOY_HASH = format(randomBytes(16), randomBytes(KEY_LENGTH));

/** Hashes a password as `scrypt$N$r$p$salt$hash` (base64url). */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const { N, r, p } = PARAMS;
  const key = await inTurn(() =>
    scryptAsync(password, salt, KEY_LENGTH, { N, r, p, maxmem: maxmem(N, r) }),
  );
  return format(salt, key);
}

/** Constant-time check of a password against a stored hash. Unknown formats never match. */
export async function verifyPassword(
  password: string,
  stored: string,
): Promise<boolean> {
  const [scheme, n, r, p, salt, hash] = stored.split('$');
  if (scheme !== 'scrypt' || !n || !r || !p || !salt || !hash) return false;
  const expected = Buffer.from(hash, 'base64url');
  const key = await inTurn(() =>
    scryptAsync(password, Buffer.from(salt, 'base64url'), expected.length, {
      N: Number(n),
      r: Number(r),
      p: Number(p),
      maxmem: maxmem(Number(n), Number(r)),
    }),
  );
  return key.length === expected.length && timingSafeEqual(key, expected);
}
