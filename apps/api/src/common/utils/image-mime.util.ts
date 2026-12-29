export type SupportedImageMime = 'image/jpeg' | 'image/png' | 'image/webp';

/**
 * Inspects file magic bytes to verify genuine JPEG, PNG, or WebP images.
 * Prevents spoofed Content-Type headers and handles Flutter/mobile uploads
 * that send application/octet-stream.
 */
export function detectImageMimeFromBytes(buffer: Buffer): SupportedImageMime | null {
  if (!buffer || buffer.length < 12) return null;

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return 'image/png';
  }
  // WebP: RIFF....WEBP
  if (
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return 'image/webp';
  }

  return null;
}

export function mimeToExtension(mime: SupportedImageMime): string {
  switch (mime) {
    case 'image/png':
      return '.png';
    case 'image/webp':
      return '.webp';
    default:
      return '.jpg';
  }
}
