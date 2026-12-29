import * as ExcelJS from 'exceljs';
import { AttendeeRole } from '@prisma/client';
import {
  CATEGORY_TO_ROLE,
  CATEGORY_LABELS,
  TEMPLATE_SHEET_NAME,
  MAX_ROWS,
  type CategoryLabel,
} from './headers';

export type RowErrorReason =
  | 'MISSING_REQUIRED_FIELD'
  | 'INVALID_EMAIL'
  | 'INVALID_CATEGORY'
  | 'FIELD_TOO_LONG'
  | 'INVALID_URL';

export type RowSkipReason = 'ALREADY_REGISTERED' | 'DUPLICATE_IN_FILE';

export interface RowError {
  row: number;
  reason: RowErrorReason;
  field?: string;
  value?: string;
}

export interface RowSkip {
  row: number;
  email: string;
  reason: RowSkipReason;
}

export interface ParsedAttendee {
  row: number;
  email: string; // already lowercased
  firstName: string;
  lastName: string;
  phone: string;
  designation: string;
  company: string;
  industry: string;
  businessType: string;
  city: string;
  linkedinUrl: string | null;
  websiteUrl: string | null;
  profilePhotoUrl: string | null;
  role: AttendeeRole;
}

export interface ParseResult {
  toInsert: ParsedAttendee[];
  skipped: RowSkip[];
  errors: RowError[];
}

