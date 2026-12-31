import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Query,
  Body,
  UseGuards,
  HttpCode,
  HttpStatus,
  ParseIntPipe,
  Res,
  Req,
} from '@nestjs/common';
import type { Response, Request } from 'express';
import { AdminService } from './admin.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { CurrentUserData } from '../auth/decorators/current-user.decorator';
import {
  IsString,
  IsNotEmpty,
  IsOptional,
  IsEnum,
  IsBoolean,
  IsInt,
  Min,
  Max,
  IsEmail,
  IsDateString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { Type } from 'class-transformer';
import { TicketStatus, TicketPriority, AttendeeRole } from '@prisma/client';

class RejectDeletionDto {
  @IsString() @IsNotEmpty() reason: string;
}

class RejectEventDto {
  @IsString() @IsNotEmpty() reason: string;
}

class CreateAdminEventDto {
  @IsString() @IsNotEmpty() organiserId: string;
  @IsString() @IsNotEmpty() @MaxLength(200) name: string;
  @IsString() @IsNotEmpty() @MaxLength(500) description: string;
  @IsString() @IsNotEmpty() @MaxLength(300) venue: string;
  @IsOptional() @IsString() venueMapUrl?: string;
  @IsOptional() @IsString() registrationUrl?: string;
  @IsDateString() startAt: string;
  @IsDateString() endAt: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) expectedCount?: number;
  @IsOptional() @IsString() brandPrimary?: string;
  @IsOptional() @IsString() brandSecondary?: string;
  @IsOptional() @IsBoolean() publishImmediately?: boolean;
}

class UpdateAttendeeRoleDto {
  @IsEnum(AttendeeRole) role: AttendeeRole;
}

class UpdateAttendeePauseDto {
  @IsBoolean() isPaused: boolean;
}

class UpdateAdminAttendeeDto {
  @IsOptional() @IsString() @MaxLength(80) firstName?: string;
  @IsOptional() @IsString() @MaxLength(80) lastName?: string;
  @IsOptional() @IsEmail() email?: string;
  @IsOptional() @IsString() @MaxLength(30) phone?: string;
  @IsOptional() @IsString() @MaxLength(120) company?: string;
  @IsOptional() @IsString() @MaxLength(120) designation?: string;
  @IsOptional() @IsString() @MaxLength(80) industry?: string;
  @IsOptional() @IsString() @MaxLength(80) city?: string;
  @IsOptional() @IsEnum(AttendeeRole) role?: AttendeeRole;
  @IsOptional() @IsBoolean() isPaused?: boolean;
}

class UpdateAdminOrganiserDto {
  @IsOptional() @IsString() @MaxLength(120) name?: string;
  @IsOptional() @IsString() @MaxLength(160) organisation?: string;
  @IsOptional() @IsEmail() email?: string;
  @IsOptional() @IsString() @MaxLength(30) mobile?: string;
}

class UpdatePlatformSettingsDto {
  @IsOptional() @IsString() @IsNotEmpty() @MaxLength(120) platformName?: string;
  @IsOptional() @IsEmail() supportEmail?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(60) retentionMonths?: number;
  @IsOptional() @IsBoolean() allowOrganiserSelfSignup?: boolean;
  @IsOptional() @IsBoolean() cardToCardQrEnabled?: boolean;
  @IsOptional() @IsBoolean() crossEventNetworkingEnabled?: boolean;
  @IsOptional() @IsBoolean() multiLanguageEnabled?: boolean;
}

class UpdateTicketDto {
  @IsOptional() @IsEnum(TicketStatus) status?: TicketStatus;
  @IsOptional() @IsEnum(TicketPriority) priority?: TicketPriority;
  @IsOptional() @IsString() adminNote?: string;
}

class BlockUserDto {
  @IsOptional() @IsString() @MaxLength(300) reason?: string;
}

