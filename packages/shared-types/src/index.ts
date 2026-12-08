export const CONTRACT_VERSION = '1.0.0' as const;
export type ContractVersion = typeof CONTRACT_VERSION;

export const MODALITIES = [
  'image',
  'audio',
  'video',
  'document',
  'text',
] as const;
export type Modality = (typeof MODALITIES)[number];

export const EPISTEMIC_LEVELS = [
  'OBSERVED_FACT',
  'DETECTOR_SIGNAL',
  'DERIVED_RELATION',
  'HYPOTHESIS',
  'HUMAN_ANNOTATION',
] as const;
export type EpistemicLevel = (typeof EPISTEMIC_LEVELS)[number];

export const TRUST_VERDICTS = [
  'LIKELY_AUTHENTIC',
  'LIKELY_MANIPULATED',
  'CONFLICTING_EVIDENCE',
  'INCONCLUSIVE',
] as const;
export type TrustVerdict = (typeof TRUST_VERDICTS)[number];

export const COORDINATED_SYNTHETIC_STATUSES = [
  'NONE_DETECTED',
  'POSSIBLE_COORDINATION',
  'LIKELY_COORDINATED_SYNTHETIC',
  'INSUFFICIENT_EVIDENCE',
] as const;
export type CoordinatedSyntheticStatus =
  (typeof COORDINATED_SYNTHETIC_STATUSES)[number];

export const INVESTIGATION_STATUSES = [
  'open',
  'processing',
  'completed',
  'archived',
  'deletion_pending',
] as const;
export type InvestigationStatus = (typeof INVESTIGATION_STATUSES)[number];

export interface ExternalInferenceConsent {
  allowExternalInference: boolean;
  allowThirdPartyProviders: boolean;
  allowDerivedArtifactRetention: boolean;
  updatedAt?: string;
}

export interface InvestigationSummary {
  id: string;
  contractVersion: ContractVersion;
  title: string;
  description?: string;
  status: InvestigationStatus;
  verdict?: TrustVerdict;
  coordinatedSyntheticStatus?: CoordinatedSyntheticStatus;
  externalInferenceConsent: ExternalInferenceConsent;
  createdAt: string;
  updatedAt: string;
}

export interface EvidenceRecord {
  id: string;
  investigationId: string;
  modality: Modality;
  fileName: string;
  mimeType: string;
  byteSize: number;
  sha256?: string;
  storageKey: string;
  createdAt: string;
}

export interface EpistemicFinding {
  id: string;
  investigationId: string;
  evidenceId?: string;
  level: EpistemicLevel;
  summary: string;
  confidence?: number;
  createdAt: string;
}
