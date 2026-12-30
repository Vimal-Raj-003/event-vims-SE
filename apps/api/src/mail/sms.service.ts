import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export interface SmsDeliveryResult {
  delivered: boolean;
  provider: 'twilio' | 'fast2sms' | 'msg91' | 'dev_console';
  error?: string;
}

@Injectable()
export class SmsService {
  private readonly logger = new Logger(SmsService.name);

  constructor(private readonly configService: ConfigService) {
    if (this.isRealSmsConfigured()) {
      this.logger.log(`SmsService: Real SMS OTP delivery enabled (${this.getActiveProvider()})`);
    } else {
      this.logger.warn(
        'SmsService: No SMS provider configured (set TWILIO_*, FAST2SMS_API_KEY, or MSG91_AUTH_KEY in .env). SMS OTP will log to console in dev.',
      );
    }
  }

  getActiveProvider(): 'twilio' | 'fast2sms' | 'msg91' | 'dev_console' {
    const twilioSid = this.configService.get<string>('TWILIO_ACCOUNT_SID')?.trim();
    const twilioToken = this.configService.get<string>('TWILIO_AUTH_TOKEN')?.trim();
    const twilioFrom = this.configService.get<string>('TWILIO_FROM_NUMBER')?.trim();
    if (twilioSid && twilioToken && twilioFrom) return 'twilio';

    const fast2smsKey = this.configService.get<string>('FAST2SMS_API_KEY')?.trim();
    if (fast2smsKey) return 'fast2sms';

    const msg91Key = this.configService.get<string>('MSG91_AUTH_KEY')?.trim();
    const msg91Template = this.configService.get<string>('MSG91_TEMPLATE_ID')?.trim();
    if (msg91Key && msg91Template) return 'msg91';

    return 'dev_console';
  }

  isRealSmsConfigured(): boolean {
    return this.getActiveProvider() !== 'dev_console';
  }

  /**
   * Sends a real 6-digit OTP SMS to a normalized E.164 mobile number (e.g. +919876543210).
   */
  async sendOtpSms(
    mobileE164: string,
    otp: string,
    purpose = 'VIMS Events Verification',
  ): Promise<SmsDeliveryResult> {
    const to = mobileE164.trim();
    if (!to) {
      return { delivered: false, provider: 'dev_console', error: 'No mobile number provided' };
    }

    const provider = this.getActiveProvider();

    if (provider === 'twilio') {
      return this.sendViaTwilio(to, otp, purpose);
    }
    if (provider === 'fast2sms') {
      return this.sendViaFast2Sms(to, otp);
    }
    if (provider === 'msg91') {
      return this.sendViaMsg91(to, otp);
    }

    this.logger.warn(`[DEV SMS] SMS provider not configured — OTP for ${to} (${purpose}): ${otp}`);
    return { delivered: false, provider: 'dev_console' };
  }

  private async sendViaTwilio(
    to: string,
    otp: string,
    purpose: string,
  ): Promise<SmsDeliveryResult> {
    const sid = this.configService.get<string>('TWILIO_ACCOUNT_SID')!.trim();
    const token = this.configService.get<string>('TWILIO_AUTH_TOKEN')!.trim();
    const from = this.configService.get<string>('TWILIO_FROM_NUMBER')!.trim();
    const body = new URLSearchParams({
      To: to,
      From: from,
      Body: `Your VIMS Events OTP for ${purpose} is ${otp}. Valid for 10 minutes. Do not share this code.`,
    });

    try {
      const auth = Buffer.from(`${sid}:${token}`).toString('base64');
      const res = await fetch(
        `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`,
        {
          method: 'POST',
          headers: {
            Authorization: `Basic ${auth}`,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: body.toString(),
        },
      );

      if (!res.ok) {
        const errText = await res.text();
        this.logger.error(`Twilio SMS failed (${res.status}) for ${to}: ${errText}`);
        return { delivered: false, provider: 'twilio', error: errText };
      }

      this.logger.log(`Real OTP SMS sent via Twilio to ${to}`);
      return { delivered: true, provider: 'twilio' };
    } catch (err) {
      const msg = (err as Error).message;
      this.logger.error(`Twilio SMS network error for ${to}: ${msg}`);
      return { delivered: false, provider: 'twilio', error: msg };
    }
  }

  private async sendViaFast2Sms(to: string, otp: string): Promise<SmsDeliveryResult> {
    const apiKey = this.configService.get<string>('FAST2SMS_API_KEY')!.trim();
    // Fast2SMS expects 10-digit Indian mobile numbers (strip +91)
    const digits = to.replace(/\D/g, '');
    const indian10 = digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits;
    if (indian10.length !== 10) {
      return {
        delivered: false,
        provider: 'fast2sms',
        error: 'Fast2SMS requires a 10-digit Indian mobile number.',
      };
    }

    const route = this.configService.get<string>('FAST2SMS_ROUTE', 'otp').trim();
    const payload =
      route === 'otp'
        ? { route: 'otp', variables_values: otp, numbers: indian10 }
        : {
            route: 'q',
            message: `Your VIMS Events OTP is ${otp}. Valid for 10 minutes.`,
            language: 'english',
            numbers: indian10,
          };

    try {
      const res = await fetch('https://www.fast2sms.com/dev/bulkV2', {
        method: 'POST',
        headers: {
          authorization: apiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });
      const json = (await res.json().catch(() => ({}))) as { return?: boolean; message?: unknown };
      if (!res.ok || json.return === false) {
        const errMsg = JSON.stringify(json.message ?? res.statusText);
        this.logger.error(`Fast2SMS failed for ${to}: ${errMsg}`);
        return { delivered: false, provider: 'fast2sms', error: errMsg };
      }

      this.logger.log(`Real OTP SMS sent via Fast2SMS to ${to}`);
      return { delivered: true, provider: 'fast2sms' };
    } catch (err) {
      const msg = (err as Error).message;
      this.logger.error(`Fast2SMS network error for ${to}: ${msg}`);
      return { delivered: false, provider: 'fast2sms', error: msg };
    }
  }

  private async sendViaMsg91(to: string, otp: string): Promise<SmsDeliveryResult> {
    const authKey = this.configService.get<string>('MSG91_AUTH_KEY')!.trim();
    const templateId = this.configService.get<string>('MSG91_TEMPLATE_ID')!.trim();
    const mobile = to.replace(/\D/g, '');

    try {
      const url = `https://control.msg91.com/api/v5/otp?template_id=${encodeURIComponent(templateId)}&mobile=${encodeURIComponent(mobile)}&otp=${encodeURIComponent(otp)}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          authkey: authKey,
          'Content-Type': 'application/json',
        },
      });
      const json = (await res.json().catch(() => ({}))) as { type?: string; message?: string };
      if (!res.ok || json.type === 'error') {
        const errMsg = json.message ?? res.statusText;
        this.logger.error(`MSG91 failed for ${to}: ${errMsg}`);
        return { delivered: false, provider: 'msg91', error: errMsg };
      }
      this.logger.log(`Real OTP SMS sent via MSG91 to ${to}`);
      return { delivered: true, provider: 'msg91' };
    } catch (err) {
      const msg = (err as Error).message;
      this.logger.error(`MSG91 network error for ${to}: ${msg}`);
      return { delivered: false, provider: 'msg91', error: msg };
    }
  }
}
