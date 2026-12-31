import {
  Controller,
  Get,
  Post,
  Param,
  Body,
  HttpCode,
  HttpStatus,
  UseGuards,
  SerializeOptions,
} from '@nestjs/common';
import {
  IsEmail,
  IsString,
  MinLength,
  MaxLength,
  IsNotEmpty,
  IsOptional,
  IsBoolean,
  IsArray,
} from 'class-validator';
import { ThrottlerGuard } from '@nestjs/throttler';
import { AuthService } from './auth.service';
import { UnifiedAuthService } from './unified-auth.service';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { OtpRateLimitGuard } from './guards/otp-rate-limit.guard';
import { CurrentUser } from './decorators/current-user.decorator';
import type { CurrentUserData } from './decorators/current-user.decorator';

// ── Unified Auth DTOs ────────────────────────────────────────

class UnifiedLoginDto {
  @IsString() @IsNotEmpty() identifier: string; // Email, Mobile Number, or Admin ID (VIMS-ADM-001)
  @IsString() @IsNotEmpty() password: string;
}

class UnifiedLoginOtpRequestDto {
  @IsString() @IsNotEmpty() identifier: string; // Registered Mobile Number or Email
}

class UnifiedLoginOtpVerifyDto {
  @IsString() @IsNotEmpty() identifier: string; // Registered Mobile Number or Email
  @IsString() @IsNotEmpty() otp: string;
}

class UnifiedRegisterDto {
  @IsString() @IsNotEmpty() @MaxLength(120) fullName: string;
  @IsEmail() email: string;
  @IsString() @IsNotEmpty() @MaxLength(30) mobile: string;
  @IsString() @MinLength(8) @MaxLength(128) password: string;
  @IsOptional() @IsString() confirmPassword?: string;
}

class VerifyAccountOtpDto {
  @IsEmail() email: string;
  @IsString() @IsNotEmpty() otp: string;
}

class ResendAccountOtpDto {
  @IsEmail() email: string;
}

class UnifiedForgotPasswordDto {
  @IsString() @IsNotEmpty() identifier: string; // Email or Mobile Number
}

class UnifiedResetPasswordDto {
  @IsOptional() @IsEmail() email?: string;
  @IsOptional() @IsString() @IsNotEmpty() identifier?: string;
  @IsString() @IsNotEmpty() otp: string;
  @IsString() @MinLength(8) @MaxLength(128) newPassword: string;
  @IsOptional() @IsString() confirmPassword?: string;
}

class JoinEventDto {
  @IsOptional() @IsString() designation?: string;
  @IsOptional() @IsString() company?: string;
  @IsOptional() @IsString() industry?: string;
  @IsOptional() @IsString() businessType?: string;
  @IsOptional() @IsString() city?: string;
}

class ApplyOrganiserDto {
  @IsOptional() @IsString() @MaxLength(160) organisation?: string;
  @IsOptional() @IsString() @MaxLength(160) organisationName?: string;
  @IsOptional() @IsString() @MaxLength(120) contactName?: string;
  @IsOptional() @IsEmail() contactEmail?: string;
  @IsOptional() @IsString() @MaxLength(30) contactMobile?: string;
  @IsOptional() @IsString() @MaxLength(300) websiteUrl?: string;
  @IsOptional() @IsString() @MaxLength(300) website?: string;
  @IsOptional() @IsString() @MaxLength(1000) description?: string;
  @IsOptional() @IsString() @MaxLength(1000) notes?: string;
  @IsOptional() @IsString() @MaxLength(200) eventTypes?: string;
  @IsOptional() @IsString() @MaxLength(100) expectedScale?: string;
}

// ── Legacy Compatibility DTOs ────────────────────────────────

class OrganiserSignupDto {
  @IsEmail() email: string;
  @IsString() @MinLength(8) password: string;
  @IsString() @IsNotEmpty() name: string;
  @IsString() @IsNotEmpty() organisation: string;
  @IsString() @IsNotEmpty() mobile: string;
}

class OrganiserLoginDto {
  @IsEmail() email: string;
  @IsString() @IsNotEmpty() password: string;
}

class VerifyEmailDto {
  @IsString() @IsNotEmpty() token: string;
  @IsOptional() @IsEmail() email?: string;
}

class ResendVerificationDto {
  @IsEmail() email: string;
}

class ForgotPasswordDto {
  @IsEmail() email: string;
}

class ResetPasswordDto {
  @IsString() @IsNotEmpty() token: string;
  @IsString() @MinLength(8) newPassword: string;
}

