import {
  Controller,
  Post,
  Body,
  UseGuards,
  UseInterceptors,
  UploadedFile,
  BadRequestException,
  Query,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { join } from 'path';
import { existsSync, mkdirSync } from 'fs';
import { writeFile } from 'fs/promises';
import * as crypto from 'crypto';
import { StorageService } from './storage.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { IsString, IsNotEmpty, IsNumber, IsIn, Min, Max } from 'class-validator';
import { Type } from 'class-transformer';
import {
  detectImageMimeFromBytes,
  mimeToExtension,
} from '../common/utils/image-mime.util';

const UPLOAD_CONTEXTS = [
  'event-logo',
  'event-banner',
  'event-qr',
  'attendee-photo',
  'attendee-company-logo',
  'organiser-photo',
] as const;

const UPLOADS_DIR = join(process.cwd(), 'uploads');

class PresignDto {
  @IsString()
  @IsIn(UPLOAD_CONTEXTS)
  context: (typeof UPLOAD_CONTEXTS)[number];

  @IsString()
  @IsNotEmpty()
  entityId: string;

  @IsString()
  @IsNotEmpty()
  contentType: string;

  @IsNumber()
  @Type(() => Number)
  @Min(1)
  @Max(5 * 1024 * 1024)
  fileSize: number;
}

@UseGuards(JwtAuthGuard)
@Controller('storage')
export class StorageController {
  constructor(private readonly storageService: StorageService) {}

  @Post('presign')
  presign(@Body() dto: PresignDto) {
    return this.storageService.generatePresignedUrl(dto);
  }

  @Post('upload')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: 5 * 1024 * 1024 },
    }),
  )
  async uploadFile(
    @UploadedFile() file: Express.Multer.File,
    @Query('context') context?: string,
  ) {
    if (!file || !file.buffer?.length) {
      throw new BadRequestException('No file provided');
    }
    if (context && !UPLOAD_CONTEXTS.includes(context as (typeof UPLOAD_CONTEXTS)[number])) {
      throw new BadRequestException(`Invalid context. Allowed: ${UPLOAD_CONTEXTS.join(', ')}`);
    }

    const verifiedMime = detectImageMimeFromBytes(file.buffer);
    if (!verifiedMime) {
      throw new BadRequestException(
        'Invalid image content. Only genuine JPEG, PNG, and WebP images are allowed.',
      );
    }

    if (!existsSync(UPLOADS_DIR)) mkdirSync(UPLOADS_DIR, { recursive: true });
    const ext = mimeToExtension(verifiedMime);
    const filename = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`;
    await writeFile(join(UPLOADS_DIR, filename), file.buffer);

    const backendUrl = process.env.BACKEND_URL ?? 'http://localhost:4000';
    const url = `${backendUrl}/uploads/${filename}`;
    return { url, filename, size: file.size, mimetype: verifiedMime };
  }
}
