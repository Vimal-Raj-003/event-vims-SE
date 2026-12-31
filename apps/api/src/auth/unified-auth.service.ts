import {
  Injectable,
  UnauthorizedException,
  ForbiddenException,
  ConflictException,
  BadRequestException,
  NotFoundException,
  Logger,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import { MailService } from '../mail/mail.service';
import { SmsService } from '../mail/sms.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { normalizeMobile, looksLikeAdminLoginId } from '../common/utils/phone.util';
import type { CurrentUserData } from './decorators/current-user.decorator';
import * as crypto from 'crypto';
import * as bcrypt from 'bcrypt';

export interface UnifiedUserRow {
  id: string;
  full_name: string;
  email: string;
  mobile: string | null;
  mobile_normalized: string | null;
  admin_login_id: string | null;
  password_hash: string | null;
  status: string;
  blocked_reason: string | null;
  email_verified_at: Date | null;
  can_attend: boolean;
  can_organise: boolean;
  is_admin: boolean;
  default_portal: string;
  organiser_id: string | null;
  super_admin_id: string | null;
  last_login_at: Date | null;
}

export interface OrganiserAppRow {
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
}

interface UnifiedJwtPayload {
  sub: string;
  userId: string;
  email: string;
  role: string;
  canAttend: boolean;
  canOrganise: boolean;
  isAdmin: boolean;
  isSuperAdmin: boolean;
  organiserId?: string;
  eventId?: string;
  attendeeId?: string;
  type: 'access' | 'refresh';
}

@Injectable()
export class UnifiedAuthService {
  private readonly logger = new Logger(UnifiedAuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly mailService: MailService,
    private readonly smsService: SmsService,
    private readonly realtime: RealtimeGateway,
  ) {}

  getOtpDeliveryStatus() {
    return {
      emailConfigured: this.mailService.isRealEmailConfigured(),
      smsConfigured: this.smsService.isRealSmsConfigured(),
      smsProvider: this.smsService.getActiveProvider(),
      mode:
        this.mailService.isRealEmailConfigured() || this.smsService.isRealSmsConfigured()
          ? 'live'
          : 'dev_console',
    };
  }

  private async dispatchDualChannelOtp(
    email: string,
    mobileE164: string | null | undefined,
    otp: string,
    purpose: string,
  ): Promise<{
    emailDelivered: boolean;
    smsDelivered: boolean;
    channels: string[];
  }> {
    let emailDelivered = false;
    let smsDelivered = false;

    const [mailOutcome, smsOutcome] = await Promise.allSettled([
      this.mailService.sendOtpEmail(email, otp, purpose),
      mobileE164 ? this.smsService.sendOtpSms(mobileE164, otp, purpose) : Promise.resolve({ delivered: false, provider: 'dev_console' as const }),
    ]);

    if (mailOutcome.status === 'fulfilled') {
      emailDelivered = mailOutcome.value.delivered;
    } else {
      this.logger.warn(`OTP email delivery error for ${email}: ${(mailOutcome.reason as Error)?.message}`);
    }

    if (smsOutcome.status === 'fulfilled') {
      smsDelivered = smsOutcome.value.delivered;
    } else {
      this.logger.warn(`OTP SMS delivery error for ${mobileE164}: ${(smsOutcome.reason as Error)?.message}`);
    }

    const channels: string[] = [];
    if (emailDelivered) channels.push('email');
    if (smsDelivered) channels.push('sms');

    // In production, fail explicitly if neither channel delivered
    if (
      this.configService.get<string>('NODE_ENV') === 'production' &&
      !emailDelivered &&
      !smsDelivered
    ) {
      throw new BadRequestException(
        'Could not deliver verification OTP right now. Please try again shortly.',
      );
    }

    return { emailDelivered, smsDelivered, channels };
  }

  private makeId(prefix: string): string {
    return `${prefix}_${crypto.randomBytes(10).toString('hex')}`;
  }

  private hashToken(token: string): string {
    return crypto.createHash('sha256').update(token).digest('hex');
  }

  private generateSixDigitOtp(): string {
    return crypto.randomInt(100000, 1000000).toString();
  }

  private parseExpiryToDate(expiry: string): Date {
    const match = expiry.match(/^(\d+)([smhd])$/);
    if (!match) return new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const value = parseInt(match[1], 10);
    const mult: Record<string, number> = {
      s: 1000,
      m: 60 * 1000,
      h: 60 * 60 * 1000,
      d: 24 * 60 * 60 * 1000,
    };
    return new Date(Date.now() + value * (mult[match[2]] ?? 86400000));
  }

  private computePrimaryRole(user: UnifiedUserRow): 'super-admin' | 'organiser' | 'attendee' {
    if (user.is_admin) return 'super-admin';
    if (user.can_organise) return 'organiser';
    return 'attendee';
  }

  private computeRedirect(user: UnifiedUserRow): string {
    if (user.is_admin) return '/admin/overview';
    if (user.can_organise) return '/dashboard';
    return '/home';
  }

  private async findLatestAttendeeForUser(user: UnifiedUserRow, preferredEventId?: string) {
    if (preferredEventId) {
      const exact = await this.prisma.$queryRawUnsafe<
        Array<{ id: string; event_id: string; profile_completed: boolean }>
      >(
        `SELECT id, event_id, profile_completed
         FROM attendees
         WHERE event_id = $1 AND (user_id = $2 OR LOWER(email) = $3)
         ORDER BY last_active_at DESC
         LIMIT 1`,
        preferredEventId,
        user.id,
        user.email.toLowerCase(),
      );
      if (exact[0]) return exact[0];
    }

    const latest = await this.prisma.$queryRawUnsafe<
      Array<{ id: string; event_id: string; profile_completed: boolean }>
    >(
      `SELECT id, event_id, profile_completed
       FROM attendees
       WHERE user_id = $1 OR LOWER(email) = $2
       ORDER BY last_active_at DESC, registered_at DESC
       LIMIT 1`,
      user.id,
      user.email.toLowerCase(),
    );
    return latest[0] ?? null;
  }

  private async findLatestOrganiserApplication(userId: string): Promise<OrganiserAppRow | null> {
    const rows = await this.prisma.$queryRawUnsafe<OrganiserAppRow[]>(
      `SELECT id, user_id, organisation, contact_email, contact_mobile, website_url, description,
              status::text AS status, rejection_reason, reviewed_at, created_at
       FROM organiser_applications
       WHERE user_id = $1
       ORDER BY created_at DESC
       LIMIT 1`,
      userId,
    );
    return rows[0] ?? null;
  }

  private async findUserByIdentifier(identifier: string): Promise<UnifiedUserRow | null> {
    const raw = identifier.trim();
    if (!raw) return null;

    // 1. Admin Login ID (e.g. VIMS-ADM-001)
    if (looksLikeAdminLoginId(raw)) {
      const rows = await this.prisma.$queryRawUnsafe<UnifiedUserRow[]>(
        `SELECT id, full_name, email, mobile, mobile_normalized, admin_login_id, password_hash,
                status::text AS status, blocked_reason, email_verified_at,
                can_attend, can_organise, is_admin, default_portal::text AS default_portal,
                organiser_id, super_admin_id, last_login_at
         FROM users
         WHERE UPPER(admin_login_id) = UPPER($1)
         LIMIT 1`,
        raw,
      );
      return rows[0] ?? null;
    }

    // 2. Email address
    if (raw.includes('@')) {
      const email = raw.toLowerCase();
      const rows = await this.prisma.$queryRawUnsafe<UnifiedUserRow[]>(
        `SELECT id, full_name, email, mobile, mobile_normalized, admin_login_id, password_hash,
                status::text AS status, blocked_reason, email_verified_at,
                can_attend, can_organise, is_admin, default_portal::text AS default_portal,
                organiser_id, super_admin_id, last_login_at
         FROM users
         WHERE LOWER(email) = $1
         LIMIT 1`,
        email,
      );
      if (rows[0]) return rows[0];

      // Lazy auto-link fallback if a super_admin or organiser was created outside unified auth
      const sa = await this.prisma.superAdmin.findUnique({ where: { email } });
      if (sa) {
        const userId = this.makeId('usr');
        const code = `VIMS-ADM-${String(crypto.randomInt(100, 999))}`;
        await this.prisma.$executeRawUnsafe(
          `INSERT INTO users (id, full_name, email, admin_login_id, password_hash, status, email_verified_at,
             can_attend, can_organise, is_admin, default_portal, super_admin_id, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, 'ACTIVE'::"AccountStatus", NOW(), true, false, true, 'ADMIN'::"DefaultPortal", $6, NOW(), NOW())
           ON CONFLICT (email) DO NOTHING`,
          userId,
          sa.name,
          email,
          code,
          sa.passwordHash,
          sa.id,
        );
        return this.findUserByIdentifier(email);
      }

      const org = await this.prisma.organiser.findUnique({ where: { email } });
      if (org) {
        const userId = this.makeId('usr');
        const mobileNorm = normalizeMobile(org.mobile);
        await this.prisma.$executeRawUnsafe(
          `INSERT INTO users (id, full_name, email, mobile, mobile_normalized, password_hash, status, email_verified_at,
             can_attend, can_organise, is_admin, default_portal, organiser_id, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7::"AccountStatus", $8, true, true, false, 'ORGANISER'::"DefaultPortal", $9, NOW(), NOW())
           ON CONFLICT (email) DO NOTHING`,
          userId,
          org.name,
          email,
          org.mobile,
          mobileNorm,
          org.passwordHash,
          org.status === 'SUSPENDED' ? 'SUSPENDED' : 'ACTIVE',
          org.emailVerifiedAt,
          org.id,
        );
        return this.findUserByIdentifier(email);
      }

      return null;
    }

    // 3. Registered Mobile Number (normalized to canonical E.164)
    const normalized = normalizeMobile(raw);
    if (!normalized) return null;

    const rows = await this.prisma.$queryRawUnsafe<UnifiedUserRow[]>(
      `SELECT id, full_name, email, mobile, mobile_normalized, admin_login_id, password_hash,
              status::text AS status, blocked_reason, email_verified_at,
              can_attend, can_organise, is_admin, default_portal::text AS default_portal,
              organiser_id, super_admin_id, last_login_at
       FROM users
       WHERE mobile_normalized = $1
       LIMIT 1`,
      normalized,
    );
    return rows[0] ?? null;
  }

  private async issueSession(user: UnifiedUserRow, preferredEventId?: string) {
    const primaryRole = this.computePrimaryRole(user);
    const activeAttendee = await this.findLatestAttendeeForUser(user, preferredEventId);
    const organiserApp = await this.findLatestOrganiserApplication(user.id);

    let organisation: string | undefined;
    if (user.organiser_id) {
      const org = await this.prisma.organiser.findUnique({
        where: { id: user.organiser_id },
        select: { organisation: true },
      });
      organisation = org?.organisation;
    }

    // Keep `sub` compatible with existing controllers while `userId` is always canonical `users.id`
    const sub =
      primaryRole === 'super-admin'
        ? (user.super_admin_id ?? user.id)
        : primaryRole === 'organiser'
          ? (user.organiser_id ?? user.id)
          : (activeAttendee?.id ?? user.id);

    const basePayload: Omit<UnifiedJwtPayload, 'type'> = {
      sub,
      userId: user.id,
      email: user.email,
      role: primaryRole,
      canAttend: user.can_attend,
      canOrganise: user.can_organise,
      isAdmin: user.is_admin,
      isSuperAdmin: user.is_admin,
      ...(user.can_organise && user.organiser_id ? { organiserId: user.organiser_id } : {}),
      ...(activeAttendee ? { eventId: activeAttendee.event_id, attendeeId: activeAttendee.id } : {}),
    };

    const refreshExpiry = this.configService.get<string>('JWT_REFRESH_EXPIRY', '7d');
    const [accessToken, refreshToken] = await Promise.all([
      this.jwtService.signAsync(
        { ...basePayload, type: 'access' },
        {
          secret: this.configService.get<string>('JWT_SECRET'),
          expiresIn: this.configService.get<string>('JWT_ACCESS_EXPIRY', '15m') as any,
        },
      ),
      this.jwtService.signAsync(
        { ...basePayload, type: 'refresh' },
        {
          secret: this.configService.get<string>('JWT_REFRESH_SECRET'),
          expiresIn: refreshExpiry as any,
        },
      ),
    ]);

    await this.prisma.refreshToken.create({
      data: {
        userId: user.id,
        userRole: primaryRole,
        tokenHash: this.hashToken(refreshToken),
        expiresAt: this.parseExpiryToDate(refreshExpiry),
      },
    });

    return {
      accessToken,
      refreshToken,
      redirectTo: this.computeRedirect(user),
      user: {
        id: sub,
        userId: user.id,
        email: user.email,
        name: user.full_name,
        mobile: user.mobile,
        adminLoginId: user.admin_login_id,
        role: primaryRole,
        defaultPortal: user.default_portal,
        capabilities: {
          attendee: user.can_attend,
          organiser: user.can_organise,
          admin: user.is_admin,
        },
        status: user.status,
        organisation,
        organiserId: user.can_organise ? user.organiser_id : null,
        eventId: activeAttendee?.event_id ?? null,
        attendeeId: activeAttendee?.id ?? null,
        profileCompleted: activeAttendee?.profile_completed ?? true,
        organiserApplication: organiserApp
          ? {
              id: organiserApp.id,
              organisation: organiserApp.organisation,
              status: organiserApp.status,
              rejectionReason: organiserApp.rejection_reason,
              createdAt: organiserApp.created_at,
              reviewedAt: organiserApp.reviewed_at,
            }
          : null,
      },
    };
  }

  // ──────────────────────────────────────────────
  // 1. Common Login (Email / Mobile / Admin ID + Password)
  // ──────────────────────────────────────────────

  async login(dto: { identifier: string; password: string }) {
    const user = await this.findUserByIdentifier(dto.identifier);
    if (!user) {
      throw new UnauthorizedException('Invalid credentials. Please check your email, mobile number, or password.');
    }

    if (user.status === 'BLOCKED') {
      const reason = user.blocked_reason ? ` Reason: ${user.blocked_reason}` : '';
      throw new ForbiddenException({
        code: 'ACCOUNT_BLOCKED',
        message: `Your account has been blocked.${reason} Please contact VIMS support.`,
      });
    }

    if (user.status === 'SUSPENDED') {
      throw new ForbiddenException({
        code: 'ACCOUNT_SUSPENDED',
        message: 'Your account is currently suspended. Please contact VIMS support.',
      });
    }

    if (user.can_organise && user.organiser_id) {
      const org = await this.prisma.organiser.findUnique({
        where: { id: user.organiser_id },
        select: { status: true },
      });
      if (org?.status === 'SUSPENDED') {
        throw new ForbiddenException({
          code: 'ACCOUNT_SUSPENDED',
          message: 'Your organiser account is suspended. Please contact VIMS support.',
        });
      }
    }

    if (!user.password_hash) {
      throw new UnauthorizedException({
        code: 'PASSWORD_NOT_SET',
        email: user.email,
        message:
          'We found your previous event profile! Please set a password using Forgot Password or Create Account to continue.',
      });
    }

    const valid = await bcrypt.compare(dto.password, user.password_hash);
    if (!valid) {
      throw new UnauthorizedException('Invalid credentials. Please check your email, mobile number, or password.');
    }

    if (!user.email_verified_at && !user.is_admin) {
      throw new ForbiddenException({
        code: 'EMAIL_NOT_VERIFIED',
        email: user.email,
        message: 'Please verify your email address with the 6-digit OTP before logging in.',
      });
    }

    await this.prisma.$executeRawUnsafe(
      `UPDATE users SET last_login_at = NOW(), updated_at = NOW() WHERE id = $1`,
      user.id,
    );

    if (user.super_admin_id) {
      await this.prisma.superAdmin
        .update({ where: { id: user.super_admin_id }, data: { lastLoginAt: new Date() } })
        .catch(() => {});
    }

    this.logger.log(
      `Unified login: ${user.email} (userId=${user.id}, portal=${this.computeRedirect(user)})`,
    );

    return this.issueSession(user);
  }

  // ──────────────────────────────────────────────
  // 1B. Unified Mobile / Email 6-Digit OTP Login
  // ──────────────────────────────────────────────

  async requestLoginOtp(identifier: string) {
    const raw = identifier.trim();
    if (!raw) {
      throw new BadRequestException('Please enter your registered mobile number or email.');
    }
    if (looksLikeAdminLoginId(raw)) {
      throw new BadRequestException('Admin Login IDs must sign in with password.');
    }

    const user = await this.findUserByIdentifier(raw);
    if (!user) {
      throw new NotFoundException(
        'No VIMS account found with this mobile number or email. Please create an account first.',
      );
    }

    if (user.status === 'BLOCKED' || user.status === 'SUSPENDED') {
      throw new ForbiddenException({
        code: user.status === 'BLOCKED' ? 'ACCOUNT_BLOCKED' : 'ACCOUNT_SUSPENDED',
        message: user.blocked_reason
          ? `Your account has been blocked. Reason: ${user.blocked_reason}`
          : 'Your account has been blocked or suspended. Please contact VIMS support.',
      });
    }

    const recent = await this.prisma.otpVerification.findFirst({
      where: {
        email: user.email,
        purpose: 'account_login_otp',
        createdAt: { gt: new Date(Date.now() - 60 * 1000) },
      },
      orderBy: { createdAt: 'desc' },
    });
    if (recent) {
      throw new BadRequestException('Please wait 60 seconds before requesting another OTP.');
    }

    const otp = this.generateSixDigitOtp();
    await this.prisma.otpVerification.create({
      data: {
        email: user.email,
        otpHash: this.hashToken(otp),
        purpose: 'account_login_otp',
        expiresAt: new Date(Date.now() + 10 * 60 * 1000),
      },
    });

    const mobileE164 = user.mobile_normalized ?? normalizeMobile(user.mobile);
    const delivery = await this.dispatchDualChannelOtp(
      user.email,
      mobileE164,
      otp,
      'VIMS Events Login',
    );

    const isDev = this.configService.get<string>('NODE_ENV') !== 'production';
    const anyRealDelivery = delivery.emailDelivered || delivery.smsDelivered;

    const [local, domain] = user.email.split('@');
    const maskedEmail = local && domain ? `${local.slice(0, 2)}***@${domain}` : user.email;
    const maskedMobile = mobileE164
      ? `${mobileE164.slice(0, 4)}****${mobileE164.slice(-3)}`
      : null;

    const message =
      delivery.smsDelivered && delivery.emailDelivered
        ? `6-digit OTP sent to your mobile (${maskedMobile}) and email (${maskedEmail}).`
        : delivery.smsDelivered
          ? `6-digit OTP sent via SMS to ${maskedMobile}.`
          : delivery.emailDelivered
            ? `6-digit OTP sent to your registered email (${maskedEmail}).`
            : '6-digit OTP generated (configure SMS/SMTP provider in .env for live phone/email delivery).';

    this.logger.log(
      `Login OTP dispatched for ${user.email} (channels=${delivery.channels.join(',') || 'dev_console'})`,
    );

    return {
      sent: true,
      maskedEmail,
      maskedMobile,
      delivery,
      message,
      devOtp: isDev && !anyRealDelivery ? otp : undefined,
    };
  }

  async verifyLoginOtp(dto: { identifier: string; otp: string }) {
    const user = await this.findUserByIdentifier(dto.identifier);
    if (!user) {
      throw new UnauthorizedException('Invalid credentials or account not found.');
    }

    if (user.status === 'BLOCKED' || user.status === 'SUSPENDED') {
      throw new ForbiddenException({
        code: user.status === 'BLOCKED' ? 'ACCOUNT_BLOCKED' : 'ACCOUNT_SUSPENDED',
        message: user.blocked_reason
          ? `Your account has been blocked. Reason: ${user.blocked_reason}`
          : 'Your account has been blocked or suspended. Please contact VIMS support.',
      });
    }

    const otpHash = this.hashToken(dto.otp.trim());
    const record = await this.prisma.otpVerification.findFirst({
      where: {
        email: user.email,
        purpose: 'account_login_otp',
        usedAt: null,
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!record || record.otpHash !== otpHash) {
      throw new BadRequestException('Invalid or expired 6-digit OTP. Please try again.');
    }

    await this.prisma.otpVerification.update({
      where: { id: record.id },
      data: { usedAt: new Date() },
    });

    await this.prisma.$executeRawUnsafe(
      `UPDATE users
       SET email_verified_at = COALESCE(email_verified_at, NOW()),
           last_login_at = NOW(),
           updated_at = NOW()
       WHERE id = $1`,
      user.id,
    );

    const refreshed = (await this.findUserByIdentifier(user.email))!;
    this.logger.log(`OTP login succeeded for ${user.email} (userId=${user.id})`);

    return this.issueSession(refreshed);
  }

  // ──────────────────────────────────────────────
  // 2. New User Registration (Default ATTENDEE + 6-digit Email OTP)
  // ──────────────────────────────────────────────

  async register(dto: {
    fullName: string;
    email: string;
    mobile: string;
    password: string;
    confirmPassword?: string;
  }) {
    if (dto.confirmPassword !== undefined && dto.confirmPassword !== dto.password) {
      throw new BadRequestException('Passwords do not match.');
    }
    const email = dto.email.trim().toLowerCase();
    const fullName = dto.fullName.trim();
    const mobileNormalized = normalizeMobile(dto.mobile);
    if (!mobileNormalized) {
      throw new BadRequestException('Please enter a valid mobile number (at least 8–10 digits).');
    }

    const existingByEmail = await this.findUserByIdentifier(email);
    if (existingByEmail && existingByEmail.password_hash) {
      throw new ConflictException('An account with this email already exists. Please log in instead.');
    }

    const existingByMobile = await this.prisma.$queryRawUnsafe<Array<{ id: string; email: string }>>(
      `SELECT id, email FROM users WHERE mobile_normalized = $1 LIMIT 1`,
      mobileNormalized,
    );
    if (existingByMobile[0] && existingByMobile[0].id !== existingByEmail?.id) {
      throw new ConflictException('This mobile number is already registered with another account.');
    }

    const saltRounds = this.configService.get<number>('BCRYPT_SALT_ROUNDS', 12);
    const passwordHash = await bcrypt.hash(dto.password, saltRounds);

    let userId: string;
    if (existingByEmail && !existingByEmail.password_hash) {
      // Legacy OTP attendee claiming their unified account — preserve 100% of past event history!
      userId = existingByEmail.id;
      await this.prisma.$executeRawUnsafe(
        `UPDATE users
         SET full_name = $1,
             mobile = $2,
             mobile_normalized = $3,
             password_hash = $4,
             email_verified_at = NULL,
             updated_at = NOW()
         WHERE id = $5`,
        fullName,
        dto.mobile.trim(),
        mobileNormalized,
        passwordHash,
        userId,
      );
    } else {
      userId = this.makeId('usr');
      await this.prisma.$executeRawUnsafe(
        `INSERT INTO users (
           id, full_name, email, mobile, mobile_normalized, password_hash,
           status, email_verified_at, can_attend, can_organise, is_admin,
           default_portal, created_at, updated_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, 'ACTIVE'::"AccountStatus", NULL, true, false, false, 'ATTENDEE'::"DefaultPortal", NOW(), NOW())`,
        userId,
        fullName,
        email,
        dto.mobile.trim(),
        mobileNormalized,
        passwordHash,
      );

      // Link any existing attendee records for this email
      await this.prisma.$executeRawUnsafe(
        `UPDATE attendees SET user_id = $1 WHERE LOWER(TRIM(email)) = $2 AND user_id IS NULL`,
        userId,
        email,
      );
    }

    const otp = this.generateSixDigitOtp();
    await this.prisma.otpVerification.create({
      data: {
        email,
        otpHash: this.hashToken(otp),
        purpose: 'account_email_otp',
        expiresAt: new Date(Date.now() + 10 * 60 * 1000),
      },
    });

    const delivery = await this.dispatchDualChannelOtp(
      email,
      mobileNormalized,
      otp,
      'VIMS Events Account Verification',
    );

    const isDev = this.configService.get<string>('NODE_ENV') !== 'production';
    const anyRealDelivery = delivery.emailDelivered || delivery.smsDelivered;
    this.logger.log(
      `Account registration initiated for ${email} (userId=${userId}, channels=${delivery.channels.join(',') || 'dev_console'})`,
    );

    const message =
      delivery.emailDelivered && delivery.smsDelivered
        ? 'A 6-digit verification code has been sent to your email and mobile number.'
        : delivery.emailDelivered
          ? 'A 6-digit verification code has been sent to your email address.'
          : delivery.smsDelivered
            ? 'A 6-digit verification code has been sent via SMS to your mobile number.'
            : 'A 6-digit verification code has been generated (configure SMTP/Resend or SMS provider in .env for real inbox/phone delivery).';

    return {
      userId,
      email,
      requiresVerification: true,
      delivery,
      message,
      // Only expose devOtp when no real provider delivered the OTP in development mode
      devOtp: isDev && !anyRealDelivery ? otp : undefined,
    };
  }

  async verifyEmailOtp(dto: { email: string; otp: string }) {
    const email = dto.email.trim().toLowerCase();
    const otpHash = this.hashToken(dto.otp.trim());

    const record = await this.prisma.otpVerification.findFirst({
      where: {
        email,
        purpose: 'account_email_otp',
        usedAt: null,
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!record || record.otpHash !== otpHash) {
      throw new BadRequestException('Invalid or expired 6-digit OTP. Please try again or request a new code.');
    }

    const user = await this.findUserByIdentifier(email);
    if (!user) {
      throw new NotFoundException('Account not found.');
    }

    await this.prisma.$transaction([
      this.prisma.otpVerification.update({
        where: { id: record.id },
        data: { usedAt: new Date() },
      }),
    ]);

    await this.prisma.$executeRawUnsafe(
      `UPDATE users SET email_verified_at = NOW(), last_login_at = NOW(), updated_at = NOW() WHERE id = $1`,
      user.id,
    );

    const refreshed = (await this.findUserByIdentifier(email))!;
    this.logger.log(`Email verified via OTP: ${email} (userId=${user.id})`);

    return this.issueSession(refreshed);
  }

  async resendEmailOtp(emailRaw: string) {
    const email = emailRaw.trim().toLowerCase();
    const user = await this.findUserByIdentifier(email);
    if (!user) {
      return { message: 'If an account exists for this email, a new 6-digit OTP has been sent.' };
    }
    if (user.email_verified_at) {
      return { alreadyVerified: true, message: 'Email is already verified. Please log in.' };
    }

    // Enforce 60-second resend cooldown
    const recent = await this.prisma.otpVerification.findFirst({
      where: {
        email,
        purpose: 'account_email_otp',
        createdAt: { gt: new Date(Date.now() - 60 * 1000) },
      },
      orderBy: { createdAt: 'desc' },
    });
    if (recent) {
      throw new BadRequestException('Please wait 60 seconds before requesting another OTP.');
    }

    const otp = this.generateSixDigitOtp();
    await this.prisma.otpVerification.create({
      data: {
        email,
        otpHash: this.hashToken(otp),
        purpose: 'account_email_otp',
        expiresAt: new Date(Date.now() + 10 * 60 * 1000),
      },
    });

    const delivery = await this.dispatchDualChannelOtp(
      email,
      user.mobile_normalized ?? normalizeMobile(user.mobile),
      otp,
      'VIMS Events Account Verification',
    );

    const isDev = this.configService.get<string>('NODE_ENV') !== 'production';
    const anyRealDelivery = delivery.emailDelivered || delivery.smsDelivered;
    return {
      message:
        delivery.emailDelivered && delivery.smsDelivered
          ? 'A fresh 6-digit OTP has been sent to your email and mobile number.'
          : delivery.emailDelivered
            ? 'A fresh 6-digit OTP has been sent to your email.'
            : delivery.smsDelivered
              ? 'A fresh 6-digit OTP has been sent via SMS to your mobile number.'
              : 'A fresh 6-digit OTP has been generated.',
      delivery,
      devOtp: isDev && !anyRealDelivery ? otp : undefined,
    };
  }

  // ──────────────────────────────────────────────
  // 3. Unified Forgot & Reset Password (OTP-based)
  // ──────────────────────────────────────────────

  async forgotPassword(identifier: string) {
    const genericMsg = 'If an account matches those details, a 6-digit password reset OTP has been sent to its registered email.';
    const user = await this.findUserByIdentifier(identifier);
    if (!user) {
      return { message: genericMsg };
    }

    const recent = await this.prisma.otpVerification.findFirst({
      where: {
        email: user.email,
        purpose: 'account_password_reset',
        createdAt: { gt: new Date(Date.now() - 60 * 1000) },
      },
    });
    if (recent) {
      throw new BadRequestException('Please wait 60 seconds before requesting another reset code.');
    }

    const otp = this.generateSixDigitOtp();
    await this.prisma.otpVerification.create({
      data: {
        email: user.email,
        otpHash: this.hashToken(otp),
        purpose: 'account_password_reset',
        expiresAt: new Date(Date.now() + 15 * 60 * 1000),
      },
    });

    const delivery = await this.dispatchDualChannelOtp(
      user.email,
      user.mobile_normalized ?? normalizeMobile(user.mobile),
      otp,
      'VIMS Password Reset',
    );

    const isDev = this.configService.get<string>('NODE_ENV') !== 'production';
    const anyRealDelivery = delivery.emailDelivered || delivery.smsDelivered;
    const [local, domain] = user.email.split('@');
    const maskedEmail = local && domain ? `${local.slice(0, 2)}***@${domain}` : user.email;

    return {
      message:
        delivery.emailDelivered && delivery.smsDelivered
          ? 'A 6-digit password reset OTP has been sent to your email and registered mobile number.'
          : genericMsg,
      email: user.email,
      maskedEmail,
      delivery,
      devOtp: isDev && !anyRealDelivery ? otp : undefined,
    };
  }

  async resetPassword(dto: {
    email?: string;
    identifier?: string;
    otp: string;
    newPassword: string;
    confirmPassword?: string;
  }) {
    if (dto.confirmPassword !== undefined && dto.confirmPassword !== dto.newPassword) {
      throw new BadRequestException('Passwords do not match.');
    }
    const rawId = (dto.email || dto.identifier || '').trim();
    if (!rawId) {
      throw new BadRequestException('Email or mobile identifier is required.');
    }
    const resolvedUser = await this.findUserByIdentifier(rawId);
    const email = (resolvedUser?.email || rawId).trim().toLowerCase();
    const otpHash = this.hashToken(dto.otp.trim());

    const record = await this.prisma.otpVerification.findFirst({
      where: {
        email,
        purpose: 'account_password_reset',
        usedAt: null,
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!record || record.otpHash !== otpHash) {
      throw new BadRequestException('Invalid or expired password reset code.');
    }

    const user = await this.findUserByIdentifier(email);
    if (!user) {
      throw new NotFoundException('Account not found.');
    }

    const saltRounds = this.configService.get<number>('BCRYPT_SALT_ROUNDS', 12);
    const passwordHash = await bcrypt.hash(dto.newPassword, saltRounds);

    await this.prisma.$executeRawUnsafe(
      `UPDATE users
       SET password_hash = $1,
           email_verified_at = COALESCE(email_verified_at, NOW()),
           updated_at = NOW()
       WHERE id = $2`,
      passwordHash,
      user.id,
    );

    if (user.organiser_id) {
      await this.prisma.organiser
        .update({ where: { id: user.organiser_id }, data: { passwordHash } })
        .catch(() => {});
    }
    if (user.super_admin_id) {
      await this.prisma.superAdmin
        .update({ where: { id: user.super_admin_id }, data: { passwordHash } })
        .catch(() => {});
    }

    await this.prisma.otpVerification.update({
      where: { id: record.id },
      data: { usedAt: new Date() },
    });

    // Revoke all active refresh tokens across sessions
    await this.prisma.refreshToken.updateMany({
      where: {
        OR: [{ userId: user.id }, { userId: user.organiser_id ?? '' }, { userId: user.super_admin_id ?? '' }],
        revokedAt: null,
      },
      data: { revokedAt: new Date() },
    });

    this.logger.log(`Password reset completed for unified user: ${email}`);
    return { message: 'Password updated successfully. You can now log in.' };
  }

  // ──────────────────────────────────────────────
  // 4. Session Restoration & Live Capability Sync (/auth/me)
  // ──────────────────────────────────────────────

  async getMe(currentUser: CurrentUserData) {
    let user: UnifiedUserRow | null = null;
    if (currentUser.userId) {
      const rows = await this.prisma.$queryRawUnsafe<UnifiedUserRow[]>(
        `SELECT id, full_name, email, mobile, mobile_normalized, admin_login_id, password_hash,
                status::text AS status, blocked_reason, email_verified_at,
                can_attend, can_organise, is_admin, default_portal::text AS default_portal,
                organiser_id, super_admin_id, last_login_at
         FROM users WHERE id = $1 LIMIT 1`,
        currentUser.userId,
      );
      user = rows[0] ?? null;
    }
    if (!user && currentUser.email) {
      user = await this.findUserByIdentifier(currentUser.email);
    }
    if (!user) {
      throw new UnauthorizedException('User session is no longer valid.');
    }

    if (user.status === 'BLOCKED' || user.status === 'SUSPENDED') {
      throw new ForbiddenException({
        code: user.status === 'BLOCKED' ? 'ACCOUNT_BLOCKED' : 'ACCOUNT_SUSPENDED',
        message: user.blocked_reason
          ? `Your account has been blocked. Reason: ${user.blocked_reason}`
          : 'Your account is blocked or suspended. Contact support.',
      });
    }

    const organiserApp = await this.findLatestOrganiserApplication(user.id);
    const activeAttendee = await this.findLatestAttendeeForUser(user, currentUser.eventId);

    const joinedEvents = await this.prisma.$queryRawUnsafe<
      Array<{ attendee_id: string; event_id: string; event_name: string; event_slug: string; venue: string; start_at: Date }>
    >(
      `SELECT a.id AS attendee_id, e.id AS event_id, e.name AS event_name, e.slug AS event_slug, e.venue, e.start_at
       FROM attendees a
       JOIN events e ON e.id = a.event_id
       WHERE a.user_id = $1 OR LOWER(a.email) = $2
       ORDER BY a.last_active_at DESC
       LIMIT 20`,
      user.id,
      user.email.toLowerCase(),
    );

    let organisation: string | undefined;
    if (user.organiser_id) {
      const org = await this.prisma.organiser.findUnique({
        where: { id: user.organiser_id },
        select: { organisation: true },
      });
      organisation = org?.organisation;
    }

    const primaryRole = this.computePrimaryRole(user);

    // If user's capabilities changed since token was issued (e.g. just approved as Organiser),
    // return fresh tokens automatically so the client upgrades cleanly!
    const roleChanged =
      Boolean(currentUser.canOrganise) !== user.can_organise ||
      Boolean(currentUser.isAdmin) !== user.is_admin;

    let refreshedTokens: { accessToken: string; refreshToken: string } | undefined;
    if (roleChanged) {
      const session = await this.issueSession(user, currentUser.eventId);
      refreshedTokens = {
        accessToken: session.accessToken,
        refreshToken: session.refreshToken,
      };
    }

    return {
      redirectTo: this.computeRedirect(user),
      ...(refreshedTokens ? refreshedTokens : {}),
      user: {
        id:
          primaryRole === 'super-admin'
            ? (user.super_admin_id ?? user.id)
            : primaryRole === 'organiser'
              ? (user.organiser_id ?? user.id)
              : (activeAttendee?.id ?? user.id),
        userId: user.id,
        email: user.email,
        name: user.full_name,
        mobile: user.mobile,
        adminLoginId: user.admin_login_id,
        role: primaryRole,
        defaultPortal: user.default_portal,
        capabilities: {
          attendee: user.can_attend,
          organiser: user.can_organise,
          admin: user.is_admin,
        },
        status: user.status,
        organisation,
        organiserId: user.can_organise ? user.organiser_id : null,
        eventId: activeAttendee?.event_id ?? null,
        attendeeId: activeAttendee?.id ?? null,
        profileCompleted: activeAttendee?.profile_completed ?? true,
        organiserApplication: organiserApp
          ? {
              id: organiserApp.id,
              organisation: organiserApp.organisation,
              status: organiserApp.status,
              rejectionReason: organiserApp.rejection_reason,
              createdAt: organiserApp.created_at,
              reviewedAt: organiserApp.reviewed_at,
            }
          : null,
        joinedEvents: joinedEvents.map((ev) => ({
          attendeeId: ev.attendee_id,
          eventId: ev.event_id,
          name: ev.event_name,
          slug: ev.event_slug,
          venue: ev.venue,
          startAt: ev.start_at,
        })),
      },
    };
  }

  // ──────────────────────────────────────────────
  // 5. Authenticated Event Join (QR / Invite Continuation + Organiser Attending Other Events)
  // ──────────────────────────────────────────────

  async joinEvent(
    currentUser: CurrentUserData,
    eventIdOrSlug: string,
    overrides?: {
      designation?: string;
      company?: string;
      industry?: string;
      businessType?: string;
      city?: string;
    },
  ) {
    const user = currentUser.userId
      ? (
          await this.prisma.$queryRawUnsafe<UnifiedUserRow[]>(
            `SELECT id, full_name, email, mobile, mobile_normalized, admin_login_id, password_hash,
                    status::text AS status, blocked_reason, email_verified_at,
                    can_attend, can_organise, is_admin, default_portal::text AS default_portal,
                    organiser_id, super_admin_id, last_login_at
             FROM users WHERE id = $1 LIMIT 1`,
            currentUser.userId,
          )
        )[0] ?? null
      : await this.findUserByIdentifier(currentUser.email);

    if (!user) {
      throw new UnauthorizedException('User account not found.');
    }
    if (!user.can_attend) {
      throw new ForbiddenException('Attendee capability is disabled for this account.');
    }

    const event = await this.prisma.event.findFirst({
      where: {
        OR: [{ id: eventIdOrSlug }, { slug: eventIdOrSlug }, { shortHash: eventIdOrSlug }],
        status: { not: 'DELETED' },
      },
      select: { id: true, name: true, slug: true, status: true },
    });

    if (!event) {
      throw new NotFoundException('Event not found or no longer active.');
    }

    // Check prior profile from any previous event for smooth pre-fill
    const prior = await this.prisma.$queryRawUnsafe<
      Array<{
        designation: string;
        company: string;
        business_type: string;
        industry: string;
        city: string;
      }>
    >(
      `SELECT designation, company, business_type, industry, city
       FROM attendees
       WHERE user_id = $1 OR LOWER(email) = $2
       ORDER BY last_active_at DESC
       LIMIT 1`,
      user.id,
      user.email.toLowerCase(),
    );

    const parts = user.full_name.trim().split(/\s+/);
    const firstName = parts[0] || user.email.split('@')[0] || 'Member';
    const lastName = parts.slice(1).join(' ');

    const existingAttendee = await this.prisma.attendee.findUnique({
      where: { eventId_email: { eventId: event.id, email: user.email } },
    });

    let attendeeId: string;
    if (existingAttendee) {
      attendeeId = existingAttendee.id;
      await this.prisma.$executeRawUnsafe(
        `UPDATE attendees
         SET user_id = $1, last_active_at = NOW()
         WHERE id = $2`,
        user.id,
        attendeeId,
      );
    } else {
      const created = await this.prisma.attendee.create({
        data: {
          eventId: event.id,
          firstName,
          lastName,
          email: user.email,
          phone: user.mobile ?? '',
          designation: overrides?.designation?.trim() || prior[0]?.designation || '',
          company: overrides?.company?.trim() || prior[0]?.company || '',
          businessType: overrides?.businessType?.trim() || prior[0]?.business_type || 'Business',
          industry: overrides?.industry?.trim() || prior[0]?.industry || '',
          city: overrides?.city?.trim() || prior[0]?.city || '',
          consentGiven: true,
          consentedAt: new Date(),
          profileCompleted: Boolean(overrides?.company || prior[0]?.company),
        },
      });
      attendeeId = created.id;
      await this.prisma.$executeRawUnsafe(
        `UPDATE attendees SET user_id = $1 WHERE id = $2`,
        user.id,
        attendeeId,
      );
    }

    const session = await this.issueSession(user, event.id);
    this.logger.log(`User ${user.email} joined event ${event.id} (attendeeId=${attendeeId})`);

    return {
      ...session,
      joinedEvent: event,
      attendeeId,
    };
  }

  // ──────────────────────────────────────────────
  // 6. Organiser Application Flow
  // ──────────────────────────────────────────────

  async applyForOrganiser(
    currentUser: CurrentUserData,
    dto: {
      organisation?: string;
      organisationName?: string;
      contactName?: string;
      contactEmail?: string;
      contactMobile?: string;
      websiteUrl?: string;
      website?: string;
      description?: string;
      notes?: string;
      eventTypes?: string;
      expectedScale?: string;
    },
  ) {
    const orgName = (dto.organisation || dto.organisationName || '').trim();
    if (!orgName) {
      throw new BadRequestException('Organisation name is required.');
    }
    const website = (dto.websiteUrl || dto.website || '').trim() || null;
    const descParts = [
      dto.description?.trim() || dto.notes?.trim() || '',
      dto.eventTypes?.trim() ? `Event Types: ${dto.eventTypes.trim()}` : '',
      dto.expectedScale?.trim() ? `Expected Scale: ${dto.expectedScale.trim()}` : '',
    ].filter(Boolean);
    const description = descParts.length > 0 ? descParts.join(' | ') : null;

    const user = currentUser.userId
      ? (
          await this.prisma.$queryRawUnsafe<UnifiedUserRow[]>(
            `SELECT id, full_name, email, mobile, mobile_normalized, admin_login_id, password_hash,
                    status::text AS status, blocked_reason, email_verified_at,
                    can_attend, can_organise, is_admin, default_portal::text AS default_portal,
                    organiser_id, super_admin_id, last_login_at
             FROM users WHERE id = $1 LIMIT 1`,
            currentUser.userId,
          )
        )[0] ?? null
      : await this.findUserByIdentifier(currentUser.email);

    if (!user) {
      throw new UnauthorizedException('User account not found.');
    }

    if (user.can_organise) {
      throw new ConflictException('Your account already has approved Organiser access.');
    }

    const pending = await this.prisma.$queryRawUnsafe<Array<{ id: string }>>(
      `SELECT id FROM organiser_applications WHERE user_id = $1 AND status = 'PENDING'::"ApplicationStatus" LIMIT 1`,
      user.id,
    );
    if (pending[0]) {
      throw new ConflictException('You already have a pending organiser application under admin review.');
    }

    const appId = this.makeId('orgapp');
    const contactEmail = (dto.contactEmail?.trim() || user.email).toLowerCase();
    const contactMobile = dto.contactMobile?.trim() || user.mobile || '';

    await this.prisma.$executeRawUnsafe(
      `INSERT INTO organiser_applications (
         id, user_id, organisation, contact_email, contact_mobile, website_url, description,
         status, created_at, updated_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'PENDING'::"ApplicationStatus", NOW(), NOW())`,
      appId,
      user.id,
      orgName,
      contactEmail,
      contactMobile,
      website,
      description,
    );

    this.realtime.emitToAdmins('organiser_application:created', {
      applicationId: appId,
      userId: user.id,
      fullName: user.full_name,
      organisation: orgName,
      email: contactEmail,
    });

    this.logger.log(`Organiser application submitted: ${appId} by ${user.email}`);

    const application = {
      id: appId,
      status: 'PENDING',
      organisation: orgName,
      organisationName: orgName,
      contactEmail,
      contactMobile,
      websiteUrl: website,
      description,
    };

    return {
      id: appId,
      status: 'PENDING',
      organisation: orgName,
      organisationName: orgName,
      application,
      message: 'Your organiser application has been submitted and is pending Admin approval. You can continue using VIMS as an attendee.',
    };
  }

  async getMyOrganiserApplication(currentUser: CurrentUserData) {
    const user = currentUser.userId
      ? (
          await this.prisma.$queryRawUnsafe<UnifiedUserRow[]>(
            `SELECT id, full_name, email, mobile, mobile_normalized, admin_login_id, password_hash,
                    status::text AS status, blocked_reason, email_verified_at,
                    can_attend, can_organise, is_admin, default_portal::text AS default_portal,
                    organiser_id, super_admin_id, last_login_at
             FROM users WHERE id = $1 LIMIT 1`,
            currentUser.userId,
          )
        )[0] ?? null
      : await this.findUserByIdentifier(currentUser.email);

    if (!user) throw new UnauthorizedException('User not found.');
    const app = await this.findLatestOrganiserApplication(user.id);
    return {
      canOrganise: user.can_organise,
      application: app
        ? {
            id: app.id,
            organisation: app.organisation,
            organisationName: app.organisation,
            contactEmail: app.contact_email,
            contactMobile: app.contact_mobile,
            websiteUrl: app.website_url,
            description: app.description,
            status: app.status,
            rejectionReason: app.rejection_reason,
            createdAt: app.created_at,
            reviewedAt: app.reviewed_at,
          }
        : null,
    };
  }

  // ──────────────────────────────────────────────
  // 7. Live-DB Capability-Aware Refresh Token Rotation
  // ──────────────────────────────────────────────

  async refreshUnifiedToken(refreshToken: string) {
    let payload: Partial<UnifiedJwtPayload>;
    try {
      payload = this.jwtService.verify<UnifiedJwtPayload>(refreshToken, {
        secret: this.configService.get<string>('JWT_REFRESH_SECRET'),
      });
    } catch {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }

    if (payload.type !== 'refresh' || !payload.sub) {
      throw new UnauthorizedException('Invalid token type');
    }

    const tokenHash = this.hashToken(refreshToken);
    const stored = await this.prisma.refreshToken.findFirst({
      where: {
        tokenHash,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
    });
    if (!stored) {
      throw new UnauthorizedException('Refresh token has been revoked');
    }

    // Revoke the used refresh token immediately (rotation)
    await this.prisma.refreshToken.updateMany({
      where: { tokenHash, revokedAt: null },
      data: { revokedAt: new Date() },
    });

    // Re-read authoritative live user capabilities from PostgreSQL
    const user = payload.userId
      ? (
          await this.prisma.$queryRawUnsafe<UnifiedUserRow[]>(
            `SELECT id, full_name, email, mobile, mobile_normalized, admin_login_id, password_hash,
                    status::text AS status, blocked_reason, email_verified_at,
                    can_attend, can_organise, is_admin, default_portal::text AS default_portal,
                    organiser_id, super_admin_id, last_login_at
             FROM users WHERE id = $1 LIMIT 1`,
            payload.userId,
          )
        )[0] ?? null
      : payload.email
        ? await this.findUserByIdentifier(payload.email)
        : null;

    if (!user) {
      throw new UnauthorizedException('Account no longer exists.');
    }

    if (user.status === 'BLOCKED' || user.status === 'SUSPENDED') {
      throw new UnauthorizedException('Account is blocked or suspended.');
    }

    const session = await this.issueSession(user, payload.eventId);
    return {
      accessToken: session.accessToken,
      refreshToken: session.refreshToken,
      data: {
        accessToken: session.accessToken,
        refreshToken: session.refreshToken,
      },
      user: session.user,
      redirectTo: session.redirectTo,
    };
  }
}
