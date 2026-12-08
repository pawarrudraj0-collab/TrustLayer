export const UI_PACKAGE_VERSION = '0.3.0' as const;

export const TRUSTLAYER_LIGHT_THEME = {
  background: '#f8fafc',
  surface: '#ffffff',
  surfaceMuted: '#f1f5f9',
  border: '#e2e8f0',
  textPrimary: '#0f172a',
  textSecondary: '#475569',
  accent: '#0f766e',
  accentHover: '#0d9488',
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
}
* { box-sizing: border-box; }
body {
  margin: 0;
  font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  background: var(--tl-bg);
  color: var(--tl-text);
  line-height: 1.5;
}
.tl-shell {
  max-width: 1120px;
  margin: 0 auto;
  padding: 32px 24px 64px;
}
.tl-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
  gap: 20px;
}
@keyframes tlFadeIn {
  from { opacity: 0; transform: translateY(4px); }
  to { opacity: 1; transform: translateY(0); }
}
.tl-card {
  background: var(--tl-surface);
  border: 1px solid var(--tl-border);
  border-radius: 12px;
  padding: 20px;
  animation: tlFadeIn 180ms ease-out;
  transition: transform 160ms ease, box-shadow 160ms ease, border-color 160ms ease;
}
.tl-card:hover {
  transform: translateY(-1px);
  box-shadow: 0 8px 24px rgba(15, 23, 42, 0.05);
  border-color: #cbd5e1;
}
.tl-btn {
  appearance: none;
  border: 1px solid var(--tl-border);
  background: var(--tl-surface);
  color: var(--tl-text);
  border-radius: 8px;
  padding: 8px 14px;
  font-size: 14px;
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
.tl-badge {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 600;
  background: ${TRUSTLAYER_LIGHT_THEME.badgeNeutralBg};
  color: ${TRUSTLAYER_LIGHT_THEME.badgeNeutralText};
}
.tl-input {
  width: 100%;
  padding: 9px 12px;
  border: 1px solid var(--tl-border);
  border-radius: 8px;
  background: #ffffff;
  color: var(--tl-text);
  font-size: 14px;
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
