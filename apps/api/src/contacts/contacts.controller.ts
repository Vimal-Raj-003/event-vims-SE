import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  Res,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import type { Response } from 'express';
import { IsString, IsNotEmpty, IsOptional, MaxLength } from 'class-validator';
import { ContactsService } from './contacts.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser, type CurrentUserData } from '../auth/decorators/current-user.decorator';

class CreateSavedContactDto {
  @IsString() @IsNotEmpty() fullName: string;
  @IsOptional() @IsString() designation?: string;
  @IsOptional() @IsString() company?: string;
  @IsOptional() @IsString() phone?: string;
  @IsOptional() @IsString() email?: string;
  @IsOptional() @IsString() city?: string;
  @IsOptional() @IsString() industry?: string;
  @IsOptional() @IsString() websiteUrl?: string;
  @IsOptional() @IsString() @MaxLength(500) notes?: string;
  @IsOptional() @IsString() source?: string;
}

class UpdateSavedContactDto {
  @IsOptional() @IsString() fullName?: string;
  @IsOptional() @IsString() designation?: string;
  @IsOptional() @IsString() company?: string;
  @IsOptional() @IsString() phone?: string;
  @IsOptional() @IsString() email?: string;
  @IsOptional() @IsString() city?: string;
  @IsOptional() @IsString() industry?: string;
  @IsOptional() @IsString() websiteUrl?: string;
  @IsOptional() @IsString() @MaxLength(500) notes?: string;
}

@Controller('attendees/me/contacts')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ATTENDEE')
export class ContactsController {
  constructor(private readonly contactsService: ContactsService) {}

  @Get()
  list(@CurrentUser() user: CurrentUserData, @Query('search') search?: string) {
    return this.contactsService.list(user.sub, search);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  create(@CurrentUser() user: CurrentUserData, @Body() dto: CreateSavedContactDto) {
    return this.contactsService.create(user.sub, user.eventId ?? 'demo-event-2026', dto);
  }

  @Get('export')
  async exportExcel(@CurrentUser() user: CurrentUserData, @Res() res: Response) {
    const result = await this.contactsService.exportExcel(user.sub);
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader('Content-Disposition', `attachment; filename="${result.filename}"`);
    res.setHeader('Content-Length', result.buffer.length);
    res.send(result.buffer);
  }

  @Get('vcard')
  async exportAllVCard(@CurrentUser() user: CurrentUserData, @Res() res: Response) {
    const result = await this.contactsService.exportVCardBundle(user.sub);
    res.setHeader('Content-Type', result.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${result.filename}"`);
    res.send(result.content);
  }

  @Get(':contactId/vcard')
  async exportOneVCard(
    @CurrentUser() user: CurrentUserData,
    @Param('contactId') contactId: string,
    @Res() res: Response,
  ) {
    const result = await this.contactsService.exportVCardBundle(user.sub, contactId);
    res.setHeader('Content-Type', result.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${result.filename}"`);
    res.send(result.content);
  }

  @Patch(':contactId')
  update(
    @CurrentUser() user: CurrentUserData,
    @Param('contactId') contactId: string,
    @Body() dto: UpdateSavedContactDto,
  ) {
    return this.contactsService.update(user.sub, contactId, dto);
  }

  @Delete(':contactId')
  remove(@CurrentUser() user: CurrentUserData, @Param('contactId') contactId: string) {
    return this.contactsService.remove(user.sub, contactId);
  }
}
