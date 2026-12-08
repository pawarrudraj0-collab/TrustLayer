import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createInvestigationSchema,
  requestUploadUrlSchema,
  updateExternalInferenceConsentSchema,
} from '@trustlayer/validation';
import { validateUploadAllowlist } from '../src/lib/magicBytes.js';

test('consent schemas default all external inference flags to false', () => {
  const accountConsent = updateExternalInferenceConsentSchema.parse({});
  assert.equal(accountConsent.consent.allowExternalInference, false);
  assert.equal(accountConsent.consent.allowThirdPartyProviders, false);
  assert.equal(accountConsent.consent.allowDerivedArtifactRetention, false);
  assert.equal(accountConsent.disclosureVersion, '1.0.0');

  const inv = createInvestigationSchema.parse({ title: 'Test Case' });
  assert.equal(inv.externalInferenceConsent.allowExternalInference, false);
  assert.equal(inv.externalInferenceConsent.allowThirdPartyProviders, false);
  assert.equal(
    inv.externalInferenceConsent.allowDerivedArtifactRetention,
    false,
  );
});

test('requestUploadUrlSchema validates UUID, modality, and positive byteSize', () => {
  const valid = requestUploadUrlSchema.parse({
    investigationId: '11111111-1111-4111-8111-111111111111',
    modality: 'image',
    fileName: 'sample.png',
    mimeType: 'image/png',
    byteSize: 1024,
  });
  assert.equal(valid.modality, 'image');

  assert.throws(() =>
    requestUploadUrlSchema.parse({
      investigationId: 'not-a-uuid',
      modality: 'image',
      fileName: 'sample.png',
      mimeType: 'image/png',
      byteSize: 1024,
    }),
  );
});

test('validateUploadAllowlist enforces modality MIME allowlist and size limits', () => {
  assert.doesNotThrow(() =>
    validateUploadAllowlist('image', 'image/png', 1024),
  );

  assert.throws(() =>
    validateUploadAllowlist('image', 'application/pdf', 1024),
  );

  assert.throws(() =>
    validateUploadAllowlist('text', 'text/plain', 10 * 1024 * 1024),
  );
});
