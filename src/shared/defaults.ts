import type { AccentId, Settings } from './types';

export interface ShortcutAction {
  id: string;
  label: string;
  description: string;
  defaultKey: string;
}

export const SHORTCUT_ACTIONS: ShortcutAction[] = [
  { id: 'playPause', label: 'Reproduzir / pausar', description: 'Alterna entre reprodução e pausa.', defaultKey: 'Space' },
  { id: 'seekForward', label: 'Avançar', description: 'Avança 10 segundos no episódio.', defaultKey: 'ArrowRight' },
  { id: 'seekBackward', label: 'Retroceder', description: 'Volta 10 segundos no episódio.', defaultKey: 'ArrowLeft' },
  { id: 'volumeUp', label: 'Aumentar volume', description: 'Sobe o volume em 5%.', defaultKey: 'ArrowUp' },
  { id: 'volumeDown', label: 'Diminuir volume', description: 'Desce o volume em 5%.', defaultKey: 'ArrowDown' },
  { id: 'mute', label: 'Silenciar', description: 'Liga ou desliga o som.', defaultKey: 'KeyM' },
  { id: 'fullscreen', label: 'Tela cheia', description: 'Entra ou sai da tela cheia.', defaultKey: 'KeyF' },
  { id: 'subtitles', label: 'Legendas', description: 'Liga ou desliga as legendas.', defaultKey: 'KeyC' },
  { id: 'nextEpisode', label: 'Próximo episódio', description: 'Pula para o próximo episódio disponível.', defaultKey: 'KeyN' },
  { id: 'previousEpisode', label: 'Episódio anterior', description: 'Volta para o episódio anterior.', defaultKey: 'KeyP' },
];

export const DEFAULT_SHORTCUTS: Record<string, string> = Object.fromEntries(
  SHORTCUT_ACTIONS.map((a) => [a.id, a.defaultKey]),
);

export const DEFAULT_SETTINGS: Settings = {
  accent: 'banana',
  sidebarCollapsed: false,
  reduceMotion: false,
  defaultQuality: 'auto',
  autoPlayNext: true,
  autoNextDelay: 5,
  resumePlayback: true,
  skipIntroEnabled: true,
  autoSkipIntro: false,
  defaultVolume: 0.8,
  defaultRate: 1,
  subtitleSize: 'medium',
  subtitleColor: 'white',
  subtitleBackground: 'dark',
  subtitleOffset: 0,
  shortcuts: DEFAULT_SHORTCUTS,
  showContinueOnHome: true,
  autoUpdate: true,
  updateServerUrl: '',
  minimizeToTray: false,
  desktopNotifications: false,
  rememberLastScreen: true,
  autoBackup: true,
  autoBackupFrequency: 'daily',
  externalPlayer: 'auto',
};

export interface AccentDef {
  id: AccentId;
  label: string;
  main: string;
  strong: string;
  deep: string;
  soft: string;
  rgb: string;
  /** Cor de texto/ícone sobre `strong`/`deep`, garantindo contraste AA em cada acento. */
  ink: string;
}

export const ACCENTS: AccentDef[] = [
  { id: 'banana', label: 'Banana', main: '#ffd43b', strong: '#f5c518', deep: '#d9a900', soft: '#ffe27a', rgb: '255, 212, 59', ink: '#171204' },
  { id: 'amber', label: 'Âmbar', main: '#ffa726', strong: '#e08600', deep: '#b86b00', soft: '#ffc56b', rgb: '255, 167, 38', ink: '#1a1200' },
  { id: 'rose', label: 'Rosa', main: '#ff5c8a', strong: '#d63b6b', deep: '#ad2a52', soft: '#ff9ab8', rgb: '255, 92, 138', ink: '#20060f' },
  { id: 'violet', label: 'Violeta', main: '#a06bff', strong: '#7a45e0', deep: '#6333c4', soft: '#c3a6ff', rgb: '160, 107, 255', ink: '#ffffff' },
  { id: 'emerald', label: 'Esmeralda', main: '#2ed58a', strong: '#16a866', deep: '#0e7d4b', soft: '#7fe6b6', rgb: '46, 213, 138', ink: '#04170e' },
  { id: 'sky', label: 'Azul-céu', main: '#41b3ff', strong: '#1d8fe0', deep: '#146fb0', soft: '#8fd0ff', rgb: '65, 179, 255', ink: '#03131f' },
];

export const APP_NAME = 'Banana Ani';
export const APP_VERSION = '1.5.0';
export const APP_TAGLINE = 'animes e mangás no PC';
export const APP_SITE = 'https://tomatoanimes.com';
export const DEMO_LABEL = 'Modo demonstração';

const CODE_LABELS: Record<string, string> = {
  Space: 'Espaço',
  ArrowLeft: '←',
  ArrowRight: '→',
  ArrowUp: '↑',
  ArrowDown: '↓',
  Enter: 'Enter',
  Escape: 'Esc',
  Backspace: 'Backspace',
  Tab: 'Tab',
  Comma: ',',
  Period: '.',
  Slash: '/',
  Backslash: '\\',
  Semicolon: ';',
  Quote: "'",
  BracketLeft: '[',
  BracketRight: ']',
  Minus: '-',
  Equal: '=',
  Backquote: '`',
  Home: 'Home',
  End: 'End',
  PageUp: 'PageUp',
  PageDown: 'PageDown',
  Insert: 'Insert',
  Delete: 'Delete',
};

export function formatKeyCombo(combo: string): string {
  if (!combo) return '—';
  return combo
    .split('+')
    .map((part) => {
      if (part === 'Ctrl') return 'Ctrl';
      if (part === 'Alt') return 'Alt';
      if (part === 'Shift') return 'Shift';
      if (part === 'Meta') return 'Win';
      if (CODE_LABELS[part]) return CODE_LABELS[part];
      if (part.startsWith('Key')) return part.slice(3);
      if (part.startsWith('Digit')) return part.slice(5);
      if (part.startsWith('Numpad')) return `Num ${part.slice(6)}`;
      if (part.startsWith('F') && /^\d+$/.test(part.slice(1))) return part;
      return part;
    })
    .join(' + ');
}

export interface KeyComboEvent {
  code: string;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
}

/** Normaliza um evento de teclado para o formato salvo nas configurações (usa e.code). */
export function eventToCombo(e: KeyComboEvent): string | null {
  const code = e.code;
  if (!code || ['ControlLeft', 'ControlRight', 'AltLeft', 'AltRight', 'ShiftLeft', 'ShiftRight', 'MetaLeft', 'MetaRight', 'CapsLock'].includes(code)) {
    return null;
  }
  const parts: string[] = [];
  if (e.ctrlKey) parts.push('Ctrl');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) parts.push('Shift');
  if (e.metaKey) parts.push('Meta');
  parts.push(code);
  return parts.join('+');
}

export function comboToEventMatcher(combo: string) {
  return (e: KeyComboEvent): boolean => eventToCombo(e) === combo;
}

export function matchesShortcut(e: KeyComboEvent, combo: string | undefined): boolean {
  if (!combo) return false;
  return eventToCombo(e) === combo;
}

export const SUBTITLE_COLORS: Record<string, string> = {
  white: '#ffffff',
  yellow: '#ffe066',
  green: '#7dfca0',
  cyan: '#7fe7ff',
};

export const SUBTITLE_SIZES: Record<string, number> = {
  small: 24,
  medium: 32,
  large: 42,
  xlarge: 54,
};
