import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
  Logger,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { normalizeMobile } from '../common/utils/phone.util';
import * as bcrypt from 'bcrypt';
import {
  AttendeeRole,
  DeletionRequestStatus,
  EventStatus,
  Prisma,
  TicketStatus,
  TicketPriority,
} from '@prisma/client';
import * as ExcelJS from 'exceljs';
import * as QRCode from 'qrcode';
import * as crypto from 'crypto';

export interface PaginationParams {
  page: number;
  pageSize: number;
}

export interface PaginatedResult<T> {
  data: T[];
  meta: {
    page: number;
    pageSize: number;
    totalItems: number;
    totalPages: number;
  };
}

export interface CreateAdminEventInput {
  organiserId: string;
  name: string;
  description: string;
  venue: string;
  venueMapUrl?: string;
  registrationUrl?: string;
  startAt: string;
  endAt: string;
  expectedCount?: number;
  brandPrimary?: string;
  brandSecondary?: string;
  publishImmediately?: boolean;
}

export interface UpdatePlatformSettingsInput {
  platformName?: string;
  supportEmail?: string;
  retentionMonths?: number;
  allowOrganiserSelfSignup?: boolean;
  cardToCardQrEnabled?: boolean;
  crossEventNetworkingEnabled?: boolean;
  multiLanguageEnabled?: boolean;
}

export interface ExportAttendeesFilter {
  eventId?: string;
  industry?: string;
  fromDate?: string;
  toDate?: string;
  search?: string;
}

const DEFAULT_PROFILE_FIELDS = [
  'firstName', 'lastName', 'email', 'phone', 'designation',
  'company', 'businessType', 'industry', 'services', 'city',
  'address', 'companySize', 'tags', 'profilePhotoUrl', 'companyLogoUrl',
];