class RejectOrganiserApplicationDto {
  @IsString() @IsNotEmpty() @MaxLength(500) reason: string;
}

class CreateAdminAccountDto {
  @IsString() @IsNotEmpty() @MaxLength(120) fullName: string;
  @IsEmail() email: string;
  @IsString() @MinLength(8) @MaxLength(128) password: string;
  @IsOptional() @IsString() @MaxLength(30) mobile?: string;
  @IsOptional() @IsString() @MaxLength(32) adminLoginId?: string;
}

class UpdateAdminStatusDto {
  @IsString() @IsNotEmpty() status: 'ACTIVE' | 'BLOCKED';
  @IsOptional() @IsString() @MaxLength(300) reason?: string;
}

@Controller('admin')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('SUPER_ADMIN')
export class AdminController {
  constructor(private readonly adminService: AdminService) {}

  // ──────────────────────────────────────────────
  // Platform Analytics
  // ──────────────────────────────────────────────

  @Get('analytics')
  async getAnalytics() {
    return this.adminService.getAnalytics();
  }

  // ──────────────────────────────────────────────
  // Organisers Management
  // ──────────────────────────────────────────────

  @Get('organisers')
  async listOrganisers(
    @Query('page', new ParseIntPipe({ optional: true })) page = 1,
    @Query('pageSize', new ParseIntPipe({ optional: true })) pageSize = 20,
    @Query('status') status?: string,
    @Query('search') search?: string,
  ) {
    return this.adminService.listOrganisers({ page, pageSize, status, search });
  }

  @Get('organisers/:organiserId')
  async getOrganiser(@Param('organiserId') organiserId: string) {
    return this.adminService.getOrganiser(organiserId);
  }

  @Patch('organisers/:organiserId/suspend')
  async suspendOrganiser(
    @Param('organiserId') organiserId: string,
    @CurrentUser() user: CurrentUserData,
    @Req() req: Request,
  ) {
    return this.adminService.suspendOrganiser(
      organiserId,
      user.sub,
      req.ip ?? req.socket.remoteAddress ?? 'unknown',
      req.headers['user-agent'] ?? 'unknown',
    );
  }

  @Patch('organisers/:organiserId/reactivate')
  async reactivateOrganiser(
    @Param('organiserId') organiserId: string,
    @CurrentUser() user: CurrentUserData,
    @Req() req: Request,
  ) {
    return this.adminService.reactivateOrganiser(
      organiserId,
      user.sub,
      req.ip ?? req.socket.remoteAddress ?? 'unknown',
      req.headers['user-agent'] ?? 'unknown',
    );
  }

  @Patch('organisers/:organiserId')
  async updateOrganiser(
    @Param('organiserId') organiserId: string,
    @Body() dto: UpdateAdminOrganiserDto,
    @CurrentUser() user: CurrentUserData,
    @Req() req: Request,
  ) {
    return this.adminService.updateOrganiser(
      organiserId,
      dto,
      user.sub,
      req.ip ?? req.socket.remoteAddress ?? 'unknown',
      req.headers['user-agent'] ?? 'unknown',
    );
  }

  @Delete('organisers/:organiserId')
  @HttpCode(HttpStatus.OK)
  async deleteOrganiser(
    @Param('organiserId') organiserId: string,
    @CurrentUser() user: CurrentUserData,
    @Req() req: Request,
  ) {
    return this.adminService.deleteOrganiser(
      organiserId,
      user.sub,
      req.ip ?? req.socket.remoteAddress ?? 'unknown',
      req.headers['user-agent'] ?? 'unknown',
    );
  }

  // ──────────────────────────────────────────────
  // Events Management
  // ──────────────────────────────────────────────

  @Get('events')
  async listEvents(
    @Query('page', new ParseIntPipe({ optional: true })) page = 1,
    @Query('pageSize', new ParseIntPipe({ optional: true })) pageSize = 20,
    @Query('status') status?: string,
    @Query('search') search?: string,
    @Query('organiserId') organiserId?: string,
  ) {
    return this.adminService.listEvents({ page, pageSize, status, search, organiserId });
  }

