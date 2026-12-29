import { Injectable, NotFoundException, Logger } from '@nestjs/common';
import * as ExcelJS from 'exceljs';
import { PrismaService } from '../prisma/prisma.service';

export interface CreateSavedContactInput {
  fullName: string;
  designation?: string;
  company?: string;
  phone?: string;
  email?: string;
  city?: string;
  industry?: string;
  websiteUrl?: string;
  notes?: string;
  source?: string;
}

export interface UpdateSavedContactInput {
  fullName?: string;
  designation?: string;
  company?: string;
  phone?: string;
  email?: string;
  city?: string;
  industry?: string;
  websiteUrl?: string;
  notes?: string;
}

@Injectable()
export class ContactsService {
  private readonly logger = new Logger(ContactsService.name);

  constructor(private readonly prisma: PrismaService) {}

  async list(attendeeId: string, search?: string) {
    const q = search?.trim();
    const contacts = await this.prisma.savedContact.findMany({
      where: {
        attendeeId,
        ...(q
          ? {
              OR: [
                { fullName: { contains: q, mode: 'insensitive' } },
                { company: { contains: q, mode: 'insensitive' } },
                { designation: { contains: q, mode: 'insensitive' } },
                { email: { contains: q, mode: 'insensitive' } },
                { phone: { contains: q, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      orderBy: { createdAt: 'desc' },
    });

    return { data: contacts, total: contacts.length };
  }

  async create(attendeeId: string, eventId: string, dto: CreateSavedContactInput) {
    const created = await this.prisma.savedContact.create({
      data: {
        attendeeId,
        eventId,
        fullName: dto.fullName.trim() || 'New Contact',
        designation: (dto.designation ?? '').trim(),
        company: (dto.company ?? '').trim(),
        phone: (dto.phone ?? '').trim(),
        email: (dto.email ?? '').trim(),
        city: (dto.city ?? '').trim(),
        industry: (dto.industry ?? '').trim(),
        websiteUrl: dto.websiteUrl?.trim() || null,
        notes: dto.notes?.trim() || null,
        source: dto.source === 'manual' ? 'manual' : 'ocr',
      },
    });

    this.logger.log(`SavedContact created: ${created.id} for attendee ${attendeeId}`);
    return created;
  }

  async update(attendeeId: string, contactId: string, dto: UpdateSavedContactInput) {
    const existing = await this.prisma.savedContact.findFirst({
      where: { id: contactId, attendeeId },
    });
    if (!existing) {
      throw new NotFoundException('Saved contact not found');
    }

    return this.prisma.savedContact.update({
      where: { id: contactId },
      data: {
        ...(dto.fullName !== undefined ? { fullName: dto.fullName.trim() } : {}),
        ...(dto.designation !== undefined ? { designation: dto.designation.trim() } : {}),
        ...(dto.company !== undefined ? { company: dto.company.trim() } : {}),
        ...(dto.phone !== undefined ? { phone: dto.phone.trim() } : {}),
        ...(dto.email !== undefined ? { email: dto.email.trim() } : {}),
        ...(dto.city !== undefined ? { city: dto.city.trim() } : {}),
        ...(dto.industry !== undefined ? { industry: dto.industry.trim() } : {}),
        ...(dto.websiteUrl !== undefined ? { websiteUrl: dto.websiteUrl.trim() || null } : {}),
        ...(dto.notes !== undefined ? { notes: dto.notes.trim() || null } : {}),
      },
    });
  }

  async remove(attendeeId: string, contactId: string) {
    const existing = await this.prisma.savedContact.findFirst({
      where: { id: contactId, attendeeId },
    });
    if (!existing) {
      throw new NotFoundException('Saved contact not found');
    }

    await this.prisma.savedContact.delete({ where: { id: contactId } });
    return { message: 'Contact deleted' };
  }

  async exportVCardBundle(attendeeId: string, contactId?: string) {
    const contacts = await this.prisma.savedContact.findMany({
      where: {
        attendeeId,
        ...(contactId ? { id: contactId } : {}),
      },
      orderBy: { createdAt: 'desc' },
    });

    if (contacts.length === 0) {
      throw new NotFoundException('No saved contacts to export');
    }

    // Save to Phone (.vcf): Name (Company) + Contact Number for crisp iOS & Android phonebook
    const content = contacts
      .map((c) => {
        const rawName = (c.fullName || '').trim();
        const rawCompany = (c.company || '').trim();
        let displayName = rawName || rawCompany || 'Contact';
        if (
          rawName &&
          rawCompany &&
          rawName.toLowerCase() !== rawCompany.toLowerCase() &&
          !rawName.includes(`(${rawCompany})`)
        ) {
          displayName = `${rawName} (${rawCompany})`;
        }
        return [
          'BEGIN:VCARD',
          'VERSION:3.0',
          `N:;${displayName};;;`,
          `FN:${displayName}`,
          c.phone ? `TEL;TYPE=CELL,VOICE:${c.phone}` : '',
          'END:VCARD',
        ]
          .filter(Boolean)
          .join('\r\n');
      })
      .join('\r\n');

    const filename =
      contacts.length === 1
        ? `${(contacts[0]!.fullName || contacts[0]!.company || 'contact').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.vcf`
        : 'vims-phone-contacts.vcf';

    return {
      content,
      filename,
      contentType: 'text/vcard; charset=utf-8',
    };
  }

  private formatDisplayPhone(raw: string): string {
    const cleaned = (raw ?? '').trim();
    if (!cleaned) return '-';
    // Format each phone separated by / cleanly as +91 XXXXX XXXXX where applicable
    const parts = cleaned
      .split(/\s*\/\s*/)
      .map((part) => {
        const digits = part.replace(/\D/g, '');
        if (digits.length === 12 && digits.startsWith('91') && /^[6-9]/.test(digits.slice(2))) {
          return `+91 ${digits.slice(2, 7)} ${digits.slice(7)}`;
        }
        if (digits.length === 10 && /^[6-9]/.test(digits)) {
          return `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`;
        }
        return part.trim();
      })
      .filter(Boolean);
    return parts.length > 0 ? parts.join(' / ') : '-';
  }

  async exportExcel(attendeeId: string): Promise<{ buffer: Buffer; filename: string }> {
    const contacts = await this.prisma.savedContact.findMany({
      where: { attendeeId },
      orderBy: { createdAt: 'desc' },
    });

    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'VIMS Events';
    workbook.created = new Date();

    // Sheet 1: Business Cards (exact 6-column layout with frozen navy header & auto-filter)
    const sheet = workbook.addWorksheet('Business Cards', {
      views: [{ state: 'frozen', ySplit: 1 }],
    });

    sheet.columns = [
      { header: 'Name', key: 'name', width: 26 },
      { header: 'Contact', key: 'contact', width: 32 },
      { header: 'Company Name', key: 'companyName', width: 34 },
      { header: 'Email', key: 'email', width: 34 },
      { header: 'Address', key: 'address', width: 46 },
      { header: 'Notes / Verification', key: 'notes', width: 44 },
    ];

    const headerRow = sheet.getRow(1);
    headerRow.height = 24;
    headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
    headerRow.alignment = { vertical: 'middle', horizontal: 'left' };
    headerRow.eachCell((cell) => {
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF26364A' },
      };
    });

    for (const c of contacts) {
      const rawName = (c.fullName ?? '').trim();
      const rawCompany = (c.company ?? '').trim();
      const isCompanyOnly =
        !rawName ||
        (rawCompany.length > 0 && rawName.toLowerCase() === rawCompany.toLowerCase());

      // For company-only cards, put Company Name in Name column so contact can still be saved
      const displayName = rawName || rawCompany || '-';
      const displayCompany = rawCompany || '-';
      const displayContact = this.formatDisplayPhone(c.phone ?? '');
      const displayEmail = (c.email ?? '').trim() || '-';

      // Separate stored address vs verification note cleanly if encoded with " | Verify: "
      const rawNotes = (c.notes ?? '').trim();
      let addressPart = rawNotes;
      let storedVerifyNote = '';
      const verifySepIdx = rawNotes.indexOf(' | Verify: ');
      if (verifySepIdx >= 0) {
        addressPart = rawNotes.slice(0, verifySepIdx).trim();
        storedVerifyNote = rawNotes.slice(verifySepIdx + ' | Verify: '.length).trim();
      }

      const cityPart = (c.city ?? '').trim();
      const addressTokens = [addressPart, cityPart]
        .filter(Boolean)
        .filter((v, idx, arr) => arr.findIndex((x) => x.toLowerCase().includes(v.toLowerCase())) === idx);
      const displayAddress = addressTokens.join(', ') || '-';

      const noteSegments: string[] = [];
      if (isCompanyOnly && rawCompany) {
        noteSegments.push("Name field uses the company name because no person's name is printed.");
      }
      if (!rawCompany) {
        noteSegments.push('Company name is not clearly printed on the card.');
      }
      if ((c.designation ?? '').trim()) {
        noteSegments.push((c.designation ?? '').trim());
      }
      if ((c.websiteUrl ?? '').trim()) {
        noteSegments.push(`Website: ${(c.websiteUrl ?? '').trim()}`);
      }
      if (storedVerifyNote) {
        noteSegments.push(storedVerifyNote);
      } else if (displayContact !== '-') {
        const digitCount = (c.phone ?? '').replace(/\D/g, '').length;
        if (digitCount < 10) {
          noteSegments.push('Verify phone digits before use.');
        }
      }

      const row = sheet.addRow({
        name: displayName,
        contact: displayContact,
        companyName: displayCompany,
        email: displayEmail,
        address: displayAddress,
        notes: noteSegments.length > 0 ? noteSegments.join('; ') : '-',
      });
      row.alignment = { vertical: 'top', wrapText: true };
    }

    sheet.autoFilter = {
      from: 'A1',
      to: `F${Math.max(1, contacts.length + 1)}`,
    };

    // Sheet 2: Read Me (Extraction summary & verification notes)
    const readme = workbook.addWorksheet('Read Me');
    readme.getColumn(1).width = 96;
    const titleRow = readme.getRow(1);
    titleRow.getCell(1).value = 'Extraction notes';
    titleRow.font = { bold: true, size: 12 };
    readme.getRow(3).getCell(1).value = `${contacts.length} business card${contacts.length === 1 ? '' : 's'} identified and exported.`;
    readme.getRow(4).getCell(1).value = 'A hyphen (-) means the detail is not available or is not printed/readable on the card.';
    readme.getRow(5).getCell(1).value = "For cards without an individual's name, the company name is used in the Name column so the contact can still be saved.";
    readme.getRow(6).getCell(1).value = 'Multiple phone numbers or email addresses on the same card are separated by " / ".';
    readme.getRow(7).getCell(1).value = 'Please verify all contact details against the original cards before contacting anyone.';

    const arrayBuffer = await workbook.xlsx.writeBuffer();
    const date = new Date().toISOString().slice(0, 10);
    return {
      buffer: Buffer.from(arrayBuffer),
      filename: `vims-visiting-cards-${date}.xlsx`,
    };
  }
}
