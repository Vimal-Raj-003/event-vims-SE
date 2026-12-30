import { Injectable, NotFoundException, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import type { CurrentUserData } from '../auth/decorators/current-user.decorator';

@Injectable()
export class ComplianceService {
  private readonly logger = new Logger(ComplianceService.name);

  constructor(private readonly prisma: PrismaService) {}

  private async findUnifiedUser(user: CurrentUserData) {
    const rows = await this.prisma.$queryRawUnsafe<
      Array<{
        id: string;
        full_name: string;
        email: string;
        mobile: string | null;
        status: string;
        created_at: Date;
        last_login_at: Date | null;
      }>
    >(
      `SELECT id, full_name, email, mobile, status::text AS status, created_at, last_login_at
       FROM users
       WHERE id = $1 OR LOWER(email) = LOWER($2)
       LIMIT 1`,
      user.userId ?? user.sub,
      user.email ?? '',
    );
    return rows[0] ?? null;
  }

  // ──────────────────────────────────────────────
  // Right to Access — DPDP Section 4
  // ──────────────────────────────────────────────

  async exportData(user: CurrentUserData) {
    const attendeeId = user.attendeeId ?? user.sub;

    const attendee = await this.prisma.attendee.findUnique({
      where: { id: attendeeId },
      include: {
        event: {
          select: {
            id: true,
            name: true,
            venue: true,
            startAt: true,
            endAt: true,
          },
        },
        sentConnections: {
          select: {
            id: true,
            status: true,
            message: true,
            createdAt: true,
            respondedAt: true,
            receiver: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                designation: true,
                company: true,
              },
            },
          },
          orderBy: { createdAt: 'desc' },
        },
        receivedConnections: {
          select: {
            id: true,
            status: true,
            message: true,
            createdAt: true,
            respondedAt: true,
            sender: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                designation: true,
                company: true,
              },
            },
          },
          orderBy: { createdAt: 'desc' },
        },
        notifications: {
          select: {
            id: true,
            title: true,
            body: true,
            eventType: true,
            isRead: true,
            createdAt: true,
          },
          orderBy: { createdAt: 'desc' },
        },
      },
    });

    if (!attendee) {
      const unified = await this.findUnifiedUser(user);
      if (!unified) {
        throw new NotFoundException(`Account profile not found for id ${attendeeId}`);
      }
      const parts = unified.full_name.trim().split(/\s+/);
      return {
        exportDate: new Date().toISOString(),
        notice:
          'This data export is provided in compliance with the Digital Personal Data Protection Act (DPDP), Section 4 — Right to Access.',
        profile: {
          id: unified.id,
          firstName: parts[0] || unified.email.split('@')[0] || 'Member',
          lastName: parts.slice(1).join(' '),
          email: unified.email,
          phone: unified.mobile ?? '',
          status: unified.status,
          registeredAt: unified.created_at,
          lastActiveAt: unified.last_login_at ?? unified.created_at,
          event: null,
        },
        sentConnections: [],
        receivedConnections: [],
        notifications: [],
        summary: {
          totalSentConnections: 0,
          totalReceivedConnections: 0,
          totalNotifications: 0,
        },
      };
    }

    return {
      exportDate: new Date().toISOString(),
      notice:
        'This data export is provided in compliance with the Digital Personal Data Protection Act (DPDP), Section 4 — Right to Access.',
      profile: {
        id: attendee.id,
        firstName: attendee.firstName,
        lastName: attendee.lastName,
        email: attendee.email,
        phone: attendee.phone,
        designation: attendee.designation,
        company: attendee.company,
        businessType: attendee.businessType,
        industry: attendee.industry,
        services: attendee.services,
        city: attendee.city,
        address: attendee.address,
        companySize: attendee.companySize,
        tags: attendee.tags,
        profilePhotoUrl: attendee.profilePhotoUrl,
        companyLogoUrl: attendee.companyLogoUrl,
        registeredAt: attendee.registeredAt,
        lastActiveAt: attendee.lastActiveAt,
        isPaused: attendee.isPaused,
        consentGiven: attendee.consentGiven,
        consentedAt: attendee.consentedAt,
        event: attendee.event,
      },
      sentConnections: attendee.sentConnections,
      receivedConnections: attendee.receivedConnections,
      notifications: attendee.notifications,
      summary: {
        totalSentConnections: attendee.sentConnections.length,
        totalReceivedConnections: attendee.receivedConnections.length,
        totalNotifications: attendee.notifications.length,
      },
    };
  }

  // ──────────────────────────────────────────────
  // Right to Erasure — DPDP Section 5
  // ──────────────────────────────────────────────

  async requestDeletion(
    user: CurrentUserData,
    dto?: { reason?: string },
  ) {
    const attendeeId = user.attendeeId ?? user.sub;
    const eventId = user.eventId ?? null;

    // Look up event-scoped attendee first, else fall back to unified users account
    const attendee = await this.prisma.attendee.findUnique({
      where: { id: attendeeId },
      select: { id: true, firstName: true, lastName: true, email: true },
    });

    let displayName: string;
    let requesterEmail: string;

    if (attendee) {
      displayName = `${attendee.firstName} ${attendee.lastName}`.trim();
      requesterEmail = attendee.email;
    } else {
      const unified = await this.findUnifiedUser(user);
      if (!unified) {
        throw new NotFoundException(`Account profile not found for id ${attendeeId}`);
      }
      displayName = unified.full_name;
      requesterEmail = unified.email;
    }

    const userReason = dto?.reason?.trim();
    const trailer = `submitted by ${displayName} (${requesterEmail})`;
    const reason = userReason
      ? `${userReason}\n\n— ${trailer}`
      : `Data deletion requested by ${displayName} (${requesterEmail})`;

    const deletionRequest = await this.prisma.dataDeletionRequest.create({
      data: {
        requesterEmail,
        eventId,
        reason,
        status: 'PENDING',
      },
    });

    this.logger.log(
      `Data deletion request ${deletionRequest.id} created by ${requesterEmail} (id=${attendeeId})`,
    );

    return {
      id: deletionRequest.id,
      status: deletionRequest.status,
      requestedAt: deletionRequest.requestedAt,
      message:
        'Your data deletion request has been submitted and is pending review by an Administrator. You will be notified once the request is processed.',
    };
  }
}
