import type {
  ContractVersion,
  CoordinatedSyntheticStatus,
  EpistemicLevel,
  InvestigationStatus,
  Modality,
  TrustVerdict,
} from '@trustlayer/shared-types';
import { CONTRACT_VERSION } from '@trustlayer/shared-types';
import type {
  CompleteUploadInput,
  CreateInvestigationInput,
  RequestUploadUrlInput,
  UpdateExternalInferenceConsentInput,
  UpdateInvestigationInput,
} from '@trustlayer/validation';

export interface ApiClientConfig {
  baseUrl: string;
  contractVersion?: ContractVersion;
  getAccessToken?: () => string | null | Promise<string | null>;
}

export function createApiClientConfig(baseUrl: string): ApiClientConfig {
  return {
    baseUrl: baseUrl.replace(/\/+$/, ''),
    contractVersion: CONTRACT_VERSION,
  };
}

export interface ApiInvestigation {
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
  createdAt: string;
  updatedAt: string;
}

export interface ApiEvidenceItem {
  id: string;
  investigationId: string;
  modality: Modality;
  displayName: string;
  mimeType: string;
  byteSize: number;
  sha256?: string;
  storageBucket: string;
  storageKey: string;
  uploadStatus: 'awaiting_upload' | 'uploaded' | 'verified' | 'failed';
  createdAt: string;
}

export interface ApiFinding {
  id: string;
  investigationId: string;
  runId: string;
  evidenceItemId?: string;
  epistemicLevel: EpistemicLevel;
  findingCode: string;
  summary: string;
  confidence: number | null;
  limitations: string[];
  payload?: Record<string, unknown>;
  createdAt: string;
}

export interface ApiAssessment {
  id: string;
  investigationId: string;
  trustVerdict: TrustVerdict;
  coordinatedSyntheticStatus: CoordinatedSyntheticStatus;
  rationale: string;
  limitations: string[];
  createdAt: string;
}

export interface ApiReportResponse {
  report: {
    id: string;
    investigationId: string;
    format: 'json' | 'pdf' | 'markdown';
    createdAt: string;
  };
  downloadPath: string;
}

export interface ApiGraphNode {
  id: string;
  investigationId: string;
  nodeType: 'evidence' | 'entity';
  label?: string;
  createdAt: string;
}

export interface ApiExtractedEntity {
  id: string;
  investigationId: string;
  evidenceItemId?: string;
  entityType: string;
  entityValue: string;
  confidence: number | null;
  createdAt: string;
}

export interface ApiEvidenceRelationship {
  id: string;
  investigationId: string;
  sourceNodeId: string;
  targetNodeId: string;
  relationshipType: string;
  epistemicLevel: EpistemicLevel;
  weight: number | null;
  createdAt: string;
}

