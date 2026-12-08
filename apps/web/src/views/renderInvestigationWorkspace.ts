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
import { escapeHtml, LIGHT_MODE_STYLESHEET } from '@trustlayer/ui';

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
  authConfigured?: boolean;
  statusMessage?: string;
}

export function renderInvestigationWorkspaceHtml(
  state: WorkspaceViewState,
): string {
  const authBar = state.userEmail
    ? `
      <section class="tl-card tl-span-12" style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;">
        <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;">
          <span class="tl-badge">Session Active</span>
          <span style="font-size:14px;">Signed in as <strong>${escapeHtml(state.userEmail)}</strong></span>
        </div>
        <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;">
          <label style="display:inline-flex;align-items:center;gap:6px;font-size:13px;color:var(--tl-muted);cursor:pointer;">
            <input type="checkbox" data-action="toggle-account-consent" ${state.accountExternalConsent ? 'checked' : ''} />
            Account External Inference Opt-In
          </label>
          <button class="tl-btn" data-action="sign-out">Sign Out</button>
        </div>
      </section>
    `
    : `
      <section class="tl-card tl-span-12">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:10px;flex-wrap:wrap;">
          <h2 style="margin:0;font-size:15px;">Investigator Session</h2>
          <span class="tl-badge">${state.authConfigured === false ? 'Supabase Auth Not Configured' : 'Sign In Required'}</span>
        </div>
        <form data-form="auth-login" style="display:flex;gap:10px;flex-wrap:wrap;">
          <input class="tl-input" style="flex:1;min-width:200px;" type="email" name="email" placeholder="you@organization.org" required />
          <input class="tl-input" style="flex:1;min-width:180px;" type="password" name="password" placeholder="Password" required />
          <button class="tl-btn tl-btn-primary" type="submit">Sign In</button>
          <button class="tl-btn" type="button" data-action="auth-signup">Sign Up</button>
        </form>
      </section>
    `;

  const investigationCards =
    state.investigations.length === 0
      ? '<p style="color:var(--tl-muted);margin:0;">No investigations match the current filter.</p>'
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
      ? '<p style="color:var(--tl-muted);font-size:14px;margin:0;">No evidence uploaded for this investigation yet.</p>'
      : state.evidenceItems
          .map(
            (item) => `
            <div class="tl-card" style="padding:14px;">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
                <strong style="font-size:14px;">${escapeHtml(item.displayName)}</strong>
                <div style="display:flex;gap:6px;align-items:center;">
                  <span class="tl-badge">${escapeHtml(item.modality)} · ${escapeHtml(item.uploadStatus)}</span>
                  <button class="tl-btn tl-btn-danger" style="padding:4px 8px;font-size:12px;" data-action="delete-evidence" data-id="${escapeHtml(item.id)}">Delete</button>
                </div>
              </div>
              <div style="font-size:12px;color:var(--tl-muted);margin-top:6px;">
                ${escapeHtml(item.mimeType)} · ${item.byteSize} bytes
                ${item.sha256 ? ` · SHA-256: <code>${escapeHtml(item.sha256.slice(0, 16))}...</code>` : ''}
              </div>
            </div>
          `,
          )
          .join('');

  const evidenceById = new Map(state.evidenceItems.map((e) => [e.id, e]));
  const activeClassFilter = state.findingFilterClass ?? 'ALL';
  const activeModalityFilter = state.findingFilterModality ?? 'ALL';

  const filteredFindings = state.findings.filter((f) => {
    if (activeClassFilter !== 'ALL' && f.epistemicLevel !== activeClassFilter) {
      return false;
    }
    if (activeModalityFilter !== 'ALL') {
      const ev = f.evidenceItemId ? evidenceById.get(f.evidenceItemId) : undefined;
      if (!ev || ev.modality !== activeModalityFilter) return false;
    }
    return true;
  });

  const findingFilterPills = `
    <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px;">
      ${(['ALL', 'OBSERVED_FACT', 'DETECTOR_SIGNAL', 'DERIVED_RELATION', 'HYPOTHESIS'] as const)
        .map(
          (cls) => `
        <button type="button" class="tl-btn ${activeClassFilter === cls ? 'tl-btn-primary' : ''}" style="padding:4px 10px;font-size:12px;" data-action="filter-finding-class" data-value="${cls}">
          ${cls}
        </button>
      `,
        )
        .join('')}
      ${(['ALL', 'image', 'audio', 'video', 'document', 'text'] as const)
        .map(
          (mod) => `
        <button type="button" class="tl-btn ${activeModalityFilter === mod ? 'tl-btn-primary' : ''}" style="padding:4px 10px;font-size:12px;" data-action="filter-finding-modality" data-value="${mod}">
          ${mod === 'ALL' ? 'All Modalities' : mod}
        </button>
      `,
        )
        .join('')}
    </div>
  `;

  const findingGroups = (
    ['OBSERVED_FACT', 'DETECTOR_SIGNAL', 'DERIVED_RELATION', 'HYPOTHESIS'] as const
  )
    .map((level) => {
      const items = filteredFindings.filter((f) => f.epistemicLevel === level);
      if (items.length === 0) return '';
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
                <div style="display:flex;gap:6px;align-items:center;">
                  <span class="tl-badge">${escapeHtml(f.epistemicLevel)}</span>
                  ${extProvider ? `<span class="tl-badge">${escapeHtml(extProvider)}</span>` : ''}
                </div>
                <code style="font-size:12px;color:var(--tl-muted);">${escapeHtml(f.findingCode)}</code>
              </div>
              <p style="margin:0 0 8px;font-size:14px;">${escapeHtml(f.summary)}</p>
              ${
                transcriptText
                  ? `<div style="font-size:13px;background:var(--tl-surface-muted);padding:10px 12px;border-radius:8px;margin-bottom:8px;border:1px solid var(--tl-border);">
                      <strong>Transcript (${escapeHtml(transcriptLang)}):</strong> &ldquo;${escapeHtml(transcriptText)}&rdquo;
                    </div>`
                  : ''
              }
              ${
                pct !== null
                  ? `<div style="font-size:12px;color:var(--tl-muted);margin-bottom:8px;">
                      Signal Confidence: ${pct}%
                      <div class="tl-meter"><div class="tl-meter-fill" style="width:${pct}%;"></div></div>
                    </div>`
                  : ''
              }
              ${
                f.limitations.length > 0
                  ? `<div style="font-size:12px;color:var(--tl-muted);background:var(--tl-surface-muted);padding:8px 10px;border-radius:8px;">
                      <strong>Limitations:</strong> ${escapeHtml(f.limitations.join(' '))}
                    </div>`
                  : ''
              }
            </article>
          `;
        })
        .join('');
      return `
        <div style="margin-bottom:16px;">
          <h4 style="margin:0 0 8px;font-size:13px;text-transform:uppercase;letter-spacing:0.04em;color:var(--tl-muted);">${escapeHtml(level)} (${items.length})</h4>
          <div class="tl-grid">${cards}</div>
        </div>
      `;
    })
    .join('');

  const assessmentBanner = state.assessment
    ? `
      <div class="tl-card" style="margin-bottom:16px;background:var(--tl-surface-muted);">
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
          <span class="tl-badge">Verdict: ${escapeHtml(state.assessment.trustVerdict)}</span>
          <span class="tl-badge">Coordination: ${escapeHtml(state.assessment.coordinatedSyntheticStatus)}</span>
        </div>
        <p style="margin:0;font-size:14px;">${escapeHtml(state.assessment.rationale)}</p>
      </div>
    `
    : '';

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
    <style>${LIGHT_MODE_STYLESHEET}</style>
    <main class="tl-shell">
      <header style="display:flex;justify-content:space-between;align-items:flex-end;gap:16px;margin-bottom:24px;border-bottom:1px solid var(--tl-border);padding-bottom:16px;flex-wrap:wrap;">
        <div>
          <span class="tl-badge" style="margin-bottom:8px;">Project TrustLayer · Light Workspace</span>
          <h1 style="margin:0;font-size:24px;font-weight:700;">Evidence &amp; Epistemic Workspace</h1>
        </div>
        ${state.statusMessage ? `<span class="tl-badge">${escapeHtml(state.statusMessage)}</span>` : ''}
      </header>

      <div class="tl-bento">
        ${authBar}

        <section class="tl-card tl-span-8">
          <h2 style="margin:0 0 12px;font-size:16px;">Create Investigation</h2>
          <form data-form="create-investigation" style="display:flex;gap:10px;flex-wrap:wrap;">
            <input class="tl-input" style="flex:1;min-width:180px;" name="title" placeholder="Investigation title" required />
            <input class="tl-input" style="flex:1;min-width:180px;" name="description" placeholder="Optional scope note" />
            <button class="tl-btn tl-btn-primary" type="submit">Create Case</button>
          </form>
        </section>

        <section class="tl-card tl-span-4">
          <h2 style="margin:0 0 12px;font-size:16px;">Search &amp; Filter</h2>
          <form data-form="filter-investigations" style="display:flex;gap:8px;flex-wrap:wrap;">
            <input class="tl-input" style="flex:1;" name="q" value="${escapeHtml(state.filterQuery ?? '')}" placeholder="Search title or TL-code..." />
            <select class="tl-input" style="width:auto;" name="status">
              <option value="" ${!state.filterStatus ? 'selected' : ''}>All</option>
              <option value="open" ${state.filterStatus === 'open' ? 'selected' : ''}>Active</option>
              <option value="archived" ${state.filterStatus === 'archived' ? 'selected' : ''}>Archived</option>
            </select>
            <button class="tl-btn" type="submit">Filter</button>
          </form>
        </section>

        <section class="tl-span-12">
          <h2 style="margin:0 0 12px;font-size:16px;">Investigations</h2>
          <div class="tl-grid">${investigationCards}</div>
        </section>

        ${
          state.selectedInvestigation
            ? `
          <section class="tl-card tl-span-8">
            <div style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:12px;margin-bottom:16px;">
              <div>
                <span class="tl-badge">${escapeHtml(state.selectedInvestigation.caseCode)} · ${escapeHtml(state.selectedInvestigation.status)}</span>
                <h2 style="margin:6px 0 0;font-size:19px;">${escapeHtml(state.selectedInvestigation.title)}</h2>
              </div>
              <div style="display:flex;gap:8px;flex-wrap:wrap;">
                <button class="tl-btn tl-btn-primary" data-action="trigger-analysis">Run Multi-Modal Analysis</button>
                <button class="tl-btn" data-action="trigger-correlation">Correlate Evidence</button>
                <button class="tl-btn tl-btn-danger" data-action="delete-investigation">Delete Case</button>
              </div>
            </div>

            <form data-form="edit-investigation" style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:16px;padding:12px;background:var(--tl-surface-muted);border-radius:10px;">
              <input class="tl-input" style="flex:1;min-width:180px;" name="title" value="${escapeHtml(state.selectedInvestigation.title)}" />
              <select class="tl-input" style="width:auto;" name="status">
                <option value="active" ${state.selectedInvestigation.status === 'open' ? 'selected' : ''}>Active</option>
                <option value="archived" ${state.selectedInvestigation.status === 'archived' ? 'selected' : ''}>Archived</option>
              </select>
              <label style="display:inline-flex;align-items:center;gap:6px;font-size:12.5px;color:var(--tl-muted);">
                <input type="checkbox" name="externalInferenceEnabled" ${state.selectedInvestigation.allowExternalInference ? 'checked' : ''} />
                External Inference
              </label>
              <button class="tl-btn" type="submit">Save Changes</button>
            </form>

            <form data-form="upload-evidence" class="tl-dropzone" style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:16px;">
              <select class="tl-input" style="width:auto;" name="modality">
                <option value="auto">Auto-detect MIME</option>
                <option value="image">Image</option>
                <option value="audio">Audio</option>
                <option value="video">Video</option>
                <option value="document">Document (PDF)</option>
                <option value="text">Text</option>
              </select>
              <input class="tl-input" style="flex:1;min-width:200px;" type="file" name="file" required />
              <button class="tl-btn tl-btn-primary" type="submit">Upload Evidence</button>
            </form>

            <h3 style="margin:0 0 10px;font-size:15px;">Evidence Items (${state.evidenceItems.length})</h3>
            <div class="tl-grid" style="margin-bottom:20px;">${evidenceRows}</div>

            <h3 style="margin:0 0 10px;font-size:15px;">Epistemic Findings &amp; Limitations</h3>
            ${assessmentBanner}
            ${findingFilterPills}
            ${findingGroups || '<p style="color:var(--tl-muted);font-size:14px;">Run analysis to inspect grounded epistemic findings.</p>'}
          </section>

          <aside class="tl-span-4" style="display:flex;flex-direction:column;gap:18px;">
            <section class="tl-card">
              <h3 style="margin:0 0 10px;font-size:15px;">Report Export</h3>
              <div style="display:flex;gap:8px;flex-wrap:wrap;">
                <button class="tl-btn" data-action="export-report" data-format="json">Export JSON</button>
                <button class="tl-btn tl-btn-primary" data-action="export-report" data-format="pdf">Export PDF</button>
              </div>
            </section>

            <section class="tl-card">
              <h3 style="margin:0 0 10px;font-size:15px;">Cross-Evidence Graph (${(state.entities ?? []).length} entities · ${(state.relationships ?? []).length} links)</h3>
              <div style="display:flex;flex-direction:column;gap:8px;">
                ${
                  (state.relationships ?? []).length === 0
                    ? '<p style="color:var(--tl-muted);font-size:13px;margin:0;">No cross-evidence links derived yet.</p>'
                    : (state.relationships ?? [])
                        .map(
                          (rel) => `
                        <div style="padding:10px;border:1px solid var(--tl-border);border-radius:8px;font-size:12.5px;">
                          <div style="display:flex;justify-content:space-between;gap:6px;margin-bottom:4px;">
                            <span class="tl-badge">${escapeHtml(rel.relationshipType)}</span>
                            <span class="tl-badge">${escapeHtml(rel.epistemicLevel)}</span>
                          </div>
                          <code>${escapeHtml(rel.sourceNodeId.slice(0, 8))}</code> → <code>${escapeHtml(rel.targetNodeId.slice(0, 8))}</code>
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
          </aside>
        `
            : ''
        }
      </div>
    </main>
  `;
}
