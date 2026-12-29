import { NotFoundException } from '@nestjs/common';
import { ContactsService } from './contacts.service';
import type { PrismaService } from '../prisma/prisma.service';

describe('ContactsService', () => {
  const mockPrisma = {
    savedContact: {
      findMany: jest.fn(),
      create: jest.fn(),
      findFirst: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
  } as unknown as PrismaService;

  let service: ContactsService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new ContactsService(mockPrisma);
  });

  it('exports a clean Name + Contact Number vCard 3.0 for phone saving', async () => {
    (mockPrisma.savedContact.findMany as jest.Mock).mockResolvedValue([
      {
        id: 'c1',
        fullName: 'Priya Sharma',
        designation: 'VP Events',
        company: 'TechConnect India',
        phone: '+919876543210',
        email: 'priya@techconnect.in',
        city: 'Chennai',
        websiteUrl: 'https://techconnect.in',
        notes: 'Met at booth 4',
        createdAt: new Date(),
      },
    ]);

    const res = await service.exportVCardBundle('att-1');
    expect(res.filename).toBe('priya-sharma.vcf');
    expect(res.content).toContain('BEGIN:VCARD');
    expect(res.content).toContain('FN:Priya Sharma (TechConnect India)');
    expect(res.content).toContain('TEL;TYPE=CELL,VOICE:+919876543210');
    expect(res.content).toContain('END:VCARD');
  });

  it('exports full Excel (.xlsx) workbook with all contact fields', async () => {
    (mockPrisma.savedContact.findMany as jest.Mock).mockResolvedValue([
      {
        id: 'c1',
        fullName: 'Shadow Market',
        designation: '',
        company: 'Shadow Market',
        phone: '9952779992',
        email: 'sales@shadowmaret.ai',
        city: 'Coimbatore',
        industry: 'Marketing',
        websiteUrl: 'https://www.shadowmarket.ai',
        notes: '#10, Happy Home, Veerapandi, Coimbatore',
        createdAt: new Date('2026-12-28T10:00:00Z'),
      },
    ]);

    const res = await service.exportExcel('att-1');
    expect(res.filename).toMatch(/^vims-visiting-cards-\d{4}-\d{2}-\d{2}\.xlsx$/);
    expect(res.buffer.length).toBeGreaterThan(1000);
  });

  it('throws NotFoundException when deleting another attendee contact', async () => {
    (mockPrisma.savedContact.findFirst as jest.Mock).mockResolvedValue(null);
    await expect(service.remove('att-1', 'non-existent')).rejects.toThrow(
      NotFoundException,
    );
  });
});
