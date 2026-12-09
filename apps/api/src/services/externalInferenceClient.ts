import type { ApiConfig } from '../config/env.js';
import type { AiFindingPayload } from './aiEngineClient.js';
import type { TrustLayerStore } from './trustlayerStore.js';

export interface ExternalInferenceInput {
  investigationId: string;
  actorId: string;
  evidenceSummary: Array<{
    evidenceId: string;
    modality: string;
    mimeType: string;
    findingSummaries: string[];
    transcriptExcerpt?: string;
  }>;
}

export interface ExternalInferenceResult {
  executed: boolean;
  reason?: string;
  provider?: string;
  findings: AiFindingPayload[];
}

export interface ExternalInferenceClient {
  runTripleLockedInference(
    input: ExternalInferenceInput,
  ): Promise<ExternalInferenceResult>;
}

export function createExternalInferenceClient(
  config: ApiConfig,
  store: TrustLayerStore,
  fetchImpl: typeof fetch = fetch,
): ExternalInferenceClient {
  async function recordBlocked(
    input: ExternalInferenceInput,
    reason: string,
  ): Promise<ExternalInferenceResult> {
    await store.writeAuditLog({
      investigationId: input.investigationId,
      actorId: input.actorId,
      action: 'external_inference.blocked',
      targetTable: 'investigations',
      targetId: input.investigationId,
      metadata: { reason },
    });
    return { executed: false, reason, findings: [] };
  }

  return {
    async runTripleLockedInference(
      input: ExternalInferenceInput,
    ): Promise<ExternalInferenceResult> {
      // Lock 1: Server-level env configuration
      if (
        !config.externalInferenceEnabled ||
        !config.externalInferenceProvider ||
        !config.externalInferenceEndpoint ||
        !config.externalInferenceModelId ||
        !config.externalInferenceApiKey
      ) {
        return recordBlocked(
          input,
          'Server EXTERNAL_INFERENCE_ENABLED or provider configuration is missing/disabled',
        );
      }

      // Lock 2: Account-level consent
      const accountConsent = await store.getAccountConsent(input.actorId);
      if (!accountConsent.allowExternalInference) {
        return recordBlocked(
          input,
          'Account-level external inference consent is disabled',
        );
      }

      // Lock 3: Fresh investigation-level consent re-check right before network call
      const freshInvestigation = await store.getInvestigationById(
        input.investigationId,
      );
      if (!freshInvestigation || !freshInvestigation.allowExternalInference) {
        return recordBlocked(
          input,
          'Investigation-level external inference consent is disabled or revoked',
        );
      }

      const providerTag = `external:${config.externalInferenceProvider}`;
      const isGemini =
        config.externalInferenceProvider.toLowerCase().includes('gemini');

      // Send ONLY redacted/structured deterministic summaries and extracted transcripts (never raw binaries)
      const promptPayload = {
        investigationId: input.investigationId,
        summaries: input.evidenceSummary,
      };

      const url = config.externalInferenceEndpoint;
      let parsedEndpoint: URL;
      try {
        parsedEndpoint = new URL(url);
      } catch {
        return recordBlocked(
          input,
          'EXTERNAL_INFERENCE_ENDPOINT is not a valid URL',
        );
      }
      if (
        parsedEndpoint.protocol !== 'https:' &&
        !(
          config.nodeEnv !== 'production' &&
          parsedEndpoint.protocol === 'http:'
        )
      ) {
        return recordBlocked(
          input,
          'EXTERNAL_INFERENCE_ENDPOINT must use HTTPS in production',
        );
      }

      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        ...(isGemini
          ? { 'x-goog-api-key': config.externalInferenceApiKey }
          : { Authorization: `Bearer ${config.externalInferenceApiKey}` }),
      };

      const body = isGemini
        ? {
            contents: [
              {
                parts: [
                  {
                    text: `Analyze these deterministic TrustLayer summaries and return JSON { "summary": string, "confidence": number }:\n${JSON.stringify(promptPayload)}`,
                  },
                ],
              },
            ],
          }
        : {
            model: config.externalInferenceModelId,
            messages: [
              {
                role: 'system',
                content:
                  'You are a forensic assistant. Never overstate conclusions. Return JSON { "summary": string, "confidence": number }.',
              },
              { role: 'user', content: JSON.stringify(promptPayload) },
            ],
            response_format: { type: 'json_object' },
          };

      const controller = new AbortController();
      const timeout = setTimeout(
        () => controller.abort(),
        config.aiEngineTimeoutMs,
      );
      let response: Response;
      try {
        response = await fetchImpl(parsedEndpoint.toString(), {
          method: 'POST',
          headers,
          signal: controller.signal,
          body: JSON.stringify(body),
        });
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'External request failed';
        return recordBlocked(input, `External inference error: ${msg}`);
      } finally {
        clearTimeout(timeout);
      }

      if (!response.ok) {
        return recordBlocked(
          input,
          `External provider returned HTTP ${response.status}`,
        );
      }

      const rawJson = (await response.json()) as Record<string, unknown>;
      let summaryText = 'External model inference completed on structured summaries.';
      let confidence: number | null = 0.5;

      if (typeof rawJson['summary'] === 'string') {
        summaryText = rawJson['summary'];
      } else if (Array.isArray(rawJson['choices'])) {
        const first = rawJson['choices'][0] as
          | { message?: { content?: string } }
          | undefined;
        if (first?.message?.content) {
          summaryText = first.message.content;
        }
      }
      if (typeof rawJson['confidence'] === 'number') {
        confidence = Math.max(0, Math.min(1, rawJson['confidence']));
      }

      await store.writeAuditLog({
        investigationId: input.investigationId,
        actorId: input.actorId,
        action: 'external_inference.executed',
        targetTable: 'investigations',
        targetId: input.investigationId,
        metadata: {
          provider: providerTag,
          modelId: config.externalInferenceModelId,
          evidenceCount: input.evidenceSummary.length,
        },
      });

      return {
        executed: true,
        provider: providerTag,
        findings: [
          {
            epistemicLevel: 'HYPOTHESIS',
            findingCode: 'EXTERNAL_MODEL_HYPOTHESIS',
            summary: summaryText,
            confidence,
            limitations: [
              `EXTERNAL_MODEL_INFERENCE_USED: Generated by ${providerTag} (${config.externalInferenceModelId}) from redacted deterministic summaries only; requires human verification.`,
            ],
            payload: {
              provider: providerTag,
              modelId: config.externalInferenceModelId,
              externalInferenceUsed: true,
            },
          },
        ],
      };
    },
  };
}
