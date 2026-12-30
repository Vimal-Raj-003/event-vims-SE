import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';
import { Resend } from 'resend';

export interface EmailDeliveryResult {
  delivered: boolean;
  provider: 'resend' | 'smtp' | 'dev_console';
  error?: string;
}

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private transporter: nodemailer.Transporter | null = null;
  private resend: Resend | null = null;
  private smtpFromAddress: string | null = null;
  private resendFromAddress: string;

  constructor(private readonly configService: ConfigService) {
    const resendKey = this.configService.get<string>('RESEND_API_KEY')?.trim();
    const fromEmail =
      this.configService.get<string>('EMAIL_FROM_ADDRESS')?.trim() ||
      'onboarding@resend.dev';
    const fromName =
      this.configService.get<string>('EMAIL_FROM_NAME')?.trim() || 'VIMS Events';
    this.resendFromAddress = `"${fromName}" <${fromEmail}>`;

    if (resendKey && !resendKey.startsWith('re_xxxx')) {
      this.resend = new Resend(resendKey);
      this.logger.log('MailService: Resend real email delivery enabled');
    }

    const mailUser = this.configService.get<string>('MAIL_USERNAME')?.trim();
    const mailPass = this.configService.get<string>('MAIL_PASSWORD')?.trim();
    if (mailUser && mailPass) {
      const explicitHost = this.configService.get<string>('MAIL_SERVER')?.trim();
      const isGmail = mailUser.toLowerCase().endsWith('@gmail.com');
      const host = explicitHost || (isGmail ? 'smtp.gmail.com' : 'smtppro.zoho.in');
      const defaultPort = isGmail ? '465' : '587';
      const rawPort = this.configService.get<string | number>('MAIL_PORT');
      const port = Number(String(rawPort ?? defaultPort).trim());
      const rawSsl = this.configService.get<string | boolean>('MAIL_USE_SSL');
      const secure =
        rawSsl === undefined || rawSsl === ''
          ? port === 465
          : rawSsl === true || String(rawSsl).trim().toLowerCase() === 'true';

      this.smtpFromAddress = `"${fromName}" <${mailUser}>`;
      this.transporter = nodemailer.createTransport({
        host,
        port,
        secure,
        requireTLS: !secure,
        // Force IPv4 so Windows/ISP networks with broken IPv6 routing never stall on SMTP greeting
        family: 4,
        auth: {
          user: mailUser,
          pass: mailPass,
        },
        connectionTimeout: 10000,
        greetingTimeout: 10000,
        socketTimeout: 15000,
      } as nodemailer.TransportOptions);
      this.logger.log(`MailService: SMTP real email delivery enabled (${host}:${port}, user=${mailUser})`);
    }

    if (!this.resend && !this.transporter) {
      this.logger.warn(
        'MailService: No real email credentials configured (set MAIL_USERNAME+MAIL_PASSWORD or RESEND_API_KEY in .env). Falling back to dev console OTP.',
      );
    }
  }

  isRealEmailConfigured(): boolean {
    return Boolean(this.resend || this.transporter);
  }

  private async dispatchEmail(
    to: string,
    subject: string,
    html: string,
  ): Promise<EmailDeliveryResult> {
    // 1. Prefer SMTP if configured (works with Gmail App Password, Zoho, or custom domain without domain verification)
    if (this.transporter && this.smtpFromAddress) {
      try {
        await this.transporter.sendMail({
          from: this.smtpFromAddress,
          to,
          subject,
          html,
        });
        this.logger.log(`Real email sent via SMTP to ${to} (${subject})`);
        return { delivered: true, provider: 'smtp' };
      } catch (err) {
        const msg = (err as Error).message;
        this.logger.error(`SMTP send failed for ${to}: ${msg}`);
        // Fall through to Resend if configured, otherwise throw
        if (!this.resend) {
          throw err;
        }
      }
    }

    // 2. Resend API
    if (this.resend) {
      const { error } = await this.resend.emails.send({
        from: this.resendFromAddress,
        to: [to],
        subject,
        html,
      });
      if (error) {
        this.logger.error(`Resend send failed for ${to}: ${error.message}`);
        throw new Error(`Resend email delivery failed: ${error.message}`);
      }
      this.logger.log(`Real email sent via Resend to ${to} (${subject})`);
      return { delivered: true, provider: 'resend' };
    }

    // 3. Dev console fallback (only when NODE_ENV !== production)
    if (this.configService.get<string>('NODE_ENV') !== 'production') {
      return { delivered: false, provider: 'dev_console' };
    }

    throw new Error(
      'Email service is not configured. Please set MAIL_USERNAME + MAIL_PASSWORD or RESEND_API_KEY.',
    );
  }

  async sendOtpEmail(
    to: string,
    otp: string,
    eventName: string,
  ): Promise<EmailDeliveryResult> {
    if (!this.isRealEmailConfigured() && this.configService.get<string>('NODE_ENV') !== 'production') {
      this.logger.warn(`[DEV MAIL] SMTP/Resend not configured — OTP for ${to} (${eventName}): ${otp}`);
      return { delivered: false, provider: 'dev_console' };
    }
    return this.dispatchEmail(
      to,
      `Your VIMS Events verification code: ${otp}`,
      this.otpTemplate(otp, eventName),
    );
  }

  async sendVerificationEmail(to: string, token: string): Promise<void> {
    const frontendUrl = this.configService.get<string>('NEXT_PUBLIC_APP_URL', 'http://localhost:3001');
    const verifyUrl = `${frontendUrl}/auth/organiser/verify?token=${encodeURIComponent(token)}&email=${encodeURIComponent(to)}`;
    if (!this.isRealEmailConfigured() && this.configService.get<string>('NODE_ENV') !== 'production') {
      this.logger.warn(`[DEV MAIL] Verification URL for ${to}: ${verifyUrl}`);
      return;
    }
    await this.dispatchEmail(
      to,
      'Verify your email — VIMS Events',
      this.verificationTemplate(verifyUrl),
    );
  }

  async sendPasswordResetEmail(to: string, token: string): Promise<void> {
    const frontendUrl = this.configService.get<string>('NEXT_PUBLIC_APP_URL', 'http://localhost:3001');
    const resetUrl = `${frontendUrl}/auth/organiser/reset-password?token=${encodeURIComponent(token)}&email=${encodeURIComponent(to)}`;
    if (!this.isRealEmailConfigured() && this.configService.get<string>('NODE_ENV') !== 'production') {
      this.logger.warn(`[DEV MAIL] Password reset URL for ${to}: ${resetUrl}`);
      return;
    }
    await this.dispatchEmail(
      to,
      'Reset your password — VIMS Events',
      this.passwordResetTemplate(resetUrl),
    );
  }

  async sendInviteEmail(
    to: string,
    firstName: string,
    eventName: string,
    loginLink: string,
  ): Promise<void> {
    const safeName = this.escapeHtml(firstName);
    const safeEvent = this.escapeHtml(eventName);
    const html = `
      <p>Hi ${safeName},</p>
      <p>You've been invited to <b>${safeEvent}</b>. Open your digital business card and start connecting with attendees:</p>
      <p>
        <a href="${loginLink}" style="display:inline-block;padding:12px 24px;background:#0E1F3D;color:white;border-radius:8px;text-decoration:none;font-weight:600;">
          Open your business card →
        </a>
      </p>
      <p>If the button doesn't work, paste this link into your browser:<br>
      <span style="color:#64748b;">${loginLink}</span></p>
      <p style="color:#64748b;font-size:12px;">— The ${safeEvent} organising team</p>
    `;
    await this.dispatchEmail(to, `You're invited to ${eventName}`, html);
  }

  async sendWelcomeEmail(to: string, name: string, eventName: string): Promise<void> {
    await this.dispatchEmail(
      to,
      `Welcome to ${this.escapeHtml(eventName)}!`,
      this.welcomeTemplate(name, eventName),
    );
  }

  private escapeHtml(value: string): string {
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  private otpTemplate(otp: string, purpose: string): string {
    const safePurpose = this.escapeHtml(purpose);
    const safeOtp = this.escapeHtml(otp);
    return `
      <div style="font-family: Arial, Helvetica, sans-serif; max-width: 480px; margin: 0 auto; padding: 24px; background: #F7F4EE; border-radius: 16px;">
        <div style="text-align: center; margin-bottom: 20px;">
          <h2 style="color: #0E1F3D; margin: 0; font-size: 22px;">VIMS <span style="color: #0D9488;">Events</span></h2>
          <p style="color: #64748b; font-size: 13px; margin-top: 4px;">Unified Account Security</p>
        </div>
        <div style="background: #ffffff; border: 1px solid #DFD7C4; border-radius: 14px; padding: 24px; text-align: center;">
          <p style="color: #334155; font-size: 14px; margin: 0 0 14px 0;">
            Your 6-digit verification code for <strong>${safePurpose}</strong>:
          </p>
          <div style="font-size: 34px; font-weight: 800; letter-spacing: 10px; color: #0E1F3D; background: #F7F4EE; border-radius: 10px; padding: 14px 16px; margin: 14px 0;">
            ${safeOtp}
          </div>
          <p style="color: #64748b; font-size: 12px; margin: 14px 0 0 0;">
            This code expires in 10 minutes. Never share your OTP with anyone.
          </p>
        </div>
        <p style="color: #94a3b8; font-size: 11px; text-align: center; margin-top: 16px;">
          If you didn't request this code, you can safely ignore this email.
        </p>
      </div>`;
  }

  private verificationTemplate(verifyUrl: string): string {
    return `
      <div style="font-family: Arial, sans-serif; max-width: 480px; margin: 0 auto; padding: 24px;">
        <div style="text-align: center; margin-bottom: 24px;">
          <h2 style="color: #0E1F3D; margin: 0;">VIMS Events</h2>
        </div>
        <div style="background: #f8fafc; border-radius: 12px; padding: 24px; text-align: center;">
          <p style="color: #334155; font-size: 15px; margin: 0 0 20px 0;">
            Click the button below to verify your email address and activate your account.
          </p>
          <a href="${verifyUrl}" style="display: inline-block; background: #0E1F3D; color: white; padding: 12px 32px; border-radius: 8px; text-decoration: none; font-weight: bold; font-size: 14px;">
            Verify Email
          </a>
          <p style="color: #94a3b8; font-size: 13px; margin: 16px 0 0 0;">
            This link expires in 24 hours.
          </p>
        </div>
      </div>`;
  }

  private passwordResetTemplate(resetUrl: string): string {
    return `
      <div style="font-family: Arial, sans-serif; max-width: 480px; margin: 0 auto; padding: 24px;">
        <div style="text-align: center; margin-bottom: 24px;">
          <h2 style="color: #0E1F3D; margin: 0;">VIMS Events</h2>
        </div>
        <div style="background: #f8fafc; border-radius: 12px; padding: 24px; text-align: center;">
          <p style="color: #334155; font-size: 15px; margin: 0 0 20px 0;">
            We received a request to reset your password. Click below to set a new password.
          </p>
          <a href="${resetUrl}" style="display: inline-block; background: #0E1F3D; color: white; padding: 12px 32px; border-radius: 8px; text-decoration: none; font-weight: bold; font-size: 14px;">
            Reset Password
          </a>
        </div>
      </div>`;
  }

  private welcomeTemplate(name: string, eventName: string): string {
    const safeName = this.escapeHtml(name);
    const safeEvent = this.escapeHtml(eventName);
    return `
      <div style="font-family: Arial, sans-serif; max-width: 480px; margin: 0 auto; padding: 24px;">
        <div style="text-align: center; margin-bottom: 24px;">
          <h2 style="color: #0E1F3D; margin: 0;">Welcome to ${safeEvent}!</h2>
        </div>
        <div style="background: #f8fafc; border-radius: 12px; padding: 24px;">
          <p style="color: #334155; font-size: 15px; margin: 0 0 12px 0;">
            Hi ${safeName},
          </p>
          <p style="color: #334155; font-size: 15px; margin: 0 0 12px 0;">
            You're all set! Start networking with other attendees at <strong>${safeEvent}</strong>.
          </p>
        </div>
      </div>`;
  }
}
