import { Body, Controller, Get, HttpCode, Inject, Post } from '@nestjs/common';
import {
  ApiBody,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import {
  ChangePasswordRequest,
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
  ChangePasswordRequestDto,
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

  @Post('password')
  @HttpCode(204)
  @Auth()
  @ApiOperation({
    summary: 'Change your password',
    description: 'Not for the shared demo accounts (403).',
  })
  @ApiBody({ type: ChangePasswordRequestDto })
  @ApiNoContentResponse({ description: 'Changed' })
  @ApiForbiddenResponse({
    description: 'Demo accounts cannot change passwords',
  })
  changePassword(
    @CurrentUser() user: AccessClaims,
    @Body() body: unknown,
  ): Promise<void> {
    return this.auth.changePassword(
      user.sub,
      parseOr400(ChangePasswordRequest, body, 'Invalid password change'),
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
