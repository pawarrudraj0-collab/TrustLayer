import type {
  ApiAssessment,
  ApiAuditEvent,
  ApiEvidenceItem,
  ApiEvidenceRelationship,
  ApiExtractedEntity,
  ApiFinding,
  ApiInvestigation,
  ApiTimelineEvent,
} from '@trustlayer/api-client';
import {
  escapeHtml,
  formatEpistemicDisplay,
  LIGHT_MODE_STYLESHEET,
} from '@trustlayer/ui';

export type WorkspaceMode = 'everyday' | 'pro';

export interface WorkspaceViewState {
  investigations: ApiInvestigation[];
  selectedInvestigation: ApiInvestigation | null;
  evidenceItems: ApiEvidenceItem[];
  findings: ApiFinding[];
  entities?: ApiExtractedEntity[];
  relationships?: ApiEvidenceRelationship[];
  auditEvents?: ApiAuditEvent[];
  timeline?: ApiTimelineEvent[];
  findingFilterClass?: string;
  findingFilterModality?: string;
  assessment: ApiAssessment | null;
  accountExternalConsent?: boolean;
  filterQuery?: string;
  filterStatus?: string;
  userEmail?: string | null;
  isAuthenticated?: boolean;
  authConfigured?: boolean;
  workspaceMode?: WorkspaceMode;
  proUnlocked?: boolean;
  showProModal?: boolean;
  authNotice?: { tone: 'info' | 'warning'; text: string } | null;
  statusMessage?: string;
}

const VERDICT_PLAIN_LABELS: Record<string, string> = {
  LIKELY_AUTHENTIC: 'Signals Lean Authentic (Verify Context)',
  LIKELY_MANIPULATED: 'Manipulation or Editing Clues Detected',
  CONFLICTING_EVIDENCE: 'Mixed / Conflicting Clues Found',
  INCONCLUSIVE: 'No Definitive Proof Yet — Review Individual Clues',
};

const MODALITY_BADGE_LABELS: Record<string, string> = {
  image: 'IMAGE',
  video: 'VIDEO',
  audio: 'AUDIO',
  document: 'DOCUMENT',
  text: 'TEXT',
};

function renderGoogleIconSvg(): string {
  return `<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
    <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"/>
    <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"/>
    <path fill="#FBBC05" d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"/>
    <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"/>
  </svg>`;
}

function renderProCapabilitiesList(): string {
  return `
    <div class="tl-grid" style="margin-top:12px;">
      <div style="padding:12px;border:1px solid var(--tl-border);border-radius:10px;background:var(--tl-surface);">
        <strong style="font-size:13.5px;">Batch Multi-File Correlation</strong>
        <p style="margin:4px 0 0;font-size:12.5px;color:var(--tl-muted);">
          Cross-check shared metadata, timestamps, hashes, and names across candidate packets or vendor files.
        </p>
      </div>
      <div style="padding:12px;border:1px solid var(--tl-border);border-radius:10px;background:var(--tl-surface);">
        <strong style="font-size:13.5px;">Chronological Investigation Timeline</strong>
        <p style="margin:4px 0 0;font-size:12.5px;color:var(--tl-muted);">
          Inspect exact upload sequence, speech transcripts, and cross-file relationship events in order.
        </p>
      </div>
      <div style="padding:12px;border:1px solid var(--tl-border);border-radius:10px;background:var(--tl-surface);">
        <strong style="font-size:13.5px;">Tamper-Evident Audit Logs</strong>
        <p style="margin:4px 0 0;font-size:12.5px;color:var(--tl-muted);">
          Every upload, consent toggle, analysis run, and file removal is logged for compliance review.
        </p>
      </div>
      <div style="padding:12px;border:1px solid var(--tl-border);border-radius:10px;background:var(--tl-surface);">
        <strong style="font-size:13.5px;">JSON &amp; PDF Audit Certificates</strong>
        <p style="margin:4px 0 0;font-size:12.5px;color:var(--tl-muted);">
          Export structured verification packets ready for HR files, hiring committees, and vendor audits.
        </p>
      </div>
    </div>
  `;
}

