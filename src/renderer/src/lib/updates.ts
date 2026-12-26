import type { UpdateCheckResult, UpdateInstallPhase, UpdateInstallState } from '@shared/types';
import type { UpdateServerSource } from '@shared/version';

const RUNNING_PHASES: UpdateInstallPhase[] = ['downloading', 'verifying', 'ready', 'installing'];

const SERVER_SOURCE_LABELS: Record<UpdateServerSource, string> = {
  env: 'variável de ambiente BANANAANI_UPDATE_URL',
  settings: 'Configurações do aplicativo',
  build: 'URL embutida no build',
  none: 'nenhum servidor configurado',
};

export function updateServerSourceLabel(source: UpdateServerSource | undefined): string {
  return SERVER_SOURCE_LABELS[source ?? 'none'] ?? SERVER_SOURCE_LABELS.none;
}

/** Texto curto da origem do servidor (para selos e diagnósticos). */
export function updateServerSourceShort(source: UpdateServerSource | undefined): string {
  switch (source) {
    case 'env':
      return 'Ambiente';
    case 'settings':
      return 'Configurações';
    case 'build':
      return 'Build';
    default:
      return 'Não configurado';
  }
}

/** Quebra as notas do manifesto em linhas legíveis (limite de 40 linhas). */
export function updateNotesLines(notes: string | undefined): string[] {
  return String(notes ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 40);
}

/** Texto de status da verificação de versão do aplicativo (Configurações e Atualizações). */
export function updateStatusText(result: UpdateCheckResult): string {
  switch (result.status) {
    case 'available':
      return `Nova versão ${result.latestVersion} disponível — você está na ${result.currentVersion}.${
        result.url ? '' : ' Baixe pelos canais oficiais do projeto.'
      }`;
    case 'up-to-date':
      return result.message || `Você está na versão mais recente (${result.currentVersion}).`;
    case 'not-configured':
      return (
        result.message ||
        'Nenhum servidor de atualizações está configurado nesta instalação. Configure o endereço do servidor em Configurações ou baixe novas versões pelos canais oficiais do projeto.'
      );
    default:
      return `Não foi possível verificar atualizações: ${result.message || 'erro desconhecido.'}`;
  }
}

/** true enquanto o download/verificação/instalação está em andamento. */
export function isUpdateInstallRunning(state: UpdateInstallState | null | undefined): boolean {
  return !!state && RUNNING_PHASES.includes(state.phase);
}

/** O estado de instalação pertence à versão encontrada na última verificação? */
export function isUpdateInstallFor(
  result: UpdateCheckResult | null | undefined,
  state: UpdateInstallState | null | undefined,
): state is UpdateInstallState {
  return !!result?.latestVersion && !!state && state.version === result.latestVersion;
}

export function formatBytes(bytes: number | null | undefined): string {
  const value = Number(bytes);
  if (!Number.isFinite(value) || value < 0) return '';
  if (value < 1024) return `${Math.round(value)} B`;
  const units = ['KB', 'MB', 'GB'];
  let n = value / 1024;
  let i = 0;
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024;
    i += 1;
  }
  return `${n.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} ${units[i]}`;
}

export function updateProgressPercent(state: UpdateInstallState | null | undefined): number | null {
  if (!state || typeof state.percent !== 'number' || !Number.isFinite(state.percent)) return null;
  return Math.max(0, Math.min(100, state.percent));
}

/** Texto amigável de cada fase do download/instalação automática. */
export function updateInstallPhaseText(state: UpdateInstallState): string {
  const version = state.version ? ` ${state.version}` : '';
  switch (state.phase) {
    case 'downloading': {
      const received = formatBytes(state.receivedBytes ?? 0);
      const total = state.totalBytes ? formatBytes(state.totalBytes) : '';
      const percent = typeof state.percent === 'number' ? `${state.percent}% • ` : '';
      return `Baixando a atualização${version}… ${percent}${received}${total ? ` de ${total}` : ''}`;
    }
    case 'verifying':
      return `Verificando a integridade da atualização${version}…`;
    case 'ready':
      return `Atualização${version} baixada e verificada. Reiniciando para instalar…`;
    case 'installing':
      return `Instalando o Banana Ani${version} e reiniciando…`;
    case 'error':
      return `Não foi possível atualizar${version ? ` para${version}` : ''}: ${state.error || state.message || 'erro desconhecido.'}`;
    default:
      return '';
  }
}

/** Explica como a atualização será aplicada (ou por que só pode ser baixada manualmente). */
export function updateAvailableHint(result: UpdateCheckResult, autoEnabled: boolean): string {
  if (!result.canAutoUpdate) {
    return (
      result.autoUpdateReason ||
      'O Banana Ani apenas avisa quando há uma versão nova; o download é feito por você na página oficial.'
    );
  }
  if (!autoEnabled) {
    return 'A atualização automática está desativada nas Configurações. Use “Baixar e instalar” ou reative a opção para atualizar sozinho.';
  }
  return 'O Banana Ani baixa o instalador, confere o SHA-256 e reinicia para instalar a atualização. Seus dados locais são preservados.';
}
