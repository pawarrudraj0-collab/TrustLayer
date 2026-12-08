import type {
  ContractVersion,
  CoordinatedSyntheticStatus,
  EpistemicLevel,
  InvestigationStatus,
  Modality,
  TrustVerdict,
} from '@trustlayer/shared-types';
import type { InvestigationRole, OrganizationRole } from '../middleware/auth.js';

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

export interface AnalysisRunRecord {
  id: string;
  investigationId: string;
  evidenceItemId?: string;
  pipelineName: string;
  status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
  usedExternalInference: boolean;
  createdAt: string;
  completedAt?: string;
}

export interface AnalysisFindingRecord {
  id: string;
  investigationId: string;
  runId: string;
  evidenceItemId?: string;
  epistemicLevel: EpistemicLevel;
  findingCode: string;
  summary: string;
  confidence: number | null;
  limitations: string[];
  payload: Record<string, unknown>;
  createdAt: string;
}

export interface ExtractedEntityRecord {
  id: string;
  investigationId: string;
  evidenceItemId?: string;
  runId?: string;
  entityType: string;
  entityValue: string;
  confidence: number | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface GraphNodeRecord {
  id: string;
  investigationId: string;
  nodeType: 'evidence' | 'entity';
  label?: string;
  createdAt: string;
}

export interface EvidenceRelationshipRecord {
  id: string;
  investigationId: string;
  sourceNodeId: string;
  targetNodeId: string;
  relationshipType: string;
  epistemicLevel: EpistemicLevel;
  weight: number | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface TrustAssessmentRecord {
  id: string;
  investigationId: string;
  trustVerdict: TrustVerdict;
  coordinatedSyntheticStatus: CoordinatedSyntheticStatus;
  rationale: string;
  limitations: string[];
  contractVersion: ContractVersion;
  createdAt: string;
}

export interface ReportRecord {
  id: string;
  investigationId: string;
  assessmentId?: string;
  format: 'json' | 'pdf' | 'markdown';
  storageBucket: string;
  storageKey: string;
  generatedBy: string;
  createdAt: string;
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
  attempts: number;
  availableAt: string;
}

export interface AuditEventRecord {
  id: string;
  organizationId?: string;
  investigationId?: string;
  actorId?: string;
  action: string;
  targetTable?: string;
  targetId?: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface InvestigationListFilter {
  status?: InvestigationStatus;
  q?: string;
  limit?: number;
  offset?: number;
}

export interface TrustLayerStore {
  getOrganizationRole(
    organizationId: string,
    userId: string,
  ): Promise<OrganizationRole | null>;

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

  listInvestigationsForUser(
    userId: string,
    filter?: InvestigationListFilter,
  ): Promise<InvestigationRecord[]>;

  getInvestigationById(
    investigationId: string,
  ): Promise<InvestigationRecord | null>;

  updateInvestigation(
    investigationId: string,
    patch: {
      title?: string;
      description?: string;
      status?: InvestigationStatus;
    },
  ): Promise<InvestigationRecord>;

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

  listAuditEvents(investigationId: string): Promise<AuditEventRecord[]>;

  updateAccountConsent(
    userId: string,
    consent: ConsentUpdateParams,
  ): Promise<void>;

  getAccountConsent(userId: string): Promise<ConsentUpdateParams>;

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

  listEvidenceForInvestigation(
    investigationId: string,
  ): Promise<EvidenceItemRecord[]>;

  downloadStorageObject(bucket: string, storageKey: string): Promise<Buffer>;

  uploadStorageObject(
    bucket: string,
    storageKey: string,
    content: Buffer,
    contentType: string,
  ): Promise<void>;

  markEvidenceUploaded(params: {
    evidenceId: string;
    sha256: string;
    byteSize: number;
  }): Promise<EvidenceItemRecord>;

  fenceEvidenceOutboxJobs(evidenceId: string): Promise<number>;

  deleteEvidenceItem(evidenceId: string): Promise<void>;

  enqueueOutboxJob(params: {
    investigationId: string;
    jobType: string;
    payload: Record<string, unknown>;
  }): Promise<OutboxJobRecord>;

  claimPendingOutboxJobs(limit: number): Promise<OutboxJobRecord[]>;

  completeOutboxJob(jobId: string): Promise<void>;

  retryOrDeadLetterOutboxJob(params: {
    jobId: string;
    attempts: number;
    maxAttempts: number;
    availableAt: string;
  }): Promise<'failed' | 'dead_letter'>;

  createAnalysisRun(params: {
    investigationId: string;
    evidenceItemId?: string;
    pipelineName: string;
    usedExternalInference: boolean;
  }): Promise<AnalysisRunRecord>;

  completeAnalysisRun(runId: string): Promise<AnalysisRunRecord>;

  saveAnalysisFindings(params: {
    investigationId: string;
    runId: string;
    evidenceItemId?: string;
    findings: Array<{
      epistemicLevel: EpistemicLevel;
      findingCode: string;
      summary: string;
      confidence: number | null;
      limitations: string[];
      payload: Record<string, unknown>;
    }>;
  }): Promise<AnalysisFindingRecord[]>;

  listAnalysisFindings(
    investigationId: string,
  ): Promise<AnalysisFindingRecord[]>;

  saveExtractedEntities(params: {
    investigationId: string;
    runId?: string;
    entities: Array<{
      evidenceId: string;
      entityType: string;
      entityValue: string;
      confidence: number | null;
      metadata: Record<string, unknown>;
    }>;
  }): Promise<ExtractedEntityRecord[]>;

  listExtractedEntities(
    investigationId: string,
  ): Promise<ExtractedEntityRecord[]>;

  listGraphNodes(investigationId: string): Promise<GraphNodeRecord[]>;

  saveEvidenceRelationships(params: {
    investigationId: string;
    relationships: Array<{
      sourceNodeId: string;
      targetNodeId: string;
      relationshipType: string;
      epistemicLevel: EpistemicLevel;
      weight: number | null;
      metadata: Record<string, unknown>;
    }>;
  }): Promise<EvidenceRelationshipRecord[]>;

  listEvidenceRelationships(
    investigationId: string,
  ): Promise<EvidenceRelationshipRecord[]>;

  saveTrustAssessment(params: {
    investigationId: string;
    trustVerdict: TrustVerdict;
    coordinatedSyntheticStatus: CoordinatedSyntheticStatus;
    rationale: string;
    limitations: string[];
    createdBy: string;
  }): Promise<TrustAssessmentRecord>;

  getLatestTrustAssessment(
    investigationId: string,
  ): Promise<TrustAssessmentRecord | null>;

  createReportRecord(params: {
    id: string;
    investigationId: string;
    assessmentId?: string;
    format: 'json' | 'pdf';
    storageBucket: string;
    storageKey: string;
    generatedBy: string;
  }): Promise<ReportRecord>;

  getReportById(reportId: string): Promise<ReportRecord | null>;
}
