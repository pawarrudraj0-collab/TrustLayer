import fs from 'node:fs';
import path from 'node:path';

export function parseDotEnvContent(content: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0) continue;

    const key = line.slice(0, eqIdx).trim();
    let value = line.slice(eqIdx + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (key) {
      result[key] = value;
    }
  }
  return result;
}

export function loadDotEnvFiles(
  startDir: string = process.cwd(),
  targetEnv: Record<string, string | undefined> = process.env,
): string[] {
  const loadedFiles: string[] = [];
  const candidates: string[] = [];

  let current = path.resolve(startDir);
  for (let i = 0; i < 4; i++) {
    candidates.push(path.join(current, '.env'));
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }

  for (const filePath of candidates) {
    if (!fs.existsSync(filePath)) continue;
    try {
      const content = fs.readFileSync(filePath, 'utf8');
      const parsed = parseDotEnvContent(content);
      for (const [k, v] of Object.entries(parsed)) {
        if (targetEnv[k] === undefined) {
          targetEnv[k] = v;
        }
      }
      loadedFiles.push(filePath);
    } catch {
      // Ignore unreadable .env files
    }
  }

  return loadedFiles;
}
