import { NextRequest, NextResponse } from "next/server";
import { inflateRawSync } from "node:zlib";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const API_ORIGIN =
  process.env.API_INTERNAL_URL ||
  process.env.INTERNAL_API_URL ||
  process.env.RUST_API_URL ||
  "http://127.0.0.1:3002";

const MAX_BYTES = 5 * 1024 * 1024;
const MAX_ROWS = 1000;

interface ParsedMember {
  firstName: string;
  lastName: string;
  fullName: string;
  email: string;
  phone: string;
  designation: string;
  company: string;
  industry: string;
  businessType: string;
  city: string;
  category: string;
  linkedinUrl: string;
  websiteUrl: string;
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
}

function extractZipEntries(buf: Buffer): Map<string, Buffer> {
  const entries = new Map<string, Buffer>();
  // Locate End of Central Directory (0x06054b50)
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65558); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return entries;

  const totalEntries = buf.readUInt16LE(eocd + 10);
  let offset = buf.readUInt32LE(eocd + 16);

  for (let n = 0; n < totalEntries && offset + 46 <= buf.length; n++) {
    if (buf.readUInt32LE(offset) !== 0x02014b50) break;
    const method = buf.readUInt16LE(offset + 10);
    const compSize = buf.readUInt32LE(offset + 20);
    const nameLen = buf.readUInt16LE(offset + 28);
    const extraLen = buf.readUInt16LE(offset + 30);
    const commentLen = buf.readUInt16LE(offset + 32);
    const localHeaderOffset = buf.readUInt32LE(offset + 42);
    const name = buf.subarray(offset + 46, offset + 46 + nameLen).toString("utf8");
    offset += 46 + nameLen + extraLen + commentLen;

    if (localHeaderOffset + 30 > buf.length) continue;
    if (buf.readUInt32LE(localHeaderOffset) !== 0x04034b50) continue;
    const lNameLen = buf.readUInt16LE(localHeaderOffset + 26);
    const lExtraLen = buf.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + lNameLen + lExtraLen;
    if (dataStart + compSize > buf.length) continue;

    const rawData = buf.subarray(dataStart, dataStart + compSize);
    if (method === 0) {
      entries.set(name, rawData);
    } else if (method === 8) {
      try {
        entries.set(name, inflateRawSync(rawData));
      } catch {
        // skip corrupted entry
      }
    }
  }
  return entries;
}

function colLettersToIndex(letters: string): number {
  let idx = 0;
  for (let i = 0; i < letters.length; i++) {
    idx = idx * 26 + (letters.charCodeAt(i) - 64);
  }
  return idx - 1;
}

function parseXlsxRows(buf: Buffer): string[][] {
  const zip = extractZipEntries(buf);
  const sheetBuf =
    zip.get("xl/worksheets/sheet1.xml") ??
    Array.from(zip.entries()).find(([k]) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k))?.[1];
  if (!sheetBuf) {
    throw new Error("INVALID_FILE");
  }

  const sharedStrings: string[] = [];
  const ssBuf = zip.get("xl/sharedStrings.xml");
  if (ssBuf) {
    const ssXml = ssBuf.toString("utf8");
    const siMatches = ssXml.match(/<si\b[^>]*>[\s\S]*?<\/si>/g) ?? [];
    for (const si of siMatches) {
      const tMatches = si.match(/<t\b[^>]*>([\s\S]*?)<\/t>/g) ?? [];
      const text = tMatches
        .map((t) => decodeXmlEntities(t.replace(/<[^>]+>/g, "")))
        .join("");
      sharedStrings.push(text);
    }
  }

  const sheetXml = sheetBuf.toString("utf8");
  const rowMatches = sheetXml.match(/<row\b[^>]*>[\s\S]*?<\/row>/g) ?? [];
  const rows: string[][] = [];

  for (const rowXml of rowMatches) {
    const cells: string[] = [];
    const cellRegex = /<c\b([^>]*)>([\s\S]*?)<\/c>/g;
    let m: RegExpExecArray | null;
    while ((m = cellRegex.exec(rowXml)) !== null) {
      const attrs = m[1] ?? "";
      const body = m[2] ?? "";
      const refMatch = attrs.match(/\br="([A-Z]+)\d+"/);
      const colIdx = refMatch?.[1] ? colLettersToIndex(refMatch[1]) : cells.length;
      const typeMatch = attrs.match(/\bt="([^"]+)"/);
      const cellType = typeMatch?.[1] ?? "";

      let value = "";
      if (cellType === "s") {
        const vMatch = body.match(/<v>([\s\S]*?)<\/v>/);
        const idx = vMatch?.[1] ? parseInt(vMatch[1].trim(), 10) : -1;
        value = sharedStrings[idx] ?? "";
      } else if (cellType === "inlineStr") {
        const tMatches = body.match(/<t\b[^>]*>([\s\S]*?)<\/t>/g) ?? [];
        value = tMatches.map((t) => decodeXmlEntities(t.replace(/<[^>]+>/g, ""))).join("");
      } else {
        const vMatch = body.match(/<v>([\s\S]*?)<\/v>/);
        value = vMatch?.[1] ? decodeXmlEntities(vMatch[1].trim()) : "";
      }

      while (cells.length <= colIdx) cells.push("");
      cells[colIdx] = value.trim();
    }
    if (cells.some((c) => c.length > 0)) {
      rows.push(cells);
    }
  }
  return rows;
}

