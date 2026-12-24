import { Injectable, BadRequestException, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { execFile } from 'child_process';
import { promisify } from 'util';
import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import * as crypto from 'crypto';

const execFileAsync = promisify(execFile);

export interface CardFields {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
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
}

@Injectable()
export class OcrService {
  private readonly logger = new Logger(OcrService.name);

  constructor(private readonly configService: ConfigService) {}

  async scanVisitingCard(file: Express.Multer.File): Promise<ScanCardResponse> {
    if (!file || !file.buffer?.length) {
      throw new BadRequestException('Visiting card image is required');
    }

    const resolvedMime = this.detectImageMime(file.buffer, file.mimetype, file.originalname);
    if (!resolvedMime) {
      throw new BadRequestException('Only JPEG, PNG, or WebP images are supported');
    }

    const ext = resolvedMime === 'image/png' ? 'png' : resolvedMime === 'image/webp' ? 'webp' : 'jpg';
    const tmpPath = path.join(os.tmpdir(), `vims-card-${crypto.randomBytes(8).toString('hex')}.${ext}`);

    try {
      await fs.writeFile(tmpPath, file.buffer);
      const ocrResult = await this.runLocalRapidOcr(tmpPath);

      // Stage 2: Trigger AI Vision fallback ONLY if OCR could not cleanly extract the card
      if (ocrResult.needsAiFallback) {
        const aiResult = await this.tryAiVisionFallback(file.buffer, resolvedMime, ocrResult);
        if (aiResult) {
          return aiResult;
        }
      }

      return ocrResult;
    } finally {
      // DPDP privacy-first: never keep raw visiting card photos on disk
      await fs.unlink(tmpPath).catch(() => {});
    }
  }

  private detectImageMime(buffer: Buffer, mimetype?: string, originalname?: string): string | null {
    // Check magic bytes first (handles Flutter/Dart sending application/octet-stream)
    if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
      return 'image/jpeg';
    }
    if (
      buffer.length >= 8 &&
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47
    ) {
      return 'image/png';
    }
    if (
      buffer.length >= 12 &&
      buffer.toString('ascii', 0, 4) === 'RIFF' &&
      buffer.toString('ascii', 8, 12) === 'WEBP'
    ) {
      return 'image/webp';
    }

    const allowed = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
    if (mimetype && allowed.includes(mimetype.toLowerCase())) {
      return mimetype.toLowerCase() === 'image/jpg' ? 'image/jpeg' : mimetype.toLowerCase();
    }

    const lower = (originalname ?? '').toLowerCase();
    if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
    if (lower.endsWith('.png')) return 'image/png';
    if (lower.endsWith('.webp')) return 'image/webp';
    return null;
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
      const res = await fetch('https://generativelanguage.googleapis.com/v1/interactions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify({
          model: 'gemini-helium',
          store: false,
          input: [
            {
              type: 'image',
              mime_type: mimeType,
              data: buffer.toString('base64'),
            },
            {
              type: 'text',
              text:
                'Extract exact contact details from this visiting/business card image. ' +
                'Ignore decorative icons and slogans. Return empty string "" for missing fields. ' +
                'Industry must be one of: Software, Logistics, Content Creator, Sales & Executive, Marketing, Finance, Healthcare, Manufacturing, Consulting, Other.',
            },
          ],
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                firstName: { type: 'string' },
                lastName: { type: 'string' },
                email: { type: 'string' },
                phone: { type: 'string' },
                designation: { type: 'string' },
                company: { type: 'string' },
                industry: { type: 'string' },
                city: { type: 'string' },
                address: { type: 'string' },
                websiteUrl: { type: 'string' },
              },
              required: ['firstName', 'email', 'phone'],
            },
          },
        }),
      });

      if (!res.ok) {
        this.logger.warn(`AI fallback HTTP ${res.status}`);
        return null;
      }

      const data = (await res.json()) as {
        outputs?: Array<{ type?: string; text?: string }>;
        steps?: Array<{ type?: string; content?: Array<{ type?: string; text?: string }> }>;
      };

      let text = '';
      if (Array.isArray(data.outputs)) {
        text = data.outputs.filter((o) => o.type === 'text' && o.text).map((o) => o.text).join('');
      } else if (Array.isArray(data.steps)) {
        for (const step of data.steps) {
          if (step.type === 'model_output' && Array.isArray(step.content)) {
            text += step.content.filter((c) => c.type === 'text' && c.text).map((c) => c.text).join('');
          }
        }
      }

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
