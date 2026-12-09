import PDFDocument from 'pdfkit';
import { CONTRACT_VERSION } from '@trustlayer/shared-types';
import type { TimelineEvent } from './timelineBuilder.js';
import type {
  AnalysisFindingRecord,
  EvidenceItemRecord,
  EvidenceRelationshipRecord,
  InvestigationRecord,
  TrustAssessmentRecord,
} from './trustlayerStore.js';

export interface ReportBundle {
  investigation: InvestigationRecord;
  evidenceItems: EvidenceItemRecord[];
  findings: AnalysisFindingRecord[];
  relationships?: EvidenceRelationshipRecord[];
  timeline?: TimelineEvent[];
  assessment: TrustAssessmentRecord | null;
  generatedAt: string;
}

function extractTranscripts(findings: AnalysisFindingRecord[]) {
  return findings
    .filter((f) => typeof f.payload['transcriptText'] === 'string')
    .map((f) => ({
      findingId: f.id,
      evidenceItemId: f.evidenceItemId,
      language:
        typeof f.payload['language'] === 'string'
          ? f.payload['language']
          : 'unknown',
      transcriptText: f.payload['transcriptText'] as string,
    }));
}

export function generateJsonReport(bundle: ReportBundle): Buffer {
  const transcripts = extractTranscripts(bundle.findings);
  const externalFindings = bundle.findings.filter(
    (f) => f.payload['externalInferenceUsed'] === true,
  );
  const payload = {
    contractVersion: CONTRACT_VERSION,
    generatedAt: bundle.generatedAt,
    investigation: bundle.investigation,
    externalInferenceProvenance: {
      investigationOptIn: bundle.investigation.allowExternalInference,
      externalFindingsCount: externalFindings.length,
      providers: [
        ...new Set(
          externalFindings
            .map((f) => f.payload['provider'])
            .filter((p): p is string => typeof p === 'string'),
        ),
      ],
    },
    evidenceItems: bundle.evidenceItems,
    transcripts,
    findings: bundle.findings,
    relationships: bundle.relationships ?? [],
    timeline: bundle.timeline ?? [],
    assessment: bundle.assessment,
  };
  return Buffer.from(JSON.stringify(payload, null, 2), 'utf8');
}

export function generatePdfReport(bundle: ReportBundle): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({
      margin: 48,
      size: 'A4',
      info: {
        Title: `TrustLayer Report - ${bundle.investigation.caseCode}`,
        Author: 'Project TrustLayer',
      },
    });
    const chunks: Buffer[] = [];
    const transcripts = extractTranscripts(bundle.findings);

    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    doc
      .fontSize(18)
      .fillColor('#0f172a')
      .text(`TrustLayer Investigation Report — ${bundle.investigation.caseCode}`);
    doc.moveDown(0.3);
    doc
      .fontSize(11)
      .fillColor('#475569')
      .text(
        `Title: ${bundle.investigation.title} | Status: ${bundle.investigation.status} | Generated: ${bundle.generatedAt}`,
      )
      .text(
        `External Inference Opt-In: ${bundle.investigation.allowExternalInference ? 'Enabled' : 'Disabled'}`,
      );
    doc.moveDown(1);

    doc.fontSize(13).fillColor('#0f172a').text('Epistemic Assessment');
    doc.moveDown(0.3);
    if (bundle.assessment) {
      doc
        .fontSize(10)
        .fillColor('#1e293b')
        .text(`Trust Verdict: ${bundle.assessment.trustVerdict}`)
        .text(
          `Coordinated Synthetic Status: ${bundle.assessment.coordinatedSyntheticStatus}`,
        )
        .text(`Rationale: ${bundle.assessment.rationale}`);
    } else {
      doc
        .fontSize(10)
        .fillColor('#475569')
        .text('No assessment persisted yet.');
    }
    doc.moveDown(1);

    if (transcripts.length > 0) {
      doc
        .fontSize(13)
        .fillColor('#0f172a')
        .text(`Extracted Transcripts (${transcripts.length})`);
      doc.moveDown(0.3);
      for (const tr of transcripts) {
        doc
          .fontSize(10)
          .fillColor('#1e293b')
          .text(`• [${tr.language}] ${tr.transcriptText}`);
      }
      doc.moveDown(1);
    }

    doc
      .fontSize(13)
      .fillColor('#0f172a')
      .text(`Evidence Items (${bundle.evidenceItems.length})`);
    doc.moveDown(0.3);
    for (const item of bundle.evidenceItems) {
      doc
        .fontSize(10)
        .fillColor('#1e293b')
        .text(
          `• [${item.modality}] ${item.displayName} (${item.mimeType}, ${item.byteSize} bytes, status=${item.uploadStatus})`,
        );
      if (item.sha256) {
        doc.fontSize(9).fillColor('#64748b').text(`  SHA-256: ${item.sha256}`);
      }
    }
    doc.moveDown(1);

    if ((bundle.relationships ?? []).length > 0) {
      doc
        .fontSize(13)
        .fillColor('#0f172a')
        .text(`Cross-Evidence Correlations (${bundle.relationships?.length ?? 0})`);
      doc.moveDown(0.3);
      for (const rel of bundle.relationships ?? []) {
        doc
          .fontSize(10)
          .fillColor('#1e293b')
          .text(
            `• [${rel.relationshipType}] ${rel.sourceNodeId.slice(0, 8)} -> ${rel.targetNodeId.slice(0, 8)}`,
          );
      }
      doc.moveDown(1);
    }

    if ((bundle.timeline ?? []).length > 0) {
      doc
        .fontSize(13)
        .fillColor('#0f172a')
        .text(`Chronological Timeline (${bundle.timeline?.length ?? 0})`);
      doc.moveDown(0.3);
      for (const ev of (bundle.timeline ?? []).slice(0, 15)) {
        doc
          .fontSize(9)
          .fillColor('#334155')
          .text(`• ${ev.timestamp} | ${ev.title} — ${ev.detail}`);
      }
      doc.moveDown(1);
    }

    doc
      .fontSize(13)
      .fillColor('#0f172a')
      .text(`Persisted Findings (${bundle.findings.length})`);
    doc.moveDown(0.3);
    for (const finding of bundle.findings) {
      doc
        .fontSize(10)
        .fillColor('#0f172a')
        .text(
          `• [${finding.epistemicLevel}] ${finding.findingCode}: ${finding.summary}`,
        );
      if (finding.limitations.length > 0) {
        doc
          .fontSize(9)
          .fillColor('#64748b')
          .text(`  Limitations: ${finding.limitations.join(' ')}`);
      }
    }

    doc.end();
  });
}