  @Post('events')
  async createEvent(
    @Body() dto: CreateAdminEventDto,
    @CurrentUser() user: CurrentUserData,
    @Req() req: Request,
  ) {
    return this.adminService.createEvent(
      dto,
      user.sub,
      req.ip ?? req.socket.remoteAddress ?? 'unknown',
      req.headers['user-agent'] ?? 'unknown',
    );
  }

  @Get('events/pending')
  async listPendingEvents(
    @Query('page', new ParseIntPipe({ optional: true })) page = 1,
    @Query('pageSize', new ParseIntPipe({ optional: true })) pageSize = 20,
  ) {
    return this.adminService.listEvents({ page, pageSize, status: 'PENDING_APPROVAL' });
  }

  @Get('events/:eventId')
  async getEvent(@Param('eventId') eventId: string) {
    return this.adminService.getEvent(eventId);
  }

  @Patch('events/:eventId/approve')
  async approveEvent(
    @Param('eventId') eventId: string,
    @CurrentUser() user: CurrentUserData,
    @Req() req: Request,
  ) {
    return this.adminService.approveEvent(
      eventId,
      user.sub,
      req.ip ?? req.socket.remoteAddress ?? 'unknown',
      req.headers['user-agent'] ?? 'unknown',
    );
  }

  @Post('events/:eventId/qr')
  @HttpCode(HttpStatus.OK)
  async generateEventQr(
    @Param('eventId') eventId: string,
    @CurrentUser() user: CurrentUserData,
    @Req() req: Request,
  ) {
    return this.adminService.generateEventQr(
      eventId,
      user.sub,
      req.ip ?? req.socket.remoteAddress ?? 'unknown',
      req.headers['user-agent'] ?? 'unknown',
    );
  }

  @Get('events/:eventId/qr')
  async getEventQr(
    @Param('eventId') eventId: string,
    @CurrentUser() user: CurrentUserData,
    @Req() req: Request,
  ) {
    return this.adminService.generateEventQr(
      eventId,
      user.sub,
      req.ip ?? req.socket.remoteAddress ?? 'unknown',
      req.headers['user-agent'] ?? 'unknown',
    );
  }

  @Patch('events/:eventId/reject')
  async rejectEvent(
    @Param('eventId') eventId: string,
    @Body() dto: RejectEventDto,
    @CurrentUser() user: CurrentUserData,
    @Req() req: Request,
  ) {
    return this.adminService.rejectEvent(
      eventId,
      dto.reason,
      user.sub,
      req.ip ?? req.socket.remoteAddress ?? 'unknown',
      req.headers['user-agent'] ?? 'unknown',
    );
  }

  @Patch('events/:eventId/archive')
  async archiveEvent(
    @Param('eventId') eventId: string,
    @CurrentUser() user: CurrentUserData,
    @Req() req: Request,
  ) {
    return this.adminService.archiveEvent(
      eventId,
      user.sub,
      req.ip ?? req.socket.remoteAddress ?? 'unknown',
      req.headers['user-agent'] ?? 'unknown',
    );
  }

  @Delete('events/:eventId')
  @HttpCode(HttpStatus.OK)
  async deleteEvent(
    @Param('eventId') eventId: string,
    @CurrentUser() user: CurrentUserData,
    @Req() req: Request,
  ) {
    return this.adminService.deleteEvent(
      eventId,
      user.sub,
      req.ip ?? req.socket.remoteAddress ?? 'unknown',
      req.headers['user-agent'] ?? 'unknown',
    );
  }

  // ──────────────────────────────────────────────
  // Attendees Global Directory
  // ──────────────────────────────────────────────

