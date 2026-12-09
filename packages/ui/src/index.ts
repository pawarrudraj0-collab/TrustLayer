export const UI_PACKAGE_VERSION = '0.5.0' as const;

export const TRUSTLAYER_LIGHT_THEME = {
  background: '#f8fafc',
  surface: '#ffffff',
  surfaceMuted: '#f1f5f9',
  border: '#e2e8f0',
  textPrimary: '#0f172a',
  textSecondary: '#475569',
  accent: '#0f766e',
  accentHover: '#0d9488',
  accentSoft: '#f0fdfa',
  accentBorder: '#99f6e4',
  proAccent: '#4338ca',
  proSoft: '#eef2ff',
  proBorder: '#c7d2fe',
  cautionBg: '#fffbeb',
  cautionBorder: '#fde68a',
  cautionText: '#92400e',
  danger: '#be123c',
  dangerBg: '#fff1f2',
  badgeNeutralBg: '#f1f5f9',
  badgeNeutralText: '#334155',
} as const;

export const LIGHT_MODE_STYLESHEET = `
:root {
  color-scheme: light;
  --tl-bg: ${TRUSTLAYER_LIGHT_THEME.background};
  --tl-surface: ${TRUSTLAYER_LIGHT_THEME.surface};
  --tl-surface-muted: ${TRUSTLAYER_LIGHT_THEME.surfaceMuted};
  --tl-border: ${TRUSTLAYER_LIGHT_THEME.border};
  --tl-text: ${TRUSTLAYER_LIGHT_THEME.textPrimary};
  --tl-muted: ${TRUSTLAYER_LIGHT_THEME.textSecondary};
  --tl-accent: ${TRUSTLAYER_LIGHT_THEME.accent};
  --tl-accent-hover: ${TRUSTLAYER_LIGHT_THEME.accentHover};
  --tl-accent-soft: ${TRUSTLAYER_LIGHT_THEME.accentSoft};
  --tl-accent-border: ${TRUSTLAYER_LIGHT_THEME.accentBorder};
  --tl-pro-accent: ${TRUSTLAYER_LIGHT_THEME.proAccent};
  --tl-pro-soft: ${TRUSTLAYER_LIGHT_THEME.proSoft};
  --tl-pro-border: ${TRUSTLAYER_LIGHT_THEME.proBorder};
  --tl-caution-bg: ${TRUSTLAYER_LIGHT_THEME.cautionBg};
  --tl-caution-border: ${TRUSTLAYER_LIGHT_THEME.cautionBorder};
  --tl-caution-text: ${TRUSTLAYER_LIGHT_THEME.cautionText};
  --tl-danger: ${TRUSTLAYER_LIGHT_THEME.danger};
  --tl-danger-bg: ${TRUSTLAYER_LIGHT_THEME.dangerBg};
}
* { box-sizing: border-box; }
body {
  margin: 0;
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", Inter, "Segoe UI", Roboto, sans-serif;
  background: var(--tl-bg);
  color: var(--tl-text);
  line-height: 1.5;
  -webkit-font-smoothing: antialiased;
}
@keyframes tlFadeIn {
  from { opacity: 0; transform: translateY(4px); }
  to { opacity: 1; transform: translateY(0); }
}
.tl-shell {
  max-width: 1200px;
  margin: 0 auto;
  padding: 28px 24px 72px;
}
.tl-bento {
  display: grid;
  grid-template-columns: repeat(12, minmax(0, 1fr));
  gap: 18px;
}
.tl-span-12 { grid-column: span 12; }
.tl-span-8 { grid-column: span 8; }
.tl-span-6 { grid-column: span 6; }
.tl-span-4 { grid-column: span 4; }
@media (max-width: 900px) {
  .tl-span-8, .tl-span-6, .tl-span-4 { grid-column: span 12; }
}
.tl-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
  gap: 16px;
}
.tl-card {
  background: var(--tl-surface);
  border: 1px solid var(--tl-border);
  border-radius: 14px;
  padding: 20px;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.03);
  animation: tlFadeIn 180ms ease-out;
  transition: transform 160ms ease, box-shadow 160ms ease, border-color 160ms ease;
}
.tl-card:hover {
  transform: translateY(-1px);
  box-shadow: 0 10px 26px rgba(15, 23, 42, 0.06);
  border-color: #cbd5e1;
}
.tl-btn {
  appearance: none;
  border: 1px solid var(--tl-border);
  background: var(--tl-surface);
  color: var(--tl-text);
  border-radius: 9px;
  padding: 8px 14px;
  font-size: 13.5px;
  font-weight: 500;
  cursor: pointer;
  transition: background-color 150ms ease, border-color 150ms ease, transform 120ms ease;
}
.tl-btn:hover { background: var(--tl-surface-muted); }
.tl-btn-primary {
  background: var(--tl-accent);
  border-color: var(--tl-accent);
  color: #ffffff;
}
.tl-btn-primary:hover { background: var(--tl-accent-hover); }
.tl-btn-danger {
  background: var(--tl-danger-bg);
  border-color: #fecdd3;
  color: var(--tl-danger);
}
.tl-btn-danger:hover { background: #ffe4e6; }
.tl-badge {
  display: inline-flex;
  align-items: center;
  padding: 3px 9px;
  border-radius: 999px;
  font-size: 11.5px;
  font-weight: 600;
  background: ${TRUSTLAYER_LIGHT_THEME.badgeNeutralBg};
  color: ${TRUSTLAYER_LIGHT_THEME.badgeNeutralText};
}
.tl-input {
  width: 100%;
  padding: 9px 12px;
  border: 1px solid var(--tl-border);
  border-radius: 9px;
  background: #ffffff;
  color: var(--tl-text);
  font-size: 13.5px;
}
.tl-meter {
  width: 100%;
  height: 6px;
  border-radius: 999px;
  background: var(--tl-surface-muted);
  overflow: hidden;
  margin-top: 6px;
}
.tl-meter-fill {
  height: 100%;
  background: var(--tl-accent);
  border-radius: 999px;
  transition: width 240ms ease;
}
.tl-dropzone {
  border: 1.5px dashed #cbd5e1;
  border-radius: 14px;
  padding: 20px;
  background: var(--tl-surface-muted);
  transition: border-color 160ms ease, background-color 160ms ease;
}
.tl-dropzone.is-dragover {
  border-color: var(--tl-accent);
  background: var(--tl-accent-soft);
}
.tl-topbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 16px;
  margin-bottom: 24px;
  padding-bottom: 16px;
  border-bottom: 1px solid var(--tl-border);
  flex-wrap: wrap;
}
.tl-mode-switch {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px;
  background: var(--tl-surface-muted);
  border: 1px solid var(--tl-border);
  border-radius: 11px;
}
.tl-mode-pill {
  appearance: none;
  border: 1px solid transparent;
  background: transparent;
  color: var(--tl-muted);
  border-radius: 8px;
  padding: 6px 12px;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  transition: background-color 150ms ease, color 150ms ease, box-shadow 150ms ease;
}
.tl-mode-pill.is-active {
  background: var(--tl-surface);
  color: var(--tl-text);
  border-color: var(--tl-border);
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.05);
}
.tl-mode-pill.is-active-pro {
  background: var(--tl-pro-soft);
  color: var(--tl-pro-accent);
  border-color: var(--tl-pro-border);
  box-shadow: 0 1px 2px rgba(67, 56, 202, 0.08);
}
.tl-btn-google {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  background: #ffffff;
  color: var(--tl-text);
  border: 1px solid #cbd5e1;
  font-weight: 600;
}
.tl-btn-google:hover {
  background: var(--tl-surface-muted);
  border-color: #94a3b8;
}
.tl-btn-pro {
  background: var(--tl-pro-soft);
  border-color: var(--tl-pro-border);
  color: var(--tl-pro-accent);
  font-weight: 600;
}
.tl-btn-pro:hover {
  background: #e0e7ff;
}
.tl-badge-accent {
  background: var(--tl-accent-soft);
  color: var(--tl-accent);
  border: 1px solid var(--tl-accent-border);
}
.tl-badge-pro {
  background: var(--tl-pro-soft);
  color: var(--tl-pro-accent);
  border: 1px solid var(--tl-pro-border);
}
.tl-steps-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.tl-step-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 11px;
  border-radius: 999px;
  background: var(--tl-surface);
  border: 1px solid var(--tl-border);
  font-size: 12.5px;
  font-weight: 500;
  color: var(--tl-text);
}
.tl-step-num {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  border-radius: 999px;
  background: var(--tl-accent-soft);
  color: var(--tl-accent);
  font-size: 11px;
  font-weight: 700;
}
.tl-callout-honest {
  background: var(--tl-caution-bg);
  border: 1px solid var(--tl-caution-border);
  color: var(--tl-caution-text);
  border-radius: 12px;
  padding: 14px 16px;
  font-size: 13px;
}
.tl-transcript {
  font-size: 13px;
  background: var(--tl-surface-muted);
  padding: 10px 12px;
  border-radius: 9px;
  margin-bottom: 8px;
  border: 1px solid var(--tl-border);
}
.tl-banner {
  padding: 11px 14px;
  border-radius: 10px;
  font-size: 13.5px;
  border: 1px solid var(--tl-border);
  background: var(--tl-surface);
}
.tl-banner-info {
  background: var(--tl-accent-soft);
  border-color: var(--tl-accent-border);
  color: var(--tl-accent);
}
.tl-banner-warning {
  background: var(--tl-caution-bg);
  border-color: var(--tl-caution-border);
  color: var(--tl-caution-text);
}
.tl-modal-backdrop {
  position: fixed;
  inset: 0;
  background: rgba(248, 250, 252, 0.84);
  backdrop-filter: blur(4px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
  z-index: 50;
}
.tl-modal {
  width: 100%;
  max-width: 620px;
  background: var(--tl-surface);
  border: 1px solid var(--tl-border);
  border-radius: 16px;
  padding: 24px;
  box-shadow: 0 20px 48px rgba(15, 23, 42, 0.12);
  animation: tlFadeIn 180ms ease-out;
}
`;

