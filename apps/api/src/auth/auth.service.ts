import {
  Injectable,
  UnauthorizedException,
  ConflictException,
  BadRequestException,
  Logger,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import { ClsService } from 'nestjs-cls';
import { MailService } from '../mail/mail.service';
import { SmsService } from '../mail/sms.service';
import { normalizeMobile } from '../common/utils/phone.util';
import * as crypto from 'crypto';
import * as bcrypt from 'bcrypt';

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
}

interface JwtTokenPayload {
  sub: string;
  email: string;
  role: string;
  organiserId?: string;
  eventId?: string;
  isSuperAdmin?: boolean;
  type: 'access' | 'refresh';
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly cls: ClsService,
    private readonly mailService: MailService,
    private readonly smsService: SmsService,
  ) {}

  // ──────────────────────────────────────────────
  // Organiser Authentication
  // ──────────────────────────────────────────────

  async organiserSignup(dto: {
    email: string;
    password: string;
    name: string;
    organisation: string;
    mobile: string;
  }) {
    const existing = await this.prisma.organiser.findUnique({
      where: { email: dto.email.toLowerCase() },
    });

    if (existing) {
      throw new ConflictException('An account with this email already exists');
    }

    const saltRounds = this.configService.get<number>('BCRYPT_SALT_ROUNDS', 12);
    const passwordHash = await bcrypt.hash(dto.password, saltRounds);

    const verificationToken = this.generateSecureToken();
    const verificationTokenHash = this.hashToken(verificationToken);
    const verificationExpires = new Date(
      Date.now() + 24 * 60 * 60 * 1000,
    );

    const organiser = await this.prisma.organiser.create({
      data: {
        email: dto.email.toLowerCase(),
        passwordHash,
        name: dto.name,
        organisation: dto.organisation,
        mobile: dto.mobile,
      },
    });

    await this.prisma.otpVerification.create({
      data: {
        email: organiser.email,
        otpHash: verificationTokenHash,
        purpose: 'email_verification',
        expiresAt: verificationExpires,
      },
    });

    this.logger.log(`Organiser signup initiated: ${organiser.email}`);

    await this.mailService.sendVerificationEmail(organiser.email, verificationToken);

    return {
      id: organiser.id,
      email: organiser.email,
      message: 'Verification email sent. Please check your inbox (and spam folder).',
      verificationToken:
        this.configService.get<string>('NODE_ENV') !== 'production'
          ? verificationToken
          : undefined,
    };
  }

  async resendOrganiserVerification(email: string) {
    const normalized = email.toLowerCase();
    const organiser = await this.prisma.organiser.findUnique({
      where: { email: normalized },
    });

    // Already verified — tell the user explicitly so they stop waiting
    // for an email that won't (and shouldn't) come.
    if (organiser?.emailVerifiedAt) {
      return {
        message: 'This email is already verified. Please log in.',
        alreadyVerified: true,
      };
    }

    // No account at all — generic response (the only place we still hide
    // existence; signup itself would 409 Conflict so we're not leaking new
    // information here).
    if (!organiser) {
      return {
        message:
          'If an account exists for this email, a new verification link has been sent.',
      };
    }

    // Account exists but is not verified. Generate a fresh token. We do NOT
    // invalidate prior tokens — the link in the user's existing inbox stays
    // valid until it expires, so they're not locked out if the new email
    // gets blocked or delayed.
    const verificationToken = this.generateSecureToken();
    const verificationTokenHash = this.hashToken(verificationToken);
    const verificationExpires = new Date(Date.now() + 24 * 60 * 60 * 1000);

    const newRecord = await this.prisma.otpVerification.create({
      data: {
        email: normalized,
        otpHash: verificationTokenHash,
        purpose: 'email_verification',
        expiresAt: verificationExpires,
      },
    });

    try {
      await this.mailService.sendVerificationEmail(normalized, verificationToken);
    } catch (error) {
      // SMTP failed — clean up the orphan token row so it doesn't sit
      // around as dead data, then surface the failure to the caller.
      await this.prisma.otpVerification.delete({ where: { id: newRecord.id } });
      throw error;
    }

    this.logger.log(`Verification email resent to: ${normalized}`);

    return {
      message: 'Verification email sent. Check your inbox (and spam folder).',
      verificationToken:
        this.configService.get<string>('NODE_ENV') !== 'production'
          ? verificationToken
          : undefined,
    };
  }

  async verifyOrganiser(token: string, email?: string) {
    const tokenHash = this.hashToken(token);

    // Look for ANY record with this hash (used or not). This makes the
    // endpoint idempotent under React StrictMode double-firing and double
    // clicks — finding a previously-used record is fine; we just check
    // whether the user is already verified below.
    const verificationRecord = await this.prisma.otpVerification.findFirst({
      where: {
        otpHash: tokenHash,
        purpose: 'email_verification',
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!verificationRecord) {
      // Email-aware fallback: if the URL also carries the email and that
      // organiser is already verified, the link is just stale — guide them
      // to login instead of throwing a scary error.
      if (email) {
        const organiser = await this.prisma.organiser.findUnique({
          where: { email: email.toLowerCase() },
        });
        if (organiser?.emailVerifiedAt) {
          return {
            message: 'This email is already verified. Please log in.',
            alreadyVerified: true,
          };
        }
      }
      throw new BadRequestException(
        'Invalid verification token. Please request a new link.',
      );
    }

    const organiser = await this.prisma.organiser.findUnique({
      where: { email: verificationRecord.email },
    });

    // Idempotency: already verified → success, regardless of token usedAt.
    if (organiser?.emailVerifiedAt) {
      return {
        message: 'This email is already verified. Please log in.',
        alreadyVerified: true,
      };
    }

    if (verificationRecord.expiresAt < new Date()) {
      throw new BadRequestException(
        'Verification token has expired. Please request a new one.',
      );
    }

    await this.prisma.organiser.update({
      where: { email: verificationRecord.email },
      data: { emailVerifiedAt: new Date() },
    });

    if (!verificationRecord.usedAt) {
      await this.prisma.otpVerification.update({
        where: { id: verificationRecord.id },
        data: { usedAt: new Date() },
      });
    }

    this.logger.log(`Organiser verified: ${verificationRecord.email}`);

    return { message: 'Email verified successfully. You can now log in.' };
  }

  async superAdminLogin(dto: { email: string; password: string }) {
    const admin = await this.prisma.superAdmin.findUnique({
      where: { email: dto.email.toLowerCase() },
    });

    if (!admin) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const passwordValid = await bcrypt.compare(dto.password, admin.passwordHash);
    if (!passwordValid) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const tokens = await this.generateTokenPair({
      sub: admin.id,
      email: admin.email,
      role: 'super-admin',
      isSuperAdmin: true,
    });

    await this.storeRefreshToken(admin.id, 'super-admin', tokens.refreshToken);

    this.logger.log(`Super Admin logged in: ${admin.email}`);

    return {
      ...tokens,
      user: {
        id: admin.id,
        email: admin.email,
        name: admin.name,
        role: 'super-admin',
      },
    };
  }

  async organiserLogin(dto: { email: string; password: string }) {
    const organiser = await this.prisma.organiser.findUnique({
      where: { email: dto.email.toLowerCase() },
    });

    if (!organiser) {
      throw new UnauthorizedException('Invalid email or password');
    }

    if (!organiser.emailVerifiedAt) {
      throw new UnauthorizedException(
        'Email not verified. Please verify your email first.',
      );
    }

    if (organiser.status === 'SUSPENDED') {
      throw new UnauthorizedException('Account is suspended. Contact support.');
    }

    const passwordValid = await bcrypt.compare(dto.password, organiser.passwordHash);
    if (!passwordValid) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const tokens = await this.generateTokenPair({
      sub: organiser.id,
      email: organiser.email,
      role: 'organiser',
      organiserId: organiser.id,
      isSuperAdmin: false,
    });

    await this.storeRefreshToken(organiser.id, 'organiser', tokens.refreshToken);

    this.logger.log(`Organiser logged in: ${organiser.email}`);

    return {
      ...tokens,
      user: {
        id: organiser.id,
        email: organiser.email,
        name: organiser.name,
        organisation: organiser.organisation,
        role: 'organiser',
      },
    };
  }

  async forgotOrganiserPassword(email: string) {
    const normalized = email.toLowerCase().trim();
    const genericMessage =
      'If an organiser account exists for this email, a password reset link has been sent.';

    const organiser = await this.prisma.organiser.findUnique({
      where: { email: normalized },
    });

    if (!organiser) {
      return { message: genericMessage };
    }

    const resetToken = this.generateSecureToken();
    const resetTokenHash = this.hashToken(resetToken);
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hour

    const record = await this.prisma.otpVerification.create({
      data: {
        email: normalized,
        otpHash: resetTokenHash,
        purpose: 'organiser_password_reset',
        expiresAt,
      },
    });

    try {
      await this.mailService.sendPasswordResetEmail(normalized, resetToken);
    } catch (error) {
      await this.prisma.otpVerification.delete({ where: { id: record.id } });
      throw error;
    }

    this.logger.log(`Password reset requested for organiser: ${normalized}`);

    return {
      message: genericMessage,
      resetToken:
        this.configService.get<string>('NODE_ENV') !== 'production'
          ? resetToken
          : undefined,
    };
  }

  async resetOrganiserPassword(token: string, newPassword: string) {
    const tokenHash = this.hashToken(token);

    const record = await this.prisma.otpVerification.findFirst({
      where: {
        otpHash: tokenHash,
        purpose: 'organiser_password_reset',
        usedAt: null,
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!record) {
      throw new BadRequestException(
        'Invalid or already used reset link. Please request a new password reset.',
      );
    }

    if (record.expiresAt < new Date()) {
      throw new BadRequestException(
        'Reset link has expired. Please request a new password reset.',
      );
    }

    const organiser = await this.prisma.organiser.findUnique({
      where: { email: record.email },
    });

    if (!organiser) {
      throw new BadRequestException('Organiser account not found.');
    }

    const saltRounds = this.configService.get<number>('BCRYPT_SALT_ROUNDS', 12);
    const passwordHash = await bcrypt.hash(newPassword, saltRounds);
    const now = new Date();

    await this.prisma.$transaction([
      this.prisma.organiser.update({
        where: { id: organiser.id },
        data: {
          passwordHash,
          // Also mark email verified if not already, since they proved inbox ownership
          ...(organiser.emailVerifiedAt ? {} : { emailVerifiedAt: now }),
        },
      }),
      this.prisma.otpVerification.update({
        where: { id: record.id },
        data: { usedAt: now },
      }),
      this.prisma.refreshToken.updateMany({
        where: {
          userId: organiser.id,
          userRole: 'organiser',
          revokedAt: null,
        },
        data: { revokedAt: now },
      }),
    ]);

    this.logger.log(`Password reset completed for organiser: ${organiser.email}`);

    return { message: 'Password reset successfully. You can now log in.' };
  }

  // ──────────────────────────────────────────────
  // Attendee Authentication
  // ──────────────────────────────────────────────

  async checkAttendeeRegistration(dto: { identifier: string; eventId: string }) {
    const event = await this.prisma.event.findUnique({
      where: { id: dto.eventId },
      select: { id: true, name: true, status: true },
    });

    if (!event || event.status === 'DELETED') {
      throw new BadRequestException('Event not found');
    }

    const raw = dto.identifier.trim();
    const isEmail = raw.includes('@');
    let attendee = null;

    if (isEmail) {
      attendee = await this.prisma.attendee.findUnique({
        where: {
          eventId_email: {
            eventId: dto.eventId,
            email: raw.toLowerCase(),
          },
        },
        select: {
          id: true,
          email: true,
          phone: true,
          firstName: true,
          lastName: true,
          company: true,
          designation: true,
          profileCompleted: true,
        },
      });
    } else {
      // Match mobile number by comparing last 10 digits (handles +91, spaces, hyphens)
      const digits = raw.replace(/\D/g, '');
      const last10 = digits.length >= 10 ? digits.slice(-10) : digits;
      if (last10.length >= 6) {
        const candidates = await this.prisma.attendee.findMany({
          where: {
            eventId: dto.eventId,
            phone: { contains: last10.slice(-6) },
          },
          select: {
            id: true,
            email: true,
            phone: true,
            firstName: true,
            lastName: true,
            company: true,
            designation: true,
            profileCompleted: true,
          },
          take: 25,
        });
        attendee =
          candidates.find((c) => {
            const cDigits = (c.phone ?? '').replace(/\D/g, '');
            const cLast10 = cDigits.length >= 10 ? cDigits.slice(-10) : cDigits;
            return cLast10 === last10;
          }) ?? null;
      }
    }

    if (!attendee) {
      // Check if this email/phone belongs to a returning VIMS attendee from a previous event
      // (strictly NOT registered for THIS event yet, but we can pre-fill their business card!)
      let prior: {
        email: string;
        phone: string;
        firstName: string;
        lastName: string;
        company: string;
        designation: string;
        businessType: string;
        industry: string;
        city: string;
        websiteUrl: string | null;
      } | null = null;

      if (isEmail) {
        prior = await this.prisma.attendee.findFirst({
          where: { email: raw.toLowerCase(), profileCompleted: true },
          orderBy: { registeredAt: 'desc' },
          select: {
            email: true,
            phone: true,
            firstName: true,
            lastName: true,
            company: true,
            designation: true,
            businessType: true,
            industry: true,
            city: true,
            websiteUrl: true,
          },
        });
      } else {
        const digits = raw.replace(/\D/g, '');
        const last10 = digits.length >= 10 ? digits.slice(-10) : digits;
        if (last10.length >= 6) {
          const priorCandidates = await this.prisma.attendee.findMany({
            where: { phone: { contains: last10.slice(-6) }, profileCompleted: true },
            orderBy: { registeredAt: 'desc' },
            select: {
              email: true,
              phone: true,
              firstName: true,
              lastName: true,
              company: true,
              designation: true,
              businessType: true,
              industry: true,
              city: true,
              websiteUrl: true,
            },
            take: 25,
          });
          prior =
            priorCandidates.find((c) => {
              const cDigits = (c.phone ?? '').replace(/\D/g, '');
              const cLast10 = cDigits.length >= 10 ? cDigits.slice(-10) : cDigits;
              return cLast10 === last10;
            }) ?? null;
        }
      }

      return {
        registered: false,
        isReturningVimsUser: Boolean(prior),
        priorProfile: prior ?? undefined,
        event: { id: event.id, name: event.name },
      };
    }

    const eventConnectionsCount = await this.prisma.connectionRequest.count({
      where: {
        eventId: dto.eventId,
        status: 'ACCEPTED',
        OR: [{ senderId: attendee.id }, { receiverId: attendee.id }],
      },
    });

    return {
      registered: true,
      event: { id: event.id, name: event.name },
      attendee: {
        email: attendee.email,
        firstName: attendee.firstName,
        lastName: attendee.lastName,
        company: attendee.company,
        designation: attendee.designation,
        profileCompleted: attendee.profileCompleted,
        hasEventConnections: eventConnectionsCount > 0,
      },
    };
  }

  async requestOtp(dto: { email: string; eventId: string }) {
    const event = await this.prisma.event.findUnique({
      where: { id: dto.eventId },
    });

    if (!event) {
      throw new BadRequestException('Event not found');
    }

    const otpLength = this.configService.get<number>('OTP_LENGTH', 6);
    const otpExpirySeconds = this.configService.get<number>('OTP_EXPIRY_SECONDS', 300);

    const otp = this.generateOtp(otpLength);
    const otpHash = this.hashToken(otp);
    const expiresAt = new Date(Date.now() + otpExpirySeconds * 1000);

    // Create or find attendee - attendees register through the event organiser
    let attendee = await this.prisma.attendee.findUnique({
      where: {
        eventId_email: {
          eventId: dto.eventId,
          email: dto.email.toLowerCase(),
        },
      },
    });

    if (!attendee) {
      // Create a minimal attendee for OTP-based auth
      attendee = await this.prisma.attendee.create({
        data: {
          email: dto.email.toLowerCase(),
          eventId: dto.eventId,
          firstName: '',
          lastName: '',
          phone: '',
          designation: '',
          company: '',
          businessType: '',
          industry: '',
          city: '',
        },
      });
    }

    await this.prisma.otpVerification.create({
      data: {
        email: dto.email.toLowerCase(),
        otpHash,
        purpose: `attendee_otp_${dto.eventId}`,
        expiresAt,
      },
    });

    this.logger.log(`OTP requested for: ${dto.email} (event: ${dto.eventId})`);

    const eventName = event.name ?? 'VIMS Event';
    let mobileE164 = normalizeMobile(attendee.phone);
    if (!mobileE164) {
      const userRows = await this.prisma.$queryRawUnsafe<
        Array<{ mobile_normalized: string | null; mobile: string | null }>
      >(
        `SELECT mobile_normalized, mobile FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1`,
        dto.email,
      );
      mobileE164 = userRows[0]?.mobile_normalized ?? normalizeMobile(userRows[0]?.mobile);
    }

    const [mailRes, smsRes] = await Promise.allSettled([
      this.mailService.sendOtpEmail(dto.email, otp, eventName),
      mobileE164
        ? this.smsService.sendOtpSms(mobileE164, otp, eventName)
        : Promise.resolve({ delivered: false, provider: 'dev_console' as const }),
    ]);

    const emailDelivered = mailRes.status === 'fulfilled' && mailRes.value.delivered;
    const smsDelivered = smsRes.status === 'fulfilled' && smsRes.value.delivered;
    const anyRealDelivery = emailDelivered || smsDelivered;

    if (!anyRealDelivery && this.configService.get<string>('NODE_ENV') === 'production') {
      throw new BadRequestException('Could not send OTP right now. Please try again shortly.');
    }

    const channels: string[] = [];
    if (emailDelivered) channels.push('email');
    if (smsDelivered) channels.push('sms');

    const message =
      emailDelivered && smsDelivered
        ? '6-digit OTP sent to your mobile SMS and email.'
        : smsDelivered
          ? '6-digit OTP sent via SMS to your mobile number.'
          : emailDelivered
            ? '6-digit OTP sent to your email address. Please check your inbox and spam folder.'
            : '6-digit OTP generated (configure SMTP/SMS provider for real delivery).';

    return {
      message,
      delivery: { emailDelivered, smsDelivered, channels },
      // Never return test/quick OTP when a real Email or real SMS was delivered!
      otp:
        this.configService.get<string>('NODE_ENV') !== 'production' && !anyRealDelivery
          ? otp
          : undefined,
    };
  }

  async verifyOtp(dto: { email: string; eventId: string; otp: string }) {
    const attendee = await this.prisma.attendee.findUnique({
      where: {
        eventId_email: {
          eventId: dto.eventId,
          email: dto.email.toLowerCase(),
        },
      },
    });

    if (!attendee) {
      throw new UnauthorizedException('No account found for this email and event');
    }

    const latestOtp = await this.prisma.otpVerification.findFirst({
      where: {
        email: dto.email.toLowerCase(),
        purpose: `attendee_otp_${dto.eventId}`,
        expiresAt: { gt: new Date() },
        usedAt: null,
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!latestOtp) {
      throw new UnauthorizedException('OTP has expired or no valid OTP found. Please request a new one.');
    }

    const otpHash = this.hashToken(dto.otp);
    if (otpHash !== latestOtp.otpHash) {
      throw new UnauthorizedException('Invalid OTP code');
    }

    await Promise.all([
      this.prisma.otpVerification.update({
        where: { id: latestOtp.id },
        data: { usedAt: new Date() },
      }),
      this.prisma.attendee.update({
        where: { id: attendee.id },
        data: { lastActiveAt: new Date() },
      }),
    ]);

    const eventConnectionCount = await this.prisma.connectionRequest.count({
      where: {
        eventId: dto.eventId,
        status: 'ACCEPTED',
        OR: [{ senderId: attendee.id }, { receiverId: attendee.id }],
      },
    });

    const tokens = await this.generateTokenPair({
      sub: attendee.id,
      email: attendee.email,
      role: 'attendee',
      eventId: dto.eventId,
      isSuperAdmin: false,
    });

    await this.storeRefreshToken(attendee.id, 'attendee', tokens.refreshToken);

    this.logger.log(`Attendee verified: ${attendee.email} (event: ${dto.eventId})`);

    return {
      ...tokens,
      user: {
        id: attendee.id,
        email: attendee.email,
        name: `${attendee.firstName} ${attendee.lastName}`.trim() || attendee.email,
        role: 'attendee',
        eventId: dto.eventId,
        profileCompleted: attendee.profileCompleted,
        hasEventConnections: eventConnectionCount > 0,
      },
    };
  }

  async quickOnboardAttendee(dto: {
    eventId: string;
    email: string;
    firstName: string;
    lastName?: string;
    phone?: string;
    designation?: string;
    company?: string;
    industry?: string;
    businessType?: string;
    city?: string;
    address?: string;
    websiteUrl?: string;
    targetCategory?: string;
    targetCategories?: string[];
    connectToAllCategory?: boolean;
    selectedAttendeeIds?: string[];
  }) {
    const event = await this.prisma.event.findUnique({
      where: { id: dto.eventId },
      select: { id: true, name: true, status: true },
    });

    if (!event || event.status === 'DELETED') {
      throw new BadRequestException('Event not found or no longer active');
    }

    const normalizedEmail = dto.email.toLowerCase().trim();
    const now = new Date();
    const normalizedCategories = (dto.targetCategories ?? [])
      .map((c) => c.trim())
      .filter(Boolean);
    const interestedIn =
      normalizedCategories.length > 0
        ? normalizedCategories
        : dto.targetCategory && dto.targetCategory.toUpperCase() !== 'ALL'
          ? [dto.targetCategory]
          : [];

    const attendee = await this.prisma.attendee.upsert({
      where: {
        eventId_email: {
          eventId: dto.eventId,
          email: normalizedEmail,
        },
      },
      update: {
        firstName: dto.firstName.trim(),
        lastName: (dto.lastName ?? '').trim(),
        phone: (dto.phone ?? '').trim(),
        designation: (dto.designation ?? '').trim(),
        company: (dto.company ?? '').trim(),
        industry: (dto.industry ?? '').trim(),
        businessType: (dto.businessType ?? 'Business').trim(),
        city: (dto.city ?? '').trim(),
        address: dto.address?.trim() || null,
        websiteUrl: dto.websiteUrl?.trim() || null,
        interestedIn,
        consentGiven: true,
        consentedAt: now,
        profileCompleted: true,
        profileCompletedAt: now,
        lastActiveAt: now,
      },
      create: {
        eventId: dto.eventId,
        email: normalizedEmail,
        firstName: dto.firstName.trim(),
        lastName: (dto.lastName ?? '').trim(),
        phone: (dto.phone ?? '').trim(),
        designation: (dto.designation ?? '').trim(),
        company: (dto.company ?? '').trim(),
        industry: (dto.industry ?? '').trim(),
        businessType: (dto.businessType ?? 'Business').trim(),
        city: (dto.city ?? '').trim(),
        address: dto.address?.trim() || null,
        websiteUrl: dto.websiteUrl?.trim() || null,
        interestedIn,
        consentGiven: true,
        consentedAt: now,
        profileCompleted: true,
        profileCompletedAt: now,
        lastActiveAt: now,
      },
    });

    // Determine connection targets strictly inside this event community
    let targetIds: string[] = [];
    if (dto.connectToAllCategory) {
      const categories =
        normalizedCategories.length > 0
          ? normalizedCategories
          : dto.targetCategory && dto.targetCategory.toUpperCase() !== 'ALL'
            ? [dto.targetCategory]
            : [];
      const connectAll = categories.length === 0;
      const matches = await this.prisma.attendee.findMany({
        where: {
          eventId: dto.eventId,
          id: { not: attendee.id },
          isPaused: false,
          ...(connectAll
            ? {}
            : {
                OR: categories.flatMap((cat) => [
                  { industry: { contains: cat, mode: 'insensitive' as const } },
                  { businessType: { contains: cat, mode: 'insensitive' as const } },
                  { designation: { contains: cat, mode: 'insensitive' as const } },
                  { occupation: { contains: cat, mode: 'insensitive' as const } },
                ]),
              }),
        },
        select: { id: true },
        take: 100,
      });
      targetIds = matches.map((m) => m.id);
    } else if (dto.selectedAttendeeIds && dto.selectedAttendeeIds.length > 0) {
      const validTargets = await this.prisma.attendee.findMany({
        where: {
          eventId: dto.eventId,
          id: { in: dto.selectedAttendeeIds.filter((id) => id !== attendee.id) },
          isPaused: false,
        },
        select: { id: true },
      });
      targetIds = validTargets.map((m) => m.id);
    }

    let connectionsSentCount = 0;
    if (targetIds.length > 0) {
      // Avoid creating duplicate reverse pairs if another attendee already connected with us
      const existingPairs = await this.prisma.connectionRequest.findMany({
        where: {
          eventId: dto.eventId,
          OR: [
            { senderId: attendee.id, receiverId: { in: targetIds } },
            { receiverId: attendee.id, senderId: { in: targetIds } },
          ],
        },
        select: { senderId: true, receiverId: true },
      });
      const alreadyLinked = new Set<string>();
      for (const p of existingPairs) {
        alreadyLinked.add(p.senderId === attendee.id ? p.receiverId : p.senderId);
      }
      const freshTargetIds = targetIds.filter((id) => !alreadyLinked.has(id));

      if (freshTargetIds.length > 0) {
        const created = await this.prisma.connectionRequest.createMany({
          data: freshTargetIds.map((receiverId) => ({
            eventId: dto.eventId,
            senderId: attendee.id,
            receiverId,
            status: 'ACCEPTED',
            respondedAt: now,
            message:
              interestedIn.length > 0
                ? `Connected around ${interestedIn.join(', ')} at ${event.name}.`
                : `Connected at ${event.name}.`,
          })),
          skipDuplicates: true,
        });
        connectionsSentCount = created.count;
      }
    }

    const tokens = await this.generateTokenPair({
      sub: attendee.id,
      email: attendee.email,
      role: 'attendee',
      eventId: dto.eventId,
      isSuperAdmin: false,
    });

    await this.storeRefreshToken(attendee.id, 'attendee', tokens.refreshToken);

    this.logger.log(
      `Attendee quick-onboarded: ${attendee.email} (event: ${dto.eventId}, connectionsSent: ${connectionsSentCount})`,
    );

    return {
      ...tokens,
      connectionsSentCount,
      user: {
        id: attendee.id,
        email: attendee.email,
        name: `${attendee.firstName} ${attendee.lastName}`.trim() || attendee.email,
        role: 'attendee',
        eventId: dto.eventId,
        profileCompleted: true,
      },
    };
  }

  // ──────────────────────────────────────────────
  // Token Management
  // ──────────────────────────────────────────────

  async refreshToken(refreshToken: string) {
    let payload: JwtTokenPayload;

    try {
      payload = this.jwtService.verify<JwtTokenPayload>(refreshToken, {
        secret: this.configService.get<string>('JWT_REFRESH_SECRET'),
      });
    } catch {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }

    if (payload.type !== 'refresh') {
      throw new UnauthorizedException('Invalid token type');
    }

    const isValid = await this.validateRefreshToken(payload.sub, refreshToken);

    if (!isValid) {
      throw new UnauthorizedException('Refresh token has been revoked');
    }

    const tokens = await this.generateTokenPair({
      sub: payload.sub,
      email: payload.email,
      role: payload.role,
      organiserId: payload.organiserId,
      eventId: payload.eventId,
      isSuperAdmin: payload.isSuperAdmin,
    });

    // Revoke the old refresh token and store the new one
    await this.revokeRefreshToken(refreshToken);
    await this.storeRefreshToken(payload.sub, payload.role, tokens.refreshToken);

    return tokens;
  }

  async logout(userId: string, role: string) {
    // Revoke all refresh tokens for this user
    await this.prisma.refreshToken.updateMany({
      where: {
        userId,
        userRole: role,
        revokedAt: null,
      },
      data: { revokedAt: new Date() },
    });

    this.logger.log(`User logged out: ${userId} (${role})`);
    return { message: 'Logged out successfully' };
  }

  // ──────────────────────────────────────────────
  // Private Helpers
  // ──────────────────────────────────────────────

  private generateOtp(length: number): string {
    const min = Math.pow(10, length - 1);
    const max = Math.pow(10, length) - 1;
    return crypto.randomInt(min, max + 1).toString();
  }

  private generateSecureToken(): string {
    return crypto.randomBytes(32).toString('hex');
  }

  private hashToken(token: string): string {
    return crypto.createHash('sha256').update(token).digest('hex');
  }

  private async generateTokenPair(payload: Omit<JwtTokenPayload, 'type'>): Promise<TokenPair> {
    const accessPayload: JwtTokenPayload = { ...payload, type: 'access' };
    const refreshPayload: JwtTokenPayload = { ...payload, type: 'refresh' };

    const refreshExpiry = this.configService.get<string>('JWT_REFRESH_EXPIRY', '7d');

    const [accessToken, refreshToken] = await Promise.all([
      this.jwtService.signAsync(accessPayload, {
        secret: this.configService.get<string>('JWT_SECRET'),
        expiresIn: this.configService.get<string>('JWT_ACCESS_EXPIRY', '15m') as any,
      }),
      this.jwtService.signAsync(refreshPayload, {
        secret: this.configService.get<string>('JWT_REFRESH_SECRET'),
        expiresIn: refreshExpiry as any,
      }),
    ]);

    return { accessToken, refreshToken };
  }

  private async storeRefreshToken(userId: string, userRole: string, refreshToken: string): Promise<void> {
    const tokenHash = this.hashToken(refreshToken);
    const refreshExpiry = this.configService.get<string>('JWT_REFRESH_EXPIRY', '7d');
    // Parse the expiry string (e.g., '7d') into seconds
    const expiresAt = this.parseExpiryToDate(refreshExpiry);

    await this.prisma.refreshToken.create({
      data: {
        userId,
        userRole,
        tokenHash,
        expiresAt,
      },
    });
  }

  private async validateRefreshToken(
    userId: string,
    refreshToken: string,
  ): Promise<boolean> {
    const tokenHash = this.hashToken(refreshToken);

    const record = await this.prisma.refreshToken.findFirst({
      where: {
        userId,
        tokenHash,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
    });

    return !!record;
  }

  private async revokeRefreshToken(refreshToken: string): Promise<void> {
    const tokenHash = this.hashToken(refreshToken);

    await this.prisma.refreshToken.updateMany({
      where: {
        tokenHash,
        revokedAt: null,
      },
      data: { revokedAt: new Date() },
    });
  }

  private parseExpiryToDate(expiry: string): Date {
    const match = expiry.match(/^(\d+)([smhd])$/);
    if (!match) {
      // Default to 7 days
      return new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    }

    const value = parseInt(match[1], 10);
    const unit = match[2];

    switch (unit) {
      case 's': return new Date(Date.now() + value * 1000);
      case 'm': return new Date(Date.now() + value * 60 * 1000);
      case 'h': return new Date(Date.now() + value * 60 * 60 * 1000);
      case 'd': return new Date(Date.now() + value * 24 * 60 * 60 * 1000);
      default: return new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    }
  }
}
