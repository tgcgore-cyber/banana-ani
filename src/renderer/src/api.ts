import type { AppApi } from '@shared/types';

/** Acesso tipado à API exposta pelo preload (main process). */
export function api(): AppApi {
  if (typeof window === 'undefined' || !window.bananaAni) {
    throw new Error('A ponte com o processo principal não foi carregada. Reinicie o aplicativo.');
  }
  return window.bananaAni;
}

/** Extrai uma mensagem legível de erros vindos do IPC. */
export function errMsg(err: unknown, fallback = 'Ocorreu um erro inesperado.'): string {
  if (err instanceof Error && err.message) {
    return err.message
      .replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/i, '')
      .replace(/^Error:\s*/i, '')
      .trim();
  }
  if (typeof err === 'string' && err.trim()) return err;
  return fallback;
}
