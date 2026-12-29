import { Controller, Get, Header, NotFoundException, Param, Query, UseGuards } from '@nestjs/common';
import { ApiTags, ApiOperation } from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { PrismaService } from '../prisma/prisma.service';

const ACTIVE_WINDOW_MIN = 30;
const PAST_LOOKBACK_DAYS = 90;
const ACTIVE_EVENTS_LIMIT = 50;

type EventBucket = 'LIVE' | 'UPCOMING' | 'PAST';

function bucketFor(startAt: Date, endAt: Date, now: Date): EventBucket {
  if (endAt < now) return 'PAST';
  if (startAt > now) return 'UPCOMING';
  return 'LIVE';
}

@ApiTags('Public')
@Controller('public')
export class PublicController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('stats')
  @UseGuards(ThrottlerGuard)
  @Throttle({ medium: { limit: 60, ttl: 10_000 } })
  @Header('Cache-Control', 'public, max-age=15, stale-while-revalidate=30')
  @ApiOperation({
    summary:
      'Public landing-page stats — currently-networking attendee count across published, in-progress events',
  })
  async stats() {
    const now = new Date();
    const activeSince = new Date(now.getTime() - ACTIVE_WINDOW_MIN * 60 * 1000);

    const networkingNow = await this.prisma.attendee.count({
      where: {
        isPaused: false,
        lastActiveAt: { gte: activeSince },
        event: {
          status: 'PUBLISHED',
          startAt: { lte: now },
          endAt: { gte: now },
        },
      },
    });

    return {
      networkingNow,
      asOf: now.toISOString(),
    };
  }

  /* ────────────────────────────────────────────────────────────────────
   * Browse-mode endpoints — power the attendee login "Browse" tab so
   * users can pick an organiser → event without needing the raw event ID.
   *
   * Past events from the last PAST_LOOKBACK_DAYS days are also returned
   * (visually muted + still selectable, so existing attendees can log
   * back in to view their card / connections from a finished event).
   * Drafts and deleted events are NEVER exposed.
   * ──────────────────────────────────────────────────────────────────── */

  @Get('organisers')
  @UseGuards(ThrottlerGuard)
  @Throttle({ medium: { limit: 60, ttl: 10_000 } })
  @Header('Cache-Control', 'public, max-age=60, stale-while-revalidate=120')
  @ApiOperation({
    summary:
      'Organisers with at least one published event (live, upcoming, or recent past). Returns liveEventCount, upcomingEventCount, and pastEventCount separately so the client can group Active vs Past and label honestly.',
  })
  async organisers() {
    const now = new Date();
    const pastCutoff = new Date(now.getTime() - PAST_LOOKBACK_DAYS * 24 * 60 * 60 * 1000);

    const organisers = await this.prisma.organiser.findMany({
      where: {
        events: {
          some: {
            status: 'PUBLISHED',
            endAt: { gte: pastCutoff },
          },
        },
      },
      select: {
        id: true,
        name: true,
        organisation: true,
        events: {
          where: {
            status: 'PUBLISHED',
            endAt: { gte: pastCutoff },
          },
          select: { startAt: true, endAt: true },
        },
      },
    });

    return organisers
      .map((o) => {
        let liveEventCount = 0;
        let upcomingEventCount = 0;
        let pastEventCount = 0;
        for (const e of o.events) {
          const b = bucketFor(e.startAt, e.endAt, now);
          if (b === 'LIVE') liveEventCount += 1;
          else if (b === 'UPCOMING') upcomingEventCount += 1;
          else pastEventCount += 1;
        }
        return {
          id: o.id,
          name: o.name,
          organisation: o.organisation,
          eventCount: liveEventCount + upcomingEventCount + pastEventCount,
          liveEventCount,
          upcomingEventCount,
          pastEventCount,
        };
      })
      .sort((a, b) => {
        // Sort: organisers with live events first, then upcoming-only, then past-only.
        // Within each tier, larger total event counts win, then alphabetical.
        const aActive = a.liveEventCount + a.upcomingEventCount;
        const bActive = b.liveEventCount + b.upcomingEventCount;
        if (b.liveEventCount !== a.liveEventCount) return b.liveEventCount - a.liveEventCount;
        if (bActive !== aActive) return bActive - aActive;
        if (b.eventCount !== a.eventCount) return b.eventCount - a.eventCount;
        return a.name.localeCompare(b.name);
      });
  }

  @Get('organisers/:id/events')
  @UseGuards(ThrottlerGuard)
  @Throttle({ medium: { limit: 60, ttl: 10_000 } })
  @Header('Cache-Control', 'public, max-age=30, stale-while-revalidate=60')
  @ApiOperation({
    summary:
      "Organiser's published events (LIVE + UPCOMING + recent PAST), each tagged with bucket. Live first, upcoming next, past last.",
  })
  async organiserEvents(@Param('id') id: string) {
    const now = new Date();
    const pastCutoff = new Date(now.getTime() - PAST_LOOKBACK_DAYS * 24 * 60 * 60 * 1000);

    const organiser = await this.prisma.organiser.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!organiser) {
      throw new NotFoundException('Organiser not found');
    }

    const events = await this.prisma.event.findMany({
      where: {
        organiserId: id,
        status: 'PUBLISHED',
        endAt: { gte: pastCutoff },
      },
      select: {
        id: true,
        name: true,
        startAt: true,
        endAt: true,
        venue: true,
      },
    });

    const tagged = events.map((e) => ({
      id: e.id,
      name: e.name,
      startAt: e.startAt.toISOString(),
      endAt: e.endAt.toISOString(),
      venue: e.venue,
      bucket: bucketFor(e.startAt, e.endAt, now),
    }));

    const order: Record<EventBucket, number> = { LIVE: 0, UPCOMING: 1, PAST: 2 };
    return tagged.sort((a, b) => {
      if (order[a.bucket] !== order[b.bucket]) return order[a.bucket] - order[b.bucket];
      // Within LIVE/UPCOMING: sooner-starting first. Within PAST: most recent first.
      if (a.bucket === 'PAST') {
        return new Date(b.endAt).getTime() - new Date(a.endAt).getTime();
      }
      return new Date(a.startAt).getTime() - new Date(b.startAt).getTime();
    });
  }

  @Get('events/active')
  @UseGuards(ThrottlerGuard)
  @Throttle({ medium: { limit: 60, ttl: 10_000 } })
  @Header('Cache-Control', 'public, max-age=30, stale-while-revalidate=60')
  @ApiOperation({
    summary:
      'Globally currently-LIVE and UPCOMING published events across all organisers. Used by the attendee Event ID combobox.',
  })
  async activeEvents() {
    const now = new Date();

    const events = await this.prisma.event.findMany({
      where: {
        status: 'PUBLISHED',
        endAt: { gte: now },
      },
      select: {
        id: true,
        name: true,
        slug: true,
        startAt: true,
        endAt: true,
        venue: true,
        organiser: { select: { name: true, organisation: true } },
      },
      orderBy: { startAt: 'asc' },
      take: ACTIVE_EVENTS_LIMIT,
    });

    return events.map((e) => ({
      id: e.id,
      name: e.name,
      slug: e.slug,
      startAt: e.startAt.toISOString(),
      endAt: e.endAt.toISOString(),
      venue: e.venue,
      organiserName: e.organiser?.name ?? '',
      organisation: e.organiser?.organisation ?? '',
      bucket: bucketFor(e.startAt, e.endAt, now),
    }));
  }

  @Get('events/by-slug/:slugOrId')
  @UseGuards(ThrottlerGuard)
  @Throttle({ medium: { limit: 60, ttl: 10_000 } })
  @Header('Cache-Control', 'public, max-age=15, stale-while-revalidate=30')
  @ApiOperation({
    summary:
      'Public detailed event view by slug, shortHash, or ID — shown when an attendee scans an event invitation QR.',
  })
  async eventBySlug(@Param('slugOrId') slugOrId: string) {
    const now = new Date();
    const event = await this.prisma.event.findFirst({
      where: {
        status: { not: 'DELETED' },
        OR: [
          { slug: slugOrId },
          { id: slugOrId },
          { shortHash: slugOrId },
        ],
      },
      select: {
        id: true,
        name: true,
        slug: true,
        shortHash: true,
        description: true,
        startAt: true,
        endAt: true,
        venue: true,
        venueMapUrl: true,
        expectedCount: true,
        status: true,
        brandPrimary: true,
        brandSecondary: true,
        organiser: {
          select: {
            id: true,
            name: true,
            organisation: true,
          },
        },
        _count: {
          select: { attendees: true },
        },
        attendees: {
          where: { isPaused: false },
          select: { industry: true, businessType: true },
          take: 200,
        },
      },
    });

    if (!event) {
      throw new NotFoundException('Event not found');
    }

    const counts = new Map<string, number>();
    for (const a of event.attendees) {
      const cat = (a.industry || a.businessType || '').trim();
      if (cat) counts.set(cat, (counts.get(cat) ?? 0) + 1);
    }
    const topIndustries = Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([industry, count]) => ({ industry, count }));

    return {
      id: event.id,
      name: event.name,
      slug: event.slug,
      shortHash: event.shortHash,
      description: event.description,
      startAt: event.startAt.toISOString(),
      endAt: event.endAt.toISOString(),
      venue: event.venue,
      venueMapUrl: event.venueMapUrl,
      expectedCount: event.expectedCount,
      status: event.status,
      bucket: bucketFor(event.startAt, event.endAt, now),
      brandPrimary: event.brandPrimary,
      brandSecondary: event.brandSecondary,
      organiserName: event.organiser?.name ?? 'Event Organiser',
      organisation: event.organiser?.organisation ?? 'VIMS Events',
      attendeeCount: event._count.attendees,
      topIndustries,
    };
  }

  @Get('events/:eventId/preview-attendees')
  @UseGuards(ThrottlerGuard)
  @Throttle({ medium: { limit: 60, ttl: 10_000 } })
  @ApiOperation({
    summary:
      'Event-scoped public attendee preview (name, role, company, industry, profile completeness) sorted by Top Rated (100% completed first). Never leaks phone/email/address.',
  })
  async previewAttendees(
    @Param('eventId') eventId: string,
    @Query('category') category?: string,
    @Query('search') search?: string,
  ) {
    const event = await this.prisma.event.findUnique({
      where: { id: eventId },
      select: { id: true, status: true },
    });
    if (!event || event.status === 'DELETED') {
      throw new NotFoundException('Event not found');
    }

    const attendees = await this.prisma.attendee.findMany({
      where: {
        eventId,
        isPaused: false,
        firstName: { not: '' },
        ...(category && category !== 'All'
          ? {
              OR: [
                { industry: { contains: category, mode: 'insensitive' } },
                { designation: { contains: category, mode: 'insensitive' } },
              ],
            }
          : {}),
        ...(search && search.trim()
          ? {
              OR: [
                { firstName: { contains: search.trim(), mode: 'insensitive' } },
                { lastName: { contains: search.trim(), mode: 'insensitive' } },
                { company: { contains: search.trim(), mode: 'insensitive' } },
                { designation: { contains: search.trim(), mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        designation: true,
        company: true,
        industry: true,
        city: true,
        phone: true,
        address: true,
        websiteUrl: true,
        profileCompleted: true,
      },
      take: 60,
    });

    return attendees
      .map((a) => {
        const fields = [
          a.firstName,
          a.lastName,
          a.designation,
          a.company,
          a.industry,
          a.city,
          a.phone,
          a.address || a.websiteUrl,
        ];
        const filled = fields.filter((v) => v && String(v).trim().length > 0).length;
        const completeness = Math.round((filled / fields.length) * 100);
        return {
          id: a.id,
          name: `${a.firstName} ${a.lastName}`.trim(),
          designation: a.designation,
          company: a.company,
          industry: a.industry,
          city: a.city,
          completeness,
          isTopRated: completeness >= 85 || a.profileCompleted,
        };
      })
      .sort((a, b) => b.completeness - a.completeness);
  }
}
