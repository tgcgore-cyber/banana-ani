/** Duração do "Pular abertura": prioriza o ajuste por anime; usa o global como fallback. */
export function resolveIntroDuration(override: number | null | undefined, globalValue: number): number {
  const value = override !== null && override !== undefined && Number.isFinite(Number(override)) ? Number(override) : Number(globalValue);
  const safe = Number.isFinite(value) ? value : 90;
  return Math.min(300, Math.max(5, Math.round(safe)));
}

export function formatIntroDuration(seconds: number): string {
  const s = Math.max(0, Math.round(Number(seconds) || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}