function renderProPlanModal(proUnlocked: boolean): string {
  return `
    <div class="tl-modal-backdrop" role="dialog" aria-modal="true" aria-label="Pro Plan Details">
      <div class="tl-modal">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;margin-bottom:12px;">
          <div>
            <span class="tl-badge tl-badge-pro">TrustLayer Pro · Recruiter, HR &amp; Vendor Audit</span>
            <h2 style="margin:8px 0 0;font-size:20px;">Audit-Grade Multi-File Verification</h2>
          </div>
          <button class="tl-btn" type="button" data-action="close-pro-modal">Close</button>
        </div>
        <p style="margin:0 0 12px;font-size:14px;color:var(--tl-muted);">
          Built for recruiters verifying candidate documents, HR teams reviewing employee records, and compliance teams auditing vendor submissions.
        </p>
        ${renderProCapabilitiesList()}
        <div style="margin-top:18px;padding:14px;border-radius:12px;background:var(--tl-pro-soft);border:1px solid var(--tl-pro-border);display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;">
          <div>
            <strong style="font-size:13.5px;color:var(--tl-pro-accent);">Interactive Pro Preview Toggle</strong>
            <div style="font-size:12.5px;color:var(--tl-muted);">
              ${proUnlocked ? 'Pro workflows are currently unlocked for testing.' : 'Unlock Pro panels locally to test recruiter and vendor audit workflows.'}
            </div>
          </div>
          <button class="tl-btn ${proUnlocked ? '' : 'tl-btn-pro'}" type="button" data-action="toggle-pro-unlock">
            ${proUnlocked ? 'Disable Pro Preview' : 'Unlock Pro Preview'}
          </button>
        </div>
      </div>
    </div>
  `;
}