class RequestOtpDto {
  @IsEmail() email: string;
  @IsString() @IsNotEmpty() eventId: string;
}

class CheckRegistrationDto {
  @IsString() @IsNotEmpty() identifier: string;
  @IsString() @IsNotEmpty() eventId: string;
}

class VerifyOtpDto {
  @IsEmail() email: string;
  @IsString() @IsNotEmpty() eventId: string;
  @IsString() @IsNotEmpty() otp: string;
}

class QuickOnboardAttendeeDto {
  @IsString() @IsNotEmpty() eventId: string;
  @IsEmail() email: string;
  @IsString() @IsNotEmpty() firstName: string;
  @IsOptional() @IsString() lastName?: string;
  @IsOptional() @IsString() phone?: string;
  @IsOptional() @IsString() designation?: string;
  @IsOptional() @IsString() company?: string;
  @IsOptional() @IsString() industry?: string;
  @IsOptional() @IsString() businessType?: string;
  @IsOptional() @IsString() city?: string;
  @IsOptional() @IsString() address?: string;
  @IsOptional() @IsString() websiteUrl?: string;
  @IsOptional() @IsString() targetCategory?: string;
  @IsOptional() @IsArray() @IsString({ each: true }) targetCategories?: string[];
  @IsOptional() @IsBoolean() connectToAllCategory?: boolean;
  @IsOptional() @IsArray() @IsString({ each: true }) selectedAttendeeIds?: string[];
}

class RefreshTokenDto {
  @IsString() @IsNotEmpty() refreshToken: string;
}