export interface EpistemicDisplayMeta {
  plainTitle: string;
  plainSubtitle: string;
  technicalTag: string;
}

const EPISTEMIC_DISPLAY_MAP: Record<string, EpistemicDisplayMeta> = {
  OBSERVED_FACT: {
    plainTitle: 'Verified File Fact',
    plainSubtitle: 'Directly observed inside file headers, bytes, or structure',
    technicalTag: 'OBSERVED_FACT',
  },
  DETECTOR_SIGNAL: {
    plainTitle: 'AI & Editing Signal',
    plainSubtitle: 'Heuristic or statistical clue — interpret alongside context',
    technicalTag: 'DETECTOR_SIGNAL',
  },
  DERIVED_RELATION: {
    plainTitle: 'Cross-File Connection',
    plainSubtitle: 'Relationship inferred across two or more uploaded items',
    technicalTag: 'DERIVED_RELATION',
  },
  HYPOTHESIS: {
    plainTitle: 'Working Hypothesis',
    plainSubtitle: 'Tentative interpretation requiring human judgment',
    technicalTag: 'HYPOTHESIS',
  },
  HUMAN_ANNOTATION: {
    plainTitle: 'Reviewer Note',
    plainSubtitle: 'Recorded directly by a human reviewer',
    technicalTag: 'HUMAN_ANNOTATION',
  },
};

/**
 * Maps internal epistemic levels to plain-English labels while retaining
 * the underlying technical tag for audit clarity.
 */
export function formatEpistemicDisplay(level: string): EpistemicDisplayMeta {
  return (
    EPISTEMIC_DISPLAY_MAP[level] ?? {
      plainTitle: level,
      plainSubtitle: 'Recorded finding',
      technicalTag: level,
    }
  );
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
