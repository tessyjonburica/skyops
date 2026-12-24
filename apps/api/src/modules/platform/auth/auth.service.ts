import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import {
  DEMO_PASSWORD,
  type ChangePasswordRequest,
  type AuthSession,
  type AuthUser,
  type LoginRequest,
  type RegisterRequest,
} from '@skyops/domain';
import { PrismaService } from '../../../database/prisma.service.js';
import { hashPassword, verifyPassword } from './passwords.js';
import { ACCESS_TTL_SECONDS, TokenService } from './tokens.js';

const badLogin = () =>
  new UnauthorizedException({
    status: 401,
    title: 'Wrong email or password',
    detail: 'Check both and try again.',
  });

/** A hash of a random password, so unknown emails cost the same time as wrong passwords. */
let decoyHash: Promise<string> | undefined;

@Injectable()
export class AuthService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(TokenService) private readonly tokens: TokenService,
  ) {}

  async register(request: RegisterRequest): Promise<AuthSession> {
    const existing = await this.prisma.user.findUnique({
      where: { email: request.email },
    });
    if (existing) {
      throw new ConflictException({
        status: 409,
        title: 'Email already registered',
        detail: 'Sign in instead, or use another email.',
      });
    }
    const user = await this.prisma.user.create({
      data: {
        email: request.email,
        displayName: request.displayName,
        passwordHash: await hashPassword(request.password),
        role: 'PASSENGER',
      },
    });
    return this.session(user);
  }

  async login(request: LoginRequest): Promise<AuthSession> {
    const user = await this.prisma.user.findUnique({
      where: { email: request.email },
    });
    if (!user) {
      decoyHash ??= hashPassword(crypto.randomUUID());
      await verifyPassword(request.password, await decoyHash);
      throw badLogin();
    }
    // The demo password is public and can't be changed, so a slow hash protects nothing there. On
    // the free host's tenth of a CPU it would add over two seconds to every role switch.
    const matches = user.isDemo
      ? request.password === DEMO_PASSWORD
      : await verifyPassword(request.password, user.passwordHash);
    if (!matches) throw badLogin();
    return this.session(user);
  }

  /** Changes the signed-in user's password. The shared demo accounts can't. */
  async changePassword(
    userId: string,
    request: ChangePasswordRequest,
  ): Promise<void> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new UnauthorizedException({
        status: 401,
        title: 'Sign in required',
        detail: 'Your account no longer exists.',
      });
    }
    if (user.isDemo) {
      throw new ForbiddenException({
        status: 403,
        title: 'Demo account',
        detail:
          "Demo accounts are shared, so their passwords can't be changed. Register your own account to try this.",
      });
    }
    if (!(await verifyPassword(request.currentPassword, user.passwordHash))) {
      throw badLogin();
    }
    await this.prisma.user.update({
      where: { id: userId },
      data: { passwordHash: await hashPassword(request.newPassword) },
    });
  }

  async refresh(refreshToken: string): Promise<AuthSession> {
    const userId = await this.tokens.verifyRefresh(refreshToken);
    const user = userId
      ? await this.prisma.user.findUnique({ where: { id: userId } })
      : null;
    if (!user) {
      throw new UnauthorizedException({
        status: 401,
        title: 'Session expired',
        detail: 'Sign in again.',
      });
    }
    return this.session(user);
  }

  async me(userId: string): Promise<AuthUser> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new UnauthorizedException({
        status: 401,
        title: 'Account not found',
        detail: 'Sign in again.',
      });
    }
    return toAuthUser(user);
  }

  private async session(user: UserRow): Promise<AuthSession> {
    const authUser = toAuthUser(user);
    return {
      user: authUser,
      accessToken: await this.tokens.signAccess(authUser),
      expiresIn: ACCESS_TTL_SECONDS,
      refreshToken: await this.tokens.signRefresh(authUser.id),
    };
  }
}

type UserRow = Pick<
  AuthUser,
  'id' | 'email' | 'displayName' | 'role' | 'isDemo'
>;

const toAuthUser = (u: UserRow): AuthUser => ({
  id: u.id,
  email: u.email,
  displayName: u.displayName,
  role: u.role,
  isDemo: u.isDemo,
});
