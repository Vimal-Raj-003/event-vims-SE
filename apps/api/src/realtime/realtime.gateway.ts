import { Logger } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { EventEmitter } from 'events';
import type { Server, Socket } from 'socket.io';

export interface SocketUserPayload {
  sub: string;
  userId?: string;
  attendeeId?: string;
  email: string;
  role: string;
  eventId?: string;
  organiserId?: string;
  isSuperAdmin?: boolean;
  isAdmin?: boolean;
  type?: string;
}

export interface LiveBroadcastMessage {
  channel: string; // 'admins' | `organiser:${id}` | `user:${id}` | `event:${id}`
  event: string;
  payload: unknown;
  ts: number;
}

@WebSocketGateway({
  namespace: '/realtime',
  cors: {
    origin: true,
    credentials: true,
  },
})
export class RealtimeGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer()
  server!: Server;

  private readonly logger = new Logger(RealtimeGateway.name);
  public readonly bus = new EventEmitter();
  private readonly onlineCounts = new Map<string, number>();

  constructor(
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
  ) {
    this.bus.setMaxListeners(500);
  }

  private getIdentityKeys(payload: SocketUserPayload): string[] {
    const keys = new Set<string>();
    if (payload.sub) keys.add(payload.sub);
    if (payload.attendeeId) keys.add(payload.attendeeId);
    if (payload.userId) keys.add(payload.userId);
    return Array.from(keys);
  }

  isUserOnline(id: string | null | undefined): boolean {
    if (!id) return false;
    return (this.onlineCounts.get(id) ?? 0) > 0;
  }

  verifyAccessToken(rawToken: string): SocketUserPayload | null {
    try {
      const token = rawToken.replace(/^Bearer\s+/i, '').trim();
      if (!token) return null;
      const secret = this.configService.get<string>('JWT_SECRET');
      const payload = this.jwtService.verify<SocketUserPayload>(token, { secret });
      if (!payload?.sub || (payload.type && payload.type !== 'access')) {
        return null;
      }
      return payload;
    } catch {
      return null;
    }
  }

  async handleConnection(client: Socket) {
    try {
      const authToken =
        (client.handshake.auth?.token as string | undefined) ||
        (client.handshake.headers?.authorization ?? '');

      const payload = this.verifyAccessToken(authToken);
      if (!payload) {
        client.disconnect(true);
        return;
      }

      client.data.user = payload;
      const keys = this.getIdentityKeys(payload);
      for (const k of keys) {
        await client.join(`user:${k}`);
        const prev = this.onlineCounts.get(k) ?? 0;
        this.onlineCounts.set(k, prev + 1);
      }

      if (payload.eventId) {
        await client.join(`event:${payload.eventId}`);
        this.emitToEvent(payload.eventId, 'presence:update', {
          attendeeId: payload.attendeeId ?? payload.sub,
          userId: payload.userId,
          online: true,
        });
      }
      if (payload.organiserId) {
        await client.join(`organiser:${payload.organiserId}`);
      }
      if (
        payload.isSuperAdmin ||
        payload.isAdmin ||
        payload.role === 'super-admin' ||
        payload.role === 'SUPER_ADMIN'
      ) {
        await client.join('admins');
      }

      this.logger.debug(
        `Socket connected: ${client.id} (keys=${keys.join(',')}, role=${payload.role})`,
      );
    } catch {
      client.disconnect(true);
    }
  }

  handleDisconnect(client: Socket) {
    const payload = client.data?.user as SocketUserPayload | undefined;
    if (payload) {
      const keys = this.getIdentityKeys(payload);
      let stillOnline = false;
      for (const k of keys) {
        const next = Math.max(0, (this.onlineCounts.get(k) ?? 1) - 1);
        if (next === 0) {
          this.onlineCounts.delete(k);
        } else {
          this.onlineCounts.set(k, next);
          stillOnline = true;
        }
      }
      if (!stillOnline && payload.eventId) {
        this.emitToEvent(payload.eventId, 'presence:update', {
          attendeeId: payload.attendeeId ?? payload.sub,
          userId: payload.userId,
          online: false,
        });
      }
    }
    this.logger.debug(`Socket disconnected: ${client.id}`);
  }

  @SubscribeMessage('chat:typing')
  handleChatTyping(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { peerId?: string; eventId?: string; isTyping?: boolean },
  ) {
    const payload = client.data?.user as SocketUserPayload | undefined;
    if (!payload || !data?.peerId) return;
    const fromId = payload.attendeeId ?? payload.sub;
    this.emitToUser(data.peerId, 'chat:typing', {
      eventId: data.eventId ?? payload.eventId,
      peerId: fromId,
      isTyping: Boolean(data.isTyping),
    });
  }

  private dispatch(channel: string, event: string, payload: unknown) {
    if (this.server) {
      this.server.to(channel).emit(event, payload);
    }
    const msg: LiveBroadcastMessage = { channel, event, payload, ts: Date.now() };
    this.bus.emit('live', msg);
  }

  emitToUser(userId: string, event: string, payload: unknown) {
    if (!userId) return;
    this.dispatch(`user:${userId}`, event, payload);
  }

  emitToEvent(eventId: string, event: string, payload: unknown) {
    if (!eventId) return;
    this.dispatch(`event:${eventId}`, event, payload);
  }

  emitToOrganiser(organiserId: string, event: string, payload: unknown) {
    if (!organiserId) return;
    this.dispatch(`organiser:${organiserId}`, event, payload);
  }

  emitToAdmins(event: string, payload: unknown) {
    this.dispatch('admins', event, payload);
  }
}