function renderLandingPage(state: WorkspaceViewState): string {
  const authMessage = state.authNotice
    ? `<div class="tl-banner ${state.authNotice.tone === 'warning' ? 'tl-banner-warning' : 'tl-banner-info'}" style="margin-bottom:14px;">
        ${escapeHtml(state.authNotice.text)}
      </div>`
    : '';
  const errorBanner = state.statusMessage
    ? `<div class="tl-banner tl-banner-warning" style="margin-bottom:14px;">${escapeHtml(state.statusMessage)}</div>`
    : '';

  return `
    <style>${LIGHT_MODE_STYLESHEET}</style>
    <main class="tl-shell">
      <header class="tl-topbar">
        <div style="display:flex;align-items:center;gap:12px;">
          <img src="/favicon.svg" alt="TrustLayer shield" width="32" height="32" style="border-radius:8px;border:1px solid var(--tl-border);" />
          <div>
            <div style="font-weight:700;font-size:16px;letter-spacing:-0.01em;">Project TrustLayer</div>
            <div style="font-size:12.5px;color:var(--tl-muted);">Transparent Media &amp; Document Verification</div>
          </div>
        </div>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <span class="tl-badge tl-badge-accent">Light-Mode Privacy First</span>
          <span class="tl-badge">${state.authConfigured === false ? 'Configure Supabase in .env' : 'Ready to Sign In'}</span>
        </div>
      </header>

      <div class="tl-bento">
        <section class="tl-card tl-span-8" style="padding:28px;">
          <span class="tl-badge tl-badge-accent" style="margin-bottom:12px;">Honest Epistemic Verification</span>
          <h1 style="margin:0 0 12px;font-size:30px;line-height:1.18;letter-spacing:-0.02em;">
            Check Images, Videos, Audio &amp; Documents for AI and Manipulation Clues.
          </h1>
          <p style="margin:0 0 18px;font-size:15px;color:var(--tl-muted);max-width:62ch;">
            Upload suspicious photos, voice notes, video clips, candidate resumes, or vendor invoices. TrustLayer inspects file internals locally first and explains every verified fact, editing clue, and limitation in plain English.
          </p>

          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:22px;">
            <span class="tl-badge">IMAGE · PNG, JPEG, WebP</span>
            <span class="tl-badge">VIDEO · MP4, MOV</span>
            <span class="tl-badge">AUDIO · WAV, MP3, M4A</span>
            <span class="tl-badge">DOCUMENT · PDF, TXT</span>
          </div>

          <div class="tl-steps-bar" style="margin-bottom:22px;">
            <span class="tl-step-chip"><span class="tl-step-num">1</span> Name your check</span>
            <span class="tl-step-chip"><span class="tl-step-num">2</span> Drop files</span>
            <span class="tl-step-chip"><span class="tl-step-num">3</span> Expose AI &amp; manipulation clues</span>
          </div>

          <div class="tl-grid">
            <div style="padding:16px;border-radius:12px;background:var(--tl-surface-muted);border:1px solid var(--tl-border);">
              <span class="tl-badge tl-badge-accent" style="margin-bottom:8px;">Personal / Everyday Check</span>
              <h3 style="margin:0 0 6px;font-size:16px;">Fast, Jargon-Free Verification</h3>
              <p style="margin:0;font-size:13.5px;color:var(--tl-muted);">
                Check a viral video clip, voice message, or screenshot in seconds. Plain-English results with honest boundaries—zero forensic jargon required.
              </p>
            </div>
            <div style="padding:16px;border-radius:12px;background:var(--tl-pro-soft);border:1px solid var(--tl-pro-border);">
              <span class="tl-badge tl-badge-pro" style="margin-bottom:8px;">Pro · Recruiter, HR &amp; Vendor Audit</span>
              <h3 style="margin:0 0 6px;font-size:16px;">Audit-Grade Team Workflows</h3>
              <p style="margin:0;font-size:13.5px;color:var(--tl-muted);">
                Built for hiring teams and compliance auditors: cross-file correlation, audit logs, chronological timeline, and downloadable JSON/PDF certificates.
              </p>
            </div>
          </div>
        </section>

        <aside class="tl-card tl-span-4" style="padding:24px;display:flex;flex-direction:column;justify-content:space-between;">
          <div>
            <h2 style="margin:0 0 6px;font-size:19px;">Sign In or Create Account</h2>
            <p style="margin:0 0 16px;font-size:13.5px;color:var(--tl-muted);">
              Your uploaded files stay private to your account. External AI inference stays off by default.
            </p>
            ${authMessage}
            ${errorBanner}

            <button class="tl-btn tl-btn-google" type="button" data-action="auth-google" style="width:100%;padding:10px 14px;margin-bottom:14px;">
              ${renderGoogleIconSvg()}
              <span>Continue with Google</span>
            </button>

            <div style="display:flex;align-items:center;gap:10px;margin:12px 0;color:var(--tl-muted);font-size:12px;">
              <div style="flex:1;height:1px;background:var(--tl-border);"></div>
              <span>or use email &amp; password</span>
              <div style="flex:1;height:1px;background:var(--tl-border);"></div>
            </div>

            <form data-form="auth-login" style="display:flex;flex-direction:column;gap:10px;">
              <label style="font-size:12.5px;font-weight:500;color:var(--tl-muted);">
                Email Address
                <input class="tl-input" style="margin-top:4px;" type="email" name="email" placeholder="you@organization.org" required />
              </label>
              <label style="font-size:12.5px;font-weight:500;color:var(--tl-muted);">
                Password
                <input class="tl-input" style="margin-top:4px;" type="password" name="password" placeholder="At least 6 characters" required />
              </label>
              <div style="display:flex;gap:8px;margin-top:4px;">
                <button class="tl-btn tl-btn-primary" type="submit" style="flex:1;">Sign In</button>
                <button class="tl-btn" type="button" data-action="auth-signup" style="flex:1;">Create Account</button>
              </div>
            </form>
          </div>

          <div class="tl-callout-honest" style="margin-top:18px;font-size:12px;">
            <strong>Privacy Guarantee:</strong> Signing in never grants permission to send files to external AI providers. You control consent per check.
          </div>
        </aside>
      </div>
    </main>
  `;
}

