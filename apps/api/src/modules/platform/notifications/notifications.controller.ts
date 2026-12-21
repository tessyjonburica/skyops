import {
  Controller,
  Get,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  Post,
} from '@nestjs/common';
import {
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiProperty,
  ApiTags,
} from '@nestjs/swagger';
import type { Clock } from '@skyops/domain';
import { z } from 'zod';
import { CLOCK } from '../../../clock/clock.token.js';
import { PrismaService } from '../../../database/prisma.service.js';
import { parseOr400 } from '../../../http/zod-body.js';
import { Auth, CurrentUser } from '../auth/auth.guard.js';
import type { AccessClaims } from '../auth/tokens.js';

export class NotificationDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 'rebooking.offer' }) type!: string;
  @ApiProperty() body!: string;
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
  @ApiProperty({ format: 'date-time', nullable: true, type: String })
  readAt!: string | null;
}

/** The signed-in user's in-app notifications (rebooking offers, roster changes). */
@ApiTags('notifications')
@Controller('notifications')
@Auth()
export class NotificationsController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  @Get()
  @ApiOperation({ summary: 'My notifications, newest first' })
  @ApiOkResponse({ type: [NotificationDto] })
  async list(@CurrentUser() user: AccessClaims): Promise<NotificationDto[]> {
    const rows = await this.prisma.notification.findMany({
      where: { userId: user.sub },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    return rows.map((n) => ({
      id: n.id,
      type: n.type,
      body: n.body,
      createdAt: n.createdAt.toISOString(),
      readAt: n.readAt?.toISOString() ?? null,
    }));
  }

  @Post(':id/read')
  @HttpCode(204)
  @ApiOperation({ summary: 'Mark a notification read' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiNoContentResponse()
  async read(
    @Param('id') id: string,
    @CurrentUser() user: AccessClaims,
  ): Promise<void> {
    const nid = parseOr400(z.uuid(), id, 'Invalid notification id');
    const { count } = await this.prisma.notification.updateMany({
      where: { id: nid, userId: user.sub, readAt: null },
      data: { readAt: this.clock.now() },
    });
    if (count === 0) {
      const exists = await this.prisma.notification.count({
        where: { id: nid, userId: user.sub },
      });
      if (!exists)
        throw new NotFoundException({
          status: 404,
          title: 'No such notification',
        });
    }
  }
}
