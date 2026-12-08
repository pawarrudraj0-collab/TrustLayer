import PDFDocument from 'pdfkit';
import { CONTRACT_VERSION } from '@trustlayer/shared-types';
import type {
  AnalysisFindingRecord,
  EvidenceItemRecord,
  InvestigationRecord,
  TrustAssessmentRecord,
} from './trustlayerStore.js';

export interface ReportBundle {
  investigation: InvestigationRecord;
  evidenceItems: EvidenceItemRecord[];
  findings: AnalysisFindingRecord[];
  assessment: TrustAssessmentRecord | null;
  generatedAt: string;
}

export function generateJsonReport(bundle: ReportBundle): Buffer {
  const payload = {
    contractVersion: CONTRACT_VERSION,
    generatedAt: bundle.generatedAt,
    investigation: bundle.investigation,
    evidenceItems: bundle.evidenceItems,
    findings: bundle.findings,
    assessment: bundle.assessment,
  };
  return Buffer.from(JSON.stringify(payload, null, 2), 'utf8');
}

export function generatePdfReport(bundle: ReportBundle): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({ margin: 48, size: 'A4' });
    const chunks: Buffer[] = [];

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
