import {
  CONTRACT_VERSION,
  type ContractVersion,
  type CoordinatedSyntheticStatus,
  type EpistemicLevel,
  type InvestigationStatus,
  type Modality,
  type TrustVerdict,
} from '@trustlayer/shared-types';
import { NotFoundError } from '../lib/errors.js';
import type { SupabaseClientFactory } from '../lib/supabase.js';
import type { InvestigationRole, OrganizationRole } from '../middleware/auth.js';
import type {
  AnalysisFindingRecord,
  AnalysisRunRecord,
  AuditEventRecord,
  ConsentUpdateParams,
  EvidenceItemRecord,
  EvidenceRelationshipRecord,
  ExtractedEntityRecord,
  GraphNodeRecord,
  InvestigationListFilter,
  InvestigationRecord,
  OutboxJobRecord,
  ReportRecord,
  TrustAssessmentRecord,
  TrustLayerStore,
} from './trustlayerStore.js';

interface DbInvestigationRow {
  id: string;
  organization_id: string;
  case_code: string;
  title: string;
  description: string | null;
  status: InvestigationStatus;
  allow_external_inference: boolean;
  allow_third_party_providers: boolean;
  allow_derived_artifact_retention: boolean;
  contract_version: ContractVersion;
  created_by: string;
  created_at: string;
  updated_at: string;
}

interface DbEvidenceRow {
  id: string;
  investigation_id: string;
  uploaded_by: string;
  modality: Modality;
  display_name: string;
  mime_type: string;
  byte_size: number;
  sha256: string | null;
  storage_bucket: string;
  storage_key: string;
  upload_status: 'pending' | 'uploaded' | 'verified' | 'failed';
  created_at: string;
  updated_at: string;
}

