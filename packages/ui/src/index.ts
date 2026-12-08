export const UI_PACKAGE_VERSION = '0.4.0' as const;

export const TRUSTLAYER_LIGHT_THEME = {
  background: '#f8fafc',
  surface: '#ffffff',
  surfaceMuted: '#f1f5f9',
  border: '#e2e8f0',
  textPrimary: '#0f172a',
  textSecondary: '#475569',
  accent: '#0f766e',
  accentHover: '#0d9488',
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
  border-radius: 12px;
  padding: 16px;
  background: var(--tl-surface-muted);
  transition: border-color 160ms ease, background-color 160ms ease;
}
.tl-dropzone.is-dragover {
  border-color: var(--tl-accent);
  background: #f0fdfa;
}
`;

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
