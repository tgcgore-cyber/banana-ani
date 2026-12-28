/** Utilitários da janela compacta (mini player). */
export function isMiniPlayerWindow(): boolean {
  try {
    const hash = window.location.hash || '';
    const queryIndex = hash.indexOf('?');
    if (queryIndex < 0) return false;
    return new URLSearchParams(hash.slice(queryIndex + 1)).get('mini') === '1';
  } catch {
    return false;
  }
}

/** Lê o tempo inicial (parâmetro `t`, em segundos) passado pela janela principal. */
export function initialPlayerTime(): number | null {
  try {
    const hash = window.location.hash || '';
    const queryIndex = hash.indexOf('?');
    if (queryIndex < 0) return null;
    const raw = new URLSearchParams(hash.slice(queryIndex + 1)).get('t');
    if (raw === null || raw === '') return null;
    const value = Number(raw);
    return Number.isFinite(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
}
