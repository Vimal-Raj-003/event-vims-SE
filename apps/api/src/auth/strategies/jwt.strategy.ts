import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../prisma/prisma.service';

export interface JwtPayload {
  sub: string;
  userId?: string;
  email: string;
  role: string;
  canAttend?: boolean;
  canOrganise?: boolean;
  isAdmin?: boolean;
  organiserId?: string;
  eventId?: string;
  attendeeId?: string;
  isSuperAdmin?: boolean;
  type: 'access' | 'refresh';
}

interface LiveUserRow {
  id: string;
  email: string;
  status: string;
  blocked_reason: string | null;
  can_attend: boolean;
  can_organise: boolean;
  is_admin: boolean;
  organiser_id: string | null;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, 'jwt') {
  constructor(
    private readonly configService: ConfigService,
    private readonly prisma: PrismaService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: configService.get<string>('JWT_SECRET')!,
      algorithms: ['HS256'],
      passReqToCallback: false,
    });
  }

  async validate(payload: JwtPayload): Promise<JwtPayload> {
    if (payload.type !== 'access') {
      throw new UnauthorizedException('Invalid token type. Expected access token.');
    }

    if (!payload.sub || !payload.email || !payload.role) {
      throw new UnauthorizedException('Invalid token payload.');
    }

    // Resolve live user state & authoritative capabilities from PostgreSQL
    try {
      let userRow: LiveUserRow | undefined;
      if (payload.userId) {
        const rows = await this.prisma.$queryRawUnsafe<LiveUserRow[]>(
          `SELECT id, email, status::text AS status, blocked_reason, can_attend, can_organise, is_admin, organiser_id
           FROM users WHERE id = $1 LIMIT 1`,
          payload.userId,
        );
        userRow = rows[0];
      } else {
        const rows = await this.prisma.$queryRawUnsafe<LiveUserRow[]>(
          `SELECT id, email, status::text AS status, blocked_reason, can_attend, can_organise, is_admin, organiser_id
           FROM users WHERE email = $1 LIMIT 1`,
          payload.email.toLowerCase(),
        );
        userRow = rows[0];
      }

      if (userRow) {
        if (userRow.status === 'BLOCKED') {
          const reasonSuffix = userRow.blocked_reason ? ` Reason: ${userRow.blocked_reason}` : '';
          throw new UnauthorizedException(`Your account has been blocked.${reasonSuffix}`);
        }
        if (userRow.status === 'SUSPENDED') {
          throw new UnauthorizedException('Account is suspended. Contact support.');
        }

        const effectiveOrganiserId = userRow.can_organise
          ? (userRow.organiser_id ?? payload.organiserId)
          : undefined;

        if (effectiveOrganiserId) {
          const organiser = await this.prisma.organiser.findUnique({
            where: { id: effectiveOrganiserId },
            select: { status: true },
          });
          if (organiser?.status === 'SUSPENDED') {
            throw new UnauthorizedException('Account is suspended. Contact support.');
          }
        }

        const effectiveRole = userRow.is_admin
          ? 'super-admin'
          : userRow.can_organise
            ? 'organiser'
            : 'attendee';

        return {
          ...payload,
          userId: userRow.id,
          email: userRow.email,
          role: effectiveRole,
          canAttend: userRow.can_attend,
          canOrganise: userRow.can_organise,
          isAdmin: userRow.is_admin,
          isSuperAdmin: userRow.is_admin,
          organiserId: effectiveOrganiserId,
        };
      }
    } catch (err) {
      if (err instanceof UnauthorizedException) throw err;
      // Fallback gracefully if users table has not been migrated in a test env
    }

    // Legacy fallback check for suspended organiser accounts
    if (payload.role.toLowerCase() === 'organiser') {
      const organiser = await this.prisma.organiser.findUnique({
        where: { id: payload.organiserId ?? payload.sub },
        select: { status: true },
      });
      if (!organiser || organiser.status === 'SUSPENDED') {
        throw new UnauthorizedException('Account is suspended or not found.');
      }
    }

    return payload;
  }
}
