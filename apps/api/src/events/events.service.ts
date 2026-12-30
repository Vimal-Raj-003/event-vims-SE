import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  ConflictException,
  BadRequestException,
  Logger,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { ClsService } from 'nestjs-cls';
import { EventStatus } from '@prisma/client';
import * as crypto from 'crypto';

@Injectable()
export class EventsService {
  private readonly logger = new Logger(EventsService.name);

  private static readonly PROFILE_FIELDS = [
    'firstName',
    'lastName',
    'email',
    'phone',
    'designation',
    'company',
    'businessType',
    'industry',
    'services',
    'city',
    'address',
    'companySize',
    'tags',
    'profilePhotoUrl',
    'companyLogoUrl',
  ] as const;

  constructor(
    private readonly prisma: PrismaService,
    private readonly cls: ClsService,
    private readonly realtime: RealtimeGateway,
  ) {}

  // ──────────────────────────────────────────────
  // Create Event (Draft)
  // ──────────────────────────────────────────────

  async create(
    organiserId: string,
    dto: {
      name: string;
      description: string;
      startAt: string;
      endAt: string;
      venue: string;
      venueMapUrl?: string;
      registrationUrl?: string;
      expectedCount?: number;
      brandPrimary?: string;
      brandSecondary?: string;
    },
  ) {
    /* Generate unique shortHash immediately so QR is available on creation */
    const shortHash = await this.deduplicateShortHash();
    const baseUrl = process.env.FRONTEND_URL ?? 'http://localhost:3000';

    const event = await this.prisma.event.create({
      data: {
        organiserId,
        name: dto.name,
        description: dto.description,
        startAt: new Date(dto.startAt),
        endAt: new Date(dto.endAt),
        venue: dto.venue,
        venueMapUrl: dto.venueMapUrl ?? null,
        registrationUrl: dto.registrationUrl ?? null,
        expectedCount: dto.expectedCount ?? null,
        brandPrimary: dto.brandPrimary ?? '#4F46E5',
        brandSecondary: dto.brandSecondary ?? '#818CF8',
        slug: `pending-${crypto.randomUUID()}`,
        shortHash,
        status: EventStatus.PENDING_APPROVAL,
        qrUrl: '',  // placeholder, set below with real eventId
      },
    });

    /* Update qrUrl and stable owner_user_id with the real eventId */
    const qrUrl = `${baseUrl}/e/${event.slug}`;
    await this.prisma.event.update({
      where: { id: event.id },
      data: { qrUrl },
    });
    await this.prisma.$executeRawUnsafe(
      `UPDATE events e
       SET owner_user_id = o.user_id
       FROM organisers o
       WHERE e.id = $1 AND o.id = e.organiser_id AND o.user_id IS NOT NULL`,
      event.id,
    );

    const org = await this.prisma.organiser.findUnique({
      where: { id: organiserId },
      select: { name: true, organisation: true, email: true },
    });

    this.realtime.emitToAdmins('event:requested', {
      eventId: event.id,
      name: event.name,
      venue: event.venue,
      startAt: event.startAt,
      expectedCount: event.expectedCount,
      status: event.status,
      organiser: org,
    });

    this.logger.log(`Event approval request created: ${event.id} by organiser ${organiserId}`);

    return {
      id: event.id,
      name: event.name,
      description: event.description,
      startAt: event.startAt,
      endAt: event.endAt,
      venue: event.venue,
      venueMapUrl: event.venueMapUrl,
      registrationUrl: event.registrationUrl,
      expectedCount: event.expectedCount,
      brandPrimary: event.brandPrimary,
      brandSecondary: event.brandSecondary,
      shortHash: event.shortHash,
      qrUrl,
      status: event.status,
      createdAt: event.createdAt,
      updatedAt: event.updatedAt,
    };
  }

  // ──────────────────────────────────────────────
  // List Own Events
  // ──────────────────────────────────────────────

