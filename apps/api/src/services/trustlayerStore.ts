import type {
  ContractVersion,
  InvestigationStatus,
  Modality,
} from '@trustlayer/shared-types';
import type { InvestigationRole } from '../middleware/auth.js';

export interface InvestigationRecord {
  id: string;
  organizationId: string;
  caseCode: string;
  title: string;
  description?: string;
  status: InvestigationStatus;
  allowExternalInference: boolean;
  allowThirdPartyProviders: boolean;
  allowDerivedArtifactRetention: boolean;
  contractVersion: ContractVersion;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface EvidenceItemRecord {
  id: string;
  investigationId: string;
  uploadedBy: string;
  modality: Modality;
  displayName: string;
  mimeType: string;
  byteSize: number;
  sha256?: string;
  storageBucket: string;
  storageKey: string;
  uploadStatus: 'awaiting_upload' | 'uploaded' | 'verified' | 'failed';
  createdAt: string;
  updatedAt: string;
}

export interface ConsentUpdateParams {
  allowExternalInference: boolean;
  allowThirdPartyProviders: boolean;
  allowDerivedArtifactRetention: boolean;
  disclosureVersion: string;
  reason?: string;
}

export interface OutboxJobRecord {
  id: string;
  investigationId: string;
  jobType: string;
  payload: Record<string, unknown>;
  status: 'pending' | 'claimed' | 'completed' | 'failed' | 'dead_letter';
}

export interface TrustLayerStore {
  getInvestigationRole(
    investigationId: string,
    userId: string,
  ): Promise<InvestigationRole | null>;

  ensurePersonalOrganization(
    userId: string,
    email?: string,
  ): Promise<string>;

  createInvestigationWithOwner(params: {
    organizationId: string;
    ownerId: string;
    title: string;
    description?: string;
    consent: ConsentUpdateParams;
  }): Promise<InvestigationRecord>;

  listInvestigationsForUser(userId: string): Promise<InvestigationRecord[]>;

  getInvestigationById(
    investigationId: string,
  ): Promise<InvestigationRecord | null>;

  archiveInvestigation(investigationId: string): Promise<InvestigationRecord>;

  markInvestigationDeletionPending(investigationId: string): Promise<void>;

  fenceInvestigationOutboxJobs(investigationId: string): Promise<number>;

  listInvestigationStorageObjects(
    investigationId: string,
  ): Promise<Array<{ bucket: string; key: string }>>;

  removeStorageObjects(
    objects: Array<{ bucket: string; key: string }>,
  ): Promise<void>;

  deleteInvestigationRecord(investigationId: string): Promise<void>;

  writeAuditLog(params: {
    organizationId?: string;
    investigationId?: string;
    actorId: string;
    action: string;
    targetTable?: string;
    targetId?: string;
    metadata?: Record<string, unknown>;
  }): Promise<void>;

  updateAccountConsent(
    userId: string,
    consent: ConsentUpdateParams,
  ): Promise<void>;

  updateInvestigationConsent(
    investigationId: string,
    actorId: string,
    consent: ConsentUpdateParams,
  ): Promise<InvestigationRecord>;

  createAwaitingEvidenceUpload(params: {
    id: string;
    investigationId: string;
    uploadedBy: string;
    modality: Modality;
    displayName: string;
    mimeType: string;
    byteSize: number;
    storageBucket: string;
    storageKey: string;
  }): Promise<EvidenceItemRecord>;

  createSignedUploadUrl(params: {
    bucket: string;
    storageKey: string;
    expiresInSeconds: number;
  }): Promise<{ signedUrl: string }>;

  getEvidenceItemById(evidenceId: string): Promise<EvidenceItemRecord | null>;

  downloadStorageObject(bucket: string, storageKey: string): Promise<Buffer>;

  markEvidenceUploaded(params: {
    evidenceId: string;
    sha256: string;
    byteSize: number;
  }): Promise<EvidenceItemRecord>;

  enqueueOutboxJob(params: {
    investigationId: string;
    jobType: string;
    payload: Record<string, unknown>;
  }): Promise<OutboxJobRecord>;
}
