import fs from 'node:fs';
import path from 'node:path';
import type { SubtitleTrack } from '../shared/types';
import { srtToVtt } from '../shared/subtitles';

export { srtToVtt };

export function looksLikeSubtitleFile(filePath: string): boolean {
  const ext = path.extname(filePath).toLowerCase();
  return ext === '.vtt' || ext === '.srt';
}

export function languageLabel(code: string): string {
  const c = code.toLowerCase().replace('_', '-');
  if (c.startsWith('pt-br') || c === 'pt') return c === 'pt' ? 'Português' : 'Português (Brasil)';
  if (c.startsWith('pt-pt')) return 'Português (Portugal)';
  if (c.startsWith('en')) return 'English';
  if (c.startsWith('es')) return 'Español';
  if (c.startsWith('ja')) return '日本語';
  if (c.startsWith('fr')) return 'Français';
  if (c.startsWith('de')) return 'Deutsch';
  if (c.startsWith('it')) return 'Italiano';
  return code.toUpperCase();
}

export function guessLanguageFromFilename(fileName: string): string {
  const lower = fileName.toLowerCase();
  const known = ['pt-br', 'pt-br', 'pt', 'en', 'en-us', 'es', 'es-es', 'ja', 'fr', 'de', 'it'];
  const tokens = lower.replace(/\.[a-z0-9]+$/, '').split(/[.\-_\s]+/);
  for (const token of tokens) {
    const t = token === 'br' || token === 'ptbr' ? 'pt-br' : token;
    if (known.includes(t)) return t === 'ptbr' ? 'pt-br' : t;
  }
  if (lower.includes('portug')) return 'pt-BR';
  if (lower.includes('english')) return 'en';
  if (lower.includes('espanol') || lower.includes('español')) return 'es';
  return 'pt-BR';
}

export function makeLocalSubtitleTrack(filePath: string): SubtitleTrack {
  const stat = fs.statSync(filePath);
  if (stat.size > 8 * 1024 * 1024) throw new Error('Arquivo de legenda muito grande (limite de 8 MB).');
  const raw = fs.readFileSync(filePath, 'utf8');
  const content = srtToVtt(raw);
  if (!content.includes('-->')) throw new Error('O arquivo selecionado não parece ser uma legenda VTT ou SRT válida.');
  const lang = guessLanguageFromFilename(path.basename(filePath));
  return {
    id: `local-${Date.now()}`,
    label: `${languageLabel(lang)} (arquivo local)`,
    lang,
    content,
    source: 'local',
  };
}
