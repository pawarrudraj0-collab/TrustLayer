import type {
  AnalysisFindingRecord,
  AuditEventRecord,
  EvidenceItemRecord,
  EvidenceRelationshipRecord,
} from './trustlayerStore.js';

export interface TimelineEvent {
  id: string;
  timestamp: string;
  category: 'evidence' | 'transcript' | 'finding' | 'correlation' | 'audit';
  title: string;
  detail: string;
}

export function buildInvestigationTimeline(params: {
  evidenceItems: EvidenceItemRecord[];
  findings: AnalysisFindingRecord[];
  relationships: EvidenceRelationshipRecord[];
  auditEvents: AuditEventRecord[];
}): TimelineEvent[] {
  const events: TimelineEvent[] = [];

  for (const item of params.evidenceItems) {
    events.push({
      id: `ev-${item.id}`,
      timestamp: item.createdAt,
      category: 'evidence',
      title: `Evidence ${item.uploadStatus}: ${item.displayName}`,
      detail: `${item.modality} (${item.mimeType}, ${item.byteSize} bytes)`,
    });
  }

  for (const f of params.findings) {
    const isTranscript =
      f.findingCode === 'LOCAL_ASR_TRANSCRIPT_EXTRACTED' ||
      typeof f.payload['transcriptText'] === 'string';
    events.push({
      id: `finding-${f.id}`,
      timestamp: f.createdAt,
      category: isTranscript ? 'transcript' : 'finding',
      title: `${f.epistemicLevel}: ${f.findingCode}`,
      detail: f.summary,
    });
  }

  for (const rel of params.relationships) {
    events.push({
      id: `rel-${rel.id}`,
      timestamp: rel.createdAt,
      category: 'correlation',
      title: `Link: ${rel.relationshipType}`,
      detail: `${rel.sourceNodeId.slice(0, 8)} → ${rel.targetNodeId.slice(0, 8)}`,
    });
  }

  for (const aud of params.auditEvents) {
    events.push({
      id: `aud-${aud.id}`,
      timestamp: aud.createdAt,
      category: 'audit',
      title: `Audit: ${aud.action}`,
      detail: aud.targetTable ? `Target: ${aud.targetTable}` : 'System action',
    });
  }

  events.sort((a, b) => a.timestamp.localeCompare(b.timestamp));
  return events;
}