function renderFindingsSection(
  state: WorkspaceViewState,
  isProUnlocked: boolean,
): string {
  const evidenceById = new Map(state.evidenceItems.map((e) => [e.id, e]));
  const activeClassFilter = state.findingFilterClass ?? 'ALL';
  const activeModalityFilter = state.findingFilterModality ?? 'ALL';

  const filteredFindings = state.findings.filter((f) => {
    if (
      isProUnlocked &&
      activeClassFilter !== 'ALL' &&
      f.epistemicLevel !== activeClassFilter
    ) {
      return false;
    }
    if (isProUnlocked && activeModalityFilter !== 'ALL') {
      const ev = f.evidenceItemId
        ? evidenceById.get(f.evidenceItemId)
        : undefined;
      if (!ev || ev.modality !== activeModalityFilter) return false;
    }
    return true;
  });

  const findingFilterPills = isProUnlocked
    ? `
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:14px;">
        ${(['ALL', 'OBSERVED_FACT', 'DETECTOR_SIGNAL', 'DERIVED_RELATION', 'HYPOTHESIS'] as const)
          .map(
            (cls) => `
          <button type="button" class="tl-btn ${activeClassFilter === cls ? 'tl-btn-primary' : ''}" style="padding:4px 10px;font-size:12px;" data-action="filter-finding-class" data-value="${cls}">
            ${cls === 'ALL' ? 'All Clues' : escapeHtml(formatEpistemicDisplay(cls).plainTitle)}
          </button>
        `,
          )
          .join('')}
        ${(['ALL', 'image', 'audio', 'video', 'document', 'text'] as const)
          .map(
            (mod) => `
          <button type="button" class="tl-btn ${activeModalityFilter === mod ? 'tl-btn-primary' : ''}" style="padding:4px 10px;font-size:12px;" data-action="filter-finding-modality" data-value="${mod}">
            ${mod === 'ALL' ? 'All File Types' : escapeHtml(MODALITY_BADGE_LABELS[mod] ?? mod)}
          </button>
        `,
          )
          .join('')}
      </div>
    `
    : '';

  const assessmentBanner = state.assessment
    ? `
      <div class="tl-card" style="margin-bottom:14px;background:var(--tl-surface-muted);padding:16px;">
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:6px;">
          <strong style="font-size:15px;">${escapeHtml(VERDICT_PLAIN_LABELS[state.assessment.trustVerdict] ?? state.assessment.trustVerdict)}</strong>
          <span class="tl-badge">Verdict: ${escapeHtml(state.assessment.trustVerdict)}</span>
          ${isProUnlocked ? `<span class="tl-badge">Coordination: ${escapeHtml(state.assessment.coordinatedSyntheticStatus)}</span>` : ''}
        </div>
        <p style="margin:0;font-size:13.5px;color:var(--tl-muted);">${escapeHtml(state.assessment.rationale)}</p>
      </div>
    `
    : '';

  const findingGroups = (
    ['OBSERVED_FACT', 'DETECTOR_SIGNAL', 'DERIVED_RELATION', 'HYPOTHESIS'] as const
  )
    .map((level) => {
      const items = filteredFindings.filter((f) => f.epistemicLevel === level);
      if (items.length === 0) return '';
      const displayMeta = formatEpistemicDisplay(level);
      const cards = items
        .map((f) => {
          const pct =
            f.confidence !== null ? Math.round(f.confidence * 100) : null;
          const transcriptText =
            typeof f.payload?.['transcriptText'] === 'string'
              ? f.payload['transcriptText']
              : null;
          const transcriptLang =
            typeof f.payload?.['language'] === 'string'
              ? f.payload['language']
              : 'unknown';
          const extProvider =
            f.payload?.['externalInferenceUsed'] === true &&
            typeof f.payload?.['provider'] === 'string'
              ? f.payload['provider']
              : null;
          return `
            <article class="tl-card" style="padding:16px;">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;flex-wrap:wrap;">
                <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
                  <span class="tl-badge tl-badge-accent">${escapeHtml(displayMeta.plainTitle)}</span>
                  <span class="tl-badge">${escapeHtml(displayMeta.technicalTag)}</span>
                  ${extProvider ? `<span class="tl-badge tl-badge-pro">${escapeHtml(extProvider)}</span>` : ''}
                </div>
                <code style="font-size:11.5px;color:var(--tl-muted);">${escapeHtml(f.findingCode)}</code>
              </div>
              <p style="margin:0 0 8px;font-size:14px;">${escapeHtml(f.summary)}</p>
              ${
                transcriptText
                  ? `<div class="tl-transcript">
                      <strong>Voice Transcript (${escapeHtml(transcriptLang)}):</strong> &ldquo;${escapeHtml(transcriptText)}&rdquo;
                    </div>`
                  : ''
              }
              ${
                pct !== null
                  ? `<div style="font-size:12px;color:var(--tl-muted);margin-bottom:8px;">
                      Signal Strength: ${pct}%
                      <div class="tl-meter"><div class="tl-meter-fill" style="width:${pct}%;"></div></div>
                    </div>`
                  : ''
              }
              ${
                f.limitations.length > 0
                  ? `<div style="font-size:12px;color:var(--tl-muted);background:var(--tl-surface-muted);padding:8px 10px;border-radius:8px;">
                      <strong>Boundary Note:</strong> ${escapeHtml(f.limitations.join(' '))}
                    </div>`
                  : ''
              }
            </article>
          `;
        })
        .join('');
      return `
        <div style="margin-bottom:16px;">
          <div style="display:flex;align-items:baseline;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
            <h4 style="margin:0;font-size:14px;color:var(--tl-text);">${escapeHtml(displayMeta.plainTitle)} (${items.length})</h4>
            <span style="font-size:12px;color:var(--tl-muted);">${escapeHtml(displayMeta.plainSubtitle)}</span>
          </div>
          <div class="tl-grid">${cards}</div>
        </div>
      `;
    })
    .join('');

  const honestBox = `
    <div class="tl-callout-honest" style="margin-top:16px;">
      <strong style="display:block;margin-bottom:4px;">What This Check Cannot Guarantee</strong>
      <ul style="margin:0;padding-left:18px;font-size:12.5px;line-height:1.55;">
        <li>Messaging apps (such as WhatsApp) and social networks routinely strip camera metadata, so missing metadata alone never proves an image or video was faked.</li>
        <li>A clean file structure or low AI signal score does not guarantee content is 100% authentic or human-made.</li>
        <li>Voice transcripts and detector clues highlight signals for human review — always verify high-stakes hiring, legal, or financial decisions directly.</li>
      </ul>
    </div>
  `;

  return `
    <h3 style="margin:0 0 10px;font-size:16px;">3. Expose AI &amp; Manipulation Clues</h3>
    ${assessmentBanner}
    ${findingFilterPills}
    ${findingGroups || '<p style="color:var(--tl-muted);font-size:14px;margin:0;">Drop a file above and click <strong>Analyze Media</strong> to see plain-English clues and boundaries.</p>'}
    ${honestBox}
  `;
}

