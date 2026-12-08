import type {
  ApiAssessment,
  ApiEvidenceItem,
  ApiEvidenceRelationship,
  ApiExtractedEntity,
  ApiFinding,
  ApiInvestigation,
} from '@trustlayer/api-client';
import { escapeHtml, LIGHT_MODE_STYLESHEET } from '@trustlayer/ui';

export interface WorkspaceViewState {
  investigations: ApiInvestigation[];
  selectedInvestigation: ApiInvestigation | null;
  evidenceItems: ApiEvidenceItem[];
  findings: ApiFinding[];
  entities?: ApiExtractedEntity[];
  relationships?: ApiEvidenceRelationship[];
  assessment: ApiAssessment | null;
  userEmail?: string | null;
  authConfigured?: boolean;
  statusMessage?: string;
}

export function renderInvestigationWorkspaceHtml(
  state: WorkspaceViewState,
): string {
  const investigationCards =
    state.investigations.length === 0
      ? '<p style="color:var(--tl-muted)">No investigations yet. Create one to begin.</p>'
      : state.investigations
          .map((inv) => {
            const isSelected = state.selectedInvestigation?.id === inv.id;
            return `
              <article class="tl-card" data-investigation-id="${escapeHtml(inv.id)}" style="${isSelected ? 'border-color: var(--tl-accent);' : ''}">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;">
                  <span class="tl-badge">${escapeHtml(inv.caseCode)}</span>
                  <span class="tl-badge">${escapeHtml(inv.status)}</span>
                </div>
                <h3 style="margin:0 0 6px;font-size:16px;">${escapeHtml(inv.title)}</h3>
                <p style="margin:0 0 12px;font-size:13px;color:var(--tl-muted);">
                  ${escapeHtml(inv.description ?? 'No description provided.')}
                </p>
                <button class="tl-btn" data-action="select-investigation" data-id="${escapeHtml(inv.id)}">
                  ${isSelected ? 'Selected' : 'Open Case'}
                </button>
              </article>
            `;
          })
          .join('');

  const evidenceRows =
    state.evidenceItems.length === 0
      ? '<p style="color:var(--tl-muted);font-size:14px;">No evidence uploaded for this investigation yet.</p>'
      : state.evidenceItems
          .map(
            (item) => `
            <div class="tl-card" style="padding:14px;">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
                <strong>${escapeHtml(item.displayName)}</strong>
                <span class="tl-badge">${escapeHtml(item.modality)} · ${escapeHtml(item.uploadStatus)}</span>
              </div>
              <div style="font-size:12px;color:var(--tl-muted);margin-top:6px;">
                ${escapeHtml(item.mimeType)} · ${item.byteSize} bytes
                ${item.sha256 ? ` · SHA-256: <code>${escapeHtml(item.sha256.slice(0, 16))}...</code>` : ''}
              </div>
            </div>
          `,
          )
          .join('');

  const findingCards =
    state.findings.length === 0
      ? '<p style="color:var(--tl-muted);font-size:14px;">Run analysis on uploaded image or document evidence to inspect epistemic findings.</p>'
      : state.findings
          .map(
            (f) => `
            <article class="tl-card" style="padding:16px;">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;">
                <span class="tl-badge">${escapeHtml(f.epistemicLevel)}</span>
                <code style="font-size:12px;color:var(--tl-muted);">${escapeHtml(f.findingCode)}</code>
              </div>
              <p style="margin:0 0 8px;font-size:14px;">${escapeHtml(f.summary)}</p>
              ${
                f.limitations.length > 0
                  ? `<div style="font-size:12px;color:var(--tl-muted);background:var(--tl-surface-muted);padding:8px 10px;border-radius:8px;">
                      <strong>Limitations:</strong> ${escapeHtml(f.limitations.join(' '))}
                    </div>`
                  : ''
              }
            </article>
          `,
          )
          .join('');

  const assessmentBanner = state.assessment
    ? `
      <div class="tl-card" style="margin-bottom:16px;">
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
          <span class="tl-badge">Verdict: ${escapeHtml(state.assessment.trustVerdict)}</span>
          <span class="tl-badge">Coordination: ${escapeHtml(state.assessment.coordinatedSyntheticStatus)}</span>
        </div>
        <p style="margin:0;font-size:14px;">${escapeHtml(state.assessment.rationale)}</p>
      </div>
    `
    : '';

  const authBar = state.userEmail
    ? `
      <section class="tl-card" style="margin-bottom:20px;display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;">
        <div style="font-size:14px;">
          Signed in as <strong>${escapeHtml(state.userEmail)}</strong>
        </div>
        <button class="tl-btn" data-action="sign-out">Sign Out</button>
      </section>
    `
    : `
      <section class="tl-card" style="margin-bottom:20px;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:10px;flex-wrap:wrap;">
          <h2 style="margin:0;font-size:15px;">Investigator Session</h2>
          <span class="tl-badge">${state.authConfigured === false ? 'Supabase Auth Not Configured' : 'Sign In Required'}</span>
        </div>
        <form data-form="auth-login" style="display:flex;gap:10px;flex-wrap:wrap;">
          <input class="tl-input" style="flex:1;min-width:200px;" type="email" name="email" placeholder="you@organization.org" required />
          <input class="tl-input" style="flex:1;min-width:180px;" type="password" name="password" placeholder="Password" required />
          <button class="tl-btn tl-btn-primary" type="submit" data-auth-mode="signin">Sign In</button>
          <button class="tl-btn" type="button" data-action="auth-signup">Sign Up</button>
        </form>
      </section>
    `;

  return `
    <style>${LIGHT_MODE_STYLESHEET}</style>
    <main class="tl-shell">
      <header style="display:flex;justify-content:space-between;align-items:flex-end;gap:16px;margin-bottom:28px;border-bottom:1px solid var(--tl-border);padding-bottom:16px;">
        <div>
          <span class="tl-badge" style="margin-bottom:8px;">Project TrustLayer · Light Workspace</span>
          <h1 style="margin:0;font-size:24px;font-weight:700;">Evidence & Epistemic Workspace</h1>
        </div>
        ${state.statusMessage ? `<span class="tl-badge">${escapeHtml(state.statusMessage)}</span>` : ''}
      </header>

      ${authBar}

      <section class="tl-card" style="margin-bottom:24px;">
        <h2 style="margin:0 0 12px;font-size:16px;">Create Investigation</h2>
        <form data-form="create-investigation" style="display:flex;gap:12px;flex-wrap:wrap;">
          <input class="tl-input" style="flex:1;min-width:220px;" name="title" placeholder="Investigation title (e.g., Invoice & Photo Review)" required />
          <input class="tl-input" style="flex:1;min-width:220px;" name="description" placeholder="Optional scope note" />
          <button class="tl-btn tl-btn-primary" type="submit">Create Case</button>
        </form>
      </section>

      <section style="margin-bottom:28px;">
        <h2 style="margin:0 0 12px;font-size:16px;">Investigations</h2>
        <div class="tl-grid">${investigationCards}</div>
      </section>

      ${
        state.selectedInvestigation
          ? `
        <section class="tl-card" style="margin-bottom:24px;">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;margin-bottom:16px;">
            <div>
              <span class="tl-badge">${escapeHtml(state.selectedInvestigation.caseCode)}</span>
              <h2 style="margin:6px 0 0;font-size:18px;">${escapeHtml(state.selectedInvestigation.title)}</h2>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <button class="tl-btn tl-btn-primary" data-action="trigger-analysis">Run Multi-Modal Analysis</button>
              <button class="tl-btn" data-action="trigger-correlation">Correlate Evidence</button>
              <button class="tl-btn" data-action="export-report" data-format="json">Export JSON</button>
              <button class="tl-btn" data-action="export-report" data-format="pdf">Export PDF</button>
            </div>
          </div>

          <form data-form="upload-evidence" style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;padding:12px;background:var(--tl-surface-muted);border-radius:8px;margin-bottom:16px;">
            <select class="tl-input" style="width:auto;" name="modality">
              <option value="image">Image</option>
              <option value="audio">Audio</option>
              <option value="video">Video</option>
              <option value="document">Document (PDF)</option>
              <option value="text">Text</option>
            </select>
            <input class="tl-input" style="flex:1;min-width:220px;" type="file" name="file" required />
            <button class="tl-btn tl-btn-primary" type="submit">Upload Evidence</button>
          </form>

          <h3 style="margin:0 0 10px;font-size:15px;">Evidence Items</h3>
          <div class="tl-grid" style="margin-bottom:20px;">${evidenceRows}</div>

          <h3 style="margin:0 0 10px;font-size:15px;">Cross-Evidence Graph (${(state.entities ?? []).length} entities · ${(state.relationships ?? []).length} links)</h3>
          <div class="tl-grid" style="margin-bottom:20px;">
            ${
              (state.relationships ?? []).length === 0
                ? '<p style="color:var(--tl-muted);font-size:14px;">No cross-evidence relationships derived yet.</p>'
                : (state.relationships ?? [])
                    .map(
                      (rel) => `
                  <div class="tl-card" style="padding:14px;">
                    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
                      <span class="tl-badge">${escapeHtml(rel.relationshipType)}</span>
                      <span class="tl-badge">${escapeHtml(rel.epistemicLevel)}</span>
                    </div>
                    <div style="font-size:12px;color:var(--tl-muted);margin-top:8px;">
                      <code>${escapeHtml(rel.sourceNodeId.slice(0, 8))}</code> → <code>${escapeHtml(rel.targetNodeId.slice(0, 8))}</code>
                    </div>
                  </div>
                `,
                    )
                    .join('')
            }
          </div>

          <h3 style="margin:0 0 10px;font-size:15px;">Epistemic Findings & Limitations</h3>
          ${assessmentBanner}
          <div class="tl-grid">${findingCards}</div>
        </section>
      `
          : ''
      }
    </main>
  `;
}
