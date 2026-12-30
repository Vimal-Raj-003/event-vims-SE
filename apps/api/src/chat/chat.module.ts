import { Module } from '@nestjs/common';
import { ChatController, ChatInboxController } from './chat.controller';
import { ChatService } from './chat.service';
import { NotificationsModule } from '../notifications/notifications.module';

@Module({
  imports: [NotificationsModule],
  controllers: [ChatInboxController, ChatController],
  providers: [ChatService],
  exports: [ChatService],
})
export class ChatModule {}