export class TemplateError extends Error {
  constructor(
    public readonly code:
      | 'INVALID_TEMPLATE_NO_SHEET'
      | 'INVALID_TEMPLATE_HEADERS'
      | 'TOO_MANY_ROWS',
    message: string,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'TemplateError';
  }
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_FIELD_LENGTH = 120;

const HEADER_ALIASES: Record<string, string[]> = {
  category: ['category', 'role', 'attendee role', 'pass type', 'ticket type'],
  fullName: ['full name', 'name', 'attendee name', 'your name', 'participant name'],
  firstName: ['first name', 'firstname', 'given name'],
  lastName: ['last name', 'lastname', 'surname', 'family name'],
  email: ['email', 'email address', 'e-mail', 'mail', 'mail id', 'email id'],
  phone: ['phone', 'phone number', 'mobile', 'mobile number', 'contact', 'contact number', 'whatsapp', 'whatsapp number'],
  designation: ['designation', 'job title', 'title', 'position', 'your role'],
  company: ['company', 'company name', 'organisation', 'organization', 'business name', 'firm'],
  industry: ['industry', 'domain', 'business category', 'sector', 'category / domain'],
  businessType: ['business type', 'businesstype', 'type'],
  city: ['city', 'location', 'town', 'place'],
  linkedinUrl: ['linkedin', 'linkedin url', 'linkedin profile'],
  websiteUrl: ['website', 'website url', 'company website'],
  photoUrl: ['photo', 'photo url', 'profile photo', 'profile photo url'],
};

function normalizeHeader(h: string): string {
  return h.toLowerCase().replace(/[^a-z0-9/ ]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function matchFieldKey(rawHeader: string): string | null {
  const norm = normalizeHeader(rawHeader);
  if (!norm) return null;
  for (const [key, aliases] of Object.entries(HEADER_ALIASES)) {
    if (aliases.includes(norm)) return key;
  }
  // Partial fuzzy match for Google Forms long question headers like "Your Email Address *"
  if (norm.includes('email') || norm.includes('mail id')) return 'email';
  if (norm.includes('first name')) return 'firstName';
  if (norm.includes('last name') || norm.includes('surname')) return 'lastName';
  if (norm.includes('full name') || norm === 'name' || norm.includes('your name')) return 'fullName';
  if (norm.includes('phone') || norm.includes('mobile') || norm.includes('contact') || norm.includes('whatsapp')) return 'phone';
  if (norm.includes('company') || norm.includes('organisation') || norm.includes('organization')) return 'company';
  if (norm.includes('designation') || norm.includes('job title')) return 'designation';
  if (norm.includes('industry') || norm.includes('domain') || norm.includes('sector')) return 'industry';
  if (norm.includes('business type')) return 'businessType';
  if (norm.includes('city') || norm.includes('location')) return 'city';
  if (norm.includes('linkedin')) return 'linkedinUrl';
  if (norm.includes('website')) return 'websiteUrl';
  return null;
}

function readCellString(cell: ExcelJS.Cell): string {
  const v = cell.value;
  if (v === null || v === undefined) return '';
  if (typeof v === 'string') return v.trim();
  if (typeof v === 'number' || typeof v === 'boolean') return String(v).trim();
  if (typeof v === 'object') {
    const obj = v as { text?: string; richText?: { text: string }[]; hyperlink?: string };
    if (typeof obj.text === 'string') return obj.text.trim();
    if (Array.isArray(obj.richText)) return obj.richText.map((r) => r.text).join('').trim();
    if (typeof obj.hyperlink === 'string') return obj.hyperlink.trim();
  }
  return String(v).trim();
}

function isValidHttpUrl(s: string): boolean {
  try {
    const u = new URL(s);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

function resolveRole(rawCategory: string): AttendeeRole {
  if (!rawCategory) return AttendeeRole.ATTENDEE;
  const matched = CATEGORY_LABELS.find(
    (c) => c.toLowerCase() === rawCategory.trim().toLowerCase(),
  );
  if (matched) return CATEGORY_TO_ROLE[matched as CategoryLabel];
  return AttendeeRole.ATTENDEE;
}

export async function parseImportWorkbook(
  fileBuffer: Buffer,
  existingEmailsLowercased: Set<string>,
): Promise<ParseResult> {
  const workbook = new ExcelJS.Workbook();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await workbook.xlsx.load(fileBuffer as any);

  // Support both VIMS template ("Attendees") AND any Google Form / custom Excel (first sheet)
  const sheet =
    workbook.getWorksheet(TEMPLATE_SHEET_NAME) ??
    workbook.worksheets.find((ws) => !ws.name.startsWith('_')) ??
    workbook.worksheets[0];

  if (!sheet) {
    throw new TemplateError(
      'INVALID_TEMPLATE_NO_SHEET',
      'No worksheet found in the uploaded Excel file.',
    );
  }

  // Dynamically map row 1 headers (supports Google Forms exports + VIMS template)
  const headerRow = sheet.getRow(1);
  const colIndexToField = new Map<number, string>();
  const colCount = Math.max(headerRow.cellCount, 20);
  for (let c = 1; c <= colCount; c++) {
    const rawH = readCellString(headerRow.getCell(c));
    if (!rawH) continue;
    const fieldKey = matchFieldKey(rawH);
    if (fieldKey && !Array.from(colIndexToField.values()).includes(fieldKey)) {
      colIndexToField.set(c, fieldKey);
    }
  }

  const mappedKeys = new Set(colIndexToField.values());
  const hasEmail = mappedKeys.has('email');
  const hasName = mappedKeys.has('firstName') || mappedKeys.has('fullName');

  if (!hasEmail || !hasName) {
    throw new TemplateError(
      'INVALID_TEMPLATE_HEADERS',
      'Excel file must include at least Name (or First Name) and Email columns.',
      {
        detectedColumns: Array.from(mappedKeys),
        requiredColumns: ['Name (or First Name)', 'Email'],
      },
    );
  }

  const dataRowCount = Math.max(0, sheet.actualRowCount - 1);
  if (dataRowCount > MAX_ROWS) {
    throw new TemplateError(
      'TOO_MANY_ROWS',
      `File has ${dataRowCount} data rows. Maximum allowed: ${MAX_ROWS}.`,
      { rowCount: dataRowCount, max: MAX_ROWS },
    );
  }

  const toInsert: ParsedAttendee[] = [];
  const skipped: RowSkip[] = [];
  const errors: RowError[] = [];
  const seenInFile = new Set<string>();

  for (let r = 2; r <= sheet.actualRowCount; r++) {
    const row = sheet.getRow(r);
    const raw: Record<string, string> = {};
    colIndexToField.forEach((fieldKey, colIdx) => {
      raw[fieldKey] = readCellString(row.getCell(colIdx));
    });

    const anyValue = Object.values(raw).some((v) => v.length > 0);
    if (!anyValue) continue;

    // Split Full Name if First Name wasn't separate (common in Google Forms!)
    let firstName = raw.firstName || '';
    let lastName = raw.lastName || '';
    if (!firstName && raw.fullName) {
      const parts = raw.fullName.trim().split(/\s+/);
      firstName = parts[0] || '';
      if (!lastName) lastName = parts.slice(1).join(' ');
    }

    if (!firstName) {
      errors.push({ row: r, reason: 'MISSING_REQUIRED_FIELD', field: 'Name' });
      continue;
    }

    const email = (raw.email || '').toLowerCase().trim();
    if (!email || !EMAIL_REGEX.test(email)) {
      errors.push({ row: r, reason: 'INVALID_EMAIL', field: 'Email', value: raw.email });
      continue;
    }

    if (firstName.length > MAX_FIELD_LENGTH) {
      errors.push({ row: r, reason: 'FIELD_TOO_LONG', field: 'Name' });
      continue;
    }

    const linkedinUrl = raw.linkedinUrl && isValidHttpUrl(raw.linkedinUrl) ? raw.linkedinUrl : null;
    const websiteUrl = raw.websiteUrl && isValidHttpUrl(raw.websiteUrl) ? raw.websiteUrl : null;
    const profilePhotoUrl = raw.photoUrl && isValidHttpUrl(raw.photoUrl) ? raw.photoUrl : null;

    if (existingEmailsLowercased.has(email)) {
      skipped.push({ row: r, email, reason: 'ALREADY_REGISTERED' });
      continue;
    }

    if (seenInFile.has(email)) {
      skipped.push({ row: r, email, reason: 'DUPLICATE_IN_FILE' });
      continue;
    }
    seenInFile.add(email);

    toInsert.push({
      row: r,
      email,
      firstName: firstName.slice(0, MAX_FIELD_LENGTH),
      lastName: lastName.slice(0, MAX_FIELD_LENGTH),
      phone: (raw.phone || '').slice(0, 40),
      designation: (raw.designation || 'Member').slice(0, MAX_FIELD_LENGTH),
      company: (raw.company || '').slice(0, MAX_FIELD_LENGTH),
      industry: (raw.industry || 'General Business').slice(0, MAX_FIELD_LENGTH),
      businessType: (raw.businessType || 'Business').slice(0, MAX_FIELD_LENGTH),
      city: (raw.city || '').slice(0, MAX_FIELD_LENGTH),
      linkedinUrl,
      websiteUrl,
      profilePhotoUrl,
      role: resolveRole(raw.category || ''),
    });
  }

  return { toInsert, skipped, errors };
}