function renderProAuditSidebar(
  state: WorkspaceViewState,
  selected: ApiInvestigation,
): string {
  const timelineList =
    (state.timeline ?? []).length === 0
      ? '<p style="color:var(--tl-muted);font-size:13px;margin:0;">No chronological events yet.</p>'
      : (state.timeline ?? [])
          .map(
            (ev) => `
          <div style="padding:8px 0;border-bottom:1px solid var(--tl-border);font-size:12.5px;">
            <div style="display:flex;justify-content:space-between;gap:6px;">
              <span class="tl-badge">${escapeHtml(ev.category)}</span>
              <span style="color:var(--tl-muted);font-size:11.5px;">${escapeHtml(ev.timestamp)}</span>
            </div>
            <div style="font-weight:600;margin-top:4px;">${escapeHtml(ev.title)}</div>
            <div style="color:var(--tl-muted);">${escapeHtml(ev.detail)}</div>
          </div>
        `,
          )
          .join('');

  const auditTimeline =
    (state.auditEvents ?? []).length === 0
      ? '<p style="color:var(--tl-muted);font-size:13px;margin:0;">No audit events recorded yet.</p>'
      : (state.auditEvents ?? [])
          .map(
            (ev) => `
          <div style="padding:8px 0;border-bottom:1px solid var(--tl-border);font-size:13px;">
            <div style="display:flex;justify-content:space-between;gap:8px;">
              <strong>${escapeHtml(ev.action)}</strong>
              <span style="color:var(--tl-muted);font-size:12px;">${escapeHtml(ev.createdAt)}</span>
            </div>
          </div>
        `,
          )
          .join('');

  return `
    <aside class="tl-span-4" style="display:flex;flex-direction:column;gap:18px;">
      <section class="tl-card">
        <span class="tl-badge tl-badge-pro" style="margin-bottom:8px;">Pro Audit Certificate</span>
        <h3 style="margin:0 0 8px;font-size:15px;">Export Compliance Report</h3>
        <p style="margin:0 0 12px;font-size:12.5px;color:var(--tl-muted);">
          Download a structured JSON bundle or formatted PDF certificate for HR, candidate verification, or vendor audits.
        </p>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button class="tl-btn" data-action="export-report" data-format="json">Export JSON</button>
          <button class="tl-btn tl-btn-primary" data-action="export-report" data-format="pdf">Export PDF</button>
        </div>
      </section>

      <section class="tl-card">
        <h3 style="margin:0 0 10px;font-size:15px;">Cross-File Correlation (${(state.entities ?? []).length} entities · ${(state.relationships ?? []).length} links)</h3>
        <div style="display:flex;flex-direction:column;gap:8px;">
          ${
            (state.relationships ?? []).length === 0
              ? '<p style="color:var(--tl-muted);font-size:13px;margin:0;">Run Correlate Files to inspect shared metadata, timestamps, or entities.</p>'
              : (state.relationships ?? [])
                  .map(
                    (rel) => `
                  <div style="padding:10px;border:1px solid var(--tl-border);border-radius:8px;font-size:12.5px;">
                    <div style="display:flex;justify-content:space-between;gap:6px;margin-bottom:4px;">
                      <span class="tl-badge">${escapeHtml(rel.relationshipType)}</span>
                      <span class="tl-badge">${escapeHtml(rel.epistemicLevel)}</span>
                    </div>
                    <code>${escapeHtml(rel.sourceNodeId.slice(0, 8))}</code> &rarr; <code>${escapeHtml(rel.targetNodeId.slice(0, 8))}</code>
                  </div>
                `,
                  )
                  .join('')
          }
        </div>
      </section>

      <section class="tl-card">
        <h3 style="margin:0 0 10px;font-size:15px;">Investigation Timeline (${(state.timeline ?? []).length})</h3>
        ${timelineList}
      </section>

      <section class="tl-card">
        <h3 style="margin:0 0 10px;font-size:15px;">Audit Trail (${(state.auditEvents ?? []).length})</h3>
        ${auditTimeline}
      </section>

      <section class="tl-card">
        <h3 style="margin:0 0 10px;font-size:15px;">Check Settings &amp; Consent</h3>
        <form data-form="edit-investigation" style="display:flex;flex-direction:column;gap:8px;">
          <input class="tl-input" name="title" value="${escapeHtml(selected.title)}" />
          <select class="tl-input" name="status">
            <option value="active" ${selected.status === 'open' ? 'selected' : ''}>Active</option>
            <option value="archived" ${selected.status === 'archived' ? 'selected' : ''}>Archived</option>
          </select>
          <label style="display:inline-flex;align-items:center;gap:6px;font-size:12.5px;color:var(--tl-muted);">
            <input type="checkbox" name="externalInferenceEnabled" ${selected.allowExternalInference ? 'checked' : ''} />
            Allow External AI Inference (This Check)
          </label>
          <button class="tl-btn" type="submit">Save Check Settings</button>
        </form>
        <div style="margin-top:12px;padding-top:12px;border-top:1px solid var(--tl-border);">
          <label style="display:inline-flex;align-items:center;gap:6px;font-size:12.5px;color:var(--tl-muted);cursor:pointer;">
            <input type="checkbox" data-action="toggle-account-consent" ${state.accountExternalConsent ? 'checked' : ''} />
            Account-Wide External AI Opt-In
          </label>
        </div>
      </section>
    </aside>
  `;
}