  async findAll(organiserId: string) {
    const events = await this.prisma.event.findMany({
      where: {
        organiserId,
        status: { not: EventStatus.DELETED },
      },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        name: true,
        description: true,
        slug: true,
        shortHash: true,
        venue: true,
        venueMapUrl: true,
        registrationUrl: true,
        startAt: true,
        endAt: true,
        status: true,
        rejectionReason: true,
        reviewedAt: true,
        expectedCount: true,
        brandPrimary: true,
        brandSecondary: true,
        qrUrl: true,
        createdAt: true,
        updatedAt: true,
        _count: {
          select: { attendees: true },
        },
      },
    });

    return events.map(({ _count, ...event }) => ({
      ...event,
      attendeeCount: _count.attendees,
    }));
  }

  // ──────────────────────────────────────────────
  // Get Single Event
  // ──────────────────────────────────────────────

  async findOne(eventId: string, organiserId: string) {
    const event = await this.prisma.event.findUnique({
      where: { id: eventId },
    });

    if (!event) {
      throw new NotFoundException('Event not found');
    }

    if (event.organiserId !== organiserId) {
      throw new ForbiddenException('You do not own this event');
    }

    if (event.status === EventStatus.DELETED) {
      throw new NotFoundException('Event not found');
    }

    return {
      id: event.id,
      name: event.name,
      description: event.description,
      slug: event.slug,
      shortHash: event.shortHash,
      startAt: event.startAt,
      endAt: event.endAt,
      venue: event.venue,
      venueMapUrl: event.venueMapUrl,
      registrationUrl: event.registrationUrl,
      expectedCount: event.expectedCount,
      brandLogoUrl: event.brandLogoUrl,
      brandPrimary: event.brandPrimary,
      brandSecondary: event.brandSecondary,
      bannerUrl: event.bannerUrl,
      qrUrl: event.qrUrl,
      status: event.status,
      rejectionReason: event.rejectionReason,
      reviewedAt: event.reviewedAt,
      createdAt: event.createdAt,
      updatedAt: event.updatedAt,
    };
  }

  // ──────────────────────────────────────────────
  // Update Event (Draft only)
  // ──────────────────────────────────────────────

  async update(
    eventId: string,
    organiserId: string,
    dto: {
      name?: string;
      description?: string;
      startAt?: string;
      endAt?: string;
      venue?: string;
      venueMapUrl?: string;
      registrationUrl?: string;
      expectedCount?: number;
      brandPrimary?: string;
      brandSecondary?: string;
    },
  ) {
    const event = await this.prisma.event.findUnique({
      where: { id: eventId },
    });

    if (!event) {
      throw new NotFoundException('Event not found');
    }

    if (event.organiserId !== organiserId) {
      throw new ForbiddenException('You do not own this event');
    }

    if (event.status === EventStatus.DELETED) {
      throw new BadRequestException('Deleted events cannot be updated');
    }

    const updateData: Record<string, unknown> = {};

    if (dto.name !== undefined) updateData.name = dto.name;
    if (dto.description !== undefined) updateData.description = dto.description;
    if (dto.startAt !== undefined) updateData.startAt = new Date(dto.startAt);
    if (dto.endAt !== undefined) updateData.endAt = new Date(dto.endAt);
    if (dto.venue !== undefined) updateData.venue = dto.venue;
    if (dto.venueMapUrl !== undefined) updateData.venueMapUrl = dto.venueMapUrl;
    if (dto.registrationUrl !== undefined) updateData.registrationUrl = dto.registrationUrl;
    if (dto.expectedCount !== undefined) updateData.expectedCount = dto.expectedCount;
    if (dto.brandPrimary !== undefined) updateData.brandPrimary = dto.brandPrimary;
    if (dto.brandSecondary !== undefined) updateData.brandSecondary = dto.brandSecondary;

    const updated = await this.prisma.event.update({
      where: { id: eventId },
      data: updateData,
    });

    this.logger.log(`Event updated: ${eventId}`);

    return {
      id: updated.id,
      name: updated.name,
      description: updated.description,
      startAt: updated.startAt,
      endAt: updated.endAt,
      venue: updated.venue,
      venueMapUrl: updated.venueMapUrl,
      registrationUrl: updated.registrationUrl,
      expectedCount: updated.expectedCount,
      brandPrimary: updated.brandPrimary,
      brandSecondary: updated.brandSecondary,
      status: updated.status,
      updatedAt: updated.updatedAt,
    };
  }

  // ──────────────────────────────────────────────
  // Submit Event for Super Admin Approval
  // ──────────────────────────────────────────────

  async submitForApproval(eventId: string, organiserId: string) {
    const event = await this.prisma.event.findUnique({ where: { id: eventId } });
    if (!event || event.status === EventStatus.DELETED) {
      throw new NotFoundException('Event not found');
    }
    if (event.organiserId !== organiserId) {
      throw new ForbiddenException('You do not own this event');
    }
    if (event.status !== EventStatus.DRAFT && event.status !== EventStatus.REJECTED) {
      throw new BadRequestException('Only draft or rejected events can be submitted for approval');
    }

    const updated = await this.prisma.event.update({
      where: { id: eventId },
      data: {
        status: EventStatus.PENDING_APPROVAL,
        rejectionReason: null,
      },
    });

    const org = await this.prisma.organiser.findUnique({
      where: { id: organiserId },
      select: { name: true, organisation: true, email: true },
    });

    this.realtime.emitToAdmins('event:requested', {
      eventId: updated.id,
      name: updated.name,
      venue: updated.venue,
      startAt: updated.startAt,
      expectedCount: updated.expectedCount,
      status: updated.status,
      organiser: org,
    });

    this.logger.log(`Event submitted for approval: ${eventId} by organiser ${organiserId}`);

    return {
      id: updated.id,
      name: updated.name,
      status: updated.status,
      updatedAt: updated.updatedAt,
    };
  }

  // ──────────────────────────────────────────────
  // Publish Event
  // ──────────────────────────────────────────────

  async publish(eventId: string, organiserId: string) {
    const event = await this.prisma.event.findUnique({
      where: { id: eventId },
    });

    if (!event) {
      throw new NotFoundException('Event not found');
    }

    if (event.organiserId !== organiserId) {
      throw new ForbiddenException('You do not own this event');
    }

    if (event.status !== EventStatus.PUBLISHED) {
      throw new ForbiddenException(
        'Events require Super Admin approval before going live. Please wait for admin approval.',
      );
    }

    return {
      id: event.id,
      name: event.name,
      slug: event.slug,
      shortHash: event.shortHash,
      qrUrl: event.qrUrl,
      status: event.status,
      updatedAt: event.updatedAt,
    };
  }

  // ──────────────────────────────────────────────
  // Soft Delete Event
  // ──────────────────────────────────────────────

  async remove(eventId: string, organiserId: string) {
    const event = await this.prisma.event.findUnique({
      where: { id: eventId },
    });

    if (!event) {
      throw new NotFoundException('Event not found');
    }

    if (event.organiserId !== organiserId) {
      throw new ForbiddenException('You do not own this event');
    }

    if (event.status === EventStatus.DELETED) {
      throw new BadRequestException('Event is already deleted');
    }

    await this.prisma.event.update({
      where: { id: eventId },
      data: { status: EventStatus.DELETED },
    });

    this.logger.log(`Event soft-deleted: ${eventId}`);

    return { message: 'Event deleted successfully' };
  }

  // ──────────────────────────────────────────────
  // Get Live Event Stats
  // ──────────────────────────────────────────────

  async getStats(eventId: string, organiserId: string) {
    const event = await this.prisma.event.findUnique({
      where: { id: eventId },
    });

    if (!event) {
      throw new NotFoundException('Event not found');
    }

    if (event.organiserId !== organiserId) {
      throw new ForbiddenException('You do not own this event');
    }

    if (event.status === EventStatus.DELETED) {
      throw new NotFoundException('Event not found');
    }

    const [
      attendeeCount,
      joinedCount,
      connectionsSent,
      connectionsAccepted,
      activeUsers5m,
      attendeesForBreakdown,
      recentAnnouncements,
    ] = await Promise.all([
      // Total registered attendees
      this.prisma.attendee.count({
        where: { eventId },
      }),

      // Attendees who joined & completed onboarding
      this.prisma.attendee.count({
        where: {
          eventId,
          profileCompleted: true,
        },
      }),

      // Total connection requests sent
      this.prisma.connectionRequest.count({
        where: { eventId },
      }),

      // Total accepted connections
      this.prisma.connectionRequest.count({
        where: {
          eventId,
          status: 'ACCEPTED',
        },
      }),

      // Active users in last 5 minutes
      this.prisma.attendee.count({
        where: {
          eventId,
          lastActiveAt: {
            gt: new Date(Date.now() - 5 * 60 * 1000),
          },
        },
      }),

      // Industry / business domain breakdown
      this.prisma.attendee.findMany({
        where: { eventId },
        select: {
          industry: true,
          businessType: true,
        },
      }),

      // Latest live updates / announcements
      this.prisma.announcement.findMany({
        where: { eventId },
        orderBy: { sentAt: 'desc' },
        take: 5,
        select: {
          id: true,
          title: true,
          body: true,
          sentAt: true,
          recipientCount: true,
        },
      }),
    ]);

    const categoryMap = new Map<string, number>();
    for (const a of attendeesForBreakdown) {
      const label = (a.industry || a.businessType || 'General Business').trim() || 'General Business';
      categoryMap.set(label, (categoryMap.get(label) ?? 0) + 1);
    }

    const industryBreakdown = Array.from(categoryMap.entries())
      .map(([industry, count]) => ({
        industry,
        count,
        pct: attendeeCount > 0 ? Math.round((count / attendeeCount) * 100) : 0,
      }))
      .sort((a, b) => b.count - a.count);

    const acceptanceRate =
      connectionsSent > 0
        ? Number(((connectionsAccepted / connectionsSent) * 100).toFixed(1))
        : 0;

    return {
      eventId: event.id,
      eventName: event.name,
      status: event.status,
      expectedCount: event.expectedCount ?? 0,
      attendeeCount,
      registeredCount: attendeeCount,
      joinedCount,
      connectionsSent,
      connectionsAccepted,
      acceptanceRate,
      activeUsers5m,
      industryBreakdown,
      recentAnnouncements,
    };
  }

  // ──────────────────────────────────────────────
  // AI Invitation Card Generator (Gemini if configured, smart NLP fallback)
  // ──────────────────────────────────────────────

  async generateAiInvite(dto: {
    prompt: string;
    eventName?: string;
    venue?: string;
    dateText?: string;
    timeText?: string;
    orgName?: string;
    contactEmail?: string;
  }) {
    const raw = (dto.prompt || '').trim();
    const apiKey = process.env.GEMINI_API_KEY?.trim();

    if (apiKey && raw) {
      try {
        const systemInstruction = `You extract event invitation card fields from a user prompt and return ONLY strict JSON with keys:
"template" (one of "royal-lilac","midnight-cobalt","aurora-slate","cyber-emerald"),
"eyebrow" (short 2-5 word uppercase header),
"title" (event title),
"year" (4-digit year),
"themeLabel" (short tagline/theme),
"subtitle" (concise invite description preserving ALL key facts from the prompt),
"highlights" (array of 2-3 short highlight phrases from the prompt),
"dayLabel" (UPPERCASE weekday),
"dateText" (formatted date),
"timeText" (formatted time range),
"venueText" (venue/location),
"speaker1" (speaker name or empty string),
"speaker1Role" (speaker role or empty string),
"speaker2" (speaker 2 name or empty string),
"speaker2Role" (speaker 2 role or empty string),
"orgName" (host/organisation),
"contactEmail" (email or phone from prompt or fallback),
"seatsNote" (short footer line like dress code / seats / pass info).
Never drop facts mentioned in the prompt.`;

        const userMsg = `Prompt: ${raw}\nFallback Event Context: Name=${dto.eventName || ''}, Venue=${dto.venue || ''}, Date=${dto.dateText || ''}, Time=${dto.timeText || ''}, Org=${dto.orgName || ''}, Contact=${dto.contactEmail || ''}`;

        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [{ parts: [{ text: `${systemInstruction}\n\n${userMsg}` }] }],
              generationConfig: { responseMimeType: 'application/json', temperature: 0.4 },
            }),
          },
        );
        if (res.ok) {
          const payload = (await res.json()) as {
            candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
          };
          const jsonText = payload.candidates?.[0]?.content?.parts?.[0]?.text;
          if (jsonText) {
            const parsed = JSON.parse(jsonText) as Record<string, unknown>;
            return { source: 'gemini', ...parsed };
          }
        }
      } catch (err) {
        this.logger.warn(`Gemini invite generation fallback triggered: ${(err as Error).message}`);
      }
    }

    return {
      source: 'smart-ai',
      ...this.parseInvitePromptLocally(raw, dto),
    };
  }

  private parseInvitePromptLocally(
    raw: string,
    fallback: {
      eventName?: string;
      venue?: string;
      dateText?: string;
      timeText?: string;
      orgName?: string;
      contactEmail?: string;
    },
  ) {
    const lower = raw.toLowerCase();

    let template: 'royal-lilac' | 'midnight-cobalt' | 'aurora-slate' | 'cyber-emerald' =
      'midnight-cobalt';
    if (/(lilac|purple|lavender|violet|meeting|executive|business)/i.test(lower)) {
      template = 'royal-lilac';
    } else if (/(cyber|neon|green|hack|ai|annual|summit|future)/i.test(lower)) {
      template = 'cyber-emerald';
    } else if (/(aurora|minimal|editorial|serif|mixer|founder|gala|luxury|gold)/i.test(lower)) {
      template = 'aurora-slate';
    } else if (/(dark|blue|cobalt|night|tech|conference|webinar|evening)/i.test(lower)) {
      template = 'midnight-cobalt';
    }

    // Extract explicit labeled fields if user typed "title: ...", "date: ...", etc.
    const labeled = (keyRegex: RegExp): string | undefined => {
      const m = raw.match(keyRegex);
      return m?.[1]?.trim();
    };

    const dateMatch =
      labeled(/(?:date|on)\s*[:\-]\s*([^,;\n]+)/i) ||
      raw.match(
        /\b(\d{1,2}(?:st|nd|rd|th)?\s+(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)(?:\s+\d{4})?|(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s*\d{4})?)\b/i,
      )?.[1];

    const timeMatch =
      labeled(/(?:time)\s*[:\-]\s*([^,;\n]+)/i) ||
      raw.match(
        /\b(\d{1,2}(?::\d{2})?\s*(?:am|pm)(?:\s*(?:-|to|–)\s*\d{1,2}(?::\d{2})?\s*(?:am|pm))?|\d{1,2}:\d{2}\s*(?:-|to)\s*\d{1,2}:\d{2})\b/i,
      )?.[1];

    const venueMatch =
      labeled(/(?:venue|location|place)\s*[:\-]\s*([^,;\n]+(?:,\s*[A-Za-z ]+)?)/i) ||
      raw.match(/\b(?:at|@)\s+([A-Z][^,.;\n]{2,55}(?:,\s*[A-Z][A-Za-z ]{2,25})?)/)?.[1];

    const themeMatch = labeled(/(?:theme|topic|tagline)\s*[:\-]\s*([^.;\n]+)/i);
    const titleMatch =
      labeled(/(?:title|event|name)\s*[:\-]\s*([^,;\n]+)/i) ||
      raw.match(/(?:for|inviting to|invite for)\s+([A-Z][^,;\n]{3,48}?)(?=\s+(?:on|at|with|theme|topic|date|time|venue)\b|$)/i)?.[1];

    const emailMatch = raw.match(/([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/)?.[1];
    const phoneMatch = raw.match(/(\+?\d[\d\s-]{8,14}\d)/)?.[1];
    const yearMatch = raw.match(/\b(20\d{2})\b/)?.[1];

    const speakerBlock = labeled(/(?:speakers?|chief guests?|guests?|featuring)\s*[:\-]?\s*([^.;\n]+)/i);
    let speaker1 = '';
    let speaker2 = '';
    if (speakerBlock) {
      const parts = speakerBlock
        .split(/\s*(?:,|&|\band\b)\s*/i)
        .map((s) => s.trim())
        .filter(Boolean);
      speaker1 = parts[0] ?? '';
      speaker2 = parts[1] ?? '';
    }

    const hostMatch = labeled(/(?:hosted by|organised by|organized by|by|host)\s*[:\-]?\s*([^,.;\n]+)/i);
    const seatsMatch = labeled(/(?:dress code|seats|rsvp|entry|note|pass)\s*[:\-]?\s*([^.;\n]+)/i);

    // Split prompt into meaningful highlights so everything user typed appears on the card
    const segments = raw
      .split(/[\n•|;]+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 3);
    const highlights = segments.slice(0, 3);

    return {
      template,
      eyebrow: /(vip|exclusive|gala)/i.test(lower)
        ? 'EXCLUSIVE VIP INVITATION'
        : /(workshop|masterclass)/i.test(lower)
          ? 'INTERACTIVE MASTERCLASS'
          : 'YOU ARE CORDIALLY INVITED',
      title: (titleMatch || fallback.eventName || 'VIMS TechSummit').replace(/\b20\d{2}\b/, '').trim(),
      year: yearMatch || '2026',
      themeLabel: themeMatch || (raw.length <= 75 ? raw : `${raw.slice(0, 72)}…`),
      subtitle: raw,
      highlights,
      dateText: dateMatch || fallback.dateText || '25 December 2026',
      timeText: timeMatch ? timeMatch.toUpperCase() : fallback.timeText || '09:00 AM - 06:00 PM',
      venueText: venueMatch || fallback.venue || 'Chennai Trade Centre, Chennai',
      speaker1,
      speaker1Role: speaker1 ? 'Keynote Speaker' : '',
      speaker2,
      speaker2Role: speaker2 ? 'Guest Speaker' : '',
      orgName: hostMatch || fallback.orgName || 'VIMS Enterprise',
      contactEmail: emailMatch || phoneMatch || fallback.contactEmail || 'events@vimsenterprise.com',
      seatsNote: seatsMatch || 'Scan QR below to view full details & check in',
    };
  }

  // ──────────────────────────────────────────────
  // Private Helpers
  // ──────────────────────────────────────────────

  private slugify(text: string): string {
    return text
      .toString()
      .toLowerCase()
      .trim()
      .replace(/[^\w\s-]/g, '')
      .replace(/[\s_]+/g, '-')
      .replace(/--+/g, '-')
      .replace(/^-+/, '')
      .replace(/-+$/, '');
  }

  private async deduplicateSlug(baseSlug: string): Promise<string> {
    let slug = baseSlug;
    let counter = 1;

    while (true) {
      const existing = await this.prisma.event.findUnique({
        where: { slug },
        select: { id: true },
      });

      if (!existing) break;

      slug = `${baseSlug}-${counter}`;
      counter++;
    }

    return slug;
  }

  private async deduplicateShortHash(): Promise<string> {
    let attempts = 0;
    const maxAttempts = 10;

    while (attempts < maxAttempts) {
      const hash = crypto.randomBytes(4).toString('hex'); // 8 hex chars

      const existing = await this.prisma.event.findUnique({
        where: { shortHash: hash },
        select: { id: true },
      });

      if (!existing) return hash;

      attempts++;
    }

    throw new ConflictException('Failed to generate unique short hash. Please try again.');
  }
}
