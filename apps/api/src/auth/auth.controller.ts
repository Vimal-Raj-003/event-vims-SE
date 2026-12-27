import {
  Controller,
  Post,
  Body,
  HttpCode,
  HttpStatus,
  UseGuards,
  SerializeOptions,
} from '@nestjs/common';
import { IsEmail, IsString, MinLength, IsNotEmpty, IsOptional, IsBoolean, IsArray } from 'class-validator';
import { ThrottlerGuard } from '@nestjs/throttler';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { OtpRateLimitGuard } from './guards/otp-rate-limit.guard';
import { CurrentUser } from './decorators/current-user.decorator';
import type { CurrentUserData } from './decorators/current-user.decorator';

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
  constructor(private readonly authService: AuthService) {}

  // ──────────────────────────────────────────────
  // Super Admin Endpoints
  // ──────────────────────────────────────────────

  @Post('super-admin/login')
  @UseGuards(ThrottlerGuard)
  @HttpCode(HttpStatus.OK)
  async superAdminLogin(@Body() dto: OrganiserLoginDto) {
    return this.authService.superAdminLogin(dto);
  }

  // ──────────────────────────────────────────────
  // Organiser Endpoints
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
    return this.authService.organiserLogin(dto);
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
  // Attendee Endpoints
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
  // Token Endpoints
  // ──────────────────────────────────────────────

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  async refreshToken(@Body() dto: RefreshTokenDto) {
    return this.authService.refreshToken(dto.refreshToken);
  }

  @Post('logout')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async logout(@CurrentUser() user: CurrentUserData) {
    return this.authService.logout(user.sub, user.role);
  }
}