function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  const clean = text.replace(/^\uFEFF/, "");

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field.trim());
      field = "";
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && clean[i + 1] === "\n") i++;
      row.push(field.trim());
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    if (row.some((c) => c.length > 0)) rows.push(row);
  }
  return rows;
}

function normalizeHeader(h: string): string {
  return h.toLowerCase().replace(/[^a-z0-9]/g, "");
}

export async function POST(
  req: NextRequest,
  context: { params: { eventId: string } },
) {
  try {
    const authHeader = req.headers.get("authorization");
    if (!authHeader) {
      return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
    }

    const formData = await req.formData();
    const file = formData.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ code: "NO_FILE", message: "No file uploaded" }, { status: 400 });
    }

    if (file.size > MAX_BYTES) {
      return NextResponse.json({ code: "FILE_TOO_LARGE", message: "File exceeds 5 MB limit" }, { status: 400 });
    }

    const lowerName = file.name.toLowerCase();
    const isXlsx = lowerName.endsWith(".xlsx");
    const isCsv = lowerName.endsWith(".csv");
    if (!isXlsx && !isCsv) {
      return NextResponse.json(
        { code: "INVALID_FILE_TYPE", message: "Only .xlsx and .csv files are supported." },
        { status: 400 },
      );
    }

    const buf = Buffer.from(await file.arrayBuffer());
    let rows: string[][];
    try {
      rows = isXlsx ? parseXlsxRows(buf) : parseCsvRows(buf.toString("utf8"));
    } catch {
      return NextResponse.json(
        { code: "INVALID_FILE", message: "Could not read spreadsheet file." },
        { status: 400 },
      );
    }

    if (rows.length < 2) {
      return NextResponse.json(
        { code: "INVALID_TEMPLATE", message: "File has no data rows." },
        { status: 400 },
      );
    }

    const headers = rows[0]!.map(normalizeHeader);
    const dataRows = rows.slice(1);
    if (dataRows.length > MAX_ROWS) {
      return NextResponse.json(
        { code: "TOO_MANY_ROWS", message: "Max 1000 rows per upload." },
        { status: 400 },
      );
    }

    const col = (...candidates: string[]) =>
      headers.findIndex((h) => candidates.some((c) => h === c || h.includes(c)));

    const iFirst = col("firstname", "fname");
    const iLast = col("lastname", "lname", "surname");
    const iFull = col("fullname", "name", "attendeename", "membername");
    const iEmail = col("email", "emailaddress", "mail");
    const iPhone = col("phone", "mobile", "phonenumber", "mobilenumber", "contact");
    const iDesig = col("designation", "title", "role", "jobtitle");
    const iComp = col("company", "organisation", "organization", "business");
    const iInd = col("industry", "sector");
    const iBiz = col("businesstype", "type");
    const iCity = col("city", "location");
    const iCat = col("category", "tag", "pass");
    const iLi = col("linkedin", "linkedinurl");
    const iWeb = col("website", "websiteurl", "url");

    if (iEmail < 0) {
      return NextResponse.json(
        {
          code: "INVALID_TEMPLATE",
          message: "Missing required Email column.",
          details: { missing: ["Email"] },
        },
        { status: 400 },
      );
    }

    const members: ParsedMember[] = [];
    const seenEmails = new Set<string>();
    const skipped: { row: number; email: string; reason: string }[] = [];
    const errors: { row: number; reason: string; field?: string; value?: string }[] = [];

    dataRows.forEach((r, idx) => {
      const rowNum = idx + 2;
      const get = (i: number) => (i >= 0 ? (r[i] ?? "").trim() : "");
      const email = get(iEmail).toLowerCase();
      if (!email || !email.includes("@")) {
        errors.push({ row: rowNum, reason: "INVALID_EMAIL", field: "Email", value: email });
        return;
      }
      if (seenEmails.has(email)) {
        skipped.push({ row: rowNum, email, reason: "DUPLICATE_IN_FILE" });
        return;
      }
      seenEmails.add(email);
      members.push({
        firstName: get(iFirst),
        lastName: get(iLast),
        fullName: get(iFull),
        email,
        phone: get(iPhone),
        designation: get(iDesig),
        company: get(iComp),
        industry: get(iInd),
        businessType: get(iBiz),
        city: get(iCity),
        category: get(iCat),
        linkedinUrl: get(iLi),
        websiteUrl: get(iWeb),
      });
    });

    const eventId = encodeURIComponent(context.params.eventId);
    const upstream = await fetch(
      `${API_ORIGIN}/api/v1/organiser/events/${eventId}/members/import`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: authHeader,
        },
        body: JSON.stringify({ members }),
      },
    );

    const payload = (await upstream.json().catch(() => ({}))) as {
      added?: number;
      skipped?: number;
      message?: string;
    };

    if (!upstream.ok) {
      return NextResponse.json(
        { code: "IMPORT_FAILED", message: payload.message ?? "Import failed" },
        { status: upstream.status },
      );
    }

    const dbSkipped = Number(payload.skipped ?? 0);
    for (let i = 0; i < dbSkipped; i++) {
      skipped.push({ row: i + 2, email: "existing member", reason: "ALREADY_REGISTERED" });
    }

    return NextResponse.json({
      added: Number(payload.added ?? 0),
      skipped,
      errors,
    });
  } catch (err) {
    return NextResponse.json(
      {
        code: "IMPORT_FAILED",
        message: err instanceof Error ? err.message : "Import failed",
      },
      { status: 500 },
    );
  }
}
