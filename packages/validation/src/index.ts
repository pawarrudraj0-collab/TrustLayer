import { z, ZodError } from 'zod';
import { CONTRACT_VERSION, MODALITIES } from '@trustlayer/shared-types';

export { ZodError };

/**
 * External inference consent flags. All consent flags default to `false`
 * so external model/provider processing is strictly opt-in.
 */
export const externalInferenceConsentFlagsSchema = z.object({
  allowExternalInference: z.boolean().default(false),
  allowThirdPartyProviders: z.boolean().default(false),
  allowDerivedArtifactRetention: z.boolean().default(false),
});

export const updateExternalInferenceConsentSchema = z.object({
  contractVersion: z.literal(CONTRACT_VERSION).default(CONTRACT_VERSION),
  consent: externalInferenceConsentFlagsSchema.default({
    allowExternalInference: false,
    allowThirdPartyProviders: false,
    allowDerivedArtifactRetention: false,
  }),
  disclosureVersion: z.string().trim().min(1).max(32).default('1.0.0'),
  reason: z.string().trim().min(1).max(500).optional(),
});

export const createInvestigationSchema = z.object({
  contractVersion: z.literal(CONTRACT_VERSION).default(CONTRACT_VERSION),
  organizationId: z.string().uuid().optional(),
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(2000).optional(),
  externalInferenceConsent: externalInferenceConsentFlagsSchema.default({
    allowExternalInference: false,
    allowThirdPartyProviders: false,
    allowDerivedArtifactRetention: false,
  }),
});

export const requestUploadUrlSchema = z.object({
  contractVersion: z.literal(CONTRACT_VERSION).default(CONTRACT_VERSION),
  investigationId: z.string().uuid(),
  modality: z.enum(MODALITIES),
  fileName: z.string().trim().min(1).max(255),
  mimeType: z.string().trim().min(1).max(127),
  byteSize: z.number().int().positive(),
});

export const completeUploadSchema = z.object({
  contractVersion: z.literal(CONTRACT_VERSION).default(CONTRACT_VERSION),
  investigationId: z.string().uuid(),
  evidenceId: z.string().uuid(),
  storageKey: z.string().trim().min(1).max(512),
  sha256: z
    .string()
    .regex(/^[a-f0-9]{64}$/i, 'Expected a 64-character hex SHA-256 digest')
    .optional(),
  byteSize: z.number().int().positive(),
});

export type ExternalInferenceConsentFlagsInput = z.infer<
  typeof externalInferenceConsentFlagsSchema
>;
export type UpdateExternalInferenceConsentInput = z.infer<
  typeof updateExternalInferenceConsentSchema
>;
export type CreateInvestigationInput = z.infer<
  typeof createInvestigationSchema
>;
export type RequestUploadUrlInput = z.infer<typeof requestUploadUrlSchema>;
export type CompleteUploadInput = z.infer<typeof completeUploadSchema>;
