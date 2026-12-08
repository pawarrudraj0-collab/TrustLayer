import type { AiEngineClient } from './aiEngineClient.js';
import type { OutboxJobRecord, TrustLayerStore } from './trustlayerStore.js';

export interface OutboxSweepSummary {
  claimed: number;
  completed: number;
  retried: number;
  deadLettered: number;
  skipped: number;
}

export class OutboxWorker {
  private readonly store: TrustLayerStore;
  private readonly aiEngine: AiEngineClient;
  private readonly maxAttempts: number;
  private readonly baseBackoffMs: number;

  constructor(
    store: TrustLayerStore,
    aiEngine: AiEngineClient,
    options: { maxAttempts?: number; baseBackoffMs?: number } = {},
  ) {
    this.store = store;
    this.aiEngine = aiEngine;
    this.maxAttempts = options.maxAttempts ?? 3;
    this.baseBackoffMs = options.baseBackoffMs ?? 1000;
  }

  async sweepOnce(limit = 10): Promise<OutboxSweepSummary> {
    const jobs = await this.store.claimPendingOutboxJobs(limit);
    const summary: OutboxSweepSummary = {
      claimed: jobs.length,
      completed: 0,
      retried: 0,
      deadLettered: 0,
      skipped: 0,
    };

    for (const job of jobs) {
      const outcome = await this.processJob(job);
      summary[outcome] += 1;
    }

    return summary;
  }

  async processJob(
    job: OutboxJobRecord,
  ): Promise<'completed' | 'retried' | 'deadLettered' | 'skipped'> {
    try {
      const investigation = await this.store.getInvestigationById(
        job.investigationId,
      );
      if (
        !investigation ||
        investigation.status === 'deletion_pending' ||
        investigation.status === 'archived'
      ) {
        await this.store.completeOutboxJob(job.id);
        return 'skipped';
      }

      const evidenceId =
        typeof job.payload['evidenceId'] === 'string'
          ? job.payload['evidenceId']
          : undefined;
      if (!evidenceId) {
        await this.store.completeOutboxJob(job.id);
        return 'skipped';
      }

      const evidence = await this.store.getEvidenceItemById(evidenceId);
      if (!evidence || evidence.uploadStatus !== 'uploaded') {
        await this.store.completeOutboxJob(job.id);
        return 'skipped';
      }

      // Re-check both account-level and investigation-level consent immediately before analysis
      const accountConsent = await this.store.getAccountConsent(
        evidence.uploadedBy,
      );
      const effectiveExternalConsent =
        accountConsent.allowExternalInference &&
        investigation.allowExternalInference;

      const content = await this.store.downloadStorageObject(
        evidence.storageBucket,
        evidence.storageKey,
      );

      const analysis = await this.aiEngine.analyzeEvidence({
        investigationId: investigation.id,
        evidenceId: evidence.id,
        modality: evidence.modality,
        mimeType: evidence.mimeType,
        displayName: evidence.displayName,
        content,
        allowExternalInference: effectiveExternalConsent,
      });

      const run = await this.store.createAnalysisRun({
        investigationId: investigation.id,
        evidenceItemId: evidence.id,
        pipelineName: analysis.pipelineName,
        usedExternalInference: analysis.usedExternalInference,
      });

      await this.store.saveAnalysisFindings({
        investigationId: investigation.id,
        runId: run.id,
        evidenceItemId: evidence.id,
        findings: analysis.findings,
      });

      await this.store.saveExtractedEntities({
        investigationId: investigation.id,
        runId: run.id,
        entities: analysis.entities,
      });

      await this.store.completeAnalysisRun(run.id);
      await this.store.saveTrustAssessment({
        investigationId: investigation.id,
        trustVerdict: analysis.assessment.trustVerdict,
        coordinatedSyntheticStatus:
          analysis.assessment.coordinatedSyntheticStatus,
        rationale: analysis.assessment.rationale,
        limitations: analysis.assessment.limitations,
        createdBy: evidence.uploadedBy,
      });

      await this.store.completeOutboxJob(job.id);
      return 'completed';
    } catch {
      const nextAttempts = job.attempts + 1;
      const delayMs = Math.min(
        60_000,
        this.baseBackoffMs * 2 ** (nextAttempts - 1),
      );
      const nextAvailableAt = new Date(Date.now() + delayMs).toISOString();
      const status = await this.store.retryOrDeadLetterOutboxJob({
        jobId: job.id,
        attempts: nextAttempts,
        maxAttempts: this.maxAttempts,
        availableAt: nextAvailableAt,
      });
      return status === 'dead_letter' ? 'deadLettered' : 'retried';
    }
  }
}
