/** Converte SRT (ou texto com timestamps) para WebVTT. Se já for WebVTT, devolve normalizado. */
export function srtToVtt(input: string): string {
  let text = String(input ?? '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  if (/^\s*WEBVTT/.test(text)) return text;
  // Converte vírgula decimal dos timestamps para ponto
  text = text.replace(/(\d{1,2}:\d{2}:\d{2}),(\d{1,3})/g, '$1.$2');
  text = text.replace(/(\d{2}:\d{2}),(\d{1,3})/g, '00:$1.$2');
  // Remove numeração de cue do SRT (linhas somente numéricas antes de um timestamp)
  const blocks = text
    .split(/\n{2,}/)
    .map((block) => {
      const lines = block.split('\n').filter((l) => l.trim() !== '');
      if (lines.length && /^\d+$/.test(lines[0].trim()) && lines[1]?.includes('-->')) lines.shift();
      return lines.join('\n');
    })
    .filter((b) => b.includes('-->'));
  return `WEBVTT\n\n${blocks.join('\n\n')}\n`;
}

/** Reconhece arquivos de legenda aceitos pelo player (SRT e WebVTT). */
export function isSubtitleFilename(name: string): boolean {
  return /\.(srt|vtt)$/i.test(String(name ?? '').trim());
}

/** Converte o conteúdo conforme a extensão do arquivo (SRT → WebVTT; VTT normalizado). */
export function subtitleTextToVtt(filename: string, content: string): string {
  const text = String(content ?? '');
  if (/\.vtt$/i.test(filename)) return srtToVtt(text);
  return srtToVtt(text);
}

export function isVttContent(text: string): boolean {
  return /^\s*WEBVTT/.test(String(text ?? '').replace(/^\uFEFF/, ''));
}
