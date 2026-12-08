import { createHash } from 'node:crypto';
import type {
  CoordinatedSyntheticStatus,
  EpistemicLevel,
  Modality,
  TrustVerdict,
} from '@trustlayer/shared-types';
import type { ApiConfig } from '../config/env.js';

export interface AiFindingPayload {
  epistemicLevel: EpistemicLevel;
  findingCode: string;
  summary: string;
  confidence: number | null;
  limitations: string[];
  payload: Record<string, unknown>;
}

export interface AiEntityPayload {
  evidenceId: string;
  entityType: string;
  entityValue: string;
  confidence: number | null;
  metadata: Record<string, unknown>;
}

export interface AiRelationshipPayload {
  sourceNodeId: string;
  targetNodeId: string;
  relationshipType: string;
  epistemicLevel: EpistemicLevel;
  weight: number | null;
  metadata: Record<string, unknown>;
}

export interface AiAssessmentPayload {
  trustVerdict: TrustVerdict;
  coordinatedSyntheticStatus: CoordinatedSyntheticStatus;
  rationale: string;
  limitations: string[];
}

export interface AiAnalysisOutput {
  pipelineName: string;
  usedExternalInference: boolean;
  fallbackUsed: boolean;
  findings: AiFindingPayload[];
  entities: AiEntityPayload[];
  assessment: AiAssessmentPayload;
}

export interface AiCorrelationOutput {
  fallbackUsed: boolean;
  findings: AiFindingPayload[];
  relationships: AiRelationshipPayload[];
  assessment: AiAssessmentPayload;
}

export interface AiAnalysisInput {
  investigationId: string;
  evidenceId: string;
  modality: Modality;
  mimeType: string;
  displayName: string;
  content: Buffer;
  allowExternalInference: boolean;
}

export interface AiEngineClient {
  analyzeEvidence(input: AiAnalysisInput): Promise<AiAnalysisOutput>;
  correlateInvestigation(params: {
    investigationId: string;
    evidenceItems: Array<{
      id: string;
      sha256?: string;
      createdAt?: string;
      metadataSignature?: string;
    }>;
    entities: Array<{
      id: string;
      evidenceId?: string;
      entityType: string;
      entityValue: string;
    }>;
  }): Promise<AiCorrelationOutput>;
}

const URL_REGEX = /https?:\/\/([a-zA-Z0-9.-]+\.[a-zA-Z]{2,})(?:\/[^\s]*)?/g;
const EMAIL_REGEX = /\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\b/g;

