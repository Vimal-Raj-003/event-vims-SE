import {
  detectImageMimeFromBytes,
  mimeToExtension,
} from './image-mime.util';

describe('detectImageMimeFromBytes', () => {
  it('detects JPEG magic bytes', () => {
    const buf = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(detectImageMimeFromBytes(buf)).toBe('image/jpeg');
    expect(mimeToExtension('image/jpeg')).toBe('.jpg');
  });

  it('detects PNG magic bytes', () => {
    const buf = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    expect(detectImageMimeFromBytes(buf)).toBe('image/png');
    expect(mimeToExtension('image/png')).toBe('.png');
  });

  it('detects WebP magic bytes', () => {
    const buf = Buffer.from('RIFF1234WEBPxxxx', 'ascii');
    expect(detectImageMimeFromBytes(buf)).toBe('image/webp');
    expect(mimeToExtension('image/webp')).toBe('.webp');
  });

  it('rejects non-image payloads even if spoofed', () => {
    const buf = Buffer.from('<script>alert(1)</script>', 'utf8');
    expect(detectImageMimeFromBytes(buf)).toBeNull();
  });
});