function mapInvestigation(row: DbInvestigationRow): InvestigationRecord {
  return {
    id: row.id,
    organizationId: row.organization_id,
    caseCode: row.case_code,
    title: row.title,
    ...(row.description !== null ? { description: row.description } : {}),
    status: row.status,
    allowExternalInference: row.allow_external_inference,
    allowThirdPartyProviders: row.allow_third_party_providers,
    allowDerivedArtifactRetention: row.allow_derived_artifact_retention,
    contractVersion: row.contract_version,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapEvidence(row: DbEvidenceRow): EvidenceItemRecord {
  return {
    id: row.id,
    investigationId: row.investigation_id,
    uploadedBy: row.uploaded_by,
    modality: row.modality,
    displayName: row.display_name,
    mimeType: row.mime_type,
    byteSize: row.byte_size,
    ...(row.sha256 !== null ? { sha256: row.sha256 } : {}),
    storageBucket: row.storage_bucket,
    storageKey: row.storage_key,
    uploadStatus:
      row.upload_status === 'pending' ? 'awaiting_upload' : row.upload_status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function createSupabaseTrustLayerStore(
  factory: SupabaseClientFactory,
): TrustLayerStore {
  return {
    async getOrganizationRole(
      organizationId: string,
      userId: string,
    ): Promise<OrganizationRole | null> {
      const client = factory.createServiceRoleClient();
      const { data, error } = await client
        .from('organization_members')
        .select('role')
        .eq('organization_id', organizationId)
        .eq('user_id', userId)
        .maybeSingle();

      if (error) throw new Error(error.message);
      return (data?.role as OrganizationRole | undefined) ?? null;
    },

    async getInvestigationRole(
      investigationId: string,
      userId: string,
    ): Promise<InvestigationRole | null> {
      const client = factory.createServiceRoleClient();
      const { data, error } = await client
        .from('investigation_members')
        .select('role')
        .eq('investigation_id', investigationId)
        .eq('user_id', userId)
        .maybeSingle();

      if (error) throw new Error(error.message);
      return (data?.role as InvestigationRole | undefined) ?? null;
    },

    async ensurePersonalOrganization(
      userId: string,
      email?: string,
    ): Promise<string> {
      const client = factory.createServiceRoleClient();
      const { data: existing, error: lookupError } = await client
        .from('organization_members')
        .select('organization_id')
        .eq('user_id', userId)
        .limit(1)
        .maybeSingle();

      if (lookupError) throw new Error(lookupError.message);
      if (existing?.organization_id) {
        return existing.organization_id as string;
      }

      const resolvedEmail = email ?? `${userId}@users.trustlayer.local`;
      const { error: syncError } = await client.rpc('fn_sync_profile_email', {
        p_user_id: userId,
        p_email: resolvedEmail,
      });
      if (syncError) throw new Error(syncError.message);

      const slug = `personal-${userId.toLowerCase()}`;
      const { data: org, error: orgError } = await client.rpc(
        'fn_bootstrap_personal_org',
        {
          p_user_id: userId,
          p_org_name: 'Personal Workspace',
          p_org_slug: slug,
        },
      );
      if (orgError || !org) {
        throw new Error(
          orgError?.message ?? 'Failed to bootstrap personal organization',
        );
      }
      return (org as { id: string }).id;
    },

    async createInvestigationWithOwner(params): Promise<InvestigationRecord> {
      const client = factory.createServiceRoleClient();
      const { data, error } = await client.rpc(
        'fn_create_investigation_with_owner',
        {
          p_org_id: params.organizationId,
          p_owner_id: params.ownerId,
          p_title: params.title,
          p_description: params.description ?? null,
          p_case_code: null,
          p_is_sample: false,
        },
      );
      if (error || !data) {
        throw new Error(error?.message ?? 'Failed to create investigation');
      }

      const created = data as DbInvestigationRow;
      if (
        params.consent.allowExternalInference ||
        params.consent.allowThirdPartyProviders ||
        params.consent.allowDerivedArtifactRetention
      ) {
        return this.updateInvestigationConsent(
          created.id,
          params.ownerId,
          params.consent,
        );
      }

      return mapInvestigation(created);
    },

    async listInvestigationsForUser(
      userId: string,
      filter: InvestigationListFilter = {},
    ): Promise<InvestigationRecord[]> {
      const client = factory.createServiceRoleClient();
      const { data: memberships, error: memError } = await client
        .from('investigation_members')
        .select('investigation_id')
        .eq('user_id', userId);

      if (memError) throw new Error(memError.message);
      const ids = (memberships ?? []).map(
        (m) => (m as { investigation_id: string }).investigation_id,
      );
      if (ids.length === 0) return [];

      let query = client
        .from('investigations')
        .select('*')
        .in('id', ids)
        .order('created_at', { ascending: false });

      if (filter.status) {
        query = query.eq('status', filter.status);
      }
      if (filter.q) {
        const sanitized = filter.q
          .replace(/[,().\\"'*%_]/g, ' ')
          .trim()
          .slice(0, 100);
        if (sanitized.length > 0) {
          const pattern = `%${sanitized}%`;
          query = query.or(`title.ilike.${pattern},case_code.ilike.${pattern}`);
        }
      }
      const limit = filter.limit ?? 20;
      const offset = filter.offset ?? 0;
      query = query.range(offset, offset + limit - 1);

      const { data, error } = await query;
      if (error) throw new Error(error.message);
      return (data as DbInvestigationRow[]).map(mapInvestigation);
    },

    async getInvestigationById(
      investigationId: string,
    ): Promise<InvestigationRecord | null> {
      const client = factory.createServiceRoleClient();
      const { data, error } = await client
        .from('investigations')
        .select('*')
        .eq('id', investigationId)
        .maybeSingle();

      if (error) throw new Error(error.message);
      return data ? mapInvestigation(data as DbInvestigationRow) : null;
    },

    async updateInvestigation(
      investigationId: string,
      patch: {
        title?: string;
        description?: string;
        status?: InvestigationStatus;
      },
    ): Promise<InvestigationRecord> {
      const client = factory.createServiceRoleClient();
      const updatePayload: Record<string, unknown> = {};
      if (patch.title !== undefined) updatePayload['title'] = patch.title;
      if (patch.description !== undefined)
        updatePayload['description'] = patch.description;
      if (patch.status !== undefined) updatePayload['status'] = patch.status;

      const { data, error } = await client
        .from('investigations')
        .update(updatePayload)
        .eq('id', investigationId)
        .select('*')
        .maybeSingle();

      if (error) {
        throw new Error(error.message);
      }
      if (!data) {
        throw new NotFoundError('Investigation not found');
      }
      return mapInvestigation(data as DbInvestigationRow);
    },

    async archiveInvestigation(
      investigationId: string,
    ): Promise<InvestigationRecord> {
      const client = factory.createServiceRoleClient();
      const { data, error } = await client
        .from('investigations')
        .update({ status: 'archived' })
        .eq('id', investigationId)
        .select('*')
        .maybeSingle();

      if (error) {
        throw new Error(error.message);
      }
      if (!data) {
        throw new NotFoundError('Investigation not found');
      }
      return mapInvestigation(data as DbInvestigationRow);
    },

    async markInvestigationDeletionPending(
      investigationId: string,
    ): Promise<void> {
      const client = factory.createServiceRoleClient();
      const { error } = await client
        .from('investigations')
        .update({ status: 'deletion_pending' })
        .eq('id', investigationId);
      if (error) throw new Error(error.message);
    },

    async fenceInvestigationOutboxJobs(
      investigationId: string,
    ): Promise<number> {
      const client = factory.createServiceRoleClient();
      const { data, error } = await client
        .from('outbox_jobs')
        .update({ status: 'dead_letter' })
        .eq('investigation_id', investigationId)
        .in('status', ['pending', 'claimed', 'failed'])
        .select('id');

      if (error) throw new Error(error.message);
      return data?.length ?? 0;
    },

    async listInvestigationStorageObjects(
      investigationId: string,
    ): Promise<Array<{ bucket: string; key: string }>> {
      const client = factory.createServiceRoleClient();
      const [{ data: items, error: itemErr }, { data: derivs, error: derivErr }] =
        await Promise.all([
          client
            .from('evidence_items')
            .select('storage_bucket, storage_key')
            .eq('investigation_id', investigationId),
          client
            .from('evidence_derivatives')
            .select('storage_bucket, storage_key')
            .eq('investigation_id', investigationId),
        ]);

      if (itemErr) throw new Error(itemErr.message);
      if (derivErr) throw new Error(derivErr.message);

      const all = [...(items ?? []), ...(derivs ?? [])] as Array<{
        storage_bucket: string;
        storage_key: string;
      }>;
      return all.map((r) => ({ bucket: r.storage_bucket, key: r.storage_key }));
    },

    async removeStorageObjects(
      objects: Array<{ bucket: string; key: string }>,
    ): Promise<void> {
      if (objects.length === 0) return;
      const client = factory.createServiceRoleClient();
      const byBucket = new Map<string, string[]>();
      for (const obj of objects) {
        const list = byBucket.get(obj.bucket) ?? [];
        list.push(obj.key);
        byBucket.set(obj.bucket, list);
      }
      for (const [bucket, keys] of byBucket.entries()) {
        const { error } = await client.storage.from(bucket).remove(keys);
        if (error) throw new Error(error.message);
      }
    },

    async deleteInvestigationRecord(investigationId: string): Promise<void> {
      const client = factory.createServiceRoleClient();
      const { error } = await client.rpc('fn_delete_investigation_trusted', {
        p_investigation_id: investigationId,
      });
      if (error) throw new Error(error.message);
    },

    async writeAuditLog(params): Promise<void> {
      const client = factory.createServiceRoleClient();
      const { error } = await client.from('audit_logs').insert({
        organization_id: params.organizationId ?? null,
        investigation_id: params.investigationId ?? null,
        actor_id: params.actorId,
        action: params.action,
        target_table: params.targetTable ?? null,
        target_id: params.targetId ?? null,
        metadata: params.metadata ?? {},
      });
      if (error) throw new Error(error.message);
    },

    async listAuditEvents(
      investigationId: string,
    ): Promise<AuditEventRecord[]> {
      const client = factory.createServiceRoleClient();
      const { data, error } = await client
        .from('audit_logs')
        .select('*')
        .eq('investigation_id', investigationId)
        .order('created_at', { ascending: true });

      if (error) throw new Error(error.message);
      return (
        data as Array<{
          id: string;
          organization_id: string | null;
          investigation_id: string | null;
          actor_id: string | null;
          action: string;
          target_table: string | null;
          target_id: string | null;
          metadata: Record<string, unknown>;
          created_at: string;
        }>
      ).map((row) => ({
        id: row.id,
        ...(row.organization_id !== null
          ? { organizationId: row.organization_id }
          : {}),
        ...(row.investigation_id !== null
          ? { investigationId: row.investigation_id }
          : {}),
        ...(row.actor_id !== null ? { actorId: row.actor_id } : {}),
        action: row.action,
        ...(row.target_table !== null
          ? { targetTable: row.target_table }
          : {}),
        ...(row.target_id !== null ? { targetId: row.target_id } : {}),
        metadata: row.metadata ?? {},
        createdAt: row.created_at,
      }));
    },

    async updateAccountConsent(
      userId: string,
      consent: ConsentUpdateParams,
    ): Promise<void> {
      await this.writeAuditLog({
        actorId: userId,
        action: 'account.consent_updated',
        targetTable: 'profiles',
        targetId: userId,
        metadata: {
          allowExternalInference: consent.allowExternalInference,
          allowThirdPartyProviders: consent.allowThirdPartyProviders,
          allowDerivedArtifactRetention: consent.allowDerivedArtifactRetention,
          disclosureVersion: consent.disclosureVersion,
        },
      });
    },

    async getAccountConsent(userId: string): Promise<ConsentUpdateParams> {
      const client = factory.createServiceRoleClient();
      const { data, error } = await client
        .from('audit_logs')
        .select('metadata')
        .eq('actor_id', userId)
        .eq('action', 'account.consent_updated')
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (error) throw new Error(error.message);
      const meta = (data?.metadata as Record<string, unknown> | undefined) ?? {};
      return {
        allowExternalInference: meta['allowExternalInference'] === true,
        allowThirdPartyProviders: meta['allowThirdPartyProviders'] === true,
        allowDerivedArtifactRetention:
          meta['allowDerivedArtifactRetention'] === true,
        disclosureVersion:
          typeof meta['disclosureVersion'] === 'string'
            ? meta['disclosureVersion']
            : '1.0.0',
      };
    },

    async updateInvestigationConsent(
      investigationId: string,
      actorId: string,
      consent: ConsentUpdateParams,
    ): Promise<InvestigationRecord> {
      const client = factory.createServiceRoleClient();
      const { data: updated, error: updateError } = await client
        .from('investigations')
        .update({
          allow_external_inference: consent.allowExternalInference,
          allow_third_party_providers: consent.allowThirdPartyProviders,
          allow_derived_artifact_retention:
            consent.allowDerivedArtifactRetention,
        })
        .eq('id', investigationId)
        .select('*')
        .maybeSingle();

      if (updateError) {
        throw new Error(updateError.message);
      }
      if (!updated) {
        throw new NotFoundError('Investigation not found');
      }

      const reasonWithDisclosure = consent.reason
        ? `[disclosure:${consent.disclosureVersion}] ${consent.reason}`
        : `[disclosure:${consent.disclosureVersion}]`;

      const { error: historyError } = await client
        .from('consent_history')
        .insert({
          investigation_id: investigationId,
          actor_id: actorId,
          allow_external_inference: consent.allowExternalInference,
          allow_third_party_providers: consent.allowThirdPartyProviders,
          allow_derived_artifact_retention:
            consent.allowDerivedArtifactRetention,
          reason: reasonWithDisclosure,
        });

      if (historyError) throw new Error(historyError.message);
      return mapInvestigation(updated as DbInvestigationRow);
    },

    async createAwaitingEvidenceUpload(params): Promise<EvidenceItemRecord> {
      const client = factory.createServiceRoleClient();
      const { data, error } = await client
        .from('evidence_items')
        .insert({
          id: params.id,
          investigation_id: params.investigationId,
          uploaded_by: params.uploadedBy,
          modality: params.modality,
          display_name: params.displayName,
          mime_type: params.mimeType,
          byte_size: params.byteSize,
          storage_bucket: params.storageBucket,
          storage_key: params.storageKey,
          upload_status: 'pending',
        })
        .select('*')
        .single();

      if (error || !data) {
        throw new Error(error?.message ?? 'Failed to create evidence record');
      }
      return mapEvidence(data as DbEvidenceRow);
    },

    async createSignedUploadUrl(params): Promise<{ signedUrl: string }> {
      const client = factory.createServiceRoleClient();
      const { data, error } = await client.storage
        .from(params.bucket)
        .createSignedUploadUrl(params.storageKey);

      if (error || !data) {
        throw new Error(
          error?.message ?? 'Failed to create signed upload URL',
        );
      }
      return { signedUrl: data.signedUrl };
    },

    async getEvidenceItemById(
      evidenceId: string,
    ): Promise<EvidenceItemRecord | null> {
      const client = factory.createServiceRoleClient();
      const { data, error } = await client
        .from('evidence_items')
        .select('*')
        .eq('id', evidenceId)
        .maybeSingle();

      if (error) throw new Error(error.message);
      return data ? mapEvidence(data as DbEvidenceRow) : null;
    },

    async listEvidenceForInvestigation(
      investigationId: string,
    ): Promise<EvidenceItemRecord[]> {
      const client = factory.createServiceRoleClient();
      const { data, error } = await client
        .from('evidence_items')
        .select('*')
        .eq('investigation_id', investigationId)
        .order('created_at', { ascending: true });

      if (error) throw new Error(error.message);
      return (data as DbEvidenceRow[]).map(mapEvidence);
    },

    async downloadStorageObject(
      bucket: string,
      storageKey: string,
    ): Promise<Buffer> {
      const client = factory.createServiceRoleClient();
      const { data, error } = await client.storage
        .from(bucket)
        .download(storageKey);

      if (error || !data) {
        throw new NotFoundError(
          `Uploaded storage object not found at ${bucket}/${storageKey}`,
        );
      }
      const arrayBuf = await data.arrayBuffer();
      return Buffer.from(arrayBuf);
    },

    async uploadStorageObject(
      bucket: string,
      storageKey: string,
      content: Buffer,
      contentType: string,
    ): Promise<void> {
      const client = factory.createServiceRoleClient();
      const { error } = await client.storage
        .from(bucket)
        .upload(storageKey, content, { contentType, upsert: true });
      if (error) throw new Error(error.message);
    },

    async markEvidenceUploaded(params): Promise<EvidenceItemRecord> {
      const client = factory.createServiceRoleClient();
      const { data, error } = await client
        .from('evidence_items')
        .update({
          upload_status: 'uploaded',
          sha256: params.sha256,
          byte_size: params.byteSize,
        })
        .eq('id', params.evidenceId)
        .select('*')
        .maybeSingle();

      if (error) {
        throw new Error(error.message);
      }
      if (!data) {
        throw new NotFoundError('Evidence item not found');
      }
      return mapEvidence(data as DbEvidenceRow);
    },

    async fenceEvidenceOutboxJobs(evidenceId: string): Promise<number> {
      const client = factory.createServiceRoleClient();
      const { data, error } = await client
        .from('outbox_jobs')
        .update({ status: 'dead_letter' })
        .contains('payload', { evidenceId })
        .in('status', ['pending', 'claimed', 'failed'])
        .select('id');

      if (error) throw new Error(error.message);
      return data?.length ?? 0;
    },

    async deleteEvidenceItem(evidenceId: string): Promise<void> {
      const client = factory.createServiceRoleClient();
      const { error } = await client
        .from('evidence_items')
        .delete()
        .eq('id', evidenceId);
      if (error) throw new Error(error.message);
    },

    async enqueueOutboxJob(params): Promise<OutboxJobRecord> {
      const client = factory.createServiceRoleClient();
      const { data, error } = await client
        .from('outbox_jobs')
        .insert({
          investigation_id: params.investigationId,
          job_type: params.jobType,
          payload: params.payload,
          status: 'pending',
        })
        .select('*')
        .single();

      if (error || !data) {
        throw new Error(error?.message ?? 'Failed to enqueue outbox job');
      }
      const row = data as {
        id: string;
        investigation_id: string;
        job_type: string;
        payload: Record<string, unknown>;
        status: OutboxJobRecord['status'];
        attempts: number;
        available_at: string;
      };
      return {
        id: row.id,
        investigationId: row.investigation_id,
        jobType: row.job_type,
        payload: row.payload,
        status: row.status,
        attempts: row.attempts,
        availableAt: row.available_at,
      };
    },

    async claimPendingOutboxJobs(limit: number): Promise<OutboxJobRecord[]> {
      const client = factory.createServiceRoleClient();
      const now = new Date().toISOString();
      const { data: candidates, error } = await client
        .from('outbox_jobs')
        .select('*')
        .in('status', ['pending', 'failed'])
        .lte('available_at', now)
        .order('created_at', { ascending: true })
        .limit(limit);

      if (error) throw new Error(error.message);
      const claimed: OutboxJobRecord[] = [];
      for (const row of (candidates ?? []) as Array<{
        id: string;
        investigation_id: string;
        job_type: string;
        payload: Record<string, unknown>;
        status: OutboxJobRecord['status'];
        attempts: number;
        available_at: string;
      }>) {
        const { data: updated } = await client
          .from('outbox_jobs')
          .update({ status: 'claimed', locked_at: new Date().toISOString() })
          .eq('id', row.id)
          .in('status', ['pending', 'failed'])
          .select('*')
          .maybeSingle();
        if (updated) {
          claimed.push({
            id: row.id,
            investigationId: row.investigation_id,
            jobType: row.job_type,
            payload: row.payload,
            status: 'claimed',
            attempts: row.attempts,
            availableAt: row.available_at,
          });
        }
      }
      return claimed;
    },

    async completeOutboxJob(jobId: string): Promise<void> {
      const client = factory.createServiceRoleClient();
      const { error } = await client
        .from('outbox_jobs')
        .update({ status: 'completed' })
        .eq('id', jobId);
      if (error) throw new Error(error.message);
    },

    async retryOrDeadLetterOutboxJob(params): Promise<'failed' | 'dead_letter'> {
      const client = factory.createServiceRoleClient();
      const nextStatus =
        params.attempts >= params.maxAttempts ? 'dead_letter' : 'failed';
      const { error } = await client
        .from('outbox_jobs')
        .update({
          status: nextStatus,
          attempts: params.attempts,
          available_at: params.availableAt,
        })
        .eq('id', params.jobId);
      if (error) throw new Error(error.message);
      return nextStatus;
    },

    async createAnalysisRun(params): Promise<AnalysisRunRecord> {
      const client = factory.createServiceRoleClient();
      const { data, error } = await client
        .from('analysis_runs')
        .insert({
          investigation_id: params.investigationId,
          evidence_item_id: params.evidenceItemId ?? null,
          pipeline_name: params.pipelineName,
          status: 'running',
          used_external_inference: params.usedExternalInference,
          started_at: new Date().toISOString(),
        })
        .select('*')
        .single();

      if (error || !data) {
        throw new Error(error?.message ?? 'Failed to create analysis run');
      }
      const row = data as {
        id: string;
        investigation_id: string;
        evidence_item_id: string | null;
        pipeline_name: string;
        status: AnalysisRunRecord['status'];
        used_external_inference: boolean;
        created_at: string;
        completed_at: string | null;
      };
      return {
        id: row.id,
        investigationId: row.investigation_id,
        ...(row.evidence_item_id !== null
          ? { evidenceItemId: row.evidence_item_id }
          : {}),
        pipelineName: row.pipeline_name,
        status: row.status,
        usedExternalInference: row.used_external_inference,
        createdAt: row.created_at,
        ...(row.completed_at !== null
          ? { completedAt: row.completed_at }
          : {}),
      };
    },

    async completeAnalysisRun(runId: string): Promise<AnalysisRunRecord> {
      const client = factory.createServiceRoleClient();
      const { data, error } = await client
        .from('analysis_runs')
        .update({
          status: 'completed',
          completed_at: new Date().toISOString(),
        })
        .eq('id', runId)
        .select('*')
        .maybeSingle();

      if (error) {
        throw new Error(error.message);
      }
      if (!data) {
        throw new NotFoundError('Analysis run not found');
      }
      const row = data as {
        id: string;
        investigation_id: string;
        evidence_item_id: string | null;
        pipeline_name: string;
        status: AnalysisRunRecord['status'];
        used_external_inference: boolean;
        created_at: string;
        completed_at: string | null;
      };
      return {
        id: row.id,
        investigationId: row.investigation_id,
        ...(row.evidence_item_id !== null
          ? { evidenceItemId: row.evidence_item_id }
          : {}),
        pipelineName: row.pipeline_name,
        status: row.status,
        usedExternalInference: row.used_external_inference,
        createdAt: row.created_at,
        ...(row.completed_at !== null
          ? { completedAt: row.completed_at }
          : {}),
      };
    },

    async saveAnalysisFindings(params): Promise<AnalysisFindingRecord[]> {
      if (params.findings.length === 0) return [];
      const client = factory.createServiceRoleClient();
      const rows = params.findings.map((f) => ({
        investigation_id: params.investigationId,
        run_id: params.runId,
        evidence_item_id: params.evidenceItemId ?? null,
        epistemic_level: f.epistemicLevel,
        finding_code: f.findingCode,
        summary: f.summary,
        confidence: f.confidence,
        payload: { ...f.payload, limitations: f.limitations },
      }));

      const { data, error } = await client
        .from('analysis_findings')
        .insert(rows)
        .select('*');

      if (error || !data) {
        throw new Error(error?.message ?? 'Failed to save analysis findings');
      }

      return (
        data as Array<{
          id: string;
          investigation_id: string;
          run_id: string;
          evidence_item_id: string | null;
          epistemic_level: EpistemicLevel;
          finding_code: string;
          summary: string;
          confidence: number | null;
          payload: Record<string, unknown>;
          created_at: string;
        }>
      ).map((row) => ({
        id: row.id,
        investigationId: row.investigation_id,
        runId: row.run_id,
        ...(row.evidence_item_id !== null
          ? { evidenceItemId: row.evidence_item_id }
          : {}),
        epistemicLevel: row.epistemic_level,
        findingCode: row.finding_code,
        summary: row.summary,
        confidence: row.confidence,
        limitations:
          row.payload && Array.isArray(row.payload['limitations'])
            ? (row.payload['limitations'] as string[])
            : [],
        payload: row.payload ?? {},
        createdAt: row.created_at,
      }));
    },

    async listAnalysisFindings(
      investigationId: string,
    ): Promise<AnalysisFindingRecord[]> {
      const client = factory.createServiceRoleClient();
      const { data, error } = await client
        .from('analysis_findings')
        .select('*')
        .eq('investigation_id', investigationId)
        .order('created_at', { ascending: true });

      if (error) throw new Error(error.message);
      return (
        data as Array<{
          id: string;
          investigation_id: string;
          run_id: string;
          evidence_item_id: string | null;
          epistemic_level: EpistemicLevel;
          finding_code: string;
          summary: string;
          confidence: number | null;
          payload: Record<string, unknown>;
          created_at: string;
        }>
      ).map((row) => ({
        id: row.id,
        investigationId: row.investigation_id,
        runId: row.run_id,
        ...(row.evidence_item_id !== null
          ? { evidenceItemId: row.evidence_item_id }
          : {}),
        epistemicLevel: row.epistemic_level,
        findingCode: row.finding_code,
        summary: row.summary,
        confidence: row.confidence,
        limitations:
          row.payload && Array.isArray(row.payload['limitations'])
            ? (row.payload['limitations'] as string[])
            : [],
        payload: row.payload ?? {},
        createdAt: row.created_at,
      }));
    },

    async saveExtractedEntities(params): Promise<ExtractedEntityRecord[]> {
      if (params.entities.length === 0) return [];
      const client = factory.createServiceRoleClient();
      const rows = params.entities.map((e) => ({
        investigation_id: params.investigationId,
        evidence_item_id: e.evidenceId,
        run_id: params.runId ?? null,
        entity_type: e.entityType,
        entity_value: e.entityValue,
        confidence: e.confidence,
        metadata: e.metadata,
      }));

      const { data, error } = await client
        .from('extracted_entities')
        .insert(rows)
        .select('*');

      if (error || !data) {
        throw new Error(error?.message ?? 'Failed to save extracted entities');
      }

      return (
        data as Array<{
          id: string;
          investigation_id: string;
          evidence_item_id: string | null;
          run_id: string | null;
          entity_type: string;
          entity_value: string;
          confidence: number | null;
          metadata: Record<string, unknown>;
          created_at: string;
        }>
      ).map((row) => ({
        id: row.id,
        investigationId: row.investigation_id,
        ...(row.evidence_item_id !== null
          ? { evidenceItemId: row.evidence_item_id }
          : {}),
        ...(row.run_id !== null ? { runId: row.run_id } : {}),
        entityType: row.entity_type,
        entityValue: row.entity_value,
        confidence: row.confidence,
        metadata: row.metadata ?? {},
        createdAt: row.created_at,
      }));
    },

    async listExtractedEntities(
      investigationId: string,
    ): Promise<ExtractedEntityRecord[]> {
      const client = factory.createServiceRoleClient();
      const { data, error } = await client
        .from('extracted_entities')
        .select('*')
        .eq('investigation_id', investigationId)
        .order('created_at', { ascending: true });

      if (error) throw new Error(error.message);
      return (
        data as Array<{
          id: string;
          investigation_id: string;
          evidence_item_id: string | null;
          run_id: string | null;
          entity_type: string;
          entity_value: string;
          confidence: number | null;
          metadata: Record<string, unknown>;
          created_at: string;
        }>
      ).map((row) => ({
        id: row.id,
        investigationId: row.investigation_id,
        ...(row.evidence_item_id !== null
          ? { evidenceItemId: row.evidence_item_id }
          : {}),
        ...(row.run_id !== null ? { runId: row.run_id } : {}),
        entityType: row.entity_type,
        entityValue: row.entity_value,
        confidence: row.confidence,
        metadata: row.metadata ?? {},
        createdAt: row.created_at,
      }));
    },

    async listGraphNodes(investigationId: string): Promise<GraphNodeRecord[]> {
      const client = factory.createServiceRoleClient();
      const { data, error } = await client
        .from('graph_nodes')
        .select('*')
        .eq('investigation_id', investigationId)
        .order('created_at', { ascending: true });

      if (error) throw new Error(error.message);
      return (
        data as Array<{
          id: string;
          investigation_id: string;
          node_type: 'evidence' | 'entity';
          label: string | null;
          created_at: string;
        }>
      ).map((row) => ({
        id: row.id,
        investigationId: row.investigation_id,
        nodeType: row.node_type,
        ...(row.label !== null ? { label: row.label } : {}),
        createdAt: row.created_at,
      }));
    },

    async saveEvidenceRelationships(
      params,
    ): Promise<EvidenceRelationshipRecord[]> {
      const validRelationships = params.relationships.filter(
        (r) => r.sourceNodeId !== r.targetNodeId,
      );
      if (validRelationships.length === 0) return [];
      const client = factory.createServiceRoleClient();
      const rows = validRelationships.map((r) => ({
        investigation_id: params.investigationId,
        source_node_id: r.sourceNodeId,
        target_node_id: r.targetNodeId,
        relationship_type: r.relationshipType,
        epistemic_level: r.epistemicLevel,
        weight: r.weight,
        metadata: r.metadata,
      }));

      const { data, error } = await client
        .from('evidence_relationships')
        .insert(rows)
        .select('*');

      if (error || !data) {
        throw new Error(
          error?.message ?? 'Failed to save evidence relationships',
        );
      }

      return (
        data as Array<{
          id: string;
          investigation_id: string;
          source_node_id: string;
          target_node_id: string;
          relationship_type: string;
          epistemic_level: EpistemicLevel;
          weight: number | null;
          metadata: Record<string, unknown>;
          created_at: string;
        }>
      ).map((row) => ({
        id: row.id,
        investigationId: row.investigation_id,
        sourceNodeId: row.source_node_id,
        targetNodeId: row.target_node_id,
        relationshipType: row.relationship_type,
        epistemicLevel: row.epistemic_level,
        weight: row.weight,
        metadata: row.metadata ?? {},
        createdAt: row.created_at,
      }));
    },

    async listEvidenceRelationships(
      investigationId: string,
    ): Promise<EvidenceRelationshipRecord[]> {
      const client = factory.createServiceRoleClient();
      const { data, error } = await client
        .from('evidence_relationships')
        .select('*')
        .eq('investigation_id', investigationId)
        .order('created_at', { ascending: true });

      if (error) throw new Error(error.message);
      return (
        data as Array<{
          id: string;
          investigation_id: string;
          source_node_id: string;
          target_node_id: string;
          relationship_type: string;
          epistemic_level: EpistemicLevel;
          weight: number | null;
          metadata: Record<string, unknown>;
          created_at: string;
        }>
      ).map((row) => ({
        id: row.id,
        investigationId: row.investigation_id,
        sourceNodeId: row.source_node_id,
        targetNodeId: row.target_node_id,
        relationshipType: row.relationship_type,
        epistemicLevel: row.epistemic_level,
        weight: row.weight,
        metadata: row.metadata ?? {},
        createdAt: row.created_at,
      }));
    },

    async saveTrustAssessment(params): Promise<TrustAssessmentRecord> {
      const client = factory.createServiceRoleClient();
      const { data, error } = await client
        .from('trust_assessments')
        .insert({
          investigation_id: params.investigationId,
          trust_verdict: params.trustVerdict,
          coordinated_synthetic_status: params.coordinatedSyntheticStatus,
          rationale: params.rationale,
          contract_version: CONTRACT_VERSION,
          created_by: params.createdBy,
        })
        .select('*')
        .single();

      if (error || !data) {
        throw new Error(error?.message ?? 'Failed to save trust assessment');
      }
      const row = data as {
        id: string;
        investigation_id: string;
        trust_verdict: TrustVerdict;
        coordinated_synthetic_status: CoordinatedSyntheticStatus;
        rationale: string;
        contract_version: ContractVersion;
        created_at: string;
      };
      return {
        id: row.id,
        investigationId: row.investigation_id,
        trustVerdict: row.trust_verdict,
        coordinatedSyntheticStatus: row.coordinated_synthetic_status,
        rationale: row.rationale,
        limitations: params.limitations,
        contractVersion: row.contract_version,
        createdAt: row.created_at,
      };
    },

    async getLatestTrustAssessment(
      investigationId: string,
    ): Promise<TrustAssessmentRecord | null> {
      const client = factory.createServiceRoleClient();
      const { data, error } = await client
        .from('trust_assessments')
        .select('*')
        .eq('investigation_id', investigationId)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (error) throw new Error(error.message);
      if (!data) return null;
      const row = data as {
        id: string;
        investigation_id: string;
        trust_verdict: TrustVerdict;
        coordinated_synthetic_status: CoordinatedSyntheticStatus;
        rationale: string;
        contract_version: ContractVersion;
        created_at: string;
      };
      return {
        id: row.id,
        investigationId: row.investigation_id,
        trustVerdict: row.trust_verdict,
        coordinatedSyntheticStatus: row.coordinated_synthetic_status,
        rationale: row.rationale,
        limitations: [],
        contractVersion: row.contract_version,
        createdAt: row.created_at,
      };
    },

    async createReportRecord(params): Promise<ReportRecord> {
      const client = factory.createServiceRoleClient();
      const { data, error } = await client
        .from('reports')
        .insert({
          id: params.id,
          investigation_id: params.investigationId,
          assessment_id: params.assessmentId ?? null,
          format: params.format,
          storage_bucket: params.storageBucket,
          storage_key: params.storageKey,
          generated_by: params.generatedBy,
        })
        .select('*')
        .single();

      if (error || !data) {
        throw new Error(error?.message ?? 'Failed to create report record');
      }
      const row = data as {
        id: string;
        investigation_id: string;
        assessment_id: string | null;
        format: 'json' | 'pdf' | 'markdown';
        storage_bucket: string;
        storage_key: string;
        generated_by: string;
        created_at: string;
      };
      return {
        id: row.id,
        investigationId: row.investigation_id,
        ...(row.assessment_id !== null
          ? { assessmentId: row.assessment_id }
          : {}),
        format: row.format,
        storageBucket: row.storage_bucket,
        storageKey: row.storage_key,
        generatedBy: row.generated_by,
        createdAt: row.created_at,
      };
    },

    async getReportById(reportId: string): Promise<ReportRecord | null> {
      const client = factory.createServiceRoleClient();
      const { data, error } = await client
        .from('reports')
        .select('*')
        .eq('id', reportId)
        .maybeSingle();

      if (error) throw new Error(error.message);
      if (!data) return null;
      const row = data as {
        id: string;
        investigation_id: string;
        assessment_id: string | null;
        format: 'json' | 'pdf' | 'markdown';
        storage_bucket: string;
        storage_key: string;
        generated_by: string;
        created_at: string;
      };
      return {
        id: row.id,
        investigationId: row.investigation_id,
        ...(row.assessment_id !== null
          ? { assessmentId: row.assessment_id }
          : {}),
        format: row.format,
        storageBucket: row.storage_bucket,
        storageKey: row.storage_key,
        generatedBy: row.generated_by,
        createdAt: row.created_at,
      };
    },
  };
}