function runLocalDeterministicAnalysis(
  input: AiAnalysisInput,
  fallbackReason?: string,
): AiAnalysisOutput {
  const sha256 = createHash('sha256').update(input.content).digest('hex');
  const findings: AiFindingPayload[] = [];
  const entities: AiEntityPayload[] = [];

  if (input.modality === 'image') {
    findings.push({
      epistemicLevel: 'OBSERVED_FACT',
      findingCode: 'IMAGE_CONTAINER_OBSERVED',
      summary: `Inspected ${input.mimeType} image '${input.displayName}' (${input.content.byteLength} bytes, SHA-256 ${sha256.slice(0, 12)}...).`,
      confidence: 1.0,
      limitations: [
        'Container inspection verifies byte structure only; it does not establish visual authenticity.',
      ],
      payload: {
        mimeType: input.mimeType,
        byteSize: input.content.byteLength,
        sha256,
        ...(fallbackReason ? { fallbackReason } : {}),
      },
    });
  } else if (input.modality === 'audio') {
    findings.push(
      {
        epistemicLevel: 'OBSERVED_FACT',
        findingCode: 'AUDIO_CONTAINER_OBSERVED',
        summary: `Inspected ${input.mimeType} audio '${input.displayName}' (${input.content.byteLength} bytes, SHA-256 ${sha256.slice(0, 12)}...).`,
        confidence: 1.0,
        limitations: [
          'Audio container inspection verifies header structure only; it does not detect neural voice cloning.',
        ],
        payload: {
          mimeType: input.mimeType,
          byteSize: input.content.byteLength,
          sha256,
          ...(fallbackReason ? { fallbackReason } : {}),
        },
      },
      {
        epistemicLevel: 'DETECTOR_SIGNAL',
        findingCode: 'ASR_UNAVAILABLE_LOCAL_ONLY',
        summary:
          'Local Whisper speech-to-text requires the Python AI engine with faster-whisper; no transcript was generated in fallback mode.',
        confidence: null,
        limitations: [
          'Connect AI_ENGINE_BASE_URL with faster-whisper installed to extract local speech-to-text transcripts.',
        ],
        payload: { asrAvailable: false },
      },
    );
  } else if (input.modality === 'video') {
    const hasMoov = input.content.includes(Buffer.from('moov'));
    findings.push(
      {
        epistemicLevel: 'OBSERVED_FACT',
        findingCode: 'VIDEO_CONTAINER_OBSERVED',
        summary: `Inspected ${input.mimeType} video '${input.displayName}' (${input.content.byteLength} bytes, moov=${hasMoov}).`,
        confidence: 1.0,
        limitations: [
          'Video container inspection verifies atom/EBML structure only; it does not analyze frame-level synthesis.',
        ],
        payload: {
          mimeType: input.mimeType,
          byteSize: input.content.byteLength,
          sha256,
          hasMoovAtom: hasMoov,
          ...(fallbackReason ? { fallbackReason } : {}),
        },
      },
      {
        epistemicLevel: 'DETECTOR_SIGNAL',
        findingCode: 'ASR_UNAVAILABLE_LOCAL_ONLY',
        summary:
          'Local Whisper speech-to-text requires the Python AI engine with faster-whisper; no transcript was generated in fallback mode.',
        confidence: null,
        limitations: [
          'Connect AI_ENGINE_BASE_URL with faster-whisper and ffmpeg installed to extract local speech-to-text transcripts.',
        ],
        payload: { asrAvailable: false },
      },
    );
  } else if (input.modality === 'text') {
    const text = input.content.toString('utf8');
    const domains = new Set<string>();
    for (const m of text.matchAll(URL_REGEX)) {
      if (m[1]) domains.add(m[1].toLowerCase());
    }
    const emails = new Set<string>();
    for (const m of text.matchAll(EMAIL_REGEX)) {
      if (m[0]) emails.add(m[0].toLowerCase());
    }
    for (const d of domains) {
      entities.push({
        evidenceId: input.evidenceId,
        entityType: 'domain',
        entityValue: d,
        confidence: 1.0,
        metadata: {},
      });
    }
    for (const e of emails) {
      entities.push({
        evidenceId: input.evidenceId,
        entityType: 'email',
        entityValue: e,
        confidence: 1.0,
        metadata: {},
      });
    }
    findings.push({
      epistemicLevel: 'OBSERVED_FACT',
      findingCode: 'TEXT_CONTENT_OBSERVED',
      summary: `Inspected ${input.mimeType} text '${input.displayName}' (${input.content.byteLength} bytes, ${entities.length} extracted entity/entities).`,
      confidence: 1.0,
      limitations: [
        'Deterministic text inspection measures lexical counts and regex entities only.',
      ],
      payload: {
        mimeType: input.mimeType,
        byteSize: input.content.byteLength,
        sha256,
        ...(fallbackReason ? { fallbackReason } : {}),
      },
    });
  } else {
    const eofCount =
      input.content.toString('latin1').split('%%EOF').length - 1;
    findings.push({
      epistemicLevel: 'OBSERVED_FACT',
      findingCode: 'DOCUMENT_STRUCTURE_OBSERVED',
      summary: `Inspected ${input.mimeType} document '${input.displayName}' (${input.content.byteLength} bytes, ${eofCount} %%EOF marker(s)).`,
      confidence: 1.0,
      limitations: [
        'Structural PDF inspection does not validate cryptographic signatures or semantic accuracy.',
      ],
      payload: {
        mimeType: input.mimeType,
        byteSize: input.content.byteLength,
        sha256,
        eofMarkerCount: eofCount,
        ...(fallbackReason ? { fallbackReason } : {}),
      },
    });
    if (eofCount > 1) {
      findings.push({
        epistemicLevel: 'DETECTOR_SIGNAL',
        findingCode: 'PDF_INCREMENTAL_UPDATES_PRESENT',
        summary: `Detected ${eofCount} %%EOF markers indicating incremental PDF updates.`,
        confidence: 0.65,
        limitations: [
          'Incremental updates occur legitimately during signing and form filling.',
        ],
        payload: { eofMarkerCount: eofCount },
      });
    }
  }

  findings.push({
    epistemicLevel: 'DETECTOR_SIGNAL',
    findingCode: 'LOCAL_STRUCTURAL_BASELINE_ONLY',
    summary:
      'Executed local deterministic baseline without external inference models.',
    confidence: null,
    limitations: [
      'Calibrated ML manipulation or synthetic-generation models were not invoked.',
    ],
    payload: { externalInferencePermitted: false },
  });

  const limitations = findings.flatMap((f) => f.limitations);
  return {
    pipelineName: `${input.modality}-local-fallback-v1`,
    usedExternalInference: false,
    fallbackUsed: true,
    findings,
    entities,
    assessment: {
      trustVerdict: 'INCONCLUSIVE',
      coordinatedSyntheticStatus: 'INSUFFICIENT_EVIDENCE',
      rationale:
        'Recorded deterministic baseline observations. Evidence is insufficient to assert authenticity or manipulation.',
      limitations,
    },
  };
}

