import { Injectable, NotFoundException, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as webpush from 'web-push';
import { PrismaService } from '../prisma/prisma.service';
import type { CurrentUserData } from '../auth/decorators/current-user.decorator';

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);
  private pushEnabled = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
  ) {
    const pub = this.configService.get<string>('VAPID_PUBLIC_KEY')?.trim();
    const priv = this.configService.get<string>('VAPID_PRIVATE_KEY')?.trim();
    const subject =
      this.configService.get<string>('VAPID_SUBJECT')?.trim() ||
      'mailto:admin@vims.events';
    if (pub && priv && !pub.startsWith('xxxx')) {
      try {
        webpush.setVapidDetails(subject, pub, priv);
        this.pushEnabled = true;
        this.logger.log('Web Push (VAPID) notifications enabled');
      } catch (err) {
        this.logger.warn(`VAPID setup skipped: ${(err as Error).message}`);
      }
    }
  }

  private async resolveAttendeeIds(user: CurrentUserData): Promise<string[]> {
    const ids = new Set<string>();
    if (user.attendeeId) ids.add(user.attendeeId);
    if (user.sub) ids.add(user.sub);
    if (user.userId || user.email) {
      const rows = await this.prisma.$queryRawUnsafe<Array<{ id: string }>>(
        `SELECT id FROM attendees WHERE user_id = $1 OR LOWER(email) = LOWER($2)`,
        user.userId ?? '',
        user.email ?? '',
      );
      for (const r of rows) ids.add(r.id);
    }
    return Array.from(ids);
  }

  async getNotifications(user: CurrentUserData, page = 1, pageSize = 30) {
    const attendeeIds = await this.resolveAttendeeIds(user);
    if (attendeeIds.length === 0) {
      return {
        data: [],
        meta: { page, pageSize, total: 0, totalPages: 1 },
        unreadCount: 0,
      };
    }

    const skip = (page - 1) * pageSize;
    const where = { attendeeId: { in: attendeeIds } };

    const [notifications, total, unreadCount] = await Promise.all([
      this.prisma.notification.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: pageSize,
      }),
      this.prisma.notification.count({ where }),
      this.prisma.notification.count({ where: { ...where, isRead: false } }),
    ]);

    return {
      data: notifications,
      meta: { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) },
      unreadCount,
    };
  }

  async markAsRead(notificationId: string, user: CurrentUserData) {
    const attendeeIds = await this.resolveAttendeeIds(user);
    const notification = await this.prisma.notification.findFirst({
      where: { id: notificationId, attendeeId: { in: attendeeIds } },
    });

    if (!notification) {
      throw new NotFoundException('Notification not found');
    }

    await this.prisma.notification.update({
      where: { id: notificationId },
      data: { isRead: true },
    });

    return { message: 'Notification marked as read' };
  }

  async markAllAsRead(user: CurrentUserData) {
    const attendeeIds = await this.resolveAttendeeIds(user);
    await this.prisma.notification.updateMany({
      where: { attendeeId: { in: attendeeIds }, isRead: false },
      data: { isRead: true },
    });

    return { message: 'All notifications marked as read' };
  }

  async subscribePush(
    user: CurrentUserData,
    dto: {
      endpoint: string;
      p256dh: string;
      auth: string;
    },
  ) {
    const attendeeId = user.attendeeId ?? user.sub;
    await this.prisma.pushSubscription.upsert({
      where: { endpoint: dto.endpoint },
      update: { attendeeId, p256dh: dto.p256dh, auth: dto.auth },
      create: { attendeeId, endpoint: dto.endpoint, p256dh: dto.p256dh, auth: dto.auth },
    });

    this.logger.log(`Push subscription registered for attendee ${attendeeId}`);
    return { message: 'Push subscription registered' };
  }

  async sendPushToAttendee(
    attendeeId: string,
    payload: { title: string; body: string; url?: string; tag?: string },
  ): Promise<void> {
    if (!this.pushEnabled) return;
    const subs = await this.prisma.pushSubscription.findMany({
      where: { attendeeId },
    });
    if (subs.length === 0) return;

    const jsonPayload = JSON.stringify(payload);
    await Promise.allSettled(
      subs.map(async (sub) => {
        try {
          await webpush.sendNotification(
            {
              endpoint: sub.endpoint,
              keys: { p256dh: sub.p256dh, auth: sub.auth },
            },
            jsonPayload,
          );
        } catch (err: unknown) {
          const status = (err as { statusCode?: number })?.statusCode;
          if (status === 404 || status === 410) {
            await this.prisma.pushSubscription.delete({ where: { id: sub.id } }).catch(() => {});
          }
        }
      }),
    );
  }
}