  @Get('attendees')
  async listAttendees(
    @Query('page', new ParseIntPipe({ optional: true })) page = 1,
    @Query('pageSize', new ParseIntPipe({ optional: true })) pageSize = 20,
    @Query('eventId') eventId?: string,
    @Query('industry') industry?: string,
    @Query('role') role?: string,
    @Query('search') search?: string,
    @Query('fromDate') fromDate?: string,
    @Query('toDate') toDate?: string,
  ) {
    return this.adminService.listAttendees({
      page,
      pageSize,
      eventId,
      industry,
      role,
      search,
      fromDate,
      toDate,
    });
  }

  @Patch('attendees/:attendeeId/role')
  async updateAttendeeRole(
    @Param('attendeeId') attendeeId: string,
    @Body() dto: UpdateAttendeeRoleDto,
    @CurrentUser() user: CurrentUserData,
    @Req() req: Request,
  ) {
    return this.adminService.updateAttendeeRole(
      attendeeId,
      dto.role,
      user.sub,
      req.ip ?? req.socket.remoteAddress ?? 'unknown',
      req.headers['user-agent'] ?? 'unknown',
    );
  }

  @Patch('attendees/:attendeeId/pause')
  async updateAttendeePause(
    @Param('attendeeId') attendeeId: string,
    @Body() dto: UpdateAttendeePauseDto,
    @CurrentUser() user: CurrentUserData,
    @Req() req: Request,
  ) {
    return this.adminService.updateAttendeePause(
      attendeeId,
      dto.isPaused,
      user.sub,
      req.ip ?? req.socket.remoteAddress ?? 'unknown',
      req.headers['user-agent'] ?? 'unknown',
    );
  }

  @Patch('attendees/:attendeeId')
  async updateAttendee(
    @Param('attendeeId') attendeeId: string,
    @Body() dto: UpdateAdminAttendeeDto,
    @CurrentUser() user: CurrentUserData,
    @Req() req: Request,
  ) {
    return this.adminService.updateAttendee(
      attendeeId,
      dto,
      user.sub,
      req.ip ?? req.socket.remoteAddress ?? 'unknown',
      req.headers['user-agent'] ?? 'unknown',
    );
  }

  @Delete('attendees/:attendeeId')
  @HttpCode(HttpStatus.OK)
  async deleteAttendee(
    @Param('attendeeId') attendeeId: string,
    @CurrentUser() user: CurrentUserData,
    @Req() req: Request,
  ) {
    return this.adminService.deleteAttendee(
      attendeeId,
      user.sub,
      req.ip ?? req.socket.remoteAddress ?? 'unknown',
      req.headers['user-agent'] ?? 'unknown',
    );
  }

  // ──────────────────────────────────────────────
  // Deletion Requests
  // ──────────────────────────────────────────────

  @Get('deletion-requests')
  async listDeletionRequests(
    @Query('page', new ParseIntPipe({ optional: true })) page = 1,
    @Query('pageSize', new ParseIntPipe({ optional: true })) pageSize = 20,
  ) {
    return this.adminService.listDeletionRequests({ page, pageSize });
  }

  @Patch('deletion-requests/:id/approve')
  async approveDeletionRequest(
    @Param('id') id: string,
    @CurrentUser() user: CurrentUserData,
    @Req() req: Request,
  ) {
    return this.adminService.approveDeletionRequest(
      id,
      user.sub,
      req.ip ?? req.socket.remoteAddress ?? 'unknown',
      req.headers['user-agent'] ?? 'unknown',
    );
  }

  @Patch('deletion-requests/:id/reject')
  async rejectDeletionRequest(
    @Param('id') id: string,
    @Body() dto: RejectDeletionDto,
    @CurrentUser() user: CurrentUserData,
    @Req() req: Request,
  ) {
    return this.adminService.rejectDeletionRequest(
      id,
      dto.reason,
      user.sub,
      req.ip ?? req.socket.remoteAddress ?? 'unknown',
      req.headers['user-agent'] ?? 'unknown',
    );
  }

