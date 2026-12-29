import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { ChatService } from './chat.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { RealtimeGateway } from '../realtime/realtime.gateway';

describe('ChatService', () => {
  const mockPrisma = {
    attendee: { findFirst: jest.fn(), findUnique: jest.fn() },
    connectionRequest: { findFirst: jest.fn() },
    conversation: { upsert: jest.fn(), findMany: jest.fn(), findUnique: jest.fn() },
    chatMessage: { create: jest.fn(), count: jest.fn(), updateMany: jest.fn() },
    notification: { create: jest.fn().mockResolvedValue({}) },
  } as unknown as PrismaService;

  const mockRealtime = {
    emitToUser: jest.fn(),
    emitToEvent: jest.fn(),
    emitToOrganiser: jest.fn(),
  } as unknown as RealtimeGateway;

  let service: ChatService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new ChatService(mockPrisma, mockRealtime);
  });

  it('rejects empty messages', async () => {
    await expect(
      service.sendMessage('evt-1', 'att-a', 'att-b', '   '),
    ).rejects.toThrow(BadRequestException);
  });

  it('blocks messaging when attendees are not mutually connected', async () => {
    (mockPrisma.attendee.findFirst as jest.Mock).mockResolvedValue({ id: 'att-b' });
    (mockPrisma.connectionRequest.findFirst as jest.Mock).mockResolvedValue(null);

    await expect(
      service.sendMessage('evt-1', 'att-a', 'att-b', 'Hello!'),
    ).rejects.toThrow(ForbiddenException);
  });

  it('persists message and emits Socket.IO event for connected peers', async () => {
    (mockPrisma.attendee.findFirst as jest.Mock).mockResolvedValue({ id: 'att-b' });
    (mockPrisma.connectionRequest.findFirst as jest.Mock).mockResolvedValue({ id: 'conn-1' });
    (mockPrisma.attendee.findUnique as jest.Mock).mockResolvedValue({ firstName: 'Deeksha', lastName: 'P' });
    (mockPrisma.conversation.upsert as jest.Mock).mockResolvedValue({ id: 'conv-1' });
    (mockPrisma.chatMessage.create as jest.Mock).mockResolvedValue({
      id: 'msg-1',
      conversationId: 'conv-1',
      senderId: 'att-a',
      body: 'See you at Main Hall!',
    });

    const result = await service.sendMessage('evt-1', 'att-a', 'att-b', 'See you at Main Hall!');
    expect(result.conversationId).toBe('conv-1');
    expect(mockRealtime.emitToUser).toHaveBeenCalledWith(
      'att-b',
      'chat:message',
      expect.objectContaining({ conversationId: 'conv-1' }),
    );
  });
});