export interface ApiAuditEvent {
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

export interface ApiTimelineEvent {
  id: string;
  timestamp: string;
  category: 'evidence' | 'transcript' | 'finding' | 'correlation' | 'audit';
  title: string;
  detail: string;
}

export function createTrustLayerApiClient(config: ApiClientConfig) {
  const baseUrl = config.baseUrl.replace(/\/+$/, '');

  async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const token = config.getAccessToken
      ? await config.getAccessToken()
      : null;
    const headers = new Headers(init.headers);
    if (token && !headers.has('Authorization')) {
      headers.set('Authorization', `Bearer ${token}`);
    }
    if (init.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }

    const res = await fetch(`${baseUrl}${path}`, { ...init, headers });
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`TrustLayer API ${res.status}: ${text}`);
    }
    return (await res.json()) as T;
  }

  return {
    createInvestigation(
      input: Omit<CreateInvestigationInput, 'contractVersion'>,
    ): Promise<{ investigation: ApiInvestigation }> {
      return request('/api/v1/investigations', {
        method: 'POST',
        body: JSON.stringify({
          ...input,
          contractVersion: CONTRACT_VERSION,
        }),
      });
    },

    listInvestigations(query?: {
      status?: 'open' | 'active' | 'processing' | 'completed' | 'archived';
      q?: string;
      limit?: number;
      offset?: number;
    }): Promise<{ investigations: ApiInvestigation[] }> {
      const params = new URLSearchParams();
      if (query?.status) params.set('status', query.status);
      if (query?.q) params.set('q', query.q);
      if (query?.limit !== undefined) params.set('limit', String(query.limit));
      if (query?.offset !== undefined) params.set('offset', String(query.offset));
      const qs = params.toString();
      return request(`/api/v1/investigations${qs ? `?${qs}` : ''}`);
    },

    getInvestigation(
      investigationId: string,
    ): Promise<{ investigation: ApiInvestigation }> {
      return request(`/api/v1/investigations/${investigationId}`);
    },

    updateInvestigation(
      investigationId: string,
      input: Omit<UpdateInvestigationInput, 'contractVersion'>,
    ): Promise<{ investigation: ApiInvestigation }> {
      return request(`/api/v1/investigations/${investigationId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          ...input,
          contractVersion: CONTRACT_VERSION,
        }),
      });
    },

    deleteInvestigation(
      investigationId: string,
    ): Promise<{ deleted: boolean; idempotent: boolean }> {
      return request(`/api/v1/investigations/${investigationId}`, {
        method: 'DELETE',
      });
    },

    getAuditEvents(investigationId: string): Promise<{
      investigationId: string;
      auditEvents: ApiAuditEvent[];
    }> {
      return request(`/api/v1/investigations/${investigationId}/audit-events`);
    },

    updateAccountConsent(
      input: Omit<UpdateExternalInferenceConsentInput, 'contractVersion'>,
    ): Promise<{
      scope: 'account';
      consent: UpdateExternalInferenceConsentInput['consent'];
      disclosureVersion: string;
    }> {
      return request('/api/v1/account/consent', {
        method: 'POST',
        body: JSON.stringify({
          ...input,
          contractVersion: CONTRACT_VERSION,
        }),
      });
    },

    updateInvestigationConsent(
      investigationId: string,
      input: Omit<UpdateExternalInferenceConsentInput, 'contractVersion'>,
    ): Promise<{
      investigation: ApiInvestigation;
      disclosureVersion: string;
    }> {
      return request(`/api/v1/investigations/${investigationId}/consent`, {
        method: 'POST',
        body: JSON.stringify({
          ...input,
          contractVersion: CONTRACT_VERSION,
        }),
      });
    },

    requestUploadUrl(
      input: Omit<RequestUploadUrlInput, 'contractVersion'>,
    ): Promise<{
      evidenceId: string;
      investigationId: string;
      storageBucket: string;
      storageKey: string;
      signedUploadUrl: string;
      expiresInSeconds: number;
      status: string;
    }> {
      return request('/api/v1/evidence/upload-url', {
        method: 'POST',
        body: JSON.stringify({
          ...input,
          contractVersion: CONTRACT_VERSION,
        }),
      });
    },

    completeUpload(
      evidenceId: string,
      input: Omit<CompleteUploadInput, 'contractVersion' | 'evidenceId'>,
    ): Promise<{ evidence: ApiEvidenceItem; outboxJobId: string }> {
      return request(`/api/v1/evidence/${evidenceId}/complete`, {
        method: 'POST',
        body: JSON.stringify({
          ...input,
          evidenceId,
          contractVersion: CONTRACT_VERSION,
        }),
      });
    },

    deleteEvidence(
      evidenceId: string,
    ): Promise<{ deleted: boolean; idempotent: boolean }> {
      return request(`/api/v1/evidence/${evidenceId}`, {
        method: 'DELETE',
      });
    },

    triggerAnalysis(
      investigationId: string,
      options?: string | { evidenceId?: string; runExternalInference?: boolean },
    ): Promise<{
      investigationId: string;
      findings: ApiFinding[];
      assessment: ApiAssessment | null;
    }> {
      const payload =
        typeof options === 'string'
          ? { evidenceId: options }
          : (options ?? {});
      return request(`/api/v1/investigations/${investigationId}/analyze`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },

    getTimeline(investigationId: string): Promise<{
      investigationId: string;
      events: ApiTimelineEvent[];
    }> {
      return request(`/api/v1/investigations/${investigationId}/timeline`);
    },

    getFindings(investigationId: string): Promise<{
      investigationId: string;
      evidenceItems: ApiEvidenceItem[];
      findings: ApiFinding[];
      assessment: ApiAssessment | null;
    }> {
      return request(`/api/v1/investigations/${investigationId}/findings`);
    },

    correlateInvestigation(investigationId: string): Promise<{
      investigationId: string;
      relationships: ApiEvidenceRelationship[];
      findings: ApiFinding[];
      assessment: ApiAssessment | null;
    }> {
      return request(`/api/v1/investigations/${investigationId}/correlate`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
    },

    getInvestigationGraph(investigationId: string): Promise<{
      investigationId: string;
      nodes: ApiGraphNode[];
      entities: ApiExtractedEntity[];
      relationships: ApiEvidenceRelationship[];
    }> {
      return request(`/api/v1/investigations/${investigationId}/graph`);
    },

    generateReport(
      investigationId: string,
      format: 'json' | 'pdf',
    ): Promise<ApiReportResponse> {
      return request(`/api/v1/investigations/${investigationId}/reports`, {
        method: 'POST',
        body: JSON.stringify({ format }),
      });
    },

    async downloadReport(reportId: string): Promise<Blob> {
      const token = config.getAccessToken
        ? await config.getAccessToken()
        : null;
      const headers = new Headers();
      if (token) {
        headers.set('Authorization', `Bearer ${token}`);
      }
      const res = await fetch(`${baseUrl}/api/v1/reports/${reportId}/download`, {
        headers,
      });
      if (!res.ok) {
        throw new Error(`Report download failed (${res.status})`);
      }
      return res.blob();
    },

    sweepOutbox(
      internalSecret: string,
      limit = 20,
    ): Promise<{
      summary: {
        claimed: number;
        completed: number;
        retried: number;
        deadLettered: number;
        skipped: number;
      };
    }> {
      return request('/api/v1/internal/outbox/sweep', {
        method: 'POST',
        headers: { 'X-TrustLayer-Internal-Secret': internalSecret },
        body: JSON.stringify({ limit }),
      });
    },
  };
}
