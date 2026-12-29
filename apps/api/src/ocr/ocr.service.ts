import { Injectable, BadRequestException, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { execFile } from 'child_process';
import { promisify } from 'util';
import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import * as crypto from 'crypto';
import { detectImageMimeFromBytes } from '../common/utils/image-mime.util';

const execFileAsync = promisify(execFile);

export interface CardFields {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  phones?: string[];
  designation: string;
  company: string;
  industry: string;
  city: string;
  address: string;
  websiteUrl: string;
}

export interface ScanCardResponse {
  source: 'ocr' | 'ai_fallback';
  confidence: number;
  qualityScore: number;
  needsAiFallback: boolean;
  fallbackReasons: string[];
  fields: CardFields;
  rawText: string;
  cardCount?: number;
  cropPreview?: string;
  cards?: Array<{
    source?: string;
    confidence: number;
    qualityScore: number;
    cropPreview?: string;
    fields: CardFields;
    rawText: string;
  }>;
}

@Injectable()
export class OcrService {
  private readonly logger = new Logger(OcrService.name);

  constructor(private readonly configService: ConfigService) {}

  async scanVisitingCard(file: Express.Multer.File): Promise<ScanCardResponse> {
    if (!file || !file.buffer?.length) {
      throw new BadRequestException('Visiting card image is required');
    }

    const resolvedMime = detectImageMimeFromBytes(file.buffer);
    if (!resolvedMime) {
      throw new BadRequestException('Only genuine JPEG, PNG, or WebP images are supported');
    }

    // Stage 1A: Prefer persistent Python FastAPI OCR sidecar (warm RapidOCR/PaddleOCR ONNX models)
    let ocrResult = await this.tryFastApiSidecar(file.buffer, resolvedMime);

    // Stage 1B: Fallback to local Python script if sidecar is not running in dev
    if (!ocrResult) {
      const ext = resolvedMime === 'image/png' ? 'png' : resolvedMime === 'image/webp' ? 'webp' : 'jpg';
      const tmpPath = path.join(os.tmpdir(), `vims-card-${crypto.randomBytes(8).toString('hex')}.${ext}`);
      try {
        await fs.writeFile(tmpPath, file.buffer);
        ocrResult = await this.runLocalRapidOcr(tmpPath);
      } finally {
        // DPDP privacy-first: never keep raw visiting card photos on disk
        await fs.unlink(tmpPath).catch(() => {});
      }
    }

    // Stage 2: Trigger Gemini Vision fallback ONLY if OCR could not cleanly extract the card
    if (ocrResult.needsAiFallback) {
      const aiResult = await this.tryAiVisionFallback(file.buffer, resolvedMime, ocrResult);
      if (aiResult) {
        return aiResult;
      }
    }

    return ocrResult;
  }

  private async tryFastApiSidecar(
    buffer: Buffer,
    mimeType: string,
  ): Promise<ScanCardResponse | null> {
    const baseUrl = (
      this.configService.get<string>('OCR_SERVICE_URL') ||
      process.env.OCR_SERVICE_URL ||
      'http://127.0.0.1:8001'
    ).replace(/\/+$/, '');

    try {
      const ext = mimeType === 'image/png' ? 'png' : mimeType === 'image/webp' ? 'webp' : 'jpg';
      const form = new FormData();
      form.append('image', new Blob([new Uint8Array(buffer)], { type: mimeType }), `card.${ext}`);

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 110_000);
      try {
        const res = await fetch(`${baseUrl}/scan-card`, {
          method: 'POST',
          body: form,
          signal: controller.signal,
        });
        if (!res.ok) return null;
        return (await res.json()) as ScanCardResponse;
      } finally {
        clearTimeout(timeout);
      }
    } catch {
      return null;
    }
  }

  private async runLocalRapidOcr(imagePath: string): Promise<ScanCardResponse> {
    const apiRoot = process.cwd();
    const winVenvPython = path.join(apiRoot, '.ocr-venv', 'Scripts', 'python.exe');
    const unixVenvPython = path.join(apiRoot, '.ocr-venv', 'bin', 'python');
    const scriptPath = path.join(apiRoot, 'ocr', 'scan_card.py');

    let pythonBin = 'python';
    try {
      await fs.access(winVenvPython);
      pythonBin = winVenvPython;
    } catch {
      try {
        await fs.access(unixVenvPython);
        pythonBin = unixVenvPython;
      } catch {
        pythonBin = 'python';
      }
    }

    try {
      const { stdout } = await execFileAsync(pythonBin, [scriptPath, imagePath], {
        timeout: 30_000,
        maxBuffer: 4 * 1024 * 1024,
        env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
      });

      const parsed = JSON.parse(stdout.trim()) as ScanCardResponse & { error?: string };
      if (parsed.error) {
        throw new Error(parsed.error);
      }
      return parsed;
    } catch (err) {
      this.logger.error(`Local RapidOCR failed: ${(err as Error).message}`);
      return {
        source: 'ocr',
        confidence: 0,
        qualityScore: 0,
        needsAiFallback: true,
        fallbackReasons: ['ocr_engine_error'],
        fields: {
          firstName: '',
          lastName: '',
          email: '',
          phone: '',
          designation: '',
          company: '',
          industry: 'Software',
          city: '',
          address: '',
          websiteUrl: '',
        },
        rawText: '',
      };
    }
  }

  private async tryAiVisionFallback(
    buffer: Buffer,
    mimeType: string,
    ocrResult: ScanCardResponse,
  ): Promise<ScanCardResponse | null> {
    const apiKey = this.configService.get<string>('GEMINI_API_KEY') || process.env.GEMINI_API_KEY;
    if (!apiKey) {
      this.logger.warn(
        `OCR needed AI fallback (${ocrResult.fallbackReasons.join(', ')}), but GEMINI_API_KEY is not set.`,
      );
      return null;
    }

    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [
              {
                parts: [
                  {
                    inlineData: {
                      mimeType,
                      data: buffer.toString('base64'),
                    },
                  },
                  {
                    text:
                      'Extract exact contact details from this visiting/business card image as JSON with keys: ' +
                      'firstName, lastName, email, phone, designation, company, industry, city, address, websiteUrl. ' +
                      'Return empty string "" for missing fields. ' +
                      'Industry must be one of: Software, Logistics, Content Creator, Sales & Executive, Marketing, Finance, Healthcare, Manufacturing, Consulting, Other.',
                  },
                ],
              },
            ],
            generationConfig: {
              responseMimeType: 'application/json',
              temperature: 0.1,
            },
          }),
        },
      );

      if (!res.ok) {
        this.logger.warn(`AI fallback HTTP ${res.status}`);
        return null;
      }

      const data = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const text = data.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
      if (!text) return null;

      const aiFields = JSON.parse(text) as Partial<CardFields>;
      this.logger.log(`AI Vision fallback succeeded (triggered by: ${ocrResult.fallbackReasons.join(', ')})`);

      return {
        source: 'ai_fallback',
        confidence: 96,
        qualityScore: 96,
        needsAiFallback: false,
        fallbackReasons: ocrResult.fallbackReasons,
        fields: {
          firstName: aiFields.firstName || ocrResult.fields.firstName,
          lastName: aiFields.lastName || ocrResult.fields.lastName,
          email: aiFields.email || ocrResult.fields.email,
          phone: aiFields.phone || ocrResult.fields.phone,
          designation: aiFields.designation || ocrResult.fields.designation,
          company: aiFields.company || ocrResult.fields.company,
          industry: aiFields.industry || ocrResult.fields.industry || 'Software',
          city: aiFields.city || ocrResult.fields.city,
          address: aiFields.address || ocrResult.fields.address,
          websiteUrl: aiFields.websiteUrl || ocrResult.fields.websiteUrl,
        },
        rawText: ocrResult.rawText,
      };
    } catch (err) {
      this.logger.warn(`AI Vision fallback error: ${(err as Error).message}`);
      return null;
    }
  }
}