@Injectable()
export class AdminService {
  private readonly logger = new Logger(AdminService.name);
  private platformSettingsReady = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeGateway,
  ) {}

  private getFrontendBase(): string {
    return (
      process.env.NEXT_PUBLIC_APP_URL ??
      process.env.FRONTEND_URL ??
      'http://localhost:3001'
    ).replace(/\/$/, '');
  }

  private slugify(input: string): string {
    return input
      .toLowerCase()
      .trim()
      .replace(/[^\w\s-]/g, '')
      .replace(/[\s_]+/g, '-')
      .replace(/--+/g, '-')
      .replace(/^-+|-+$/g, '');
  }

  // ──────────────────────────────────────────────
  // Analytics
  // ──────────────────────────────────────────────

  async getAnalytics() {
    const now = new Date();

    const [
      totalOrganisers,
      activeOrganisers,
      totalEvents,
      publishedEvents,
      draftEvents,
      pendingEvents,
      totalAttendees,
      totalConnections,
      activeEvents,
      upcomingEvents,
      pendingDeletionRequests,
      openSupportTickets,
    ] = await Promise.all([
      this.prisma.organiser.count(),
      this.prisma.organiser.count({ where: { status: 'ACTIVE' } }),
      this.prisma.event.count({ where: { status: { not: 'DELETED' } } }),
      this.prisma.event.count({ where: { status: 'PUBLISHED' } }),
      this.prisma.event.count({ where: { status: 'DRAFT' } }),
      this.prisma.event.count({ where: { status: 'PENDING_APPROVAL' } }),
      this.prisma.attendee.count(),
      this.prisma.connectionRequest.count({ where: { status: 'ACCEPTED' } }),
      this.prisma.event.count({
        where: {
          status: 'PUBLISHED',
          endAt: { gt: now },
        },
      }),
      this.prisma.event.count({
        where: {
          status: 'PUBLISHED',
          startAt: { gt: now },
        },
      }),
      this.prisma.dataDeletionRequest.count({ where: { status: 'PENDING' } }),
      this.prisma.supportTicket.count({
        where: { status: { in: ['OPEN', 'IN_PROGRESS'] } },
      }),
    ]);

    const userStatsRows = await this.prisma.$queryRawUnsafe<
      Array<{ total_users: bigint; blocked_users: bigint; pending_org_apps: bigint }>
    >(`
      SELECT
        (SELECT COUNT(*) FROM users) AS total_users,
        (SELECT COUNT(*) FROM users WHERE status <> 'ACTIVE') AS blocked_users,
        (SELECT COUNT(*) FROM organiser_applications WHERE status = 'PENDING') AS pending_org_apps
    `).catch(() => [{ total_users: BigInt(0), blocked_users: BigInt(0), pending_org_apps: BigInt(0) }]);

    const userStats = userStatsRows[0];

    return {
      totalOrganisers,
      activeOrganisers,
      totalEvents,
      publishedEvents,
      draftEvents,
      pendingEvents,
      totalAttendees,
      totalConnections,
      activeEvents,
      upcomingEvents,
      pendingDeletionRequests,
      openSupportTickets,
      totalUsers: Number(userStats?.total_users ?? 0),
      blockedUsers: Number(userStats?.blocked_users ?? 0),
      pendingOrganiserApplications: Number(userStats?.pending_org_apps ?? 0),
    };
  }

  // ──────────────────────────────────────────────
  // Organisers
  // ──────────────────────────────────────────────

  async listOrganisers(
    params: PaginationParams & { status?: string; search?: string },
  ): Promise<PaginatedResult<Record<string, unknown>>> {
    const { page, pageSize, status, search } = params;
    const skip = (page - 1) * pageSize;

    const where: Record<string, unknown> = {};
    if (status && (status === 'ACTIVE' || status === 'SUSPENDED')) {
      where.status = status;
    }
    if (search?.trim()) {
      const q = search.trim();
      where.OR = [
        { name: { contains: q, mode: 'insensitive' } },
        { organisation: { contains: q, mode: 'insensitive' } },
        { email: { contains: q, mode: 'insensitive' } },
        { mobile: { contains: q, mode: 'insensitive' } },
      ];
    }

    const [organisers, totalItems] = await Promise.all([
      this.prisma.organiser.findMany({
        where,
        select: {
          id: true,
          name: true,
          organisation: true,
          email: true,
          mobile: true,
          status: true,
          emailVerifiedAt: true,
          createdAt: true,
          updatedAt: true,
          _count: {
            select: {
              events: true,
            },
          },
          events: {
            select: {
              _count: {
                select: { attendees: true },
              },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: pageSize,
      }),
      this.prisma.organiser.count({ where }),
    ]);

    const data = organisers.map((org) => ({
      id: org.id,
      name: org.name,
      organisation: org.organisation,
      email: org.email,
      mobile: org.mobile,
      status: org.status,
      emailVerifiedAt: org.emailVerifiedAt,
      createdAt: org.createdAt,
      updatedAt: org.updatedAt,
      eventCount: org._count.events,
      totalAttendeeCount: org.events.reduce(
        (sum, ev) => sum + ev._count.attendees,
        0,
      ),
    }));

    return {
      data,
      meta: {
        page,
        pageSize,
        totalItems,
        totalPages: Math.max(1, Math.ceil(totalItems / pageSize)),
      },
    };
  }

  async getOrganiser(organiserId: string) {
    const org = await this.prisma.organiser.findUnique({
      where: { id: organiserId },
      select: {
        id: true,
        name: true,
        organisation: true,
        email: true,
        mobile: true,
        status: true,
        emailVerifiedAt: true,
        createdAt: true,
        updatedAt: true,
        _count: {
          select: {
            events: true,
            supportTickets: true,
            announcements: true,
          },
        },
        events: {
          orderBy: { createdAt: 'desc' },
          select: {
            id: true,
            name: true,
            slug: true,
            venue: true,
            startAt: true,
            endAt: true,
            status: true,
            createdAt: true,
            _count: {
              select: {
                attendees: true,
                connections: true,
              },
            },
          },
        },
      },
    });

    if (!org) {
      throw new NotFoundException(`Organiser with id ${organiserId} not found`);
    }

    const totalAttendeeCount = org.events.reduce(
      (sum, ev) => sum + ev._count.attendees,
      0,
    );
    const totalConnectionCount = org.events.reduce(
      (sum, ev) => sum + ev._count.connections,
      0,
    );

    return {
      id: org.id,
      name: org.name,
      organisation: org.organisation,
      email: org.email,
      mobile: org.mobile,
      status: org.status,
      emailVerifiedAt: org.emailVerifiedAt,
      createdAt: org.createdAt,
      updatedAt: org.updatedAt,
      eventCount: org._count.events,
      supportTicketCount: org._count.supportTickets,
      announcementCount: org._count.announcements,
      totalAttendeeCount,
      totalConnectionCount,
      events: org.events.map((ev) => ({
        id: ev.id,
        name: ev.name,
        slug: ev.slug,
        venue: ev.venue,
        startAt: ev.startAt,
        endAt: ev.endAt,
        status: ev.status,
        createdAt: ev.createdAt,
        attendeeCount: ev._count.attendees,
        connectionCount: ev._count.connections,
      })),
    };
  }

  async suspendOrganiser(
    organiserId: string,
    adminId: string,
    ip: string,
    userAgent: string,
  ) {
    const organiser = await this.prisma.organiser.findUnique({
      where: { id: organiserId },
    });

    if (!organiser) {
      throw new NotFoundException(`Organiser with id ${organiserId} not found`);
    }

    if (organiser.status === 'SUSPENDED') {
      throw new BadRequestException('Organiser is already suspended');
    }

    const updated = await this.prisma.organiser.update({
      where: { id: organiserId },
      data: { status: 'SUSPENDED' },
    });

    await this.prisma.auditLog.create({
      data: {
        actorId: null,
        actorRole: 'SUPER_ADMIN',
        action: 'suspend_organiser',
        entityType: 'organiser',
        entityId: organiserId,
        metadata: {
          adminId,
          previousStatus: organiser.status,
          newStatus: 'SUSPENDED',
          organiserName: organiser.name,
          organiserEmail: organiser.email,
        },
        ip,
        userAgent,
      },
    });

    this.logger.log(`Organiser ${organiserId} suspended by ${adminId}`);

    return {
      id: updated.id,
      name: updated.name,
      email: updated.email,
      status: updated.status,
    };
  }

  async reactivateOrganiser(
    organiserId: string,
    adminId: string,
    ip: string,
    userAgent: string,
  ) {
    const organiser = await this.prisma.organiser.findUnique({
      where: { id: organiserId },
    });

    if (!organiser) {
      throw new NotFoundException(`Organiser with id ${organiserId} not found`);
    }

    if (organiser.status === 'ACTIVE') {
      throw new BadRequestException('Organiser is already active');
    }

    const updated = await this.prisma.organiser.update({
      where: { id: organiserId },
      data: { status: 'ACTIVE' },
    });

    await this.prisma.auditLog.create({
      data: {
        actorId: null,
        actorRole: 'SUPER_ADMIN',
        action: 'reactivate_organiser',
        entityType: 'organiser',
        entityId: organiserId,
        metadata: {
          adminId,
          previousStatus: organiser.status,
          newStatus: 'ACTIVE',
          organiserName: organiser.name,
          organiserEmail: organiser.email,
        },
        ip,
        userAgent,
      },
    });

    this.logger.log(`Organiser ${organiserId} reactivated by ${adminId}`);

    return {
      id: updated.id,
      name: updated.name,
      email: updated.email,
      status: updated.status,
    };
  }

  // ──────────────────────────────────────────────
  // Events: Create, Approve, QR, Reject, Archive, Delete
  // ──────────────────────────────────────────────

  async createEvent(
    dto: CreateAdminEventInput,
    adminId: string,
    ip: string,
    userAgent: string,
  ) {
    const organiser = await this.prisma.organiser.findUnique({
      where: { id: dto.organiserId },
      select: { id: true, name: true, organisation: true, status: true },
    });
    if (!organiser) {
      throw new NotFoundException(`Organiser with id ${dto.organiserId} not found`);
    }

    const startAt = new Date(dto.startAt);
    const endAt = new Date(dto.endAt);
    if (Number.isNaN(startAt.getTime()) || Number.isNaN(endAt.getTime())) {
      throw new BadRequestException('Invalid event start or end date');
    }
    if (endAt <= startAt) {
      throw new BadRequestException('End time must be after start time');
    }

    const publishImmediately = dto.publishImmediately !== false;
    const baseSlug = this.slugify(dto.name) || `event-${Date.now()}`;
    let slug = publishImmediately ? baseSlug : `draft-${baseSlug}-${Date.now().toString(36)}`;
    let counter = 1;
    while (await this.prisma.event.findUnique({ where: { slug }, select: { id: true } })) {
      slug = `${baseSlug}-${counter++}`;
    }

    const shortHash = crypto.randomBytes(4).toString('hex');
    const frontendBase = this.getFrontendBase();
    const checkinPath = `/e/${slug}`;
    const invitePath = `/invite/${slug}`;
    const qrUrl = publishImmediately ? `${frontendBase}${checkinPath}` : null;

    const created = await this.prisma.$transaction(async (tx) => {
      const ev = await tx.event.create({
        data: {
          organiserId: organiser.id,
          name: dto.name.trim(),
          description: dto.description.trim(),
          venue: dto.venue.trim(),
          venueMapUrl: dto.venueMapUrl?.trim() || null,
          registrationUrl: dto.registrationUrl?.trim() || null,
          expectedCount: dto.expectedCount ?? null,
          brandPrimary: dto.brandPrimary?.trim() || '#0E1F3D',
          brandSecondary: dto.brandSecondary?.trim() || '#D4B483',
          startAt,
          endAt,
          slug,
          shortHash,
          qrUrl,
          status: publishImmediately ? EventStatus.PUBLISHED : EventStatus.DRAFT,
          reviewedByAdminId: publishImmediately ? adminId : null,
          reviewedAt: publishImmediately ? new Date() : null,
        },
      });

      await tx.eventFieldConfig.createMany({
        data: DEFAULT_PROFILE_FIELDS.map((fieldKey) => ({
          eventId: ev.id,
          fieldKey,
          isRequired: ['firstName', 'lastName', 'email', 'phone'].includes(fieldKey),
          isVisible: true,
        })),
        skipDuplicates: true,
      });

      await tx.eventRule.create({
        data: {
          eventId: ev.id,
          maxConnectionsPerAttendee: '50',
          showAddressAfterAccept: true,
          allowVcardDownload: true,
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: null,
          actorRole: 'SUPER_ADMIN',
          action: publishImmediately ? 'admin_create_publish_event' : 'admin_create_draft_event',
          entityType: 'event',
          entityId: ev.id,
          metadata: {
            adminId,
            eventName: ev.name,
            organiserId: organiser.id,
            organiserName: organiser.name,
            slug,
            status: ev.status,
          },
          ip,
          userAgent,
        },
      });

      return ev;
    });

    let qrDataUrl: string | undefined;
    if (publishImmediately && qrUrl) {
      qrDataUrl = await QRCode.toDataURL(qrUrl, {
        width: 512,
        margin: 2,
        errorCorrectionLevel: 'M',
        color: { dark: '#0A1628', light: '#FFFFFF' },
      });

      this.realtime.emitToOrganiser(organiser.id, 'event:approved', {
        eventId: created.id,
        name: created.name,
        slug: created.slug,
        shortHash: created.shortHash,
        qrUrl: created.qrUrl,
        status: created.status,
      });

      this.realtime.emitToAdmins('event:approved', {
        eventId: created.id,
        name: created.name,
        slug: created.slug,
        status: created.status,
      });
    }

    this.logger.log(`Event ${created.id} created directly by Super Admin ${adminId}`);

    return {
      id: created.id,
      name: created.name,
      slug: created.slug,
      shortHash: created.shortHash,
      venue: created.venue,
      startAt: created.startAt,
      endAt: created.endAt,
      status: created.status,
      qrUrl: created.qrUrl ?? undefined,
      checkinPath,
      invitePath,
      qrDataUrl,
      organiser,
    };
  }

  async approveEvent(
    eventId: string,
    adminId: string,
    ip: string,
    userAgent: string,
  ) {
    const event = await this.prisma.event.findUnique({ where: { id: eventId } });
    if (!event || event.status === EventStatus.DELETED) {
      throw new NotFoundException(`Event with id ${eventId} not found`);
    }
    if (event.status === EventStatus.PUBLISHED) {
      throw new BadRequestException('Event is already published');
    }

    const baseSlug = this.slugify(event.name);
    let slug =
      event.slug.startsWith('draft-') || event.slug.startsWith('pending-')
        ? baseSlug || event.id
        : event.slug;
    if (slug !== event.slug) {
      let counter = 1;
      while (await this.prisma.event.findUnique({ where: { slug }, select: { id: true } })) {
        slug = `${baseSlug}-${counter++}`;
      }
    }

    const frontendBase = this.getFrontendBase();
    const shortHash =
      event.shortHash && !event.shortHash.startsWith('draft-')
        ? event.shortHash
        : crypto.randomBytes(4).toString('hex');
    const qrUrl = `${frontendBase}/e/${slug}`;

    const updated = await this.prisma.$transaction(async (tx) => {
      const approved = await tx.event.update({
        where: { id: eventId },
        data: {
          slug,
          shortHash,
          qrUrl,
          status: EventStatus.PUBLISHED,
          rejectionReason: null,
          reviewedByAdminId: adminId,
          reviewedAt: new Date(),
        },
      });

      await tx.eventFieldConfig.createMany({
        data: DEFAULT_PROFILE_FIELDS.map((fieldKey) => ({
          eventId,
          fieldKey,
          isRequired: ['firstName', 'lastName', 'email', 'phone'].includes(fieldKey),
          isVisible: true,
        })),
        skipDuplicates: true,
      });

      const existingRules = await tx.eventRule.findUnique({ where: { eventId } });
      if (!existingRules) {
        await tx.eventRule.create({
          data: {
            eventId,
            maxConnectionsPerAttendee: '50',
            showAddressAfterAccept: true,
            allowVcardDownload: true,
          },
        });
      }

      await tx.auditLog.create({
        data: {
          actorId: null,
          actorRole: 'SUPER_ADMIN',
          action: 'approve_event',
          entityType: 'event',
          entityId: eventId,
          metadata: {
            adminId,
            previousStatus: event.status,
            newStatus: 'PUBLISHED',
            eventName: event.name,
            slug,
            qrUrl,
          },
          ip,
          userAgent,
        },
      });

      return approved;
    });

    const qrDataUrl = await QRCode.toDataURL(qrUrl, {
      width: 512,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: { dark: '#0A1628', light: '#FFFFFF' },
    });

    this.realtime.emitToOrganiser(event.organiserId, 'event:approved', {
      eventId: updated.id,
      name: updated.name,
      slug: updated.slug,
      shortHash: updated.shortHash,
      qrUrl: updated.qrUrl,
      status: updated.status,
    });

    this.realtime.emitToAdmins('event:approved', {
      eventId: updated.id,
      name: updated.name,
      slug: updated.slug,
      status: updated.status,
    });

    this.logger.log(`Event ${eventId} approved & published by Super Admin ${adminId}`);

    return {
      id: updated.id,
      name: updated.name,
      slug: updated.slug,
      shortHash: updated.shortHash,
      venue: updated.venue,
      startAt: updated.startAt,
      endAt: updated.endAt,
      status: updated.status,
      qrUrl: updated.qrUrl,
      checkinPath: `/e/${updated.slug}`,
      invitePath: `/invite/${updated.slug}`,
      qrDataUrl,
      reviewedAt: updated.reviewedAt,
    };
  }

  async generateEventQr(
    eventId: string,
    adminId: string,
    ip: string,
    userAgent: string,
  ) {
    const event = await this.prisma.event.findUnique({
      where: { id: eventId },
      select: {
        id: true,
        name: true,
        slug: true,
        shortHash: true,
        venue: true,
        startAt: true,
        endAt: true,
        status: true,
        qrUrl: true,
      },
    });

    if (!event || event.status === EventStatus.DELETED) {
      throw new NotFoundException(`Event with id ${eventId} not found`);
    }
    if (event.status !== EventStatus.PUBLISHED) {
      throw new BadRequestException('Event must be approved before generating its live QR code');
    }

    const frontendBase = this.getFrontendBase();
    const checkinPath = `/e/${event.slug || event.id}`;
    const invitePath = `/invite/${event.slug || event.id}`;
    const qrUrl = `${frontendBase}${checkinPath}`;

    if (event.qrUrl !== qrUrl) {
      await this.prisma.event.update({
        where: { id: event.id },
        data: { qrUrl },
      });
    }

    const qrDataUrl = await QRCode.toDataURL(qrUrl, {
      width: 512,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: { dark: '#0A1628', light: '#FFFFFF' },
    });

    await this.prisma.auditLog.create({
      data: {
        actorId: null,
        actorRole: 'SUPER_ADMIN',
        action: 'generate_event_qr',
        entityType: 'event',
        entityId: eventId,
        metadata: { adminId, eventName: event.name, qrUrl },
        ip,
        userAgent,
      },
    });

    return {
      id: event.id,
      name: event.name,
      slug: event.slug,
      shortHash: event.shortHash,
      venue: event.venue,
      startAt: event.startAt,
      endAt: event.endAt,
      status: event.status,
      qrUrl,
      checkinPath,
      invitePath,
      qrDataUrl,
    };
  }

  async rejectEvent(
    eventId: string,
    reason: string,
    adminId: string,
    ip: string,
    userAgent: string,
  ) {
    const event = await this.prisma.event.findUnique({ where: { id: eventId } });
    if (!event || event.status === EventStatus.DELETED) {
      throw new NotFoundException(`Event with id ${eventId} not found`);
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const rejected = await tx.event.update({
        where: { id: eventId },
        data: {
          status: EventStatus.REJECTED,
          rejectionReason: reason.trim(),
          reviewedByAdminId: adminId,
          reviewedAt: new Date(),
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: null,
          actorRole: 'SUPER_ADMIN',
          action: 'reject_event',
          entityType: 'event',
          entityId: eventId,
          metadata: {
            adminId,
            eventName: event.name,
            previousStatus: event.status,
            newStatus: 'REJECTED',
            reason: reason.trim(),
          },
          ip,
          userAgent,
        },
      });

      return rejected;
    });

    this.realtime.emitToOrganiser(event.organiserId, 'event:rejected', {
      eventId: updated.id,
      name: updated.name,
      status: updated.status,
      reason: updated.rejectionReason,
    });

    this.realtime.emitToAdmins('event:rejected', {
      eventId: updated.id,
      name: updated.name,
      status: updated.status,
      reason: updated.rejectionReason,
    });

    this.logger.log(`Event ${eventId} rejected by Super Admin ${adminId}`);

    return {
      id: updated.id,
      name: updated.name,
      status: updated.status,
      rejectionReason: updated.rejectionReason,
      reviewedAt: updated.reviewedAt,
    };
  }

  async archiveEvent(
    eventId: string,
    adminId: string,
    ip: string,
    userAgent: string,
  ) {
    const event = await this.prisma.event.findUnique({ where: { id: eventId } });
    if (!event) {
      throw new NotFoundException(`Event with id ${eventId} not found`);
    }
    if (event.status === EventStatus.DELETED) {
      throw new BadRequestException('Event is already archived/deleted');
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const archived = await tx.event.update({
        where: { id: eventId },
        data: { status: EventStatus.DELETED },
      });

      await tx.auditLog.create({
        data: {
          actorId: null,
          actorRole: 'SUPER_ADMIN',
          action: 'archive_event',
          entityType: 'event',
          entityId: eventId,
          metadata: {
            adminId,
            eventName: event.name,
            previousStatus: event.status,
            newStatus: 'DELETED',
          },
          ip,
          userAgent,
        },
      });

      return archived;
    });

    this.logger.warn(`Event ${eventId} ("${event.name}") archived by ${adminId}`);

    return {
      id: updated.id,
      name: updated.name,
      status: updated.status,
    };
  }

  // ──────────────────────────────────────────────
  // Events Listing & Detail
  // ──────────────────────────────────────────────

  async listEvents(
    params: PaginationParams & { status?: string; search?: string; organiserId?: string },
  ): Promise<PaginatedResult<Record<string, unknown>>> {
    const { page, pageSize, status, search, organiserId } = params;
    const skip = (page - 1) * pageSize;

    const where: Record<string, unknown> = {};
    if (status) {
      where.status = status;
    }
    if (organiserId) {
      where.organiserId = organiserId;
    }
    if (search) {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { description: { contains: search, mode: 'insensitive' } },
        { venue: { contains: search, mode: 'insensitive' } },
      ];
    }

    const [events, totalItems] = await Promise.all([
      this.prisma.event.findMany({
        where,
        select: {
          id: true,
          name: true,
          slug: true,
          description: true,
          venue: true,
          startAt: true,
          endAt: true,
          expectedCount: true,
          status: true,
          rejectionReason: true,
          reviewedAt: true,
          createdAt: true,
          organiser: {
            select: {
              id: true,
              name: true,
              organisation: true,
              email: true,
            },
          },
          _count: {
            select: { attendees: true },
          },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: pageSize,
      }),
      this.prisma.event.count({ where }),
    ]);

    const data = events.map((ev) => ({
      id: ev.id,
      name: ev.name,
      slug: ev.slug,
      description: ev.description,
      venue: ev.venue,
      startAt: ev.startAt,
      endAt: ev.endAt,
      expectedCount: ev.expectedCount,
      status: ev.status,
      rejectionReason: ev.rejectionReason,
      reviewedAt: ev.reviewedAt,
      createdAt: ev.createdAt,
      attendeeCount: ev._count.attendees,
      organiser: ev.organiser,
    }));

    return {
      data,
      meta: {
        page,
        pageSize,
        totalItems,
        totalPages: Math.max(1, Math.ceil(totalItems / pageSize)),
      },
    };
  }

  async getEvent(eventId: string) {
    const event = await this.prisma.event.findUnique({
      where: { id: eventId },
      select: {
        id: true,
        name: true,
        slug: true,
        shortHash: true,
        description: true,
        venue: true,
        venueMapUrl: true,
        expectedCount: true,
        brandLogoUrl: true,
        brandPrimary: true,
        brandSecondary: true,
        bannerUrl: true,
        qrUrl: true,
        status: true,
        rejectionReason: true,
        reviewedAt: true,
        startAt: true,
        endAt: true,
        createdAt: true,
        updatedAt: true,
        organiser: {
          select: {
            id: true,
            name: true,
            organisation: true,
            email: true,
            mobile: true,
            status: true,
          },
        },
        _count: {
          select: {
            attendees: true,
            connections: true,
            announcements: true,
          },
        },
      },
    });

    if (!event) {
      throw new NotFoundException(`Event with id ${eventId} not found`);
    }

    return {
      ...event,
      attendeeCount: event._count.attendees,
      connectionCount: event._count.connections,
      announcementCount: event._count.announcements,
      _count: undefined,
    };
  }

  async deleteEvent(
    eventId: string,
    adminId: string,
    ip: string,
    userAgent: string,
  ) {
    const event = await this.prisma.event.findUnique({
      where: { id: eventId },
      select: {
        id: true,
        name: true,
        status: true,
        organiserId: true,
        _count: {
          select: {
            attendees: true,
            connections: true,
          },
        },
      },
    });

    if (!event) {
      throw new NotFoundException(`Event with id ${eventId} not found`);
    }

    if (event.status !== 'DELETED') {
      throw new BadRequestException(
        'Only events already in DELETED status can be hard-deleted. Archive the event first.',
      );
    }

    await this.prisma.auditLog.create({
      data: {
        actorId: null,
        actorRole: 'SUPER_ADMIN',
        action: 'hard_delete_event',
        entityType: 'event',
        entityId: eventId,
        metadata: {
          adminId,
          eventName: event.name,
          organiserId: event.organiserId,
          attendeeCount: event._count.attendees,
          connectionCount: event._count.connections,
        },
        ip,
        userAgent,
      },
    });

    await this.prisma.event.delete({
      where: { id: eventId },
    });

    this.logger.warn(
      `Event ${eventId} ("${event.name}") hard-deleted by ${adminId}`,
    );

    return {
      message: `Event "${event.name}" has been permanently deleted along with all related data.`,
      deletedEventId: eventId,
    };
  }

  // ──────────────────────────────────────────────
  // Attendees Global Directory
  // ──────────────────────────────────────────────

  private buildAttendeeWhere(filter: {
    eventId?: string;
    industry?: string;
    role?: string;
    search?: string;
    fromDate?: string;
    toDate?: string;
  }): Record<string, unknown> {
    const where: Record<string, unknown> = {};
    if (filter.eventId && filter.eventId !== 'ALL') {
      where.eventId = filter.eventId;
    }
    if (filter.industry && filter.industry !== 'ALL') {
      where.industry = { equals: filter.industry, mode: 'insensitive' };
    }
    if (filter.role && filter.role !== 'ALL') {
      where.role = filter.role;
    }
    if (filter.fromDate || filter.toDate) {
      const range: Record<string, Date> = {};
      if (filter.fromDate) {
        const d = new Date(`${filter.fromDate}T00:00:00.000Z`);
        if (!Number.isNaN(d.getTime())) range.gte = d;
      }
      if (filter.toDate) {
        const d = new Date(`${filter.toDate}T23:59:59.999Z`);
        if (!Number.isNaN(d.getTime())) range.lte = d;
      }
      if (Object.keys(range).length > 0) {
        where.registeredAt = range;
      }
    }
    if (filter.search?.trim()) {
      const q = filter.search.trim();
      where.OR = [
        { firstName: { contains: q, mode: 'insensitive' } },
        { lastName: { contains: q, mode: 'insensitive' } },
        { email: { contains: q, mode: 'insensitive' } },
        { phone: { contains: q, mode: 'insensitive' } },
        { company: { contains: q, mode: 'insensitive' } },
        { designation: { contains: q, mode: 'insensitive' } },
        { industry: { contains: q, mode: 'insensitive' } },
        { city: { contains: q, mode: 'insensitive' } },
      ];
    }
    return where;
  }

  async listAttendees(
    params: PaginationParams & {
      eventId?: string;
      industry?: string;
      role?: string;
      search?: string;
      fromDate?: string;
      toDate?: string;
    },
  ) {
    const { page, pageSize } = params;
    const skip = (page - 1) * pageSize;

    const where = this.buildAttendeeWhere(params);
    const scopeWithoutIndustry = this.buildAttendeeWhere({
      ...params,
      industry: undefined,
    });

    const [rows, totalItems, industryGroups] = await Promise.all([
      this.prisma.attendee.findMany({
        where,
        select: {
          id: true,
          eventId: true,
          firstName: true,
          lastName: true,
          email: true,
          phone: true,
          designation: true,
          company: true,
          businessType: true,
          industry: true,
          city: true,
          role: true,
          isPaused: true,
          consentGiven: true,
          profileCompleted: true,
          profileViewCount: true,
          registeredAt: true,
          event: {
            select: {
              id: true,
              name: true,
              venue: true,
              status: true,
            },
          },
        },
        orderBy: { registeredAt: 'desc' },
        skip,
        take: pageSize,
      }),
      this.prisma.attendee.count({ where }),
      this.prisma.attendee.groupBy({
        by: ['industry'],
        where: scopeWithoutIndustry,
        _count: { _all: true },
      }),
    ]);

    const industries = industryGroups
      .filter((g) => g.industry && g.industry.trim().length > 0)
      .map((g) => ({ industry: g.industry, count: g._count._all }))
      .sort((a, b) => b.count - a.count);

    return {
      data: rows.map((r) => ({
        ...r,
        fullName: `${r.firstName} ${r.lastName}`.trim(),
        eventName: r.event.name,
      })),
      industries,
      meta: {
        page,
        pageSize,
        totalItems,
        totalPages: Math.max(1, Math.ceil(totalItems / pageSize)),
      },
    };
  }

  async updateAttendeeRole(
    attendeeId: string,
    role: AttendeeRole,
    adminId: string,
    ip: string,
    userAgent: string,
  ) {
    const attendee = await this.prisma.attendee.findUnique({
      where: { id: attendeeId },
      select: { id: true, firstName: true, lastName: true, email: true, role: true, eventId: true },
    });
    if (!attendee) {
      throw new NotFoundException(`Attendee with id ${attendeeId} not found`);
    }

    const updated = await this.prisma.attendee.update({
      where: { id: attendeeId },
      data: { role },
      select: { id: true, role: true },
    });

    await this.prisma.auditLog.create({
      data: {
        actorId: null,
        actorRole: 'SUPER_ADMIN',
        action: 'update_attendee_role',
        entityType: 'attendee',
        entityId: attendeeId,
        metadata: {
          adminId,
          attendeeEmail: attendee.email,
          previousRole: attendee.role,
          newRole: role,
          eventId: attendee.eventId,
        },
        ip,
        userAgent,
      },
    });

    return updated;
  }

  async updateAttendeePause(
    attendeeId: string,
    isPaused: boolean,
    adminId: string,
    ip: string,
    userAgent: string,
  ) {
    const attendee = await this.prisma.attendee.findUnique({
      where: { id: attendeeId },
      select: { id: true, email: true, isPaused: true, eventId: true },
    });
    if (!attendee) {
      throw new NotFoundException(`Attendee with id ${attendeeId} not found`);
    }

    const updated = await this.prisma.attendee.update({
      where: { id: attendeeId },
      data: { isPaused },
      select: { id: true, isPaused: true },
    });

    await this.prisma.auditLog.create({
      data: {
        actorId: null,
        actorRole: 'SUPER_ADMIN',
        action: isPaused ? 'pause_attendee' : 'unpause_attendee',
        entityType: 'attendee',
        entityId: attendeeId,
        metadata: {
          adminId,
          attendeeEmail: attendee.email,
          isPaused,
          eventId: attendee.eventId,
        },
        ip,
        userAgent,
      },
    });

    return updated;
  }

  async updateAttendee(
    attendeeId: string,
    dto: {
      firstName?: string;
      lastName?: string;
      email?: string;
      phone?: string;
      company?: string;
      designation?: string;
      industry?: string;
      city?: string;
      role?: AttendeeRole;
      isPaused?: boolean;
    },
    adminId: string,
    ip: string,
    userAgent: string,
  ) {
    const attendee = await this.prisma.attendee.findUnique({
      where: { id: attendeeId },
    });
    if (!attendee) {
      throw new NotFoundException(`Attendee with id ${attendeeId} not found`);
    }

    const data: Record<string, unknown> = {};
    if (dto.firstName !== undefined) data.firstName = dto.firstName.trim();
    if (dto.lastName !== undefined) data.lastName = dto.lastName.trim();
    if (dto.email !== undefined) data.email = dto.email.trim().toLowerCase();
    if (dto.phone !== undefined) data.phone = dto.phone.trim();
    if (dto.company !== undefined) data.company = dto.company.trim();
    if (dto.designation !== undefined) data.designation = dto.designation.trim();
    if (dto.industry !== undefined) data.industry = dto.industry.trim();
    if (dto.city !== undefined) data.city = dto.city.trim();
    if (dto.role !== undefined) data.role = dto.role;
    if (dto.isPaused !== undefined) data.isPaused = dto.isPaused;

    const updated = await this.prisma.attendee.update({
      where: { id: attendeeId },
      data,
    });

    await this.prisma.auditLog.create({
      data: {
        actorId: null,
        actorRole: 'SUPER_ADMIN',
        action: 'update_attendee_data',
        entityType: 'attendee',
        entityId: attendeeId,
        metadata: { adminId, updatedFields: Object.keys(data), email: updated.email },
        ip,
        userAgent,
      },
    });

    return updated;
  }

  async deleteAttendee(
    attendeeId: string,
    adminId: string,
    ip: string,
    userAgent: string,
  ) {
    const attendee = await this.prisma.attendee.findUnique({
      where: { id: attendeeId },
      select: { id: true, firstName: true, lastName: true, email: true, eventId: true },
    });
    if (!attendee) {
      throw new NotFoundException(`Attendee with id ${attendeeId} not found`);
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.connectionRequest.deleteMany({
        where: { OR: [{ senderId: attendeeId }, { receiverId: attendeeId }] },
      });
      await tx.chatMessage.deleteMany({ where: { senderId: attendeeId } });
      await tx.conversation.deleteMany({
        where: { OR: [{ participantAId: attendeeId }, { participantBId: attendeeId }] },
      });
      await tx.profileView.deleteMany({
        where: { OR: [{ viewerId: attendeeId }, { viewedId: attendeeId }] },
      });
      await tx.connectionNote.deleteMany({ where: { authorId: attendeeId } });
      await tx.matchScore.deleteMany({
        where: { OR: [{ attendeeId }, { targetId: attendeeId }] },
      });
      await tx.activity.deleteMany({ where: { attendeeId } });
      await tx.attendee.delete({ where: { id: attendeeId } });
    });

    await this.prisma.auditLog.create({
      data: {
        actorId: null,
        actorRole: 'SUPER_ADMIN',
        action: 'delete_attendee',
        entityType: 'attendee',
        entityId: attendeeId,
        metadata: {
          adminId,
          email: attendee.email,
          fullName: `${attendee.firstName} ${attendee.lastName}`.trim(),
          eventId: attendee.eventId,
        },
        ip,
        userAgent,
      },
    });

    return { deletedId: attendeeId, message: 'Attendee removed successfully.' };
  }

  async updateOrganiser(
    organiserId: string,
    dto: { name?: string; organisation?: string; email?: string; mobile?: string },
    adminId: string,
    ip: string,
    userAgent: string,
  ) {
    const org = await this.prisma.organiser.findUnique({
      where: { id: organiserId },
    });
    if (!org) {
      throw new NotFoundException(`Organiser with id ${organiserId} not found`);
    }

    const data: Record<string, unknown> = {};
    if (dto.name !== undefined) data.name = dto.name.trim();
    if (dto.organisation !== undefined) data.organisation = dto.organisation.trim();
    if (dto.email !== undefined) data.email = dto.email.trim().toLowerCase();
    if (dto.mobile !== undefined) data.mobile = dto.mobile.trim();

    const updated = await this.prisma.organiser.update({
      where: { id: organiserId },
      data,
    });

    // Keep unified users row synced if linked
    await this.prisma
      .$executeRawUnsafe(
        `UPDATE users
         SET full_name = COALESCE($1, full_name),
             mobile = COALESCE($2, mobile),
             updated_at = NOW()
         WHERE organiser_id = $3`,
        dto.name?.trim() ?? null,
        dto.mobile?.trim() ?? null,
        organiserId,
      )
      .catch(() => {});

    await this.prisma.auditLog.create({
      data: {
        actorId: null,
        actorRole: 'SUPER_ADMIN',
        action: 'update_organiser_data',
        entityType: 'organiser',
        entityId: organiserId,
        metadata: { adminId, updatedFields: Object.keys(data), email: updated.email },
        ip,
        userAgent,
      },
    });

    return updated;
  }

  async deleteOrganiser(
    organiserId: string,
    adminId: string,
    ip: string,
    userAgent: string,
  ) {
    const org = await this.prisma.organiser.findUnique({
      where: { id: organiserId },
      include: { _count: { select: { events: true } } },
    });
    if (!org) {
      throw new NotFoundException(`Organiser with id ${organiserId} not found`);
    }

    if (org._count.events > 0) {
      throw new BadRequestException(
        `This organiser owns ${org._count.events} event(s). Archive/delete their events or suspend the organiser instead.`,
      );
    }

    await this.prisma.$transaction(async (tx) => {
      // Revoke organiser capability on unified user account (keeps attendee account intact!)
      await tx.$executeRawUnsafe(
        `UPDATE users
         SET can_organise = false,
             organiser_id = NULL,
             default_portal = CASE WHEN is_admin THEN 'ADMIN'::"DefaultPortal" ELSE 'ATTENDEE'::"DefaultPortal" END,
             updated_at = NOW()
         WHERE organiser_id = $1`,
        organiserId,
      );
      await tx.auditLog.updateMany({
        where: { actorId: organiserId },
        data: { actorId: null },
      });
      await tx.supportTicket.deleteMany({ where: { organiserId } });
      await tx.announcement.deleteMany({ where: { organiserId } });
      await tx.organiser.delete({ where: { id: organiserId } });
    });

    await this.prisma.auditLog.create({
      data: {
        actorId: null,
        actorRole: 'SUPER_ADMIN',
        action: 'delete_organiser',
        entityType: 'organiser',
        entityId: organiserId,
        metadata: { adminId, email: org.email, organisation: org.organisation },
        ip,
        userAgent,
      },
    });

    return { deletedId: organiserId, message: 'Organiser removed successfully.' };
  }

  // ──────────────────────────────────────────────
  // Deletion Requests
  // ──────────────────────────────────────────────

  async listDeletionRequests(
    params: PaginationParams,
  ): Promise<PaginatedResult<Record<string, unknown>>> {
    const { page, pageSize } = params;
    const skip = (page - 1) * pageSize;

    const where = { status: 'PENDING' as DeletionRequestStatus };

    const [requests, totalItems] = await Promise.all([
      this.prisma.dataDeletionRequest.findMany({
        where,
        select: {
          id: true,
          requesterEmail: true,
          eventId: true,
          reason: true,
          status: true,
          requestedAt: true,
          event: {
            select: {
              id: true,
              name: true,
              organiser: {
                select: {
                  id: true,
                  name: true,
                  organisation: true,
                },
              },
            },
          },
        },
        orderBy: { requestedAt: 'asc' },
        skip,
        take: pageSize,
      }),
      this.prisma.dataDeletionRequest.count({ where }),
    ]);

    return {
      data: requests,
      meta: {
        page,
        pageSize,
        totalItems,
        totalPages: Math.max(1, Math.ceil(totalItems / pageSize)),
      },
    };
  }

  async approveDeletionRequest(
    requestId: string,
    adminId: string,
    ip: string,
    userAgent: string,
  ) {
    const request = await this.prisma.dataDeletionRequest.findUnique({
      where: { id: requestId },
      include: { event: true },
    });

    if (!request) {
      throw new NotFoundException(
        `Deletion request with id ${requestId} not found`,
      );
    }

    if (request.status !== 'PENDING') {
      throw new BadRequestException(
        `Deletion request is already in ${request.status} status`,
      );
    }

    const now = new Date();

    if (request.eventId) {
      await this.prisma.$transaction(async (tx) => {
        await tx.event.update({
          where: { id: request.eventId! },
          data: { status: 'DELETED' },
        });

        await tx.dataDeletionRequest.update({
          where: { id: requestId },
          data: {
            status: 'APPROVED',
            processedAt: now,
            processedBy: adminId,
          },
        });
      });

      await this.prisma.auditLog.create({
        data: {
          actorId: null,
          actorRole: 'SUPER_ADMIN',
          action: 'approve_event_deletion',
          entityType: 'data_deletion_request',
          entityId: requestId,
          metadata: {
            adminId,
            requestId,
            requesterEmail: request.requesterEmail,
            eventId: request.eventId,
            eventName: request.event?.name,
            deletionType: 'event',
          },
          ip,
          userAgent,
        },
      });

      this.logger.log(
        `Deletion request ${requestId} approved — event ${request.eventId} marked as DELETED`,
      );
    } else {
      const attendees = await this.prisma.attendee.findMany({
        where: { email: request.requesterEmail },
      });

      if (attendees.length === 0) {
        throw new NotFoundException(
          `No attendee found with email ${request.requesterEmail}`,
        );
      }

      await this.prisma.$transaction(async (tx) => {
        for (const attendee of attendees) {
          await tx.attendee.update({
            where: { id: attendee.id },
            data: {
              firstName: '[DELETED]',
              lastName: '[DELETED]',
              email: `[DELETED]-${attendee.id}`,
              phone: '[DELETED]',
              address: null,
              profilePhotoUrl: null,
              companyLogoUrl: null,
            },
          });
        }

        await tx.dataDeletionRequest.update({
          where: { id: requestId },
          data: {
            status: 'APPROVED',
            processedAt: now,
            processedBy: adminId,
          },
        });
      });

      await this.prisma.auditLog.create({
        data: {
          actorId: null,
          actorRole: 'SUPER_ADMIN',
          action: 'approve_attendee_data_deletion',
          entityType: 'data_deletion_request',
          entityId: requestId,
          metadata: {
            adminId,
            requestId,
            requesterEmail: request.requesterEmail,
            deletionType: 'attendee_data',
            affectedAttendeeCount: attendees.length,
          },
          ip,
          userAgent,
        },
      });

      this.logger.log(
        `Deletion request ${requestId} approved — attendee data for ${request.requesterEmail} anonymised (${attendees.length} record(s))`,
      );
    }

    return {
      id: requestId,
      status: 'APPROVED',
      processedAt: now,
      processedBy: adminId,
    };
  }

  async rejectDeletionRequest(
    requestId: string,
    reason: string,
    adminId: string,
    ip: string,
    userAgent: string,
  ) {
    const request = await this.prisma.dataDeletionRequest.findUnique({
      where: { id: requestId },
    });

    if (!request) {
      throw new NotFoundException(
        `Deletion request with id ${requestId} not found`,
      );
    }

    if (request.status !== 'PENDING') {
      throw new BadRequestException(
        `Deletion request is already in ${request.status} status`,
      );
    }

    const now = new Date();

    await this.prisma.$transaction(async (tx) => {
      await tx.dataDeletionRequest.update({
        where: { id: requestId },
        data: {
          status: 'REJECTED',
          reason: reason || request.reason,
          processedAt: now,
          processedBy: adminId,
        },
      });
    });

    await this.prisma.auditLog.create({
      data: {
        actorId: null,
        actorRole: 'SUPER_ADMIN',
        action: 'reject_deletion_request',
        entityType: 'data_deletion_request',
        entityId: requestId,
        metadata: {
          adminId,
          requestId,
          requesterEmail: request.requesterEmail,
          rejectionReason: reason,
        },
        ip,
        userAgent,
      },
    });

    this.logger.log(
      `Deletion request ${requestId} rejected by ${adminId}: ${reason}`,
    );

    return {
      id: requestId,
      status: 'REJECTED',
      reason,
      processedAt: now,
      processedBy: adminId,
    };
  }

  // ──────────────────────────────────────────────
  // Platform Settings (singleton persisted in DB)
  // ──────────────────────────────────────────────

  private async ensurePlatformSettingsTable(): Promise<void> {
    if (this.platformSettingsReady) return;
    await this.prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "platform_settings" (
        "id" TEXT NOT NULL DEFAULT 'default',
        "platform_name" TEXT NOT NULL DEFAULT 'VIMS Event Networking',
        "support_email" TEXT NOT NULL DEFAULT 'admin@vims-enterprise.com',
        "retention_months" INTEGER NOT NULL DEFAULT 12,
        "allow_organiser_self_signup" BOOLEAN NOT NULL DEFAULT true,
        "card_to_card_qr_enabled" BOOLEAN NOT NULL DEFAULT false,
        "cross_event_networking_enabled" BOOLEAN NOT NULL DEFAULT false,
        "multi_language_enabled" BOOLEAN NOT NULL DEFAULT false,
        "updated_by_admin_id" TEXT,
        "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "platform_settings_pkey" PRIMARY KEY ("id")
      );
    `);
    this.platformSettingsReady = true;
  }

  async getPlatformSettings() {
    await this.ensurePlatformSettingsTable();
    await this.prisma.$executeRawUnsafe(
      `INSERT INTO "platform_settings" ("id") VALUES ('default') ON CONFLICT ("id") DO NOTHING`,
    );
    const rows = await this.prisma.$queryRawUnsafe<
      Array<{
        id: string;
        platformName: string;
        supportEmail: string;
        retentionMonths: number;
        allowOrganiserSelfSignup: boolean;
        cardToCardQrEnabled: boolean;
        crossEventNetworkingEnabled: boolean;
        multiLanguageEnabled: boolean;
        updatedByAdminId: string | null;
        createdAt: Date;
        updatedAt: Date;
      }>
    >(`
      SELECT
        "id",
        "platform_name" AS "platformName",
        "support_email" AS "supportEmail",
        "retention_months" AS "retentionMonths",
        "allow_organiser_self_signup" AS "allowOrganiserSelfSignup",
        "card_to_card_qr_enabled" AS "cardToCardQrEnabled",
        "cross_event_networking_enabled" AS "crossEventNetworkingEnabled",
        "multi_language_enabled" AS "multiLanguageEnabled",
        "updated_by_admin_id" AS "updatedByAdminId",
        "created_at" AS "createdAt",
        "updated_at" AS "updatedAt"
      FROM "platform_settings"
      WHERE "id" = 'default'
      LIMIT 1
    `);
    return rows[0];
  }

  async updatePlatformSettings(
    dto: UpdatePlatformSettingsInput,
    adminId: string,
    ip: string,
    userAgent: string,
  ) {
    const current = await this.getPlatformSettings();

    const nextPlatformName = dto.platformName !== undefined ? dto.platformName.trim() : current.platformName;
    const nextSupportEmail = dto.supportEmail !== undefined ? dto.supportEmail.trim() : current.supportEmail;
    const nextRetentionMonths = dto.retentionMonths !== undefined ? dto.retentionMonths : current.retentionMonths;
    const nextAllowSelfSignup =
      dto.allowOrganiserSelfSignup !== undefined
        ? dto.allowOrganiserSelfSignup
        : current.allowOrganiserSelfSignup;
    const nextCardToCard =
      dto.cardToCardQrEnabled !== undefined ? dto.cardToCardQrEnabled : current.cardToCardQrEnabled;
    const nextCrossEvent =
      dto.crossEventNetworkingEnabled !== undefined
        ? dto.crossEventNetworkingEnabled
        : current.crossEventNetworkingEnabled;
    const nextMultiLang =
      dto.multiLanguageEnabled !== undefined
        ? dto.multiLanguageEnabled
        : current.multiLanguageEnabled;

    await this.prisma.$executeRaw`
      UPDATE "platform_settings"
      SET
        "platform_name" = ${nextPlatformName},
        "support_email" = ${nextSupportEmail},
        "retention_months" = ${nextRetentionMonths},
        "allow_organiser_self_signup" = ${nextAllowSelfSignup},
        "card_to_card_qr_enabled" = ${nextCardToCard},
        "cross_event_networking_enabled" = ${nextCrossEvent},
        "multi_language_enabled" = ${nextMultiLang},
        "updated_by_admin_id" = ${adminId},
        "updated_at" = NOW()
      WHERE "id" = 'default'
    `;

    const updated = await this.getPlatformSettings();

    await this.prisma.auditLog.create({
      data: {
        actorId: null,
        actorRole: 'SUPER_ADMIN',
        action: 'update_platform_settings',
        entityType: 'platform_settings',
        entityId: 'default',
        metadata: {
          adminId,
          changes: JSON.parse(JSON.stringify(dto)) as Prisma.InputJsonValue,
        },
        ip,
        userAgent,
      },
    });

    this.logger.log(`Platform settings updated by Super Admin ${adminId}`);
    return updated;
  }

  // ──────────────────────────────────────────────
  // User Management (Unified Users)
  // ──────────────────────────────────────────────

  async listUsers(params: PaginationParams & { status?: string; role?: string; search?: string }) {
    const { page, pageSize, status, role, search } = params;
    const offset = (page - 1) * pageSize;
    const statusFilter = status && ['ACTIVE', 'BLOCKED', 'SUSPENDED'].includes(status) ? status : null;
    const roleFilter = role && ['ATTENDEE', 'ORGANISER', 'ADMIN'].includes(role) ? role : null;
    const searchPattern = search?.trim() ? `%${search.trim()}%` : null;

    const rows = await this.prisma.$queryRawUnsafe<
      Array<{
        id: string;
        full_name: string;
        email: string;
        mobile: string | null;
        admin_login_id: string | null;
        status: string;
        blocked_reason: string | null;
        email_verified_at: Date | null;
        can_attend: boolean;
        can_organise: boolean;
        is_admin: boolean;
        default_portal: string;
        organiser_id: string | null;
        last_login_at: Date | null;
        created_at: Date;
        event_count: bigint;
        attended_count: bigint;
      }>
    >(
      `SELECT u.id, u.full_name, u.email, u.mobile, u.admin_login_id,
              u.status::text AS status, u.blocked_reason, u.email_verified_at,
              u.can_attend, u.can_organise, u.is_admin, u.default_portal::text AS default_portal,
              u.organiser_id, u.last_login_at, u.created_at,
              (SELECT COUNT(*) FROM events e WHERE e.owner_user_id = u.id OR (u.organiser_id IS NOT NULL AND e.organiser_id = u.organiser_id)) AS event_count,
              (SELECT COUNT(*) FROM attendees a WHERE a.user_id = u.id) AS attended_count
       FROM users u
       WHERE ($1::text IS NULL OR u.status::text = $1)
         AND (
           $2::text IS NULL
           OR ($2 = 'ADMIN' AND u.is_admin = true)
           OR ($2 = 'ORGANISER' AND u.can_organise = true)
           OR ($2 = 'ATTENDEE' AND u.is_admin = false AND u.can_organise = false)
         )
         AND (
           $3::text IS NULL
           OR u.full_name ILIKE $3
           OR u.email ILIKE $3
           OR COALESCE(u.mobile, '') ILIKE $3
           OR COALESCE(u.admin_login_id, '') ILIKE $3
         )
       ORDER BY u.created_at DESC
       LIMIT $4 OFFSET $5`,
      statusFilter,
      roleFilter,
      searchPattern,
      pageSize,
      offset,
    );

    const countRows = await this.prisma.$queryRawUnsafe<Array<{ total: bigint }>>(
      `SELECT COUNT(*) AS total
       FROM users u
       WHERE ($1::text IS NULL OR u.status::text = $1)
         AND (
           $2::text IS NULL
           OR ($2 = 'ADMIN' AND u.is_admin = true)
           OR ($2 = 'ORGANISER' AND u.can_organise = true)
           OR ($2 = 'ATTENDEE' AND u.is_admin = false AND u.can_organise = false)
         )
         AND (
           $3::text IS NULL
           OR u.full_name ILIKE $3
           OR u.email ILIKE $3
           OR COALESCE(u.mobile, '') ILIKE $3
           OR COALESCE(u.admin_login_id, '') ILIKE $3
         )`,
      statusFilter,
      roleFilter,
      searchPattern,
    );

    const totalItems = Number(countRows[0]?.total ?? 0);

    return {
      data: rows.map((u) => ({
        id: u.id,
        fullName: u.full_name,
        email: u.email,
        mobile: u.mobile,
        adminLoginId: u.admin_login_id,
        status: u.status,
        blockedReason: u.blocked_reason,
        emailVerified: Boolean(u.email_verified_at),
        capabilities: {
          attendee: u.can_attend,
          organiser: u.can_organise,
          admin: u.is_admin,
        },
        defaultPortal: u.default_portal,
        organiserId: u.organiser_id,
        ownedEventCount: Number(u.event_count),
        attendedEventCount: Number(u.attended_count),
        lastLoginAt: u.last_login_at,
        createdAt: u.created_at,
      })),
      meta: {
        page,
        pageSize,
        totalItems,
        totalPages: Math.max(1, Math.ceil(totalItems / pageSize)),
      },
    };
  }

  async blockUser(
    userId: string,
    reason: string,
    adminUserId: string,
    ip: string,
    userAgent: string,
  ) {
    if (userId === adminUserId) {
      throw new BadRequestException('You cannot block your own active admin account.');
    }

    const rows = await this.prisma.$queryRawUnsafe<
      Array<{ id: string; email: string; organiser_id: string | null; super_admin_id: string | null }>
    >(`SELECT id, email, organiser_id, super_admin_id FROM users WHERE id = $1 LIMIT 1`, userId);
    const target = rows[0];
    if (!target) throw new NotFoundException(`User ${userId} not found`);

    await this.prisma.$executeRawUnsafe(
      `UPDATE users SET status = 'BLOCKED'::"AccountStatus", blocked_reason = $1, updated_at = NOW() WHERE id = $2`,
      reason.trim() || 'Blocked by administrator.',
      userId,
    );

    if (target.organiser_id) {
      await this.prisma.organiser
        .update({ where: { id: target.organiser_id }, data: { status: 'SUSPENDED' } })
        .catch(() => {});
    }

    await this.prisma.refreshToken.updateMany({
      where: {
        OR: [{ userId }, { userId: target.organiser_id ?? '' }, { userId: target.super_admin_id ?? '' }],
        revokedAt: null,
      },
      data: { revokedAt: new Date() },
    });

    await this.prisma.auditLog.create({
      data: {
        actorId: null,
        actorRole: 'SUPER_ADMIN',
        action: 'block_user',
        entityType: 'user',
        entityId: userId,
        metadata: { adminId: adminUserId, userEmail: target.email, reason: reason.trim() },
        ip,
        userAgent,
      },
    });

    return { id: userId, status: 'BLOCKED', blockedReason: reason.trim() };
  }

  async unblockUser(userId: string, adminUserId: string, ip: string, userAgent: string) {
    const rows = await this.prisma.$queryRawUnsafe<
      Array<{ id: string; email: string; organiser_id: string | null }>
    >(`SELECT id, email, organiser_id FROM users WHERE id = $1 LIMIT 1`, userId);
    const target = rows[0];
    if (!target) throw new NotFoundException(`User ${userId} not found`);

    await this.prisma.$executeRawUnsafe(
      `UPDATE users SET status = 'ACTIVE'::"AccountStatus", blocked_reason = NULL, updated_at = NOW() WHERE id = $1`,
      userId,
    );

    if (target.organiser_id) {
      await this.prisma.organiser
        .update({ where: { id: target.organiser_id }, data: { status: 'ACTIVE' } })
        .catch(() => {});
    }

    await this.prisma.auditLog.create({
      data: {
        actorId: null,
        actorRole: 'SUPER_ADMIN',
        action: 'unblock_user',
        entityType: 'user',
        entityId: userId,
        metadata: { adminId: adminUserId, userEmail: target.email },
        ip,
        userAgent,
      },
    });

    return { id: userId, status: 'ACTIVE' };
  }

  // ──────────────────────────────────────────────
  // Organiser Application Approval / Rejection
  // ──────────────────────────────────────────────

  async listOrganiserApplications(
    params: PaginationParams & { status?: string; search?: string },
  ) {
    const { page, pageSize, status, search } = params;
    const offset = (page - 1) * pageSize;
    const statusFilter = status && ['PENDING', 'APPROVED', 'REJECTED'].includes(status) ? status : null;
    const searchPattern = search?.trim() ? `%${search.trim()}%` : null;

    const rows = await this.prisma.$queryRawUnsafe<
      Array<{
        id: string;
        user_id: string;
        organisation: string;
        contact_email: string;
        contact_mobile: string;
        website_url: string | null;
        description: string | null;
        status: string;
        rejection_reason: string | null;
        reviewed_at: Date | null;
        created_at: Date;
        user_full_name: string;
        user_email: string;
        user_mobile: string | null;
        user_status: string;
      }>
    >(
      `SELECT oa.id, oa.user_id, oa.organisation, oa.contact_email, oa.contact_mobile,
              oa.website_url, oa.description, oa.status::text AS status,
              oa.rejection_reason, oa.reviewed_at, oa.created_at,
              u.full_name AS user_full_name, u.email AS user_email, u.mobile AS user_mobile,
              u.status::text AS user_status
       FROM organiser_applications oa
       JOIN users u ON u.id = oa.user_id
       WHERE ($1::text IS NULL OR oa.status::text = $1)
         AND (
           $2::text IS NULL
           OR oa.organisation ILIKE $2
           OR u.full_name ILIKE $2
           OR u.email ILIKE $2
           OR oa.contact_email ILIKE $2
         )
       ORDER BY CASE WHEN oa.status = 'PENDING' THEN 0 ELSE 1 END, oa.created_at DESC
       LIMIT $3 OFFSET $4`,
      statusFilter,
      searchPattern,
      pageSize,
      offset,
    );

    const countRows = await this.prisma.$queryRawUnsafe<Array<{ total: bigint }>>(
      `SELECT COUNT(*) AS total
       FROM organiser_applications oa
       JOIN users u ON u.id = oa.user_id
       WHERE ($1::text IS NULL OR oa.status::text = $1)
         AND (
           $2::text IS NULL
           OR oa.organisation ILIKE $2
           OR u.full_name ILIKE $2
           OR u.email ILIKE $2
           OR oa.contact_email ILIKE $2
         )`,
      statusFilter,
      searchPattern,
    );

    const totalItems = Number(countRows[0]?.total ?? 0);

    return {
      data: rows.map((r) => ({
        id: r.id,
        userId: r.user_id,
        organisation: r.organisation,
        organisationName: r.organisation,
        contactName: r.user_full_name,
        contactEmail: r.contact_email,
        contactMobile: r.contact_mobile,
        websiteUrl: r.website_url,
        website: r.website_url,
        description: r.description,
        notes: r.description,
        eventTypes: null,
        expectedScale: null,
        status: r.status,
        rejectionReason: r.rejection_reason,
        reviewedAt: r.reviewed_at,
        createdAt: r.created_at,
        applicant: {
          id: r.user_id,
          fullName: r.user_full_name,
          email: r.user_email,
          mobile: r.user_mobile,
          status: r.user_status,
        },
        user: {
          fullName: r.user_full_name,
          email: r.user_email,
          mobile: r.user_mobile,
          status: r.user_status,
        },
      })),
      meta: {
        page,
        pageSize,
        totalItems,
        totalPages: Math.max(1, Math.ceil(totalItems / pageSize)),
      },
    };
  }

  async approveOrganiserApplication(
    appId: string,
    adminUserId: string,
    ip: string,
    userAgent: string,
  ) {
    const appRows = await this.prisma.$queryRawUnsafe<
      Array<{
        id: string;
        user_id: string;
        organisation: string;
        contact_email: string;
        contact_mobile: string;
        status: string;
      }>
    >(
      `SELECT id, user_id, organisation, contact_email, contact_mobile, status::text AS status
       FROM organiser_applications WHERE id = $1 LIMIT 1`,
      appId,
    );

    const app = appRows[0];
    if (!app) throw new NotFoundException('Organiser application not found');
    if (app.status !== 'PENDING') {
      throw new BadRequestException(`Application is already ${app.status}`);
    }

    const userRows = await this.prisma.$queryRawUnsafe<
      Array<{
        id: string;
        full_name: string;
        email: string;
        mobile: string | null;
        password_hash: string | null;
        organiser_id: string | null;
        is_admin: boolean;
      }>
    >(
      `SELECT id, full_name, email, mobile, password_hash, organiser_id, is_admin
       FROM users WHERE id = $1 LIMIT 1`,
      app.user_id,
    );
    const applicant = userRows[0];
    if (!applicant) throw new NotFoundException('Applicant user account not found');

    // Create or link the Organiser profile for this stable userId
    let organiserId = applicant.organiser_id;
    if (!organiserId) {
      const existingOrg = await this.prisma.organiser.findUnique({
        where: { email: applicant.email.toLowerCase() },
        select: { id: true },
      });
      if (existingOrg) {
        organiserId = existingOrg.id;
        await this.prisma.organiser.update({
          where: { id: organiserId },
          data: {
            organisation: app.organisation,
            mobile: app.contact_mobile || applicant.mobile || '',
            status: 'ACTIVE',
            emailVerifiedAt: new Date(),
          },
        });
      } else {
        const createdOrg = await this.prisma.organiser.create({
          data: {
            name: applicant.full_name,
            organisation: app.organisation,
            email: applicant.email.toLowerCase(),
            mobile: app.contact_mobile || applicant.mobile || '',
            passwordHash:
              applicant.password_hash ?? (await bcrypt.hash(crypto.randomBytes(16).toString('hex'), 10)),
            status: 'ACTIVE',
            emailVerifiedAt: new Date(),
          },
        });
        organiserId = createdOrg.id;
      }
      await this.prisma.$executeRawUnsafe(
        `UPDATE organisers SET user_id = $1 WHERE id = $2`,
        applicant.id,
        organiserId,
      );
    }

    const nextPortal = applicant.is_admin ? 'ADMIN' : 'ORGANISER';
    await this.prisma.$executeRawUnsafe(
      `UPDATE users
       SET can_attend = true,
           can_organise = true,
           organiser_id = $1,
           default_portal = $2::"DefaultPortal",
           updated_at = NOW()
       WHERE id = $3`,
      organiserId,
      nextPortal,
      applicant.id,
    );

    await this.prisma.$executeRawUnsafe(
      `UPDATE organiser_applications
       SET status = 'APPROVED'::"ApplicationStatus",
           rejection_reason = NULL,
           reviewed_by_user_id = $1,
           reviewed_at = NOW(),
           updated_at = NOW()
       WHERE id = $2`,
      adminUserId,
      appId,
    );

    await this.prisma.auditLog.create({
      data: {
        actorId: null,
        actorRole: 'SUPER_ADMIN',
        action: 'approve_organiser_application',
        entityType: 'organiser_application',
        entityId: appId,
        metadata: {
          adminId: adminUserId,
          userId: applicant.id,
          userEmail: applicant.email,
          organisation: app.organisation,
          organiserId,
        },
        ip,
        userAgent,
      },
    });

    this.realtime.emitToUser(applicant.id, 'organiser_application:approved', {
      applicationId: appId,
      organisation: app.organisation,
      organiserId,
    });

    this.logger.log(`Organiser application ${appId} approved for ${applicant.email} -> org ${organiserId}`);

    return {
      id: appId,
      status: 'APPROVED',
      userId: applicant.id,
      organiserId,
      organisation: app.organisation,
    };
  }

  async rejectOrganiserApplication(
    appId: string,
    reason: string,
    adminUserId: string,
    ip: string,
    userAgent: string,
  ) {
    const appRows = await this.prisma.$queryRawUnsafe<
      Array<{ id: string; user_id: string; organisation: string; status: string }>
    >(
      `SELECT id, user_id, organisation, status::text AS status
       FROM organiser_applications WHERE id = $1 LIMIT 1`,
      appId,
    );

    const app = appRows[0];
    if (!app) throw new NotFoundException('Organiser application not found');
    if (app.status !== 'PENDING') {
      throw new BadRequestException(`Application is already ${app.status}`);
    }

    await this.prisma.$executeRawUnsafe(
      `UPDATE organiser_applications
       SET status = 'REJECTED'::"ApplicationStatus",
           rejection_reason = $1,
           reviewed_by_user_id = $2,
           reviewed_at = NOW(),
           updated_at = NOW()
       WHERE id = $3`,
      reason.trim(),
      adminUserId,
      appId,
    );

    await this.prisma.auditLog.create({
      data: {
        actorId: null,
        actorRole: 'SUPER_ADMIN',
        action: 'reject_organiser_application',
        entityType: 'organiser_application',
        entityId: appId,
        metadata: {
          adminId: adminUserId,
          userId: app.user_id,
          organisation: app.organisation,
          reason: reason.trim(),
        },
        ip,
        userAgent,
      },
    });

    this.realtime.emitToUser(app.user_id, 'organiser_application:rejected', {
      applicationId: appId,
      reason: reason.trim(),
    });

    return { id: appId, status: 'REJECTED', rejectionReason: reason.trim() };
  }

  // ──────────────────────────────────────────────
  // Admin Management (Authorised Admins Only)
  // ──────────────────────────────────────────────

  async listAdmins() {
    const rows = await this.prisma.$queryRawUnsafe<
      Array<{
        id: string;
        full_name: string;
        email: string;
        mobile: string | null;
        admin_login_id: string | null;
        status: string;
        blocked_reason: string | null;
        last_login_at: Date | null;
        created_at: Date;
      }>
    >(
      `SELECT id, full_name, email, mobile, admin_login_id, status::text AS status,
              blocked_reason, last_login_at, created_at
       FROM users
       WHERE is_admin = true
       ORDER BY created_at ASC`,
    );

    return {
      data: rows.map((a) => ({
        id: a.id,
        userId: a.id,
        superAdminId: null,
        fullName: a.full_name,
        email: a.email,
        mobile: a.mobile,
        adminLoginId: a.admin_login_id,
        status: a.status,
        blockedReason: a.blocked_reason,
        lastLoginAt: a.last_login_at,
        createdAt: a.created_at,
      })),
    };
  }

  async createAdminAccount(
    dto: {
      fullName: string;
      email: string;
      password: string;
      mobile?: string;
      adminLoginId?: string;
    },
    adminUserId: string,
    ip: string,
    userAgent: string,
  ) {
    const email = dto.email.trim().toLowerCase();
    const existing = await this.prisma.$queryRawUnsafe<Array<{ id: string; is_admin: boolean }>>(
      `SELECT id, is_admin FROM users WHERE LOWER(email) = $1 LIMIT 1`,
      email,
    );
    if (existing[0]?.is_admin) {
      throw new ConflictException('An admin account with this email already exists.');
    }

    // Allocate next VIMS-ADM-XXX code (or honour explicit unused code)
    const usedCodes = await this.prisma.$queryRawUnsafe<Array<{ admin_login_id: string }>>(
      `SELECT admin_login_id FROM users WHERE admin_login_id IS NOT NULL`,
    );
    const codeSet = new Set(usedCodes.map((r) => r.admin_login_id.toUpperCase()));
    const requestedCode = dto.adminLoginId?.trim().toUpperCase();
    let adminLoginId = requestedCode || 'VIMS-ADM-001';
    if (requestedCode && codeSet.has(requestedCode)) {
      throw new ConflictException(`Admin Login ID ${requestedCode} is already assigned.`);
    }
    if (!requestedCode) {
      let seq = 1;
      while (codeSet.has(adminLoginId)) {
        seq += 1;
        adminLoginId = `VIMS-ADM-${String(seq).padStart(3, '0')}`;
      }
    }

    const passwordHash = await bcrypt.hash(dto.password, 12);
    const mobileNormalized = normalizeMobile(dto.mobile);

    const sa = await this.prisma.superAdmin.upsert({
      where: { email },
      update: { name: dto.fullName.trim(), passwordHash },
      create: {
        email,
        name: dto.fullName.trim(),
        passwordHash,
        mfaEnabled: false,
      },
    });

    let userId: string;
    if (existing[0]) {
      userId = existing[0].id;
      await this.prisma.$executeRawUnsafe(
        `UPDATE users
         SET full_name = $1,
             admin_login_id = $2,
             password_hash = $3,
             is_admin = true,
             can_attend = true,
             default_portal = 'ADMIN'::"DefaultPortal",
             super_admin_id = $4,
             email_verified_at = COALESCE(email_verified_at, NOW()),
             status = 'ACTIVE'::"AccountStatus",
             updated_at = NOW()
         WHERE id = $5`,
        dto.fullName.trim(),
        adminLoginId,
        passwordHash,
        sa.id,
        userId,
      );
    } else {
      userId = `usr_${crypto.randomBytes(10).toString('hex')}`;
      await this.prisma.$executeRawUnsafe(
        `INSERT INTO users (
           id, full_name, email, mobile, mobile_normalized, admin_login_id, password_hash,
           status, email_verified_at, can_attend, can_organise, is_admin,
           default_portal, super_admin_id, created_at, updated_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'ACTIVE'::"AccountStatus", NOW(), true, false, true, 'ADMIN'::"DefaultPortal", $8, NOW(), NOW())`,
        userId,
        dto.fullName.trim(),
        email,
        dto.mobile?.trim() || null,
        mobileNormalized,
        adminLoginId,
        passwordHash,
        sa.id,
      );
    }

    await this.prisma.$executeRawUnsafe(
      `UPDATE super_admins SET user_id = $1, admin_login_id = $2 WHERE id = $3`,
      userId,
      adminLoginId,
      sa.id,
    );

    await this.prisma.auditLog.create({
      data: {
        actorId: null,
        actorRole: 'SUPER_ADMIN',
        action: 'create_admin_account',
        entityType: 'admin',
        entityId: userId,
        metadata: { createdByAdminId: adminUserId, email, adminLoginId },
        ip,
        userAgent,
      },
    });

    return {
      id: userId,
      fullName: dto.fullName.trim(),
      email,
      adminLoginId,
      status: 'ACTIVE',
    };
  }

  async updateAdminStatus(
    targetUserId: string,
    status: 'ACTIVE' | 'BLOCKED',
    reason: string | undefined,
    adminUserId: string,
    ip: string,
    userAgent: string,
  ) {
    if (status === 'BLOCKED') {
      return this.blockUser(targetUserId, reason ?? 'Admin access disabled.', adminUserId, ip, userAgent);
    }
    return this.unblockUser(targetUserId, adminUserId, ip, userAgent);
  }

  // ──────────────────────────────────────────────
  // Audit Log
  // ──────────────────────────────────────────────

  async searchAuditLog(
    params: PaginationParams & {
      action?: string;
      entityType?: string;
      search?: string;
      date?: string;
    },
  ): Promise<PaginatedResult<Record<string, unknown>>> {
    const { page, pageSize, action, entityType, search, date } = params;
    const skip = (page - 1) * pageSize;

    const where: Record<string, unknown> = {};
    if (action) {
      where.action = { contains: action, mode: 'insensitive' };
    }
    if (entityType) {
      where.entityType = entityType;
    }
    if (date) {
      const start = new Date(`${date}T00:00:00.000Z`);
      const end = new Date(`${date}T23:59:59.999Z`);
      if (!Number.isNaN(start.getTime()) && !Number.isNaN(end.getTime())) {
        where.createdAt = { gte: start, lte: end };
      }
    }
    if (search?.trim()) {
      const q = search.trim();
      where.OR = [
        { action: { contains: q, mode: 'insensitive' } },
        { entityType: { contains: q, mode: 'insensitive' } },
        { entityId: { contains: q, mode: 'insensitive' } },
        { actorRole: { contains: q, mode: 'insensitive' } },
      ];
    }

    const [logs, totalItems] = await Promise.all([
      this.prisma.auditLog.findMany({
        where,
        select: {
          id: true,
          actorId: true,
          actorRole: true,
          action: true,
          entityType: true,
          entityId: true,
          metadata: true,
          ip: true,
          userAgent: true,
          createdAt: true,
          organiser: {
            select: {
              id: true,
              name: true,
              email: true,
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: pageSize,
      }),
      this.prisma.auditLog.count({ where }),
    ]);

    return {
      data: logs,
      meta: {
        page,
        pageSize,
        totalItems,
        totalPages: Math.max(1, Math.ceil(totalItems / pageSize)),
      },
    };
  }

  // ──────────────────────────────────────────────
  // Export: Organisers
  // ──────────────────────────────────────────────

  async exportOrganisers(): Promise<Buffer> {
    const rows = await this.prisma.organiser.findMany({
      select: {
        id: true, name: true, organisation: true,
        email: true, mobile: true, status: true,
        createdAt: true,
        _count: { select: { events: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    const wb = new ExcelJS.Workbook();
    wb.creator = 'VIMS Events Admin';
    const ws = wb.addWorksheet('Organisers');

    ws.columns = [
      { header: 'ID',           key: 'id',           width: 30 },
      { header: 'Name',         key: 'name',         width: 25 },
      { header: 'Organisation', key: 'organisation', width: 30 },
      { header: 'Email',        key: 'email',        width: 35 },
      { header: 'Mobile',       key: 'mobile',       width: 18 },
      { header: 'Status',       key: 'status',       width: 12 },
      { header: 'Events Count', key: 'events',       width: 14 },
      { header: 'Joined At',    key: 'createdAt',    width: 22 },
    ];

    this.styleHeader(ws);
    rows.forEach((r) => ws.addRow({
      id: r.id, name: r.name, organisation: r.organisation,
      email: r.email, mobile: r.mobile ?? '', status: r.status,
      events: r._count.events,
      createdAt: new Date(r.createdAt).toLocaleString('en-IN'),
    }));
    this.autoStyle(ws);

    return wb.xlsx.writeBuffer() as unknown as Promise<Buffer>;
  }

  // ──────────────────────────────────────────────
  // Export: Events
  // ──────────────────────────────────────────────

  async exportEvents(): Promise<Buffer> {
    const rows = await this.prisma.event.findMany({
      where: { status: { not: EventStatus.DELETED } },
      include: {
        organiser: { select: { name: true, organisation: true, email: true } },
        _count: { select: { attendees: true, connections: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    const wb = new ExcelJS.Workbook();
    wb.creator = 'VIMS Events Admin';
    const ws = wb.addWorksheet('Events');

    ws.columns = [
      { header: 'Event ID',        key: 'id',           width: 30 },
      { header: 'Event Name',      key: 'name',         width: 35 },
      { header: 'Status',          key: 'status',       width: 16 },
      { header: 'Organiser',       key: 'organiser',    width: 25 },
      { header: 'Organisation',    key: 'organisation', width: 30 },
      { header: 'Organiser Email', key: 'orgEmail',     width: 30 },
      { header: 'Venue',           key: 'venue',        width: 30 },
      { header: 'Start Date',      key: 'startAt',      width: 22 },
      { header: 'End Date',        key: 'endAt',        width: 22 },
      { header: 'Expected',        key: 'expected',     width: 12 },
      { header: 'Attendees',       key: 'attendees',    width: 12 },
      { header: 'Connections',     key: 'connections',  width: 14 },
      { header: 'Short Hash',      key: 'shortHash',    width: 14 },
      { header: 'QR / Join URL',   key: 'qrUrl',        width: 60 },
      { header: 'Created At',      key: 'createdAt',    width: 22 },
    ];

    this.styleHeader(ws);
    rows.forEach((r) => ws.addRow({
      id: r.id, name: r.name, status: r.status,
      organiser: r.organiser.name, organisation: r.organiser.organisation,
      orgEmail: r.organiser.email,
      venue: r.venue,
      startAt: new Date(r.startAt).toLocaleString('en-IN'),
      endAt: new Date(r.endAt).toLocaleString('en-IN'),
      expected: r.expectedCount ?? 'N/A',
      attendees: r._count.attendees,
      connections: r._count.connections,
      shortHash: r.shortHash,
      qrUrl: r.qrUrl ?? '',
      createdAt: new Date(r.createdAt).toLocaleString('en-IN'),
    }));
    this.autoStyle(ws);

    return wb.xlsx.writeBuffer() as unknown as Promise<Buffer>;
  }

  // ──────────────────────────────────────────────
  // Export: Attendees (supports Event, Industry, Date Range, Search)
  // ──────────────────────────────────────────────

  async exportAttendees(filter: ExportAttendeesFilter = {}): Promise<Buffer> {
    const where = this.buildAttendeeWhere(filter);

    const rows = await this.prisma.attendee.findMany({
      where,
      include: { event: { select: { name: true } } },
      orderBy: { registeredAt: 'desc' },
    });

    const wb = new ExcelJS.Workbook();
    wb.creator = 'VIMS Events Admin';
    const ws = wb.addWorksheet('Attendees');

    ws.columns = [
      { header: 'ID',            key: 'id',           width: 30 },
      { header: 'First Name',    key: 'firstName',    width: 18 },
      { header: 'Last Name',     key: 'lastName',     width: 18 },
      { header: 'Email',         key: 'email',        width: 35 },
      { header: 'Phone',         key: 'phone',        width: 18 },
      { header: 'Designation',   key: 'designation',  width: 25 },
      { header: 'Company',       key: 'company',      width: 28 },
      { header: 'Business Type', key: 'businessType', width: 20 },
      { header: 'Industry',      key: 'industry',     width: 20 },
      { header: 'City',          key: 'city',         width: 15 },
      { header: 'Role',          key: 'role',         width: 16 },
      { header: 'Company Size',  key: 'companySize',  width: 15 },
      { header: 'Consent Given', key: 'consent',      width: 14 },
      { header: 'Event',         key: 'event',        width: 30 },
      { header: 'Registered At', key: 'createdAt',    width: 22 },
    ];

    this.styleHeader(ws);
    rows.forEach((r) => ws.addRow({
      id: r.id, firstName: r.firstName, lastName: r.lastName,
      email: r.email, phone: r.phone ?? '', designation: r.designation,
      company: r.company, businessType: r.businessType, industry: r.industry,
      city: r.city, role: r.role, companySize: r.companySize ?? '',
      consent: r.consentGiven ? 'Yes' : 'No',
      event: r.event.name,
      createdAt: new Date(r.registeredAt).toLocaleString('en-IN'),
    }));
    this.autoStyle(ws);

    return wb.xlsx.writeBuffer() as unknown as Promise<Buffer>;
  }

  // ──────────────────────────────────────────────
  // Support Tickets (Admin)
  // ──────────────────────────────────────────────

  async listSupportTickets(
    params: PaginationParams & { status?: string; category?: string; search?: string },
  ): Promise<PaginatedResult<Record<string, unknown>>> {
    const { page, pageSize, status, category, search } = params;
    const skip = (page - 1) * pageSize;

    const where: Record<string, unknown> = {};
    if (status) where.status = status;
    if (category) where.category = category;
    if (search) {
      where.OR = [
        { subject: { contains: search, mode: 'insensitive' } },
        { organiser: { name: { contains: search, mode: 'insensitive' } } },
        { organiser: { organisation: { contains: search, mode: 'insensitive' } } },
      ];
    }

    const [tickets, totalItems] = await Promise.all([
      this.prisma.supportTicket.findMany({
        where,
        include: {
          organiser: { select: { id: true, name: true, email: true, organisation: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: pageSize,
      }),
      this.prisma.supportTicket.count({ where }),
    ]);

    return {
      data: tickets,
      meta: {
        page,
        pageSize,
        totalItems,
        totalPages: Math.max(1, Math.ceil(totalItems / pageSize)),
      },
    };
  }

  async getSupportTicket(id: string) {
    const ticket = await this.prisma.supportTicket.findUnique({
      where: { id },
      include: {
        organiser: { select: { id: true, name: true, email: true, organisation: true } },
      },
    });
    if (!ticket) throw new NotFoundException('Ticket not found');
    return ticket;
  }

  async updateSupportTicket(
    id: string,
    dto: { status?: TicketStatus; priority?: TicketPriority; adminNote?: string },
  ) {
    const ticket = await this.prisma.supportTicket.findUnique({ where: { id } });
    if (!ticket) throw new NotFoundException('Ticket not found');

    const data: Record<string, unknown> = {};
    if (dto.status !== undefined) {
      data.status = dto.status;
      if (dto.status === 'RESOLVED' || dto.status === 'CLOSED') {
        data.resolvedAt = new Date();
      }
    }
    if (dto.priority !== undefined) data.priority = dto.priority;
    if (dto.adminNote !== undefined) data.adminNote = dto.adminNote;

    const updated = await this.prisma.supportTicket.update({
      where: { id },
      data,
      include: {
        organiser: { select: { id: true, name: true, email: true, organisation: true } },
      },
    });
    this.logger.log(`Support ticket ${id} updated by admin`);
    return updated;
  }

  // ──────────────────────────────────────────────
  // Private Excel helpers
  // ──────────────────────────────────────────────

  private styleHeader(ws: ExcelJS.Worksheet): void {
    const headerRow = ws.getRow(1);
    headerRow.font = { bold: true, size: 11, color: { argb: 'FFFFFFFF' } };
    headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0E1F3D' } };
    headerRow.alignment = { vertical: 'middle', horizontal: 'center' };
    headerRow.height = 24;
  }

  private autoStyle(ws: ExcelJS.Worksheet): void {
    ws.eachRow({ includeEmpty: false }, (row, rowNum) => {
      row.eachCell((cell) => {
        cell.border = {
          top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        };
        if (rowNum > 1) {
          row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: rowNum % 2 === 0 ? 'FFF8FAFC' : 'FFFFFFFF' } };
        }
      });
    });
    ws.views = [{ state: 'frozen', ySplit: 1 }];
  }
}
