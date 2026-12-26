/**
 * Agendamento das verificações automáticas (versão do app e conteúdo).
 *
 * Em cópias instaladas pelo instalador no Windows, quando o manifesto indica
 * uma versão mais nova com URL segura e SHA-256, o Banana Ani baixa o instalador,
 * confere tamanho e hash e reinicia para instalar sozinho (se a atualização
 * automática estiver ativada). Nas demais cópias (ou sem URL/hash válidos no
 * manifesto), apenas exibe o aviso com o botão para abrir a página de download.
 */

/** Espera inicial depois que a janela fica pronta, para não competir com a abertura. */
export const UPDATE_AUTO_INITIAL_DELAY_MS = 4000;
/** Nova checagem de versão enquanto o app permanece aberto (6 horas). */
export const UPDATE_AUTO_INTERVAL_MS = 6 * 60 * 60 * 1000;
/** Ao voltar o foco para o app, só checa versão se passou deste tempo (30 min). */
export const UPDATE_FOCUS_MIN_INTERVAL_MS = 30 * 60 * 1000;
/** Nova verificação de capítulos novos de mangás enquanto o app está aberto (30 min). */
export const CONTENT_AUTO_INTERVAL_MS = 30 * 60 * 1000;
/** Ao voltar o foco, só verifica capítulos se passou deste tempo (5 min). */
export const CONTENT_FOCUS_MIN_INTERVAL_MS = 5 * 60 * 1000;

/** Indica se já passou o intervalo mínimo desde a última verificação. */
export function shouldRunScheduledCheck(lastAt: number, now: number, minIntervalMs: number): boolean {
  const last = Number.isFinite(lastAt) ? lastAt : 0;
  if (last <= 0) return true;
  if (!Number.isFinite(now) || now < last) return false;
  return now - last >= Math.max(0, minIntervalMs);
}
