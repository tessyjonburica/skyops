import { Inject, Injectable } from '@nestjs/common';
import { Role, type AuthUser } from '@skyops/domain';
import { jwtVerify, SignJWT } from 'jose';
import { ENV, type Env } from '../../../config/env.js';

/** Access tokens are short; refresh tokens let the web app stay signed in for a week. */
export const ACCESS_TTL_SECONDS = 15 * 60;
export const REFRESH_TTL_SECONDS = 7 * 24 * 60 * 60;
const ISSUER = 'skyops-api';

export interface AccessClaims {
  sub: string;
  role: Role;
}

/**
 * Signs and verifies HS256 JWTs. Token lifetimes use real time, not the simulation clock:
 * they are a security control, not airline business time.
 */
@Injectable()
export class TokenService {
  private readonly accessKey: Uint8Array;
  private readonly refreshKey: Uint8Array;

  constructor(@Inject(ENV) env: Env) {
    this.accessKey = new TextEncoder().encode(env.JWT_ACCESS_SECRET);
    this.refreshKey = new TextEncoder().encode(env.JWT_REFRESH_SECRET);
  }

  signAccess(user: Pick<AuthUser, 'id' | 'role'>): Promise<string> {
    return new SignJWT({ role: user.role })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(user.id)
      .setIssuer(ISSUER)
      .setIssuedAt()
      .setExpirationTime(`${ACCESS_TTL_SECONDS}s`)
      .sign(this.accessKey);
  }

  signRefresh(userId: string): Promise<string> {
    return new SignJWT({ typ: 'refresh' })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(userId)
      .setIssuer(ISSUER)
      .setIssuedAt()
      .setExpirationTime(`${REFRESH_TTL_SECONDS}s`)
      .sign(this.refreshKey);
  }

  /** Claims of a valid access token, or null for anything expired, forged or malformed. */
  async verifyAccess(token: string): Promise<AccessClaims | null> {
    try {
      const { payload } = await jwtVerify(token, this.accessKey, {
        issuer: ISSUER,
        algorithms: ['HS256'],
      });
      const role = Role.safeParse(payload['role']);
      if (!payload.sub || !role.success) return null;
      return { sub: payload.sub, role: role.data };
    } catch {
      return null;
    }
  }

  /** The user id of a valid refresh token, or null. */
  async verifyRefresh(token: string): Promise<string | null> {
    try {
      const { payload } = await jwtVerify(token, this.refreshKey, {
        issuer: ISSUER,
        algorithms: ['HS256'],
      });
      return payload['typ'] === 'refresh' && payload.sub ? payload.sub : null;
    } catch {
      return null;
    }
  }
}
