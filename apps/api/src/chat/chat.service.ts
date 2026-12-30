import {
  Injectable,
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { ConnectionStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { NotificationsService } from '../notifications/notifications.service';
import type { CurrentUserData } from '../auth/decorators/current-user.decorator';

@Injectable()
export class ChatService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeGateway,
    private readonly notifications: NotificationsService,
  ) {}

  private orderParticipants(a: string, b: string): [string, string] {
    return a < b ? [a, b] : [b, a];
  }

  /**
   * Resolves the caller's Attendee ID for a specific event (works seamlessly across
   * unified auth, dual-capability Organisers/Admins, and multi-event attendees).
   */
  async resolveMyAttendeeIdForEvent(
    user: CurrentUserData,
    eventId: string,
  ): Promise<string> {
    const candidateId = user.attendeeId ?? user.sub;
    const direct = await this.prisma.attendee.findFirst({
      where: { id: candidateId, eventId },
      select: { id: true },
    });
    if (direct) return direct.id;

    const byUserOrEmail = await this.prisma.$queryRawUnsafe<Array<{ id: string }>>(
      `SELECT id FROM attendees
       WHERE event_id = $1 AND (user_id = $2 OR LOWER(email) = LOWER($3))
       LIMIT 1`,
      eventId,
      user.userId ?? '',
      user.email ?? '',
    );
    if (byUserOrEmail[0]) return byUserOrEmail[0].id;

    return candidateId;
  }

  private async getPeerUserId(attendeeId: string): Promise<string | null> {
    const rows = await this.prisma.$queryRawUnsafe<Array<{ user_id: string | null }>>(
      `SELECT user_id FROM attendees WHERE id = $1 LIMIT 1`,
      attendeeId,
    );
    return rows[0]?.user_id ?? null;
  }

  private async ensureConnected(eventId: string, meId: string, peerId: string) {
    if (meId === peerId) {
      throw new BadRequestException('Cannot message yourself');
    }

    const peer = await this.prisma.attendee.findFirst({
      where: { id: peerId, eventId },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        company: true,
        designation: true,
        email: true,
        phone: true,
        profilePhotoUrl: true,
        lastActiveAt: true,
      },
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

  /**
   * WhatsApp-style unified Chat Inbox across ALL events the user has joined:
   * returns every accepted connection merged with their conversation metadata,
   * last message preview, unread count, and live online presence.
   */
  async getUnifiedInbox(user: CurrentUserData) {
    const myAttendeeRows = await this.prisma.$queryRawUnsafe<
      Array<{ id: string; event_id: string }>
    >(
      `SELECT id, event_id FROM attendees
       WHERE id = $1 OR id = $2 OR user_id = $3 OR LOWER(email) = LOWER($4)`,
      user.attendeeId ?? '',
      user.sub ?? '',
      user.userId ?? '',
      user.email ?? '',
    );

    const myIds = Array.from(new Set(myAttendeeRows.map((r) => r.id)));
    if (myIds.length === 0) {
      return { data: [], totalUnread: 0 };
    }

    const [connections, conversations] = await Promise.all([
      this.prisma.connectionRequest.findMany({
        where: {
          status: ConnectionStatus.ACCEPTED,
          OR: [{ senderId: { in: myIds } }, { receiverId: { in: myIds } }],
        },
        include: {
          event: { select: { id: true, name: true } },
          sender: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              designation: true,
              company: true,
              email: true,
              phone: true,
              profilePhotoUrl: true,
              lastActiveAt: true,
            },
          },
          receiver: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              designation: true,
              company: true,
              email: true,
              phone: true,
              profilePhotoUrl: true,
              lastActiveAt: true,
            },
          },
        },
        orderBy: { respondedAt: 'desc' },
      }),
      this.prisma.conversation.findMany({
        where: {
          OR: [
            { participantAId: { in: myIds } },
            { participantBId: { in: myIds } },
          ],
        },
        include: {
          messages: {
            orderBy: { createdAt: 'desc' },
            take: 1,
          },
        },
      }),
    ]);

    const myIdSet = new Set(myIds);
    const convByKey = new Map<string, (typeof conversations)[number]>();
    for (const c of conversations) {
      const peerId = myIdSet.has(c.participantAId) ? c.participantBId : c.participantAId;
      convByKey.set(`${c.eventId}:${peerId}`, c);
    }

    // Batch unread counts per conversation
    const convIds = conversations.map((c) => c.id);
    const unreadByConv = new Map<string, number>();
    if (convIds.length > 0) {
      const unreadGroups = await this.prisma.chatMessage.groupBy({
        by: ['conversationId'],
        where: {
          conversationId: { in: convIds },
          senderId: { notIn: myIds },
          readAt: null,
        },
        _count: { _all: true },
      });
      for (const g of unreadGroups) {
        unreadByConv.set(g.conversationId, g._count._all);
      }
    }

    // Map peer user_ids for online presence check
    const peerIds = Array.from(
      new Set(
        connections.map((c) =>
          myIdSet.has(c.senderId) ? c.receiver.id : c.sender.id,
        ),
      ),
    );
    const peerUserIdMap = new Map<string, string>();
    if (peerIds.length > 0) {
      const rows = await this.prisma.$queryRawUnsafe<
        Array<{ id: string; user_id: string | null }>
      >(
        `SELECT id, user_id FROM attendees WHERE id = ANY($1::text[])`,
        peerIds,
      );
      for (const r of rows) {
        if (r.user_id) peerUserIdMap.set(r.id, r.user_id);
      }
    }

    let totalUnread = 0;
    const seenKeys = new Set<string>();
    const items = connections
      .map((conn) => {
        const isSender = myIdSet.has(conn.senderId);
        const meAttendeeId = isSender ? conn.senderId : conn.receiverId;
        const peer = isSender ? conn.receiver : conn.sender;
        const key = `${conn.eventId}:${peer.id}`;
        if (seenKeys.has(key)) return null;
        seenKeys.add(key);

        const conv = convByKey.get(key);
        const lastMsg = conv?.messages[0] ?? null;
        const unreadCount = conv ? (unreadByConv.get(conv.id) ?? 0) : 0;
        totalUnread += unreadCount;

        const peerUserId = peerUserIdMap.get(peer.id);
        const isOnline =
          this.realtime.isUserOnline(peer.id) ||
          this.realtime.isUserOnline(peerUserId);

        return {
          conversationId: conv?.id ?? null,
          eventId: conn.eventId,
          eventName: conn.event.name,
          meAttendeeId,
          peer,
          isOnline,
          lastMessage: lastMsg
            ? {
                id: lastMsg.id,
                senderId: lastMsg.senderId,
                isMine: myIdSet.has(lastMsg.senderId),
                body: lastMsg.body,
                createdAt: lastMsg.createdAt,
                readAt: lastMsg.readAt,
              }
            : null,
          unreadCount,
          lastMessageAt: lastMsg?.createdAt ?? conn.respondedAt ?? conn.createdAt,
          hasMessages: Boolean(lastMsg),
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .sort((a, b) => {
        // WhatsApp order: unread / recent messages at the top, then connected people
        if (a.hasMessages !== b.hasMessages) return a.hasMessages ? -1 : 1;
        return (
          new Date(b.lastMessageAt).getTime() -
          new Date(a.lastMessageAt).getTime()
        );
      });

    return { data: items, totalUnread };
  }

  async listConversations(eventId: string, user: CurrentUserData) {
    const meId = await this.resolveMyAttendeeIdForEvent(user, eventId);
    const convs = await this.prisma.conversation.findMany({
      where: {
        eventId,
        OR: [{ participantAId: meId }, { participantBId: meId }],
      },
      orderBy: { lastMessageAt: 'desc' },
      include: {
        participantA: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            company: true,
            designation: true,
            email: true,
            phone: true,
            profilePhotoUrl: true,
          },
        },
        participantB: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            company: true,
            designation: true,
            email: true,
            phone: true,
            profilePhotoUrl: true,
          },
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
        const [unreadCount, peerUserId] = await Promise.all([
          this.prisma.chatMessage.count({
            where: {
              conversationId: c.id,
              senderId: { not: meId },
              readAt: null,
            },
          }),
          this.getPeerUserId(peer.id),
        ]);
        const lastMessage = c.messages[0] ?? null;
        return {
          conversationId: c.id,
          eventId,
          meAttendeeId: meId,
          peer,
          isOnline:
            this.realtime.isUserOnline(peer.id) ||
            this.realtime.isUserOnline(peerUserId),
          lastMessage: lastMessage
            ? {
                id: lastMessage.id,
                senderId: lastMessage.senderId,
                isMine: lastMessage.senderId === meId,
                body: lastMessage.body,
                createdAt: lastMessage.createdAt,
                readAt: lastMessage.readAt,
              }
            : null,
          unreadCount,
          lastMessageAt: c.lastMessageAt,
        };
      }),
    );

    const totalUnread = items.reduce((sum, item) => sum + item.unreadCount, 0);
    return { data: items, totalUnread };
  }

  async getMessages(eventId: string, user: CurrentUserData, peerId: string) {
    const meId = await this.resolveMyAttendeeIdForEvent(user, eventId);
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
          take: 200,
        },
      },
    });

    const peerUserId = await this.getPeerUserId(peerId);

    if (conversation) {
      const readAt = new Date();
      const updated = await this.prisma.chatMessage.updateMany({
        where: {
          conversationId: conversation.id,
          senderId: peerId,
          readAt: null,
        },
        data: { readAt },
      });

      // Clear unread chat notifications for this sender/conversation
      await this.prisma.notification
        .updateMany({
          where: {
            attendeeId: meId,
            eventType: 'CHAT_MESSAGE',
            isRead: false,
            OR: [
              { relatedEntityId: conversation.id },
              { relatedEntityId: `${eventId}|${peerId}` },
            ],
          },
          data: { isRead: true },
        })
        .catch(() => {});

      if (updated.count > 0) {
        const readPayload = {
          conversationId: conversation.id,
          eventId,
          readBy: meId,
          readAt: readAt.toISOString(),
        };
        this.realtime.emitToUser(peerId, 'chat:read', readPayload);
        if (peerUserId) {
          this.realtime.emitToUser(peerUserId, 'chat:read', readPayload);
        }
      }
    }

    return {
      conversationId: conversation?.id ?? null,
      meAttendeeId: meId,
      peer,
      isOnline:
        this.realtime.isUserOnline(peerId) ||
        this.realtime.isUserOnline(peerUserId),
      messages: conversation?.messages ?? [],
    };
  }

  async sendMessage(
    eventId: string,
    user: CurrentUserData,
    peerId: string,
    body: string,
  ) {
    const trimmed = body.trim();
    if (!trimmed) {
      throw new BadRequestException('Message body cannot be empty');
    }

    const meId = await this.resolveMyAttendeeIdForEvent(user, eventId);
    await this.ensureConnected(eventId, meId, peerId);
    const [pA, pB] = this.orderParticipants(meId, peerId);

    const [sender, peerUserId] = await Promise.all([
      this.prisma.attendee.findUnique({
        where: { id: meId },
        select: { firstName: true, lastName: true, company: true, designation: true },
      }),
      this.getPeerUserId(peerId),
    ]);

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

    const senderName = `${sender?.firstName ?? 'Attendee'} ${sender?.lastName ?? ''}`.trim();
    const senderCompany = sender?.company ?? '';

    // 1. Persist durable DB notification so OFFLINE users always see it when they return!
    const persistedNotif = await this.prisma.notification
      .create({
        data: {
          attendeeId: peerId,
          eventType: 'CHAT_MESSAGE',
          title: senderName,
          body: trimmed.slice(0, 140),
          relatedEntityId: `${eventId}|${meId}`,
        },
      })
      .catch(() => null);

    // 2. Dispatch real Web Push notification for offline/background devices (if subscribed)
    this.notifications
      .sendPushToAttendee(peerId, {
        title: senderName,
        body: trimmed.slice(0, 140),
        url: `/chats?eventId=${encodeURIComponent(eventId)}&peerId=${encodeURIComponent(meId)}`,
        tag: `chat-${conversation.id}`,
      })
      .catch(() => {});

    // 3. Real-time Socket.IO push to recipient's attendee room AND unified user room
    const realtimePayload = {
      conversationId: conversation.id,
      eventId,
      peerId: meId,
      senderName,
      senderCompany,
      notificationId: persistedNotif?.id,
      message,
    };
    const notifPayload = {
      id: persistedNotif?.id,
      type: 'CHAT_MESSAGE',
      eventId,
      peerId: meId,
      title: senderName,
      body: trimmed.slice(0, 140),
      createdAt: message.createdAt,
    };

    this.realtime.emitToUser(peerId, 'chat:message', realtimePayload);
    this.realtime.emitToUser(peerId, 'notification:new', notifPayload);
    if (peerUserId && peerUserId !== peerId) {
      this.realtime.emitToUser(peerUserId, 'chat:message', realtimePayload);
      this.realtime.emitToUser(peerUserId, 'notification:new', notifPayload);
    }

    // Echo to sender's other open tabs
    this.realtime.emitToUser(meId, 'chat:message', {
      ...realtimePayload,
      peerId,
    });
    if (user.userId && user.userId !== meId) {
      this.realtime.emitToUser(user.userId, 'chat:message', {
        ...realtimePayload,
        peerId,
      });
    }

    return { conversationId: conversation.id, meAttendeeId: meId, message };
  }

  async markRead(eventId: string, user: CurrentUserData, peerId: string) {
    const meId = await this.resolveMyAttendeeIdForEvent(user, eventId);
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

    const readAt = new Date();
    const res = await this.prisma.chatMessage.updateMany({
      where: {
        conversationId: conversation.id,
        senderId: peerId,
        readAt: null,
      },
      data: { readAt },
    });

    await this.prisma.notification
      .updateMany({
        where: {
          attendeeId: meId,
          eventType: 'CHAT_MESSAGE',
          isRead: false,
          OR: [
            { relatedEntityId: conversation.id },
            { relatedEntityId: `${eventId}|${peerId}` },
          ],
        },
        data: { isRead: true },
      })
      .catch(() => {});

    if (res.count > 0) {
      const peerUserId = await this.getPeerUserId(peerId);
      const readPayload = {
        conversationId: conversation.id,
        eventId,
        readBy: meId,
        readAt: readAt.toISOString(),
      };
      this.realtime.emitToUser(peerId, 'chat:read', readPayload);
      if (peerUserId) {
        this.realtime.emitToUser(peerUserId, 'chat:read', readPayload);
      }
    }

    return { updated: res.count };
  }
}
