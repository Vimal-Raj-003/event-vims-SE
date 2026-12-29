import { Controller, Get, Query, Req, Res, UnauthorizedException } from '@nestjs/common';
import type { Request, Response } from 'express';
import { RealtimeGateway, type LiveBroadcastMessage } from './realtime.gateway';

@Controller('realtime')
export class RealtimeController {
  constructor(private readonly realtime: RealtimeGateway) {}

  @Get('stream')
  stream(
    @Query('token') tokenQuery: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const rawToken = tokenQuery || (req.headers.authorization ?? '');
    const user = this.realtime.verifyAccessToken(rawToken);
    if (!user) {
      throw new UnauthorizedException('Invalid or missing access token');
    }

    const allowedChannels = new Set<string>([`user:${user.sub}`]);
    if (user.organiserId) allowedChannels.add(`organiser:${user.organiserId}`);
    if (user.eventId) allowedChannels.add(`event:${user.eventId}`);
    if (user.isSuperAdmin || user.role === 'super-admin' || user.role === 'SUPER_ADMIN') {
      allowedChannels.add('admins');
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const writeEvent = (event: string, data: unknown) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      (res as unknown as { flush?: () => void }).flush?.();
    };

    writeEvent('connected', {
      ok: true,
      role: user.role,
      channels: Array.from(allowedChannels),
      ts: Date.now(),
    });

    const onLive = (msg: LiveBroadcastMessage) => {
      if (allowedChannels.has(msg.channel)) {
        writeEvent(msg.event, msg.payload);
      }
    };

    this.realtime.bus.on('live', onLive);

    const heartbeat = setInterval(() => {
      res.write(`: ping ${Date.now()}\n\n`);
      (res as unknown as { flush?: () => void }).flush?.();
    }, 15_000);

    req.on('close', () => {
      clearInterval(heartbeat);
      this.realtime.bus.off('live', onLive);
      res.end();
    });
  }
}
