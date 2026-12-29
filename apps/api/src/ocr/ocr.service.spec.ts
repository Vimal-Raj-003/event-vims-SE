import { BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OcrService } from './ocr.service';

describe('OcrService', () => {
  let service: OcrService;
  const mockConfig = {
    get: jest.fn((key: string) => {
      if (key === 'OCR_SERVICE_URL') return 'http://127.0.0.1:8001';
      return undefined;
    }),
  } as unknown as ConfigService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new OcrService(mockConfig);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('rejects empty upload with BadRequestException', async () => {
    await expect(
      service.scanVisitingCard(undefined as unknown as Express.Multer.File),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects non-image spoofed payload using magic bytes', async () => {
    const fakeFile = {
      buffer: Buffer.from('not-an-image-payload'),
      mimetype: 'image/jpeg',
    } as Express.Multer.File;

    await expect(service.scanVisitingCard(fakeFile)).rejects.toThrow(
      BadRequestException,
    );
  });

  it('returns structured Name, Company, and multiple Phone numbers from local OCR sidecar', async () => {
    // Valid JPEG magic header (FF D8 FF E0 ...)
    const jpegBuf = Buffer.from([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
    ]);
    const mockSidecarPayload = {
      source: 'ocr',
      confidence: 95,
      qualityScore: 94,
      needsAiFallback: false,
      fallbackReasons: [],
      cardCount: 1,
      fields: {
        firstName: 'R.',
        lastName: 'Karthikeyan',
        email: 'karthik@apexprecision.in',
        phone: '+919840123456',
        phones: ['+919840123456', '+919840265432', '04424345678'],
        designation: 'Managing Director',
        company: 'Apex Precision Engineering Pvt. Ltd',
        industry: 'Manufacturing',
        city: 'Chennai',
        address: '',
        websiteUrl: 'https://www.apexprecision.in',
      },
      rawText: 'R. Karthikeyan\nApex Precision Engineering Pvt. Ltd.',
    };

    jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => mockSidecarPayload,
    } as Response);

    const res = await service.scanVisitingCard({
      buffer: jpegBuf,
      mimetype: 'image/jpeg',
    } as Express.Multer.File);

    expect(res.source).toBe('ocr');
    expect(res.fields.firstName).toBe('R.');
    expect(res.fields.company).toBe('Apex Precision Engineering Pvt. Ltd');
    expect(res.fields.phone).toBe('+919840123456');
    expect(res.fields.phones).toEqual([
      '+919840123456',
      '+919840265432',
      '04424345678',
    ]);
  });
});
