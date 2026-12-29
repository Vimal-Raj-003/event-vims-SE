import { Logger } from '@nestjs/common';
import {
  OnGatewayConnection,
  OnGatewayDisconnect,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { EventEmitter } from 'events';
import type { Server, Socket } from 'socket.io';

export interface SocketUserPayload {
  sub: string;
  email: string;
  role: string;
  eventId?: string;
  organiserId?: string;
  isSuperAdmin?: boolean;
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

  constructor(
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
  ) {
    this.bus.setMaxListeners(500);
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
      await client.join(`user:${payload.sub}`);
      if (payload.eventId) {
        await client.join(`event:${payload.eventId}`);
      }
      if (payload.organiserId) {
        await client.join(`organiser:${payload.organiserId}`);
      }
      if (payload.isSuperAdmin || payload.role === 'super-admin' || payload.role === 'SUPER_ADMIN') {
        await client.join('admins');
      }

      this.logger.debug(`Socket connected: ${client.id} (user=${payload.sub}, role=${payload.role})`);
    } catch {
      client.disconnect(true);
    }
  }

  handleDisconnect(client: Socket) {
    this.logger.debug(`Socket disconnected: ${client.id}`);
  }

  private dispatch(channel: string, event: string, payload: unknown) {
    if (this.server) {
      this.server.to(channel).emit(event, payload);
    }
    const msg: LiveBroadcastMessage = { channel, event, payload, ts: Date.now() };
    this.bus.emit('live', msg);
  }

  emitToUser(userId: string, event: string, payload: unknown) {
    this.dispatch(`user:${userId}`, event, payload);
  }

  emitToEvent(eventId: string, event: string, payload: unknown) {
    this.dispatch(`event:${eventId}`, event, payload);
  }

  emitToOrganiser(organiserId: string, event: string, payload: unknown) {
    this.dispatch(`organiser:${organiserId}`, event, payload);
  }

  emitToAdmins(event: string, payload: unknown) {
    this.dispatch('admins', event, payload);
  }
}
