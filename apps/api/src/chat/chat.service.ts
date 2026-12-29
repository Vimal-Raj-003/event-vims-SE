import {
  Injectable,
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { ConnectionStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';

@Injectable()
export class ChatService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeGateway,
  ) {}

  private orderParticipants(a: string, b: string): [string, string] {
    return a < b ? [a, b] : [b, a];
  }

  private async ensureConnected(eventId: string, meId: string, peerId: string) {
    if (meId === peerId) {
      throw new BadRequestException('Cannot message yourself');
    }

    const peer = await this.prisma.attendee.findFirst({
      where: { id: peerId, eventId },
      select: { id: true, firstName: true, lastName: true, company: true, designation: true },
    });
    if (!peer) {
      throw new NotFoundException('Attendee not found in this event');
    }

    const connection = await this.prisma.connectionRequest.findFirst({
      where: {
        eventId,
        status: ConnectionStatus.ACCEPTED,
        OR: [
          { senderId: meId, receiverId: peerId },
          { senderId: peerId, receiverId: meId },
        ],
      },
      select: { id: true },
    });

    if (!connection) {
      throw new ForbiddenException('You can only chat with accepted connections');
    }

    return peer;
  }

  async listConversations(eventId: string, meId: string) {
    const convs = await this.prisma.conversation.findMany({
      where: {
        eventId,
        OR: [{ participantAId: meId }, { participantBId: meId }],
      },
      orderBy: { lastMessageAt: 'desc' },
      include: {
        participantA: {
          select: { id: true, firstName: true, lastName: true, company: true, designation: true },
        },
        participantB: {
          select: { id: true, firstName: true, lastName: true, company: true, designation: true },
        },
        messages: {
          orderBy: { createdAt: 'desc' },
          take: 1,
        },
      },
    });

    const items = await Promise.all(
      convs.map(async (c) => {
        const peer = c.participantAId === meId ? c.participantB : c.participantA;
        const unreadCount = await this.prisma.chatMessage.count({
          where: {
            conversationId: c.id,
            senderId: { not: meId },
            readAt: null,
          },
        });
        const lastMessage = c.messages[0] ?? null;
        return {
          conversationId: c.id,
          peer,
          lastMessage: lastMessage
            ? {
                id: lastMessage.id,
                senderId: lastMessage.senderId,
                body: lastMessage.body,
                createdAt: lastMessage.createdAt,
              }
            : null,
          unreadCount,
          lastMessageAt: c.lastMessageAt,
        };
      }),
    );

    return { data: items };
  }

  async getMessages(eventId: string, meId: string, peerId: string) {
    const peer = await this.ensureConnected(eventId, meId, peerId);
    const [pA, pB] = this.orderParticipants(meId, peerId);

    const conversation = await this.prisma.conversation.findUnique({
      where: {
        eventId_participantAId_participantBId: {
          eventId,
          participantAId: pA,
          participantBId: pB,
        },
      },
      include: {
        messages: {
          orderBy: { createdAt: 'asc' },
          take: 100,
        },
      },
    });

    if (conversation) {
      await this.prisma.chatMessage.updateMany({
        where: {
          conversationId: conversation.id,
          senderId: peerId,
          readAt: null,
        },
        data: { readAt: new Date() },
      });
    }

    return {
      conversationId: conversation?.id ?? null,
      peer,
      messages: conversation?.messages ?? [],
    };
  }

  async sendMessage(eventId: string, meId: string, peerId: string, body: string) {
    const trimmed = body.trim();
    if (!trimmed) {
      throw new BadRequestException('Message body cannot be empty');
    }

    await this.ensureConnected(eventId, meId, peerId);
    const [pA, pB] = this.orderParticipants(meId, peerId);

    const sender = await this.prisma.attendee.findUnique({
      where: { id: meId },
      select: { firstName: true, lastName: true },
    });

    const conversation = await this.prisma.conversation.upsert({
      where: {
        eventId_participantAId_participantBId: {
          eventId,
          participantAId: pA,
          participantBId: pB,
        },
      },
      update: { lastMessageAt: new Date() },
      create: {
        eventId,
        participantAId: pA,
        participantBId: pB,
        lastMessageAt: new Date(),
      },
    });

    const message = await this.prisma.chatMessage.create({
      data: {
        conversationId: conversation.id,
        senderId: meId,
        body: trimmed,
      },
    });

    // Persist in-app notification for peer
    const senderName = `${sender?.firstName ?? 'Attendee'} ${sender?.lastName ?? ''}`.trim();
    await this.prisma.notification
      .create({
        data: {
          attendeeId: peerId,
          eventType: 'CHAT_MESSAGE',
          title: `Message from ${senderName}`,
          body: trimmed.slice(0, 140),
          relatedEntityId: conversation.id,
        },
      })
      .catch(() => {});

    // Real-time Socket.IO push to both recipient and sender tabs
    const realtimePayload = {
      conversationId: conversation.id,
      eventId,
      peerId: meId,
      message,
    };
    this.realtime.emitToUser(peerId, 'chat:message', realtimePayload);
    this.realtime.emitToUser(peerId, 'notification:new', {
      type: 'CHAT_MESSAGE',
      title: `Message from ${senderName}`,
      body: trimmed.slice(0, 140),
    });
    this.realtime.emitToUser(meId, 'chat:message', {
      ...realtimePayload,
      peerId,
    });

    return { conversationId: conversation.id, message };
  }

  async markRead(eventId: string, meId: string, peerId: string) {
    const [pA, pB] = this.orderParticipants(meId, peerId);
    const conversation = await this.prisma.conversation.findUnique({
      where: {
        eventId_participantAId_participantBId: {
          eventId,
          participantAId: pA,
          participantBId: pB,
        },
      },
    });

    if (!conversation) return { updated: 0 };

    const res = await this.prisma.chatMessage.updateMany({
      where: {
        conversationId: conversation.id,
        senderId: peerId,
        readAt: null,
      },
      data: { readAt: new Date() },
    });

    if (res.count > 0) {
      this.realtime.emitToUser(peerId, 'chat:read', {
        conversationId: conversation.id,
        readBy: meId,
      });
    }

    return { updated: res.count };
  }
}
