import { createHash } from 'node:crypto';
import type { Modality } from '@trustlayer/shared-types';
import { PayloadTooLargeError, ValidationError } from './errors.js';

export const MODALITY_ALLOWED_MIME_TYPES: Record<Modality, readonly string[]> = {
  image: ['image/png', 'image/jpeg', 'image/webp', 'image/gif'],
  audio: ['audio/wav', 'audio/x-wav', 'audio/mpeg', 'audio/flac', 'audio/ogg'],
  video: ['video/mp4', 'video/quicktime', 'video/webm'],
  document: ['application/pdf'],
  text: ['text/plain', 'text/markdown', 'application/json'],
};

export const MODALITY_MAX_BYTES: Record<Modality, number> = {
  image: 25 * 1024 * 1024, // 25 MiB
  audio: 100 * 1024 * 1024, // 100 MiB
  video: 250 * 1024 * 1024, // 250 MiB
  document: 50 * 1024 * 1024, // 50 MiB
  text: 5 * 1024 * 1024, // 5 MiB
};

export function validateUploadAllowlist(
  modality: Modality,
  mimeType: string,
  byteSize: number,
): void {
  const normalizedMime = mimeType.trim().toLowerCase();
  const allowed = MODALITY_ALLOWED_MIME_TYPES[modality];
  if (!allowed.includes(normalizedMime)) {
    throw new ValidationError(
      `Unsupported MIME type '${mimeType}' for modality '${modality}'`,
      { allowedMimeTypes: allowed },
    );
  }

  const maxBytes = MODALITY_MAX_BYTES[modality];
  if (byteSize > maxBytes) {
    throw new PayloadTooLargeError(
      `File size ${byteSize} bytes exceeds limit of ${maxBytes} bytes for modality '${modality}'`,
    );
  }
}

export function computeSha256(buffer: Buffer): string {
  return createHash('sha256').update(buffer).digest('hex');
}

function startsWithBytes(buffer: Buffer, signature: readonly number[]): boolean {
  if (buffer.length < signature.length) return false;
  for (let i = 0; i < signature.length; i++) {
    if (buffer[i] !== signature[i]) return false;
  }
  return true;
}

function asciiAt(buffer: Buffer, offset: number, expected: string): boolean {
  if (buffer.length < offset + expected.length) return false;
  return buffer.subarray(offset, offset + expected.length).toString('ascii') === expected;
}

function isLikelyPlainText(buffer: Buffer): boolean {
  if (buffer.length === 0) return false;
  return !buffer.includes(0x00);
}

export interface MagicByteInspectionResult {
  valid: boolean;
  detectedType: string;
}

export function inspectMagicBytes(
  buffer: Buffer,
  declaredMimeType: string,
  modality: Modality,
): MagicByteInspectionResult {
  const mime = declaredMimeType.trim().toLowerCase();
  if (!MODALITY_ALLOWED_MIME_TYPES[modality].includes(mime)) {
    return { valid: false, detectedType: 'disallowed_mime' };
  }

  switch (mime) {
    case 'image/png':
      return {
        valid: startsWithBytes(buffer, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        detectedType: 'image/png',
      };
    case 'image/jpeg':
      return {
        valid: startsWithBytes(buffer, [0xff, 0xd8, 0xff]),
        detectedType: 'image/jpeg',
      };
    case 'image/gif':
      return {
        valid: asciiAt(buffer, 0, 'GIF87a') || asciiAt(buffer, 0, 'GIF89a'),
        detectedType: 'image/gif',
      };
    case 'image/webp':
      return {
        valid: asciiAt(buffer, 0, 'RIFF') && asciiAt(buffer, 8, 'WEBP'),
        detectedType: 'image/webp',
      };
    case 'application/pdf':
      return {
        valid: asciiAt(buffer, 0, '%PDF-'),
        detectedType: 'application/pdf',
      };
    case 'audio/wav':
    case 'audio/x-wav':
      return {
        valid: asciiAt(buffer, 0, 'RIFF') && asciiAt(buffer, 8, 'WAVE'),
        detectedType: 'audio/wav',
      };
    case 'audio/mpeg':
      return {
        valid:
          asciiAt(buffer, 0, 'ID3') ||
          (buffer.length >= 2 &&
            buffer[0] === 0xff &&
            ((buffer[1] ?? 0) & 0xe0) === 0xe0),
        detectedType: 'audio/mpeg',
      };
    case 'audio/flac':
      return {
        valid: asciiAt(buffer, 0, 'fLaC'),
        detectedType: 'audio/flac',
      };
    case 'audio/ogg':
      return {
        valid: asciiAt(buffer, 0, 'OggS'),
        detectedType: 'audio/ogg',
      };
    case 'video/mp4':
    case 'video/quicktime':
      return {
        valid: asciiAt(buffer, 4, 'ftyp'),
        detectedType: mime,
      };
    case 'video/webm':
      return {
        valid: startsWithBytes(buffer, [0x1a, 0x45, 0xdf, 0xa3]),
        detectedType: 'video/webm',
      };
    case 'text/plain':
    case 'text/markdown':
    case 'application/json':
      return {
        valid: isLikelyPlainText(buffer),
        detectedType: mime,
      };
    default:
      return { valid: false, detectedType: 'unknown' };
  }
}