function runLocalCorrelation(params: {
  evidenceItems: Array<{
    id: string;
    sha256?: string;
    createdAt?: string;
    metadataSignature?: string;
  }>;
  entities: Array<{
    id: string;
    evidenceId?: string;
    entityType: string;
    entityValue: string;
  }>;
}): AiCorrelationOutput {
  const findings: AiFindingPayload[] = [];
  const relationships: AiRelationshipPayload[] = [];

  const bySha = new Map<string, string[]>();
  for (const item of params.evidenceItems) {
    if (item.sha256) {
      const list = bySha.get(item.sha256) ?? [];
      list.push(item.id);
      bySha.set(item.sha256, list);
    }
  }

  for (const [sha, ids] of bySha.entries()) {
    if (ids.length > 1) {
      for (let i = 0; i < ids.length - 1; i++) {
        const src = ids[i];
        const dst = ids[i + 1];
        if (src && dst) {
          relationships.push({
            sourceNodeId: src,
            targetNodeId: dst,
            relationshipType: 'EXACT_HASH_MATCH',
            epistemicLevel: 'DERIVED_RELATION',
            weight: 1.0,
            metadata: { sha256: sha },
          });
        }
      }
      findings.push({
        epistemicLevel: 'DERIVED_RELATION',
        findingCode: 'DUPLICATE_SHA256_DETECTED',
        summary: `Found ${ids.length} evidence items sharing identical SHA-256 ${sha.slice(0, 12)}...`,
        confidence: 1.0,
        limitations: [
          'Identical SHA-256 proves byte-level duplication, not malicious intent.',
        ],
        payload: { evidenceIds: ids, sha256: sha },
      });
    }
  }

  const byEntity = new Map<string, Set<string>>();
  for (const ent of params.entities) {
    if (ent.evidenceId) {
      relationships.push({
        sourceNodeId: ent.evidenceId,
        targetNodeId: ent.id,
        relationshipType: 'EXTRACTED_ENTITY',
        epistemicLevel: 'OBSERVED_FACT',
        weight: 1.0,
        metadata: {
          entityType: ent.entityType,
          entityValue: ent.entityValue,
        },
      });
      const key = `${ent.entityType}:${ent.entityValue}`;
      const set = byEntity.get(key) ?? new Set<string>();
      set.add(ent.evidenceId);
      byEntity.set(key, set);
    }
  }

  for (const [key, evSet] of byEntity.entries()) {
    if (evSet.size > 1) {
      const [entityType, ...rest] = key.split(':');
      const entityValue = rest.join(':');
      findings.push({
        epistemicLevel: 'DERIVED_RELATION',
        findingCode: 'SHARED_ENTITY_ACROSS_EVIDENCE',
        summary: `Entity (${entityType}: ${entityValue}) appears across ${evSet.size} evidence items.`,
        confidence: 0.95,
        limitations: [
          'Shared entity references indicate co-occurrence only; causal coordination requires review.',
        ],
        payload: {
          entityType,
          entityValue,
          evidenceIds: [...evSet],
        },
      });
    }
  }

  const byMeta = new Map<string, string[]>();
  for (const item of params.evidenceItems) {
    if (item.metadataSignature && item.metadataSignature.trim()) {
      const sig = item.metadataSignature.trim();
      const list = byMeta.get(sig) ?? [];
      list.push(item.id);
      byMeta.set(sig, list);
    }
  }
  for (const [sig, ids] of byMeta.entries()) {
    if (ids.length > 1) {
      for (let i = 0; i < ids.length - 1; i++) {
        const src = ids[i];
        const dst = ids[i + 1];
        if (src && dst) {
          relationships.push({
            sourceNodeId: src,
            targetNodeId: dst,
            relationshipType: 'SHARED_METADATA_SIGNATURE',
            epistemicLevel: 'DERIVED_RELATION',
            weight: 0.75,
            metadata: { signature: sig },
          });
        }
      }
      findings.push({
        epistemicLevel: 'DERIVED_RELATION',
        findingCode: 'SHARED_METADATA_SIGNATURE',
        summary: `Found ${ids.length} items sharing metadata signature '${sig}'.`,
        confidence: 0.75,
        limitations: [
          'Shared software producer/brand metadata can arise from common tooling.',
        ],
        payload: { signature: sig, evidenceIds: ids },
      });
    }
  }

  const dated = params.evidenceItems
    .filter((e): e is typeof e & { createdAt: string } => Boolean(e.createdAt))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  for (let i = 0; i < dated.length - 1; i++) {
    const src = dated[i];
    const dst = dated[i + 1];
    if (src && dst) {
      relationships.push({
        sourceNodeId: src.id,
        targetNodeId: dst.id,
        relationshipType: 'TIMELINE_SEQUENCE',
        epistemicLevel: 'DERIVED_RELATION',
        weight: 0.5,
        metadata: {
          fromTimestamp: src.createdAt,
          toTimestamp: dst.createdAt,
        },
      });
    }
  }

  return {
    fallbackUsed: true,
    findings,
    relationships,
    assessment: {
      trustVerdict: 'INCONCLUSIVE',
      coordinatedSyntheticStatus:
        findings.length > 0 ? 'POSSIBLE_COORDINATION' : 'INSUFFICIENT_EVIDENCE',
      rationale:
        findings.length > 0
          ? `Derived ${relationships.length} graph relationship(s) and ${findings.length} cross-evidence correlation(s).`
          : 'No cross-evidence hash or entity overlaps detected.',
      limitations: findings.flatMap((f) => f.limitations),
    },
  };
}

