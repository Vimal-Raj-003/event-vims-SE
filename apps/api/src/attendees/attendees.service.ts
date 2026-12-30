import {
  Injectable,
  NotFoundException,
  ConflictException,
  ForbiddenException,
  BadRequestException,
  PayloadTooLargeException,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import { ClsService } from 'nestjs-cls';
import { ConnectionStatus, EventStatus } from '@prisma/client';
import { Prisma } from '@prisma/client';
import type { CurrentUserData } from '../auth/decorators/current-user.decorator';
import { MailService } from '../mail/mail.service';
import type { InviteAttendeeDto } from './dto/invite-attendee.dto';
import { buildImportTemplate } from './excel/template.builder';
import {
  parseImportWorkbook,
  TemplateError,
  type ParsedAttendee,
} from './excel/import.parser';

const ORGANISER_LIST_SELECT = {
  id: true,
  firstName: true,
  lastName: true,
  email: true,
  phone: true,
  designation: true,
  company: true,
  businessType: true,
  industry: true,
  services: true,
  tags: true,
  city: true,
  profilePhotoUrl: true,
  companyLogoUrl: true,
  registeredAt: true,
  role: true,
} as const;

const ATTENDEE_LIST_SELECT = {
  id: true,
  firstName: true,
  lastName: true,
  designation: true,
  company: true,
  businessType: true,
  industry: true,
  services: true,
  tags: true,
  city: true,
  profilePhotoUrl: true,
  companyLogoUrl: true,
  interestedIn: true,
  networkingGoals: true,
  linkedinUrl: true,
  websiteUrl: true,
  twitterHandle: true,
  role: true,
} as const;

@Injectable()
export class AttendeesService {
  private readonly logger = new Logger(AttendeesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly cls: ClsService,
    private readonly mailService: MailService,
    private readonly configService: ConfigService,
  ) {}

  // ──────────────────────────────────────────────
  // Register Attendee (Public)
  // ──────────────────────────────────────────────

  async register(
    eventSlug: string,
    dto: {
      firstName: string;
      lastName: string;
      email: string;
      phone: string;
      designation: string;
      company: string;
      businessType: string;
      industry: string;
      services?: unknown;
      city: string;
      address?: string;
      companySize?: string;
      tags?: unknown;
      profilePhotoUrl?: string;
      companyLogoUrl?: string;
      consentGiven: boolean;
    },
  ) {
    if (!dto.consentGiven) {
      throw new BadRequestException('Consent is required to register');
    }

    // Resolve event by slug
    const event = await this.prisma.event.findUnique({
      where: { slug: eventSlug },
    });

    if (!event || event.status === EventStatus.DELETED) {
      throw new NotFoundException('Event not found');
    }

    if (event.status !== EventStatus.PUBLISHED) {
      throw new BadRequestException('Event is not open for registration');
    }

    const normalizedEmail = dto.email.toLowerCase().trim();

    // Check for existing registration (unique constraint on eventId + email)
    const existing = await this.prisma.attendee.findUnique({
      where: {
        eventId_email: {
          eventId: event.id,
          email: normalizedEmail,
        },
      },
    });

    if (existing) {
      throw new ConflictException('Already registered. Please login.');
    }

    const attendee = await this.prisma.attendee.create({
      data: {
        eventId: event.id,
        firstName: dto.firstName,
        lastName: dto.lastName,
        email: normalizedEmail,
        phone: dto.phone,
        designation: dto.designation,
        company: dto.company,
        businessType: dto.businessType,
        industry: dto.industry,
        services: dto.services ?? [],
        city: dto.city,
        address: dto.address ?? null,
        companySize: dto.companySize ?? null,
        tags: dto.tags ?? [],
        profilePhotoUrl: dto.profilePhotoUrl ?? null,
        companyLogoUrl: dto.companyLogoUrl ?? null,
        consentGiven: true,
        consentedAt: new Date(),
      },
    });

    this.logger.log(
      `Attendee registered: ${attendee.id} for event ${event.id}`,
    );

    return {
      id: attendee.id,
      eventId: attendee.eventId,
      firstName: attendee.firstName,
      lastName: attendee.lastName,
      email: attendee.email,
      message: 'Registration successful',
    };
  }

  // ──────────────────────────────────────────────
  // List Attendees (Organiser, paginated)
  // ──────────────────────────────────────────────

  async findAll(
    eventId: string,
    user: CurrentUserData,
    page: number = 1,
    pageSize: number = 50,
    search?: string,
  ) {
    const event = await this.prisma.event.findUnique({
      where: { id: eventId },
    });

    if (!event || event.status === EventStatus.DELETED) {
      throw new NotFoundException('Event not found');
    }

    const isAttendee = user.role === 'attendee';

    let excludeAttendeeId = user.sub;
    if (!isAttendee) {
      if (event.organiserId !== user.organiserId) {
        throw new ForbiddenException('You do not own this event');
      }
    } else {
      const callerAttendee = await this.prisma.attendee.findUnique({
        where: { id: user.sub },
        select: { id: true, eventId: true, email: true },
      });
      if (!callerAttendee) {
        throw new ForbiddenException('Attendee session invalid');
      }
      if (callerAttendee.eventId !== eventId) {
        // Allow returning users to view members of their own previously attended events
        const pastMembership = await this.prisma.attendee.findFirst({
          where: {
            eventId,
            email: { equals: callerAttendee.email, mode: 'insensitive' },
          },
          select: { id: true },
        });
        if (!pastMembership) {
          throw new ForbiddenException(
            'You can only view attendees of events you attended',
          );
        }
        excludeAttendeeId = pastMembership.id;
      }
    }

    const skip = (page - 1) * pageSize;

    const where: Prisma.AttendeeWhereInput = { eventId };

    if (isAttendee) {
      where.id = { not: excludeAttendeeId };
    }

    if (search) {
      const searchTerm = search.trim();
      where.OR = [
        { firstName: { contains: searchTerm, mode: 'insensitive' } },
        { lastName: { contains: searchTerm, mode: 'insensitive' } },
        { company: { contains: searchTerm, mode: 'insensitive' } },
      ];
    }

    const select = isAttendee ? ATTENDEE_LIST_SELECT : ORGANISER_LIST_SELECT;

    const [attendees, total] = await Promise.all([
      this.prisma.attendee.findMany({
        where,
        skip,
        take: pageSize,
        orderBy: { registeredAt: 'desc' },
        select,
      }),
      this.prisma.attendee.count({ where }),
    ]);

    const totalPages = Math.max(1, Math.ceil(total / pageSize));

    return {
      data: attendees,
      meta: {
        page,
        pageSize,
        total,
        totalPages,
      },
    };
  }

  // ──────────────────────────────────────────────
  // Get Own Profile (Attendee)
  // ──────────────────────────────────────────────

  async getProfile(attendeeId: string, userId?: string, email?: string) {
    const attendee = await this.prisma.attendee.findUnique({
      where: { id: attendeeId },
      include: { event: { select: { id: true, name: true } } },
    });

    if (!attendee) {
      // Eventless unified user fallback — lets newly registered attendees use Home & Profile before joining any event
      const userRows = await this.prisma.$queryRawUnsafe<
        Array<{ id: string; full_name: string; email: string; mobile: string | null; created_at: Date }>
      >(
        `SELECT id, full_name, email, mobile, created_at FROM users WHERE id = $1 OR LOWER(email) = LOWER($2) LIMIT 1`,
        userId ?? attendeeId,
        email ?? '',
      );
      if (userRows[0]) {
        const parts = userRows[0].full_name.trim().split(/\s+/);
        return {
          id: userRows[0].id,
          eventId: null,
          firstName: parts[0] || userRows[0].email.split('@')[0] || 'Member',
          lastName: parts.slice(1).join(' '),
          email: userRows[0].email,
          phone: userRows[0].mobile ?? '',
          designation: '',
          company: '',
          businessType: '',
          industry: '',
          services: [],
          city: '',
          address: null,
          companySize: null,
          tags: [],
          networkingGoals: [],
          interestedIn: [],
          linkedinUrl: null,
          websiteUrl: null,
          twitterHandle: null,
          profilePhotoUrl: null,
          companyLogoUrl: null,
          registeredAt: userRows[0].created_at,
          lastActiveAt: new Date(),
          isPaused: false,
          profileCompleted: true,
          event: null,
        };
      }
      throw new NotFoundException('Attendee not found');
    }

    return {
      id: attendee.id,
      eventId: attendee.eventId,
      firstName: attendee.firstName,
      lastName: attendee.lastName,
      email: attendee.email,
      phone: attendee.phone,
      age: attendee.age,
      sex: attendee.sex,
      designation: attendee.designation,
      company: attendee.company,
      occupation: attendee.occupation,
      businessType: attendee.businessType,
      industry: attendee.industry,
      services: attendee.services,
      city: attendee.city,
      address: attendee.address,
      companySize: attendee.companySize,
      tags: attendee.tags,
      networkingGoals: attendee.networkingGoals,
      interestedIn: attendee.interestedIn,
      linkedinUrl: attendee.linkedinUrl,
      websiteUrl: attendee.websiteUrl,
      twitterHandle: attendee.twitterHandle,
      profilePhotoUrl: attendee.profilePhotoUrl,
      companyLogoUrl: attendee.companyLogoUrl,
      registeredAt: attendee.registeredAt,
      lastActiveAt: attendee.lastActiveAt,
      isPaused: attendee.isPaused,
      profileCompleted: attendee.profileCompleted,
      event: attendee.event,
    };
  }

  // ──────────────────────────────────────────────
  // Update Own Profile (Attendee)
  // ──────────────────────────────────────────────

  async updateProfile(
    attendeeId: string,
    dto: {
      firstName?: string;
      lastName?: string;
      phone?: string;
      designation?: string;
      company?: string;
      businessType?: string;
      industry?: string;
      services?: unknown;
      city?: string;
      address?: string;
      companySize?: string;
      tags?: unknown;
      profilePhotoUrl?: string;
      companyLogoUrl?: string;
      isPaused?: boolean;
    },
    userId?: string,
    email?: string,
  ) {
    const attendee = await this.prisma.attendee.findUnique({
      where: { id: attendeeId },
    });

    if (!attendee) {
      // Eventless unified user fallback — update full_name / mobile on users table
      const userRows = await this.prisma.$queryRawUnsafe<
        Array<{ id: string; full_name: string; email: string; mobile: string | null }>
      >(
        `SELECT id, full_name, email, mobile FROM users WHERE id = $1 OR LOWER(email) = LOWER($2) LIMIT 1`,
        userId ?? attendeeId,
        email ?? '',
      );
      if (userRows[0]) {
        const current = userRows[0];
        const existingParts = current.full_name.trim().split(/\s+/);
        const nextFirst = dto.firstName !== undefined ? dto.firstName.trim() : (existingParts[0] || '');
        const nextLast = dto.lastName !== undefined ? dto.lastName.trim() : existingParts.slice(1).join(' ');
        const nextFullName = `${nextFirst} ${nextLast}`.trim() || current.full_name;
        const nextMobile = dto.phone !== undefined ? dto.phone.trim() : (current.mobile ?? '');

        await this.prisma.$executeRawUnsafe(
          `UPDATE users SET full_name = $1, mobile = COALESCE(NULLIF($2, ''), mobile), updated_at = NOW() WHERE id = $3`,
          nextFullName,
          nextMobile,
          current.id,
        );

        return {
          id: current.id,
          eventId: null,
          firstName: nextFirst,
          lastName: nextLast,
          email: current.email,
          phone: nextMobile,
          designation: dto.designation ?? '',
          company: dto.company ?? '',
          businessType: dto.businessType ?? '',
          industry: dto.industry ?? '',
          services: dto.services ?? [],
          city: dto.city ?? '',
          address: dto.address ?? null,
          companySize: dto.companySize ?? null,
          tags: dto.tags ?? [],
          profilePhotoUrl: dto.profilePhotoUrl ?? null,
          companyLogoUrl: dto.companyLogoUrl ?? null,
          isPaused: dto.isPaused ?? false,
        };
      }
      throw new NotFoundException('Attendee not found');
    }

    const updateData: Record<string, unknown> = {};

    if (dto.firstName !== undefined) updateData.firstName = dto.firstName;
    if (dto.lastName !== undefined) updateData.lastName = dto.lastName;
    if (dto.phone !== undefined) updateData.phone = dto.phone;
    if (dto.designation !== undefined) updateData.designation = dto.designation;
    if (dto.company !== undefined) updateData.company = dto.company;
    if (dto.businessType !== undefined) updateData.businessType = dto.businessType;
    if (dto.industry !== undefined) updateData.industry = dto.industry;
    if (dto.services !== undefined) updateData.services = dto.services;
    if (dto.city !== undefined) updateData.city = dto.city;
    if (dto.address !== undefined) updateData.address = dto.address;
    if (dto.companySize !== undefined) updateData.companySize = dto.companySize;
    if (dto.tags !== undefined) updateData.tags = dto.tags;
    if (dto.profilePhotoUrl !== undefined) updateData.profilePhotoUrl = dto.profilePhotoUrl;
    if (dto.companyLogoUrl !== undefined) updateData.companyLogoUrl = dto.companyLogoUrl;
    if (dto.isPaused !== undefined) updateData.isPaused = dto.isPaused;

    const updated = await this.prisma.attendee.update({
      where: { id: attendeeId },
      data: updateData,
    });

    this.logger.log(`Attendee profile updated: ${attendeeId}`);

    return {
      id: updated.id,
      eventId: updated.eventId,
      firstName: updated.firstName,
      lastName: updated.lastName,
      email: updated.email,
      phone: updated.phone,
      designation: updated.designation,
      company: updated.company,
      businessType: updated.businessType,
      industry: updated.industry,
      services: updated.services,
      city: updated.city,
      address: updated.address,
      companySize: updated.companySize,
      tags: updated.tags,
      profilePhotoUrl: updated.profilePhotoUrl,
      companyLogoUrl: updated.companyLogoUrl,
      isPaused: updated.isPaused,
    };
  }

  // ──────────────────────────────────────────────
  // Get Business Card (Attendee)
  // ──────────────────────────────────────────────

  async getBusinessCard(attendeeId: string, userId?: string, email?: string) {
    const attendee = await this.prisma.attendee.findUnique({
      where: { id: attendeeId },
    });

    if (!attendee) {
      const userRows = await this.prisma.$queryRawUnsafe<
        Array<{ full_name: string; email: string; mobile: string | null }>
      >(
        `SELECT full_name, email, mobile FROM users WHERE id = $1 OR LOWER(email) = LOWER($2) LIMIT 1`,
        userId ?? attendeeId,
        email ?? '',
      );
      if (userRows[0]) {
        const parts = userRows[0].full_name.trim().split(/\s+/);
        return {
          firstName: parts[0] || userRows[0].email.split('@')[0] || 'Member',
          lastName: parts.slice(1).join(' '),
          designation: '',
          company: '',
          businessType: '',
          industry: '',
          services: [],
          city: '',
          phone: userRows[0].mobile ?? '',
          email: userRows[0].email,
          profilePhotoUrl: null,
          companyLogoUrl: null,
        };
      }
      throw new NotFoundException('Attendee not found');
    }

    return {
      firstName: attendee.firstName,
      lastName: attendee.lastName,
      designation: attendee.designation,
      company: attendee.company,
      businessType: attendee.businessType,
      industry: attendee.industry,
      services: attendee.services,
      city: attendee.city,
      phone: attendee.phone,
      email: attendee.email,
      profilePhotoUrl: attendee.profilePhotoUrl,
      companyLogoUrl: attendee.companyLogoUrl,
    };
  }

  // ──────────────────────────────────────────────
  // Generate vCard (Attendee)
  // ──────────────────────────────────────────────

  async generateVCard(requesterId: string, targetAttendeeId: string) {
    // Cannot request own vCard
    if (requesterId === targetAttendeeId) {
      throw new BadRequestException('Cannot request your own vCard');
    }

    // Fetch both attendees to determine the event
    const [requester, target] = await Promise.all([
      this.prisma.attendee.findUnique({ where: { id: requesterId } }),
      this.prisma.attendee.findUnique({ where: { id: targetAttendeeId } }),
    ]);

    if (!requester) {
      throw new NotFoundException('Requester not found');
    }

    if (!target) {
      throw new NotFoundException('Target attendee not found');
    }

    // Verify both attendees belong to the same event
    if (requester.eventId !== target.eventId) {
      throw new ForbiddenException('Attendees are not in the same event');
    }

    // Check for ACCEPTED connection between requester and target in either direction
    const connection = await this.prisma.connectionRequest.findFirst({
      where: {
        eventId: requester.eventId,
        status: ConnectionStatus.ACCEPTED,
        OR: [
          {
            senderId: requesterId,
            receiverId: targetAttendeeId,
          },
          {
            senderId: targetAttendeeId,
            receiverId: requesterId,
          },
        ],
      },
    });

    if (!connection) {
      throw new ForbiddenException(
        'An accepted connection is required to view this contact card',
      );
    }

    // Generate vCard 3.0
    const lines: string[] = [
      'BEGIN:VCARD',
      'VERSION:3.0',
      `FN:${target.firstName} ${target.lastName}`,
      `N:${target.lastName};${target.firstName};;;`,
    ];

    if (target.company) {
      lines.push(`ORG:${target.company}`);
    }

    if (target.designation) {
      lines.push(`TITLE:${target.designation}`);
    }

    if (target.email) {
      lines.push(`EMAIL;TYPE=INTERNET:${target.email}`);
    }

    if (target.phone) {
      lines.push(`TEL;TYPE=CELL:${target.phone}`);
    }

    if (target.city || target.address) {
      const addressParts = ['', '', target.address ?? '', target.city ?? '', '', '', ''];
      lines.push(`ADR;TYPE=WORK:${addressParts.join(';')}`);
    }

    // Build NOTE from business details
    const noteParts: string[] = [];
    if (target.businessType) noteParts.push(`Type: ${target.businessType}`);
    if (target.industry) noteParts.push(`Industry: ${target.industry}`);

    const services = target.services as string[] | null;
    if (services && Array.isArray(services) && services.length > 0) {
      noteParts.push(`Services: ${services.join(', ')}`);
    }

    if (noteParts.length > 0) {
      lines.push(`NOTE:${noteParts.join(' | ')}`);
    }

    lines.push('END:VCARD');

    const vCardContent = lines.join('\r\n');

    this.logger.log(
      `vCard generated: requester=${requesterId}, target=${targetAttendeeId}`,
    );

    return {
      contentType: 'text/vcard',
      filename: `${target.firstName}_${target.lastName}.vcf`,
      content: vCardContent,
    };
  }

  // ──────────────────────────────────────────────
  // Get Profile Status (Attendee)
  // ──────────────────────────────────────────────

  async getProfileStatus(attendeeId: string, userId?: string) {
    const attendee = await this.prisma.attendee.findUnique({
      where: { id: attendeeId },
    });

    if (!attendee) {
      if (userId || attendeeId) {
        return {
          profileCompleted: true,
          completionPercentage: 40,
          missingFields: ['company', 'designation', 'industry', 'city'],
          profileViewCount: 0,
          cardShareCount: 0,
          qrScanCount: 0,
        };
      }
      throw new NotFoundException('Attendee not found');
    }

    const allFields: Record<string, unknown> = {
      firstName: attendee.firstName,
      lastName: attendee.lastName,
      age: attendee.age,
      sex: attendee.sex,
      email: attendee.email,
      phone: attendee.phone,
      profilePhotoUrl: attendee.profilePhotoUrl,
      designation: attendee.designation,
      company: attendee.company,
      occupation: attendee.occupation,
      industry: attendee.industry,
      businessType: attendee.businessType,
      services: attendee.services,
      interestedIn: attendee.interestedIn,
      tags: attendee.tags,
      networkingGoals: attendee.networkingGoals,
      linkedinUrl: attendee.linkedinUrl,
      websiteUrl: attendee.websiteUrl,
    };

    const filled = Object.values(allFields).filter(
      (v) => v !== null && v !== undefined && v !== '' && !(Array.isArray(v) && v.length === 0),
    ).length;
    const total = Object.keys(allFields).length;
    const missingFields = Object.entries(allFields)
      .filter(([, v]) => v === null || v === undefined || v === '' || (Array.isArray(v) && v.length === 0))
      .map(([k]) => k);

    const completedSteps: string[] = [];
    if (attendee.firstName && attendee.lastName && attendee.phone) completedSteps.push('personal');
    if (attendee.company && attendee.designation && attendee.industry) completedSteps.push('professional');
    if (attendee.services && Array.isArray(attendee.services) && (attendee.services as string[]).length > 0) completedSteps.push('services');
    if (attendee.networkingGoals && Array.isArray(attendee.networkingGoals) && (attendee.networkingGoals as string[]).length > 0) completedSteps.push('preferences');

    let currentStep = 1;
    if (completedSteps.includes('personal')) currentStep = 2;
    if (completedSteps.includes('professional')) currentStep = 3;
    if (completedSteps.includes('services')) currentStep = 4;

    return {
      profileCompleted: attendee.profileCompleted,
      currentStep: attendee.profileCompleted ? 4 : currentStep,
      completedSteps,
      completenessPercent: Math.round((filled / total) * 100),
      missingFields,
      profileViewCount: attendee.profileViewCount ?? 0,
      cardShareCount: attendee.cardShareCount ?? 0,
      qrScanCount: attendee.qrScanCount ?? 0,
    };
  }

  // ──────────────────────────────────────────────
  // Save Wizard Step (Attendee)
  // ──────────────────────────────────────────────

  async saveWizardStep(attendeeId: string, step: number, data: Record<string, unknown>) {
    const attendee = await this.prisma.attendee.findUnique({
      where: { id: attendeeId },
    });

    if (!attendee) {
      throw new NotFoundException('Attendee not found');
    }

    const updateData: Record<string, unknown> = {};

    if (step === 1) {
      if (data.firstName !== undefined) updateData.firstName = data.firstName;
      if (data.lastName !== undefined) updateData.lastName = data.lastName;
      if (data.age !== undefined) updateData.age = Number(data.age) || null;
      if (data.sex !== undefined) updateData.sex = data.sex;
      if (data.phone !== undefined) updateData.phone = data.phone;
      if (data.profilePhotoUrl !== undefined) updateData.profilePhotoUrl = data.profilePhotoUrl;
    } else if (step === 2) {
      if (data.company !== undefined) updateData.company = data.company;
      if (data.designation !== undefined) updateData.designation = data.designation;
      if (data.occupation !== undefined) updateData.occupation = data.occupation;
      if (data.industry !== undefined) updateData.industry = data.industry;
      if (data.businessType !== undefined) updateData.businessType = data.businessType;
      if (data.city !== undefined) updateData.city = data.city;
      if (data.companySize !== undefined) updateData.companySize = data.companySize;
    } else if (step === 3) {
      if (data.services !== undefined) updateData.services = data.services;
      if (data.interestedIn !== undefined) updateData.interestedIn = data.interestedIn;
      if (data.tags !== undefined) updateData.tags = data.tags;
    } else if (step === 4) {
      if (data.networkingGoals !== undefined) updateData.networkingGoals = data.networkingGoals;
      if (data.linkedinUrl !== undefined) updateData.linkedinUrl = data.linkedinUrl;
      if (data.websiteUrl !== undefined) updateData.websiteUrl = data.websiteUrl;
      if (data.twitterHandle !== undefined) updateData.twitterHandle = data.twitterHandle;
      if (data.consentGiven !== undefined) {
        updateData.consentGiven = data.consentGiven;
        if (data.consentGiven) updateData.consentedAt = new Date();
      }
      updateData.profileCompleted = true;
      updateData.profileCompletedAt = new Date();
    }

    updateData.lastActiveAt = new Date();

    await this.prisma.attendee.update({
      where: { id: attendeeId },
      data: updateData,
    });

    if (step === 4) {
      await this.prisma.activity.create({
        data: {
          attendeeId,
          eventId: attendee.eventId,
          type: 'profile_completed',
          metadata: {},
        },
      });
    }

    const status = await this.getProfileStatus(attendeeId);

    return {
      success: true,
      ...status,
      profileCompleted: step === 4 ? true : status.profileCompleted,
      currentStep: step,
    };
  }

  // ──────────────────────────────────────────────
  // Track Card Share (Attendee)
  // ──────────────────────────────────────────────

  async trackCardShare(attendeeId: string, method: string) {
    const attendee = await this.prisma.attendee.findUnique({
      where: { id: attendeeId },
    });

    if (!attendee) {
      throw new NotFoundException('Attendee not found');
    }

    await this.prisma.attendee.update({
      where: { id: attendeeId },
      data: { cardShareCount: { increment: 1 } },
    });

    await this.prisma.activity.create({
      data: {
        attendeeId,
        eventId: attendee.eventId,
        type: 'card_shared',
        metadata: { method },
      },
    });

    return { success: true };
  }

  // ──────────────────────────────────────────────
  // Track Profile View (Attendee)
  // ──────────────────────────────────────────────

  async trackProfileView(viewerId: string, viewedId: string, source: string) {
    if (viewerId === viewedId) {
      return { success: true };
    }

    const [viewer, viewed] = await Promise.all([
      this.prisma.attendee.findUnique({ where: { id: viewerId } }),
      this.prisma.attendee.findUnique({ where: { id: viewedId } }),
    ]);

    if (!viewer || !viewed) {
      throw new NotFoundException('Attendee not found');
    }

    if (viewer.eventId !== viewed.eventId) {
      throw new ForbiddenException('Attendees are not in the same event');
    }

    await Promise.all([
      this.prisma.profileView.create({
        data: {
          viewerId,
          viewedId,
          eventId: viewer.eventId,
          source,
        },
      }),
      this.prisma.attendee.update({
        where: { id: viewedId },
        data: { profileViewCount: { increment: 1 } },
      }),
      this.prisma.activity.create({
        data: {
          attendeeId: viewerId,
          eventId: viewer.eventId,
          type: 'profile_viewed',
          metadata: { targetId: viewedId, targetName: `${viewed.firstName} ${viewed.lastName}` },
        },
      }),
    ]);

    return { success: true };
  }

  // ──────────────────────────────────────────────
  // Get Attendee Multi-Event History, Previous Events & Cross-Event Connections
  // ──────────────────────────────────────────────

  async getMyHistory(attendeeId: string, fallbackEmail?: string) {
    const current = await this.prisma.attendee.findUnique({
      where: { id: attendeeId },
      select: { id: true, email: true, eventId: true },
    });

    const lookupEmail = current?.email ?? fallbackEmail;
    if (!lookupEmail) {
      return {
        isReturningUser: false,
        totals: {
          totalEvents: 0,
          liveEvents: 0,
          pastEvents: 0,
          totalConnections: 0,
          totalProfileViews: 0,
          totalCardShares: 0,
          totalQrScans: 0,
        },
        events: [],
        allConnections: [],
      };
    }

    const memberships = await this.prisma.attendee.findMany({
      where: {
        email: { equals: lookupEmail, mode: 'insensitive' },
        event: { status: { not: EventStatus.DELETED } },
      },
      include: {
        event: {
          select: {
            id: true,
            name: true,
            slug: true,
            venue: true,
            startAt: true,
            endAt: true,
            status: true,
            _count: { select: { attendees: true } },
          },
        },
      },
      orderBy: { registeredAt: 'desc' },
    });

    const myAttendeeIds = memberships.map((m) => m.id);
    const myIdSet = new Set(myAttendeeIds);
    const now = Date.now();

    // Fetch ALL accepted connections across EVERY event this user attended
    const rawConnections = await this.prisma.connectionRequest.findMany({
      where: {
        status: ConnectionStatus.ACCEPTED,
        OR: [
          { senderId: { in: myAttendeeIds } },
          { receiverId: { in: myAttendeeIds } },
        ],
      },
      include: {
        event: { select: { id: true, name: true, endAt: true } },
        sender: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            designation: true,
            company: true,
            industry: true,
            email: true,
            phone: true,
            city: true,
            profilePhotoUrl: true,
            role: true,
          },
        },
        receiver: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            designation: true,
            company: true,
            industry: true,
            email: true,
            phone: true,
            city: true,
            profilePhotoUrl: true,
            role: true,
          },
        },
      },
      orderBy: { respondedAt: 'desc' },
    });

    const connCountByEvent = new Map<string, number>();
    const allConnections = rawConnections.map((c) => {
      connCountByEvent.set(c.eventId, (connCountByEvent.get(c.eventId) ?? 0) + 1);
      const peer = myIdSet.has(c.senderId) ? c.receiver : c.sender;
      const isCurrentEvent = Boolean(current?.eventId && c.eventId === current.eventId);
      return {
        connectionId: c.id,
        eventId: c.eventId,
        eventName: c.event.name,
        isCurrentEvent,
        connectedAt: c.respondedAt ?? c.createdAt,
        attendee: peer,
      };
    });

    const events = memberships
      .map((m) => {
        const endMs = m.event.endAt.getTime();
        const startMs = m.event.startAt.getTime();
        const bucket: 'LIVE' | 'UPCOMING' | 'PAST' =
          endMs < now ? 'PAST' : startMs > now ? 'UPCOMING' : 'LIVE';
        return {
          id: m.event.id,
          attendeeId: m.id,
          name: m.event.name,
          slug: m.event.slug,
          venue: m.event.venue,
          startAt: m.event.startAt.toISOString(),
          endAt: m.event.endAt.toISOString(),
          bucket,
          isCurrentEvent: Boolean(current?.eventId && m.event.id === current.eventId),
          memberCount: m.event._count.attendees,
          connectedCount: connCountByEvent.get(m.event.id) ?? 0,
        };
      })
      .sort((a, b) => {
        if (a.isCurrentEvent !== b.isCurrentEvent) return a.isCurrentEvent ? -1 : 1;
        const order = { LIVE: 0, UPCOMING: 1, PAST: 2 };
        if (order[a.bucket] !== order[b.bucket]) return order[a.bucket] - order[b.bucket];
        return new Date(b.startAt).getTime() - new Date(a.startAt).getTime();
      });

    const totalProfileViews = memberships.reduce((acc, m) => acc + (m.profileViewCount ?? 0), 0);
    const totalCardShares = memberships.reduce((acc, m) => acc + (m.cardShareCount ?? 0), 0);
    const totalQrScans = memberships.reduce((acc, m) => acc + (m.qrScanCount ?? 0), 0);
    const pastEventsCount = events.filter((e) => e.bucket === 'PAST').length;
    const liveEventsCount = events.filter((e) => e.bucket === 'LIVE').length;

    return {
      isReturningUser: events.length > 1,
      currentEventId: current?.eventId ?? events[0]?.id ?? null,
      totals: {
        totalEvents: events.length,
        liveEvents: liveEventsCount,
        pastEvents: pastEventsCount,
        totalConnections: allConnections.length,
        totalProfileViews,
        totalCardShares,
        totalQrScans,
      },
      events,
      allConnections,
    };
  }

  // ──────────────────────────────────────────────
  // Get Public Profile (Attendee)
  // ──────────────────────────────────────────────

  async getPublicProfile(requesterId: string, targetId: string) {
    const [requester, target] = await Promise.all([
      this.prisma.attendee.findUnique({ where: { id: requesterId } }),
      this.prisma.attendee.findUnique({ where: { id: targetId } }),
    ]);

    if (!target) {
      throw new NotFoundException('Attendee not found');
    }

    if (requester && requester.eventId === target.eventId) {
      const accepted = await this.prisma.connectionRequest.findFirst({
        where: {
          eventId: target.eventId,
          status: ConnectionStatus.ACCEPTED,
          OR: [
            { senderId: requesterId, receiverId: targetId },
            { senderId: targetId, receiverId: requesterId },
          ],
        },
      });

      let connectionStatus:
        | 'ACCEPTED'
        | 'PENDING_SENT'
        | 'PENDING_RECEIVED'
        | null = accepted ? 'ACCEPTED' : null;

      if (!accepted) {
        const pending = await this.prisma.connectionRequest.findFirst({
          where: {
            eventId: target.eventId,
            status: ConnectionStatus.PENDING,
            OR: [
              { senderId: requesterId, receiverId: targetId },
              { senderId: targetId, receiverId: requesterId },
            ],
          },
          select: { senderId: true },
        });
        if (pending) {
          connectionStatus =
            pending.senderId === requesterId
              ? 'PENDING_SENT'
              : 'PENDING_RECEIVED';
        }
      }

      return {
        id: target.id,
        firstName: target.firstName,
        lastName: target.lastName,
        designation: target.designation,
        company: target.company,
        businessType: target.businessType,
        industry: target.industry,
        services: target.services,
        tags: target.tags,
        city: target.city,
        profilePhotoUrl: target.profilePhotoUrl,
        companyLogoUrl: target.companyLogoUrl,
        interestedIn: target.interestedIn,
        networkingGoals: target.networkingGoals,
        linkedinUrl: target.linkedinUrl,
        websiteUrl: target.websiteUrl,
        twitterHandle: target.twitterHandle,
        role: target.role,
        connectionStatus,
      };
    }

    return {
      id: target.id,
      firstName: target.firstName,
      lastName: target.lastName,
      designation: target.designation,
      company: target.company,
      businessType: target.businessType,
      industry: target.industry,
      services: target.services,
      city: target.city,
      profilePhotoUrl: target.profilePhotoUrl,
      companyLogoUrl: target.companyLogoUrl,
      role: target.role,
      connectionStatus: null,
    };
  }

  // ──────────────────────────────────────────────
  // Invite Attendee (Organiser)
  // ──────────────────────────────────────────────

  async inviteAttendee(
    eventId: string,
    organiserId: string,
    dto: InviteAttendeeDto,
  ) {
    const event = await this.prisma.event.findUnique({
      where: { id: eventId },
    });

    if (!event || event.status === EventStatus.DELETED) {
      throw new NotFoundException('Event not found');
    }

    if (event.organiserId !== organiserId) {
      throw new ForbiddenException('You do not own this event');
    }

    const normalizedEmail = dto.email.trim().toLowerCase();

    const existing = await this.prisma.attendee.findFirst({
      where: {
        eventId,
        email: { equals: normalizedEmail, mode: 'insensitive' },
      },
    });

    if (existing) {
      throw new ConflictException(
        'This email is already registered for this event.',
      );
    }

    const attendee = await this.prisma.attendee.create({
      data: {
        eventId,
        email: normalizedEmail,
        firstName: dto.firstName.trim(),
        lastName: (dto.lastName ?? '').trim(),
        phone: (dto.phone ?? '').trim(),
        designation: (dto.designation ?? '').trim(),
        company: (dto.company ?? '').trim(),
        businessType: '',
        industry: (dto.industry ?? '').trim(),
        city: '',
        profileCompleted: false,
        consentGiven: true,
        consentedAt: new Date(),
      },
    });

    const baseUrl = this.configService.get<string>(
      'NEXT_PUBLIC_APP_URL',
      'http://localhost:3000',
    );
    const loginLink = `${baseUrl}/auth/attendee/login?email=${encodeURIComponent(normalizedEmail)}&eventId=${eventId}`;

    try {
      await this.mailService.sendInviteEmail(
        normalizedEmail,
        dto.firstName,
        event.name,
        loginLink,
      );
    } catch (err) {
      this.logger.warn(
        `Invite mail failed for ${normalizedEmail}: ${(err as Error).message}`,
      );
    }

    await this.prisma.auditLog.create({
      data: {
        actorRole: 'organiser',
        actorId: organiserId,
        action: 'ATTENDEE_INVITED',
        entityType: 'Attendee',
        entityId: attendee.id,
        metadata: { invitedEmail: normalizedEmail, eventId } as Prisma.InputJsonValue,
      },
    });

    return {
      attendeeId: attendee.id,
      email: attendee.email,
      firstName: attendee.firstName,
    };
  }

  // ──────────────────────────────────────────────
  // Bulk Import — Get Template (Organiser)
  // ──────────────────────────────────────────────

  async getImportTemplate(eventId: string, organiserId: string): Promise<{
    filename: string;
    contentType: string;
    buffer: Buffer;
  }> {
    const event = await this.prisma.event.findUnique({
      where: { id: eventId },
    });
    if (!event || event.status === EventStatus.DELETED) {
      throw new NotFoundException('Event not found');
    }
    if (event.organiserId !== organiserId) {
      throw new ForbiddenException('You do not own this event');
    }

    const buffer = await buildImportTemplate();

    return {
      filename: `attendees-import-template-${event.slug}.xlsx`,
      contentType:
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer,
    };
  }

  // ──────────────────────────────────────────────
  // Bulk Import — Parse + Insert (Organiser)
  // ──────────────────────────────────────────────

  async bulkImport(
    eventId: string,
    organiserId: string,
    fileBuffer: Buffer,
  ): Promise<{
    added: number;
    skipped: { row: number; email: string; reason: string }[];
    errors: { row: number; reason: string; field?: string; value?: string }[];
  }> {
    const event = await this.prisma.event.findUnique({
      where: { id: eventId },
    });
    if (!event || event.status === EventStatus.DELETED) {
      throw new NotFoundException('Event not found');
    }
    if (event.organiserId !== organiserId) {
      throw new ForbiddenException('You do not own this event');
    }

    // Pre-fetch all existing emails for this event into a Set for O(1) checks
    const existing = await this.prisma.attendee.findMany({
      where: { eventId },
      select: { email: true },
    });
    const existingEmails = new Set<string>(
      existing.map((a) => a.email.toLowerCase()),
    );

    let parsed;
    try {
      parsed = await parseImportWorkbook(fileBuffer, existingEmails);
    } catch (err) {
      if (err instanceof TemplateError) {
        const map: Record<TemplateError['code'], { code: string; status: number }> = {
          INVALID_TEMPLATE_NO_SHEET: { code: 'INVALID_TEMPLATE', status: 400 },
          INVALID_TEMPLATE_HEADERS: { code: 'INVALID_TEMPLATE', status: 400 },
          TOO_MANY_ROWS: { code: 'TOO_MANY_ROWS', status: 413 },
        };
        const m = map[err.code];
        throw new (m.status === 413 ? PayloadTooLargeException : BadRequestException)({
          statusCode: m.status,
          code: m.code,
          message: err.message,
          details: err.details,
        });
      }
      this.logger.error(`Bulk import parse failed for event ${eventId}: ${(err as Error).message}`);
      throw new BadRequestException({
        statusCode: 400,
        code: 'INVALID_FILE',
        message: 'Could not read the uploaded .xlsx file.',
      });
    }

    const inserted = await this.insertWithRetry(eventId, parsed.toInsert);

    if (inserted.skippedRowsAfterRetry.length > 0) {
      // Concurrency: emails inserted by a parallel upload between our pre-fetch and our insert
      for (const s of inserted.skippedRowsAfterRetry) {
        parsed.skipped.push({ row: s.row, email: s.email, reason: 'ALREADY_REGISTERED' });
      }
    }

    await this.prisma.auditLog.create({
      data: {
        actorRole: 'organiser',
        actorId: organiserId,
        action: 'ATTENDEES_BULK_IMPORTED',
        entityType: 'Event',
        entityId: eventId,
        metadata: {
          added: inserted.added,
          skipped: parsed.skipped.length,
          errors: parsed.errors.length,
        } as Prisma.InputJsonValue,
      },
    });

    this.logger.log(
      `Bulk import for event ${eventId}: added=${inserted.added}, skipped=${parsed.skipped.length}, errors=${parsed.errors.length}`,
    );

    return {
      added: inserted.added,
      skipped: parsed.skipped,
      errors: parsed.errors,
    };
  }

  // Internal helper — performs the createMany with one P2002 retry.
  // Returns the number of rows actually inserted plus any rows we had to drop on retry.
  private async insertWithRetry(
    eventId: string,
    rows: ParsedAttendee[],
  ): Promise<{
    added: number;
    skippedRowsAfterRetry: { row: number; email: string }[];
  }> {
    if (rows.length === 0) {
      return { added: 0, skippedRowsAfterRetry: [] };
    }

    const toData = (r: ParsedAttendee) => ({
      eventId,
      email: r.email,
      firstName: r.firstName,
      lastName: r.lastName,
      phone: r.phone,
      designation: r.designation,
      company: r.company,
      businessType: r.businessType,
      industry: r.industry,
      city: r.city,
      linkedinUrl: r.linkedinUrl,
      websiteUrl: r.websiteUrl,
      profilePhotoUrl: r.profilePhotoUrl,
      role: r.role,
      profileCompleted: true,
      profileCompletedAt: new Date(),
      consentGiven: true,
      consentedAt: new Date(),
    });

    try {
      const result = await this.prisma.$transaction(async (tx) => {
        return tx.attendee.createMany({ data: rows.map(toData) });
      });
      return { added: result.count, skippedRowsAfterRetry: [] };
    } catch (err) {
      const isUniqueViolation =
        err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';
      if (!isUniqueViolation) {
        this.logger.error(
          `Bulk insert failed for event ${eventId}: ${(err as Error).message}`,
        );
        throw new InternalServerErrorException({
          statusCode: 500,
          code: 'IMPORT_FAILED',
          message:
            'Import failed, no attendees were added. Please try again. If this keeps happening contact support.',
        });
      }

      // P2002 — refetch existing emails, drop colliders, retry once
      const existing = await this.prisma.attendee.findMany({
        where: { eventId },
        select: { email: true },
      });
      const existingSet = new Set(existing.map((a) => a.email.toLowerCase()));
      const filtered = rows.filter((r) => !existingSet.has(r.email));
      const dropped = rows
        .filter((r) => existingSet.has(r.email))
        .map((r) => ({ row: r.row, email: r.email }));

      if (filtered.length === 0) {
        return { added: 0, skippedRowsAfterRetry: dropped };
      }

      try {
        const result = await this.prisma.$transaction(async (tx) => {
          return tx.attendee.createMany({ data: filtered.map(toData) });
        });
        return { added: result.count, skippedRowsAfterRetry: dropped };
      } catch (err2) {
        this.logger.error(
          `Bulk insert retry failed for event ${eventId}: ${(err2 as Error).message}`,
        );
        throw new InternalServerErrorException({
          statusCode: 500,
          code: 'IMPORT_FAILED',
          message:
            'Import failed, no attendees were added. Please try again. If this keeps happening contact support.',
        });
      }
    }
  }
}
