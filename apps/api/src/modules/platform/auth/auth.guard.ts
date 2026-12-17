import {
  applyDecorators,
  createParamDecorator,
  ForbiddenException,
  Inject,
  Injectable,
  SetMetadata,
  UnauthorizedException,
  UseGuards,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { Role } from '@skyops/domain';
import type { Request } from 'express';
import { TokenService, type AccessClaims } from './tokens.js';

const ROLES = Symbol('roles');
const OPTIONAL = Symbol('optional-auth');

type AuthedRequest = Request & { auth?: AccessClaims };

function bearer(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) return null;
  return header.slice('Bearer '.length).trim() || null;
}

/** Checks the Bearer token and, when roles are listed, that the caller has one of them. */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    @Inject(TokenService) private readonly tokens: TokenService,
    @Inject(Reflector) private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthedRequest>();
    const optional = this.reflector.getAllAndOverride<boolean>(OPTIONAL, [
      context.getHandler(),
      context.getClass(),
    ]);
    const token = bearer(req);
    const claims = token ? await this.tokens.verifyAccess(token) : null;
    if (optional) {
      // A guest is fine; a bad token is not silently ignored.
      if (token && !claims) throw unauthorized();
      if (claims) req.auth = claims;
      return true;
    }
    if (!claims) throw unauthorized();
    req.auth = claims;
    const roles =
      this.reflector.getAllAndOverride<Role[] | undefined>(ROLES, [
        context.getHandler(),
        context.getClass(),
      ]) ?? [];
    if (roles.length > 0 && !roles.includes(claims.role)) {
      throw new ForbiddenException({
        status: 403,
        title: 'Not allowed',
        detail: `This needs one of: ${roles.join(', ')}.`,
      });
    }
    return true;
  }
}

function unauthorized() {
  return new UnauthorizedException({
    status: 401,
    title: 'Sign in required',
    detail: 'Send a valid access token as "Authorization: Bearer <token>".',
  });
}

/** Requires a signed-in user, optionally with one of the given roles. */
export const Auth = (...roles: Role[]) =>
  applyDecorators(
    SetMetadata(ROLES, roles),
    UseGuards(AuthGuard),
    ApiBearerAuth(),
    ApiUnauthorizedResponse({ description: 'Missing or invalid access token' }),
    ...(roles.length
      ? [ApiForbiddenResponse({ description: `Needs ${roles.join(' or ')}` })]
      : []),
  );

/** Works for guests and signed-in users alike; a signed-in caller is available via CurrentUser. */
export const OptionalAuth = () =>
  applyDecorators(
    SetMetadata(OPTIONAL, true),
    UseGuards(AuthGuard),
    ApiBearerAuth(),
  );

/** The caller's token claims, or undefined for a guest. */
export const CurrentUser = createParamDecorator(
  (_: unknown, context: ExecutionContext): AccessClaims | undefined =>
    context.switchToHttp().getRequest<AuthedRequest>().auth,
);
