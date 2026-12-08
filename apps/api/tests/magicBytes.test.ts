import assert from 'node:assert/strict';
import test from 'node:test';
import { computeSha256, inspectMagicBytes } from '../src/lib/magicBytes.js';

const PNG_HEADER = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]);
const JPEG_HEADER = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const PDF_HEADER = Buffer.from('%PDF-1.7\n1 0 obj\n', 'ascii');
const MP4_HEADER = Buffer.from([
  0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d,
]);

test('inspectMagicBytes accepts valid signatures for declared MIME types', () => {
  assert.equal(inspectMagicBytes(PNG_HEADER, 'image/png', 'image').valid, true);
  assert.equal(
    inspectMagicBytes(JPEG_HEADER, 'image/jpeg', 'image').valid,
    true,
  );
  assert.equal(
    inspectMagicBytes(PDF_HEADER, 'application/pdf', 'document').valid,
    true,
  );
  assert.equal(inspectMagicBytes(MP4_HEADER, 'video/mp4', 'video').valid, true);
  assert.equal(
    inspectMagicBytes(Buffer.from('hello world', 'utf8'), 'text/plain', 'text')
      .valid,
    true,
  );
});

test('inspectMagicBytes rejects spoofed MIME types and binary text payloads', () => {
  assert.equal(inspectMagicBytes(PDF_HEADER, 'image/png', 'image').valid, false);
  assert.equal(
    inspectMagicBytes(Buffer.from([0x00, 0x01, 0x02]), 'text/plain', 'text')
      .valid,
    false,
  );
});

test('computeSha256 returns deterministic 64-char hex digest', () => {
  const digest = computeSha256(Buffer.from('trustlayer', 'utf8'));
  assert.equal(digest.length, 64);
  assert.match(digest, /^[a-f0-9]{64}$/);
  assert.equal(digest, computeSha256(Buffer.from('trustlayer', 'utf8')));
});