@Controller('auth')
@SerializeOptions({ groups: ['public'] })
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly unifiedAuth: UnifiedAuthService,
  ) {}

  // ──────────────────────────────────────────────
  // Unified Single Authentication Endpoints
  // ──────────────────────────────────────────────

  @Get('otp-delivery-status')
  getOtpDeliveryStatus() {
    return this.unifiedAuth.getOtpDeliveryStatus();
  }

  @Post('login')
  @UseGuards(ThrottlerGuard)
  @HttpCode(HttpStatus.OK)
  async unifiedLogin(@Body() dto: UnifiedLoginDto) {
    return this.unifiedAuth.login(dto);
  }

  @Post('login-otp/request')
  @UseGuards(ThrottlerGuard)
  @HttpCode(HttpStatus.OK)
  async requestLoginOtp(@Body() dto: UnifiedLoginOtpRequestDto) {
    return this.unifiedAuth.requestLoginOtp(dto.identifier);
  }

  @Post('login-otp/verify')
  @UseGuards(ThrottlerGuard)
  @HttpCode(HttpStatus.OK)
  async verifyLoginOtp(@Body() dto: UnifiedLoginOtpVerifyDto) {
    return this.unifiedAuth.verifyLoginOtp(dto);
  }

  @Post('register')
  @UseGuards(ThrottlerGuard)
  @HttpCode(HttpStatus.CREATED)
  async unifiedRegister(@Body() dto: UnifiedRegisterDto) {
    return this.unifiedAuth.register(dto);
  }

  @Post('verify-email')
  @UseGuards(ThrottlerGuard)
  @HttpCode(HttpStatus.OK)
  async verifyAccountOtp(@Body() dto: VerifyAccountOtpDto) {
    return this.unifiedAuth.verifyEmailOtp(dto);
  }

  @Post('resend-otp')
  @UseGuards(ThrottlerGuard)
  @HttpCode(HttpStatus.OK)
  async resendAccountOtp(@Body() dto: ResendAccountOtpDto) {
    return this.unifiedAuth.resendEmailOtp(dto.email);
  }

  @Post('forgot-password')
  @UseGuards(ThrottlerGuard)
  @HttpCode(HttpStatus.OK)
  async unifiedForgotPassword(@Body() dto: UnifiedForgotPasswordDto) {
    return this.unifiedAuth.forgotPassword(dto.identifier);
  }

  @Post('reset-password')
  @UseGuards(ThrottlerGuard)
  @HttpCode(HttpStatus.OK)
  async unifiedResetPassword(@Body() dto: UnifiedResetPasswordDto) {
    return this.unifiedAuth.resetPassword(dto);
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  async getMe(@CurrentUser() user: CurrentUserData) {
    return this.unifiedAuth.getMe(user);
  }

  @Post('events/:eventId/join')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async joinEvent(
    @CurrentUser() user: CurrentUserData,
    @Param('eventId') eventId: string,
    @Body() dto: JoinEventDto,
  ) {
    return this.unifiedAuth.joinEvent(user, eventId, dto);
  }

  @Post('organiser-application')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.CREATED)
  async applyForOrganiser(
    @CurrentUser() user: CurrentUserData,
    @Body() dto: ApplyOrganiserDto,
  ) {
    return this.unifiedAuth.applyForOrganiser(user, dto);
  }

  @Get('organiser-application/me')
  @UseGuards(JwtAuthGuard)
  async getMyOrganiserApplication(@CurrentUser() user: CurrentUserData) {
    return this.unifiedAuth.getMyOrganiserApplication(user);
  }

  // ──────────────────────────────────────────────
  // Legacy Super Admin Compatibility Endpoint
  // ──────────────────────────────────────────────

  @Post('super-admin/login')
  @UseGuards(ThrottlerGuard)
  @HttpCode(HttpStatus.OK)
  async superAdminLogin(@Body() dto: OrganiserLoginDto) {
    return this.unifiedAuth.login({ identifier: dto.email, password: dto.password });
  }

  // ──────────────────────────────────────────────
  // Legacy Organiser Compatibility Endpoints
  // ──────────────────────────────────────────────

  @Post('organiser/signup')
  @UseGuards(ThrottlerGuard)
  @HttpCode(HttpStatus.CREATED)
  async organiserSignup(@Body() dto: OrganiserSignupDto) {
    return this.authService.organiserSignup(dto);
  }

  @Post('organiser/verify')
  @UseGuards(ThrottlerGuard)
  @HttpCode(HttpStatus.OK)
  async verifyOrganiser(@Body() dto: VerifyEmailDto) {
    return this.authService.verifyOrganiser(dto.token, dto.email);
  }

  @Post('organiser/resend-verification')
  @UseGuards(ThrottlerGuard)
  @HttpCode(HttpStatus.OK)
  async resendOrganiserVerification(@Body() dto: ResendVerificationDto) {
    return this.authService.resendOrganiserVerification(dto.email);
  }

  @Post('organiser/login')
  @UseGuards(ThrottlerGuard)
  @HttpCode(HttpStatus.OK)
  async organiserLogin(@Body() dto: OrganiserLoginDto) {
    return this.unifiedAuth.login({ identifier: dto.email, password: dto.password });
  }

  @Post('organiser/forgot-password')
  @UseGuards(ThrottlerGuard)
  @HttpCode(HttpStatus.OK)
  async forgotOrganiserPassword(@Body() dto: ForgotPasswordDto) {
    return this.authService.forgotOrganiserPassword(dto.email);
  }

  @Post('organiser/reset-password')
  @UseGuards(ThrottlerGuard)
  @HttpCode(HttpStatus.OK)
  async resetOrganiserPassword(@Body() dto: ResetPasswordDto) {
    return this.authService.resetOrganiserPassword(dto.token, dto.newPassword);
  }

  // ──────────────────────────────────────────────
  // Legacy Attendee OTP & Quick-Onboard Endpoints
  // ──────────────────────────────────────────────

  @Post('attendee/check-registration')
  @UseGuards(ThrottlerGuard)
  @HttpCode(HttpStatus.OK)
  async checkAttendeeRegistration(@Body() dto: CheckRegistrationDto) {
    return this.authService.checkAttendeeRegistration(dto);
  }

  @Post('attendee/request-otp')
  @UseGuards(OtpRateLimitGuard)
  @HttpCode(HttpStatus.OK)
  async requestOtp(@Body() dto: RequestOtpDto) {
    return this.authService.requestOtp(dto);
  }

  @Post('attendee/verify-otp')
  @UseGuards(ThrottlerGuard)
  @HttpCode(HttpStatus.OK)
  async verifyOtp(@Body() dto: VerifyOtpDto) {
    return this.authService.verifyOtp(dto);
  }

  @Post('attendee/quick-onboard')
  @UseGuards(ThrottlerGuard)
  @HttpCode(HttpStatus.OK)
  async quickOnboardAttendee(@Body() dto: QuickOnboardAttendeeDto) {
    return this.authService.quickOnboardAttendee(dto);
  }

  // ──────────────────────────────────────────────
  // Token Refresh & Logout
  // ──────────────────────────────────────────────

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  async refreshToken(@Body() dto: RefreshTokenDto) {
    return this.unifiedAuth.refreshUnifiedToken(dto.refreshToken);
  }

  @Post('logout')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async logout(@CurrentUser() user: CurrentUserData) {
    await this.authService.logout(user.userId ?? user.sub, user.role);
    if (user.userId && user.userId !== user.sub) {
      await this.authService.logout(user.sub, user.role);
    }
    return { message: 'Logged out successfully' };
  }
}