export function createAiEngineClient(config: ApiConfig): AiEngineClient {
  return {
    async analyzeEvidence(input: AiAnalysisInput): Promise<AiAnalysisOutput> {
      if (!config.aiEngineBaseUrl) {
        return runLocalDeterministicAnalysis(
          input,
          'AI_ENGINE_BASE_URL not configured',
        );
      }

      try {
        const controller = new AbortController();
        const timeout = setTimeout(
          () => controller.abort(),
          config.aiEngineTimeoutMs,
        );

        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
        };
        if (config.aiEngineSharedSecret) {
          headers['X-TrustLayer-Internal-Secret'] = config.aiEngineSharedSecret;
        }

        const response = await fetch(`${config.aiEngineBaseUrl}/analyze`, {
          method: 'POST',
          headers,
          signal: controller.signal,
          body: JSON.stringify({
            investigationId: input.investigationId,
            evidenceId: input.evidenceId,
            modality: input.modality,
            mimeType: input.mimeType,
            displayName: input.displayName,
            contentBase64: input.content.toString('base64'),
            allowExternalInference:
              input.allowExternalInference && config.externalInferenceEnabled,
          }),
        });
        clearTimeout(timeout);

        if (!response.ok) {
          return runLocalDeterministicAnalysis(
            input,
            `AI engine returned HTTP ${response.status}`,
          );
        }

        const body = (await response.json()) as {
          pipelineName: string;
          usedExternalInference: boolean;
          findings: Array<{
            epistemic_level: EpistemicLevel;
            finding_code: string;
            summary: string;
            confidence: number | null;
            limitations?: string[];
            payload?: Record<string, unknown>;
          }>;
          entities?: Array<{
            evidence_id: string;
            entity_type: string;
            entity_value: string;
            confidence: number | null;
            metadata?: Record<string, unknown>;
          }>;
          assessment: {
            trust_verdict: TrustVerdict;
            coordinated_synthetic_status: CoordinatedSyntheticStatus;
            rationale: string;
            limitations?: string[];
          };
        };

        return {
          pipelineName: body.pipelineName,
          usedExternalInference: body.usedExternalInference,
          fallbackUsed: false,
          findings: body.findings.map((f) => ({
            epistemicLevel: f.epistemic_level,
            findingCode: f.finding_code,
            summary: f.summary,
            confidence: f.confidence,
            limitations: f.limitations ?? [],
            payload: f.payload ?? {},
          })),
          entities: (body.entities ?? []).map((e) => ({
            evidenceId: e.evidence_id,
            entityType: e.entity_type,
            entityValue: e.entity_value,
            confidence: e.confidence,
            metadata: e.metadata ?? {},
          })),
          assessment: {
            trustVerdict: body.assessment.trust_verdict,
            coordinatedSyntheticStatus:
              body.assessment.coordinated_synthetic_status,
            rationale: body.assessment.rationale,
            limitations: body.assessment.limitations ?? [],
          },
        };
      } catch (err) {
        const reason =
          err instanceof Error ? err.message : 'AI engine unreachable';
        return runLocalDeterministicAnalysis(input, reason);
      }
    },

    async correlateInvestigation(params): Promise<AiCorrelationOutput> {
      if (!config.aiEngineBaseUrl) {
        return runLocalCorrelation(params);
      }

      try {
        const controller = new AbortController();
        const timeout = setTimeout(
          () => controller.abort(),
          config.aiEngineTimeoutMs,
        );

        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
        };
        if (config.aiEngineSharedSecret) {
          headers['X-TrustLayer-Internal-Secret'] = config.aiEngineSharedSecret;
        }

        const response = await fetch(`${config.aiEngineBaseUrl}/correlate`, {
          method: 'POST',
          headers,
          signal: controller.signal,
          body: JSON.stringify(params),
        });
        clearTimeout(timeout);

        if (!response.ok) {
          return runLocalCorrelation(params);
        }

        const body = (await response.json()) as {
          findings: Array<{
            epistemic_level: EpistemicLevel;
            finding_code: string;
            summary: string;
            confidence: number | null;
            limitations?: string[];
            payload?: Record<string, unknown>;
          }>;
          relationships: Array<{
            source_node_id: string;
            target_node_id: string;
            relationship_type: string;
            epistemic_level: EpistemicLevel;
            weight: number | null;
            metadata?: Record<string, unknown>;
          }>;
          assessment: {
            trust_verdict: TrustVerdict;
            coordinated_synthetic_status: CoordinatedSyntheticStatus;
            rationale: string;
            limitations?: string[];
          };
        };

        return {
          fallbackUsed: false,
          findings: body.findings.map((f) => ({
            epistemicLevel: f.epistemic_level,
            findingCode: f.finding_code,
            summary: f.summary,
            confidence: f.confidence,
            limitations: f.limitations ?? [],
            payload: f.payload ?? {},
          })),
          relationships: body.relationships.map((r) => ({
            sourceNodeId: r.source_node_id,
            targetNodeId: r.target_node_id,
            relationshipType: r.relationship_type,
            epistemicLevel: r.epistemic_level,
            weight: r.weight,
            metadata: r.metadata ?? {},
          })),
          assessment: {
            trustVerdict: body.assessment.trust_verdict,
            coordinatedSyntheticStatus:
              body.assessment.coordinated_synthetic_status,
            rationale: body.assessment.rationale,
            limitations: body.assessment.limitations ?? [],
          },
        };
      } catch {
        return runLocalCorrelation(params);
      }
    },
  };
}