export function renderInvestigationWorkspaceHtml(
  state: WorkspaceViewState,
): string {
  const isAuthenticated =
    state.isAuthenticated ?? Boolean(state.userEmail);

  if (!isAuthenticated) {
    return renderLandingPage(state);
  }

  const mode: WorkspaceMode = state.workspaceMode ?? 'everyday';
  const proUnlocked = state.proUnlocked === true;
  const showProPanels = mode === 'pro' && proUnlocked;

  const checkCards =
    state.investigations.length === 0
      ? '<p style="color:var(--tl-muted);margin:0;">No checks yet. Name your first check above to get started.</p>'
      : state.investigations
          .map((inv) => {
            const isSelected = state.selectedInvestigation?.id === inv.id;
            const friendlyStatus =
              inv.status === 'archived' ? 'Archived' : 'Active';
            return `
              <article class="tl-card" data-investigation-id="${escapeHtml(inv.id)}" style="${isSelected ? 'border-color: var(--tl-accent);box-shadow: 0 4px 16px rgba(15,118,110,0.08);' : ''}">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;">
                  <span class="tl-badge">${escapeHtml(inv.caseCode)}</span>
                  <span class="tl-badge">${escapeHtml(friendlyStatus)}</span>
                </div>
                <h3 style="margin:0 0 6px;font-size:16px;">${escapeHtml(inv.title)}</h3>
                <p style="margin:0 0 12px;font-size:13px;color:var(--tl-muted);">
                  ${escapeHtml(inv.description ?? 'No note added.')}
                </p>
                <button class="tl-btn ${isSelected ? 'tl-btn-primary' : ''}" data-action="select-investigation" data-id="${escapeHtml(inv.id)}">
                  ${isSelected ? 'Currently Open' : 'Open Check'}
                </button>
              </article>
            `;
          })
          .join('');

  const evidenceRows =
    state.evidenceItems.length === 0
      ? '<p style="color:var(--tl-muted);font-size:14px;margin:0;">No files added to this check yet.</p>'
      : state.evidenceItems
          .map(
            (item) => `
            <div class="tl-card" style="padding:14px;">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
                <strong style="font-size:14px;">${escapeHtml(item.displayName)}</strong>
                <div style="display:flex;gap:6px;align-items:center;">
                  <span class="tl-badge">${escapeHtml(MODALITY_BADGE_LABELS[item.modality] ?? item.modality)} · ${escapeHtml(item.uploadStatus)}</span>
                  <button class="tl-btn tl-btn-danger" style="padding:4px 8px;font-size:12px;" data-action="delete-evidence" data-id="${escapeHtml(item.id)}">Remove</button>
                </div>
              </div>
              <div style="font-size:12px;color:var(--tl-muted);margin-top:6px;">
                ${escapeHtml(item.mimeType)} · ${item.byteSize} bytes
                ${item.sha256 ? ` · Fingerprint: <code>${escapeHtml(item.sha256.slice(0, 12))}...</code>` : ''}
              </div>
            </div>
          `,
          )
          .join('');

  const proGateBanner =
    mode === 'pro' && !proUnlocked
      ? `
        <section class="tl-card tl-span-12" style="background:var(--tl-pro-soft);border-color:var(--tl-pro-border);">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:14px;flex-wrap:wrap;">
            <div>
              <span class="tl-badge tl-badge-pro" style="margin-bottom:6px;">Pro Mode · Recruiter, HR &amp; Vendor Audit</span>
              <h2 style="margin:0 0 4px;font-size:18px;">Unlock Team &amp; Audit-Grade Verification Tools</h2>
              <p style="margin:0;font-size:13.5px;color:var(--tl-muted);">
                Verify candidate resumes, employee records, or vendor packets with cross-file correlation, audit logs, chronological timeline, and JSON/PDF audit certificates.
              </p>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <button class="tl-btn tl-btn-pro" type="button" data-action="toggle-pro-unlock">Unlock Pro Preview</button>
              <button class="tl-btn" type="button" data-action="open-pro-modal">View Pro Capabilities</button>
            </div>
          </div>
          ${renderProCapabilitiesList()}
        </section>
      `
      : '';

  const selected = state.selectedInvestigation;
  const selectedSpanClass = showProPanels ? 'tl-span-8' : 'tl-span-12';

  const selectedSection = selected
    ? `
      <section class="tl-card ${selectedSpanClass}">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:12px;margin-bottom:16px;">
          <div>
            <span class="tl-badge">${escapeHtml(selected.caseCode)} · ${escapeHtml(selected.status === 'archived' ? 'Archived' : 'Active')}</span>
            <h2 style="margin:6px 0 0;font-size:20px;">${escapeHtml(selected.title)}</h2>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button class="tl-btn tl-btn-primary" data-action="trigger-analysis">Analyze Media</button>
            ${
              showProPanels
                ? `<button class="tl-btn tl-btn-pro" data-action="trigger-correlation">Correlate Files</button>`
                : ''
            }
            <button class="tl-btn tl-btn-danger" data-action="delete-investigation">Delete Check</button>
          </div>
        </div>

        <form data-form="upload-evidence" class="tl-dropzone" style="margin-bottom:18px;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
            <strong style="font-size:15px;">2. Drop Images, Videos, Audio, or Documents Here</strong>
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              <span class="tl-badge">IMAGE</span>
              <span class="tl-badge">VIDEO</span>
              <span class="tl-badge">AUDIO</span>
              <span class="tl-badge">DOCUMENT</span>
            </div>
          </div>
          <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;">
            <select class="tl-input" style="width:auto;" name="modality">
              <option value="auto">Auto-detect file type</option>
              <option value="image">Image</option>
              <option value="video">Video</option>
              <option value="audio">Audio</option>
              <option value="document">Document (PDF)</option>
              <option value="text">Text</option>
            </select>
            <input class="tl-input" style="flex:1;min-width:200px;" type="file" name="file" required />
            <button class="tl-btn tl-btn-primary" type="submit">Upload File</button>
          </div>
        </form>

        <h3 style="margin:0 0 10px;font-size:15px;">Uploaded Files (${state.evidenceItems.length})</h3>
        <div class="tl-grid" style="margin-bottom:20px;">${evidenceRows}</div>

        ${renderFindingsSection(state, showProPanels)}
      </section>
      ${showProPanels ? renderProAuditSidebar(state, selected) : ''}
    `
    : '';

  return `
    <style>${LIGHT_MODE_STYLESHEET}</style>
    ${state.showProModal ? renderProPlanModal(proUnlocked) : ''}
    <main class="tl-shell">
      <header class="tl-topbar">
        <div style="display:flex;align-items:center;gap:12px;">
          <img src="/favicon.svg" alt="TrustLayer shield" width="32" height="32" style="border-radius:8px;border:1px solid var(--tl-border);" />
          <div>
            <div style="font-weight:700;font-size:16px;">Project TrustLayer</div>
            <div style="font-size:12px;color:var(--tl-muted);">
              ${mode === 'pro' ? 'Pro Mode · Recruiter, HR &amp; Vendor Audit' : 'Everyday Check · Personal Media Verification'}
            </div>
          </div>
        </div>

        <nav class="tl-mode-switch" aria-label="Workspace Mode Switcher">
          <button type="button" class="tl-mode-pill ${mode === 'everyday' ? 'is-active' : ''}" data-action="switch-mode" data-mode="everyday">
            Everyday Check
          </button>
          <button type="button" class="tl-mode-pill ${mode === 'pro' ? 'is-active-pro' : ''}" data-action="switch-mode" data-mode="pro">
            Pro · Recruiter &amp; Audit
          </button>
        </nav>

        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          ${state.userEmail ? `<span class="tl-badge">${escapeHtml(state.userEmail)}</span>` : ''}
          <button type="button" class="tl-btn tl-btn-pro" data-action="open-pro-modal">
            ${proUnlocked ? 'Pro Preview Active' : 'Pro Plan'}
          </button>
          <button type="button" class="tl-btn" data-action="sign-out">Sign Out</button>
        </div>
      </header>

      ${
        state.statusMessage
          ? `<div class="tl-banner tl-banner-info" style="margin-bottom:16px;">${escapeHtml(state.statusMessage)}</div>`
          : ''
      }

      <div class="tl-steps-bar" style="margin-bottom:18px;">
        <span class="tl-step-chip"><span class="tl-step-num">1</span> Name It</span>
        <span class="tl-step-chip"><span class="tl-step-num">2</span> Drop Files</span>
        <span class="tl-step-chip"><span class="tl-step-num">3</span> Expose AI / Manipulation Clues</span>
      </div>

      <div class="tl-bento">
        ${proGateBanner}

        <section class="tl-card tl-span-8">
          <h2 style="margin:0 0 10px;font-size:16px;">
            ${mode === 'pro' ? 'Start a New Audit Check' : 'Start a New Check'}
          </h2>
          <form data-form="create-investigation" style="display:flex;gap:10px;flex-wrap:wrap;">
            <input class="tl-input" style="flex:1.4;min-width:220px;" name="title" placeholder="Name this check (e.g., Suspicious Video Clip, Candidate Resume, Vendor Invoice)" required />
            <input class="tl-input" style="flex:1;min-width:160px;" name="description" placeholder="Optional note" />
            <button class="tl-btn tl-btn-primary" type="submit">Start Check</button>
          </form>
        </section>

        <section class="tl-card tl-span-4">
          <h2 style="margin:0 0 10px;font-size:16px;">Find Checks</h2>
          <form data-form="filter-investigations" style="display:flex;gap:8px;flex-wrap:wrap;">
            <input class="tl-input" style="flex:1;" name="q" value="${escapeHtml(state.filterQuery ?? '')}" placeholder="Search name or TL-code..." />
            <select class="tl-input" style="width:auto;" name="status">
              <option value="" ${!state.filterStatus ? 'selected' : ''}>All</option>
              <option value="open" ${state.filterStatus === 'open' ? 'selected' : ''}>Active</option>
              <option value="archived" ${state.filterStatus === 'archived' ? 'selected' : ''}>Archived</option>
            </select>
            <button class="tl-btn" type="submit">Search</button>
          </form>
        </section>

        <section class="tl-span-12">
          <h2 style="margin:0 0 12px;font-size:16px;">Your Checks (${state.investigations.length})</h2>
          <div class="tl-grid">${checkCards}</div>
        </section>

        ${selectedSection}
      </div>
    </main>
  `;
}
