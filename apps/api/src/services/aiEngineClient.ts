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
}

function runLocalDeterministicAnalysis(
  input: AiAnalysisInput,
  fallbackReason?: string,
): AiAnalysisOutput {
  const sha256 = createHash('sha256').update(input.content).digest('hex');
  const findings: AiFindingPayload[] = [];

  if (input.modality === 'image') {
    const hasExif = input.content.includes(Buffer.from('Exif\x00\x00'));
    const hasXmp = input.content.includes(
      Buffer.from('http://ns.adobe.com/xap'),
    );
    findings.push(
      {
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
          hasExif,
          hasXmp,
          ...(fallbackReason ? { fallbackReason } : {}),
        },
      },
      {
        epistemicLevel: 'DETECTOR_SIGNAL',
        findingCode: 'LOCAL_STRUCTURAL_BASELINE_ONLY',
        summary:
          'Executed local deterministic baseline without external inference models.',
        confidence: null,
        limitations: [
          'Pixel-level synthetic generation or editing detectors were not invoked.',
        ],
        payload: { externalInferencePermitted: false },
      },
    );
  } else {
    const eofCount =
      input.content.toString('latin1').split('%%EOF').length - 1;
    const hasActiveKeys =
      input.content.includes(Buffer.from('/JavaScript')) ||
      input.content.includes(Buffer.from('/OpenAction'));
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
        hasActiveContentMarkers: hasActiveKeys,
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

  const limitations = findings.flatMap((f) => f.limitations);
  return {
    pipelineName: `${input.modality}-local-fallback-v1`,
    usedExternalInference: false,
    fallbackUsed: true,
    findings,
    assessment: {
      trustVerdict: 'INCONCLUSIVE',
      coordinatedSyntheticStatus: 'INSUFFICIENT_EVIDENCE',
      rationale:
        'Recorded deterministic baseline observations. Evidence is insufficient to assert authenticity or manipulation.',
      limitations,
    },
  };
}

export function createAiEngineClient(config: ApiConfig): AiEngineClient {
  return {
    async analyzeEvidence(input: AiAnalysisInput): Promise<AiAnalysisOutput> {
      if (input.modality !== 'image' && input.modality !== 'document') {
        throw new Error(
          `Slice 2 supports 'image' and 'document' analysis; received '${input.modality}'`,
        );
      }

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

        const response = await fetch(`${config.aiEngineBaseUrl}/analyze`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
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
  };
}
