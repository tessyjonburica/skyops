import { Body, Controller, Get, HttpCode, Inject, Post } from '@nestjs/common';
import {
  ApiBody,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import {
  LoginRequest,
  RefreshRequest,
  RegisterRequest,
  type AuthSession,
  type AuthUser,
} from '@skyops/domain';
import { parseOr400 } from '../../../http/zod-body.js';
import { Auth, CurrentUser } from './auth.guard.js';
import {
  AuthSessionDto,
  AuthUserDto,
  LoginRequestDto,
  RefreshRequestDto,
  RegisterRequestDto,
} from './auth.dto.js';
import { AuthService } from './auth.service.js';
import type { AccessClaims } from './tokens.js';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(@Inject(AuthService) private readonly auth: AuthService) {}

  @Post('register')
  @ApiOperation({ summary: 'Create a passenger account' })
  @ApiBody({ type: RegisterRequestDto })
  @ApiCreatedResponse({ type: AuthSessionDto })
  @ApiConflictResponse({ description: 'Email already registered' })
  register(@Body() body: unknown): Promise<AuthSession> {
    return this.auth.register(
      parseOr400(RegisterRequest, body, 'Invalid registration'),
    );
  }

  @Post('login')
  @HttpCode(200)
  @ApiOperation({ summary: 'Sign in with email and password' })
  @ApiBody({ type: LoginRequestDto })
  @ApiOkResponse({ type: AuthSessionDto })
  @ApiUnauthorizedResponse({ description: 'Wrong email or password' })
  login(@Body() body: unknown): Promise<AuthSession> {
    return this.auth.login(parseOr400(LoginRequest, body, 'Invalid sign-in'));
  }

  @Post('refresh')
  @HttpCode(200)
  @ApiOperation({ summary: 'Swap a refresh token for a new session' })
  @ApiBody({ type: RefreshRequestDto })
  @ApiOkResponse({ type: AuthSessionDto })
  refresh(@Body() body: unknown): Promise<AuthSession> {
    return this.auth.refresh(
      parseOr400(RefreshRequest, body, 'Invalid refresh').refreshToken,
    );
  }

  @Get('me')
  @Auth()
  @ApiOperation({ summary: 'The signed-in user' })
  @ApiOkResponse({ type: AuthUserDto })
  me(@CurrentUser() user: AccessClaims): Promise<AuthUser> {
    return this.auth.me(user.sub);
  }
}