  // ──────────────────────────────────────────────
  // Export Endpoints (Excel downloads)
  // ──────────────────────────────────────────────

  @Get('export/organisers')
  async exportOrganisers(@Res() res: Response) {
    const buffer = await this.adminService.exportOrganisers();
    const date = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="vims_organisers_${date}.xlsx"`);
    res.setHeader('Content-Length', buffer.length);
    res.send(buffer);
  }

  @Get('export/events')
  async exportEvents(@Res() res: Response) {
    const buffer = await this.adminService.exportEvents();
    const date = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="vims_events_${date}.xlsx"`);
    res.setHeader('Content-Length', buffer.length);
    res.send(buffer);
  }

  @Get('export/attendees')
  async exportAttendees(
    @Res() res: Response,
    @Query('eventId') eventId?: string,
    @Query('industry') industry?: string,
    @Query('fromDate') fromDate?: string,
    @Query('toDate') toDate?: string,
    @Query('search') search?: string,
  ) {
    const buffer = await this.adminService.exportAttendees({
      eventId,
      industry,
      fromDate,
      toDate,
      search,
    });
    const date = new Date().toISOString().slice(0, 10);
    const suffix = eventId ? `_event_${eventId.slice(0, 8)}` : '_all';
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="vims_attendees${suffix}_${date}.xlsx"`);
    res.setHeader('Content-Length', buffer.length);
    res.send(buffer);
  }

  // ──────────────────────────────────────────────
  // Support Tickets
  // ──────────────────────────────────────────────

  @Get('support-tickets')
  async listSupportTickets(
    @Query('page', new ParseIntPipe({ optional: true })) page = 1,
    @Query('pageSize', new ParseIntPipe({ optional: true })) pageSize = 20,
    @Query('status') status?: string,
    @Query('category') category?: string,
    @Query('search') search?: string,
  ) {
    return this.adminService.listSupportTickets({ page, pageSize, status, category, search });
  }

  @Get('support-tickets/:id')
  async getSupportTicket(@Param('id') id: string) {
    return this.adminService.getSupportTicket(id);
  }

  @Patch('support-tickets/:id')
  async updateSupportTicket(
    @Param('id') id: string,
    @Body() dto: UpdateTicketDto,
  ) {
    return this.adminService.updateSupportTicket(id, dto);
  }

  // ──────────────────────────────────────────────
  // Platform Settings
  // ──────────────────────────────────────────────

  @Get('settings')
  async getPlatformSettings() {
    return this.adminService.getPlatformSettings();
  }

  @Patch('settings')
  async updatePlatformSettings(
    @Body() dto: UpdatePlatformSettingsDto,
    @CurrentUser() user: CurrentUserData,
    @Req() req: Request,
  ) {
    return this.adminService.updatePlatformSettings(
      dto,
      user.sub,
      req.ip ?? req.socket.remoteAddress ?? 'unknown',
      req.headers['user-agent'] ?? 'unknown',
    );
  }

  // ──────────────────────────────────────────────
  // User Management (Unified Users)
  // ──────────────────────────────────────────────

  @Get('users')
  async listUsers(
    @Query('page', new ParseIntPipe({ optional: true })) page = 1,
    @Query('pageSize', new ParseIntPipe({ optional: true })) pageSize = 20,
    @Query('status') status?: string,
    @Query('role') role?: string,
    @Query('search') search?: string,
  ) {
    return this.adminService.listUsers({ page, pageSize, status, role, search });
  }

  @Patch('users/:userId/block')
  async blockUser(
    @Param('userId') userId: string,
    @Body() dto: BlockUserDto,
    @CurrentUser() user: CurrentUserData,
    @Req() req: Request,
  ) {
    return this.adminService.blockUser(
      userId,
      dto.reason ?? 'Blocked by administrator.',
      user.userId ?? user.sub,
      req.ip ?? req.socket.remoteAddress ?? 'unknown',
      req.headers['user-agent'] ?? 'unknown',
    );
  }

  @Patch('users/:userId/unblock')
  async unblockUser(
    @Param('userId') userId: string,
    @CurrentUser() user: CurrentUserData,
    @Req() req: Request,
  ) {
    return this.adminService.unblockUser(
      userId,
      user.userId ?? user.sub,
      req.ip ?? req.socket.remoteAddress ?? 'unknown',
      req.headers['user-agent'] ?? 'unknown',
    );
  }

  // ──────────────────────────────────────────────
  // Organiser Applications (Approval / Rejection)
  // ──────────────────────────────────────────────

  @Get('organiser-applications')
  async listOrganiserApplications(
    @Query('page', new ParseIntPipe({ optional: true })) page = 1,
    @Query('pageSize', new ParseIntPipe({ optional: true })) pageSize = 20,
    @Query('status') status?: string,
    @Query('search') search?: string,
  ) {
    return this.adminService.listOrganiserApplications({ page, pageSize, status, search });
  }

  @Patch('organiser-applications/:id/approve')
  async approveOrganiserApplication(
    @Param('id') id: string,
    @CurrentUser() user: CurrentUserData,
    @Req() req: Request,
  ) {
    return this.adminService.approveOrganiserApplication(
      id,
      user.userId ?? user.sub,
      req.ip ?? req.socket.remoteAddress ?? 'unknown',
      req.headers['user-agent'] ?? 'unknown',
    );
  }

  @Patch('organiser-applications/:id/reject')
  async rejectOrganiserApplication(
    @Param('id') id: string,
    @Body() dto: RejectOrganiserApplicationDto,
    @CurrentUser() user: CurrentUserData,
    @Req() req: Request,
  ) {
    return this.adminService.rejectOrganiserApplication(
      id,
      dto.reason,
      user.userId ?? user.sub,
      req.ip ?? req.socket.remoteAddress ?? 'unknown',
      req.headers['user-agent'] ?? 'unknown',
    );
  }

  // ──────────────────────────────────────────────
  // Admin Management (Authorised Admins Only)
  // ──────────────────────────────────────────────

  @Get('admins')
  async listAdmins() {
    return this.adminService.listAdmins();
  }

  @Post('admins')
  async createAdmin(
    @Body() dto: CreateAdminAccountDto,
    @CurrentUser() user: CurrentUserData,
    @Req() req: Request,
  ) {
    return this.adminService.createAdminAccount(
      dto,
      user.userId ?? user.sub,
      req.ip ?? req.socket.remoteAddress ?? 'unknown',
      req.headers['user-agent'] ?? 'unknown',
    );
  }

  @Patch('admins/:userId/status')
  async updateAdminStatus(
    @Param('userId') userId: string,
    @Body() dto: UpdateAdminStatusDto,
    @CurrentUser() user: CurrentUserData,
    @Req() req: Request,
  ) {
    return this.adminService.updateAdminStatus(
      userId,
      dto.status,
      dto.reason,
      user.userId ?? user.sub,
      req.ip ?? req.socket.remoteAddress ?? 'unknown',
      req.headers['user-agent'] ?? 'unknown',
    );
  }

  // ──────────────────────────────────────────────
  // Audit Log
  // ──────────────────────────────────────────────

  @Get('audit-log')
  async searchAuditLog(
    @Query('page', new ParseIntPipe({ optional: true })) page = 1,
    @Query('pageSize', new ParseIntPipe({ optional: true })) pageSize = 50,
    @Query('action') action?: string,
    @Query('entityType') entityType?: string,
    @Query('search') search?: string,
    @Query('date') date?: string,
  ) {
    return this.adminService.searchAuditLog({
      page,
      pageSize,
      action,
      entityType,
      search,
      date,
    });
  }
}
