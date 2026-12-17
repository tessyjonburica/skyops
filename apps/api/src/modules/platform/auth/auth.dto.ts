import { ApiProperty } from '@nestjs/swagger';

/* Swagger shapes for auth. The Zod schemas in @skyops/domain (auth.ts) are the source of truth. */

const ROLES = [
  'PASSENGER',
  'AGENT',
  'CREW_SCHEDULER',
  'OPS_CONTROLLER',
  'ADMIN',
];

export class RegisterRequestDto {
  @ApiProperty({ example: 'ada@example.com' }) email!: string;
  @ApiProperty({ minLength: 10 }) password!: string;
  @ApiProperty({ example: 'Ada Lovelace' }) displayName!: string;
}

export class LoginRequestDto {
  @ApiProperty({ example: 'agent@demo.skyops.test' }) email!: string;
  @ApiProperty({ example: 'skyops-demo-2027' }) password!: string;
}

export class RefreshRequestDto {
  @ApiProperty() refreshToken!: string;
}

export class AuthUserDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() email!: string;
  @ApiProperty() displayName!: string;
  @ApiProperty({ enum: ROLES, enumName: 'Role' }) role!: string;
  @ApiProperty({ description: 'Demo accounts are shared and reset nightly' })
  isDemo!: boolean;
}

export class AuthSessionDto {
  @ApiProperty({ type: AuthUserDto }) user!: AuthUserDto;
  @ApiProperty() accessToken!: string;
  @ApiProperty({
    example: 900,
    description: 'Seconds until the access token expires',
  })
  expiresIn!: number;
  @ApiProperty() refreshToken!: string;
}

export class ChangePasswordRequestDto {
  @ApiProperty() currentPassword!: string;
  @ApiProperty({ minLength: 10 }) newPassword!: string;
}
