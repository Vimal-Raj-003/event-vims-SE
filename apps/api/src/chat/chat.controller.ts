import {
  Controller,
  Get,
  Post,
  Patch,
  Param,
  Body,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { IsString, IsNotEmpty, MaxLength } from 'class-validator';
import { ChatService } from './chat.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser, type CurrentUserData } from '../auth/decorators/current-user.decorator';

class SendMessageDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  body: string;
}

@Controller('chat')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ATTENDEE')
export class ChatInboxController {
  constructor(private readonly chatService: ChatService) {}

  @Get('inbox')
  getUnifiedInbox(@CurrentUser() user: CurrentUserData) {
    return this.chatService.getUnifiedInbox(user);
  }
}

@Controller('events/:eventId/chat')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ATTENDEE')
export class ChatController {
  constructor(private readonly chatService: ChatService) {}

  @Get('conversations')
  listConversations(
    @Param('eventId') eventId: string,
    @CurrentUser() user: CurrentUserData,
  ) {
    return this.chatService.listConversations(eventId, user);
  }

  @Get(':peerId/messages')
  getMessages(
    @Param('eventId') eventId: string,
    @Param('peerId') peerId: string,
    @CurrentUser() user: CurrentUserData,
  ) {
    return this.chatService.getMessages(eventId, user, peerId);
  }

  @Post(':peerId/messages')
  @HttpCode(HttpStatus.CREATED)
  sendMessage(
    @Param('eventId') eventId: string,
    @Param('peerId') peerId: string,
    @CurrentUser() user: CurrentUserData,
    @Body() dto: SendMessageDto,
  ) {
    return this.chatService.sendMessage(eventId, user, peerId, dto.body);
  }

  @Patch(':peerId/read')
  markRead(
    @Param('eventId') eventId: string,
    @Param('peerId') peerId: string,
    @CurrentUser() user: CurrentUserData,
  ) {
    return this.chatService.markRead(eventId, user, peerId);
  }
}
