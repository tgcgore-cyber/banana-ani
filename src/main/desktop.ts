import {
  BrowserWindow,
  Menu,
  Notification,
  Tray,
  globalShortcut,
  nativeImage,
  shell,
  type NativeImage,
  type ThumbarButton,
  type WebContents,
} from 'electron';
import zlib from 'node:zlib';
import { AppError } from '../shared/types';
import type {
  DesktopNotificationInput,
  MediaCommand,
  MediaState,
  MiniPlayerRequest,
} from '../shared/types';
import type { AppService } from './service';

export interface DesktopOptions {
  service: AppService;
  getMainWindow: () => BrowserWindow | null;
  /** URL base do renderer (http://127.0.0.1:.../index.html ou servidor dev). */
  rendererUrl: () => string;
  preloadPath: string;
  /** PNG usado como imagem de notificações nativas. */
  iconPath: string;
  /** ICO (Windows) ou PNG usado na janela, no mini player e na bandeja. */
  windowIconPath: string;
  showMainWindow: () => void;
  quitApp: () => void;
}

type IconKind = 'play' | 'pause' | 'next' | 'prev' | 'stop';

function crc32(buffer: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let i = 0; i < 8; i += 1) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([length, typeBuf, data, crc]);
}

/** Gera um PNG 16x16 branco com o símbolo do botão (sem dependências externas). */
function makePngIcon(kind: IconKind): Buffer {
  const size = 16;
  const stride = size * 4 + 1;
  const raw = Buffer.alloc(stride * size);
  const paint = (x: number, y: number): void => {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    const offset = y * stride + 1 + x * 4;
    raw[offset] = 255;
    raw[offset + 1] = 255;
    raw[offset + 2] = 255;
    raw[offset + 3] = 255;
  };
  const rect = (x0: number, y0: number, x1: number, y1: number): void => {
    for (let y = y0; y <= y1; y += 1) for (let x = x0; x <= x1; x += 1) paint(x, y);
  };
  const triangle = (left: number, right: number, cy = 7.5, top = 2, bottom = 13): void => {
    for (let y = top; y <= bottom; y += 1) {
      const distance = Math.abs(y - cy);
      const maxX = right - distance * ((right - left) / 6);
      for (let x = left; x <= Math.round(maxX); x += 1) paint(x, y);
    }
  };
  if (kind === 'play') {
    triangle(4, 12);
  } else if (kind === 'pause') {
    rect(3, 2, 6, 13);
    rect(9, 2, 12, 13);
  } else if (kind === 'next') {
    triangle(2, 10, 7.5, 3, 12);
    rect(11, 2, 13, 13);
  } else if (kind === 'prev') {
    rect(2, 2, 4, 13);
    triangle(5, 13, 7.5, 3, 12);
  } else {
    rect(4, 4, 11, 11);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

export class DesktopIntegration {
  private tray: Tray | null = null;
  private miniWindow: BrowserWindow | null = null;
  private mediaState: MediaState | null = null;
  private mediaOwner: WebContents | null = null;
  private watchedSenders = new WeakSet<WebContents>();
  private icons: Record<IconKind, NativeImage> | null = null;
  private quitting = false;

  constructor(private opts: DesktopOptions) {
    this.createTray();
    this.registerGlobalShortcuts();
  }

  // ------------------------------------------------------------------ Ciclo de vida / bandeja
  private createTray(): void {
    try {
      const source = nativeImage.createFromPath(this.opts.windowIconPath);
      const image = source.isEmpty() ? null : source.resize({ width: 16, height: 16 });
      const tray = new Tray(image ?? this.opts.windowIconPath);
      tray.setToolTip('Banana Ani');
      tray.setContextMenu(
        Menu.buildFromTemplate([
          { label: 'Abrir Banana Ani', click: () => this.opts.showMainWindow() },
          { type: 'separator' },
          {
            label: 'Sair',
            click: () => {
              this.quitting = true;
              this.opts.quitApp();
            },
          },
        ]),
      );
      tray.on('click', () => this.opts.showMainWindow());
      tray.on('double-click', () => this.opts.showMainWindow());
      this.tray = tray;
    } catch (err) {
      console.warn('[desktop] não foi possível criar o ícone da bandeja:', err);
    }
  }

  /** true quando fechar/minimizar a janela deve escondê-la na bandeja. */
  shouldHideToTray(): boolean {
    if (this.quitting) return false;
    try {
      return this.opts.service.db.getSettings().minimizeToTray === true;
    } catch {
      return false;
    }
  }

  isQuitting(): boolean {
    return this.quitting;
  }

  showMainWindow(): void {
    this.opts.showMainWindow();
  }

  markQuitting(): void {
    this.quitting = true;
  }

  /** Mantém o app vivo na bandeja mesmo sem janelas visíveis. */
  shouldKeepAlive(): boolean {
    if (this.quitting) return false;
    if (this.tray) {
      try {
        return this.opts.service.db.getSettings().minimizeToTray === true;
      } catch {
        return false;
      }
    }
    return false;
  }

  // ------------------------------------------------------------------ Mini player
  private hashUrl(route: string): string {
    const base = String(this.opts.rendererUrl() || '').replace(/#.*$/, '');
    const normalized = route.startsWith('/') ? route : `/${route}`;
    if (base.endsWith('/') || /\.html?$/i.test(base)) return `${base}#${normalized}`;
    return `${base}/#${normalized}`;
  }

  openMiniPlayer(input: MiniPlayerRequest): void {
    const animeId = String(input?.animeId ?? '').trim();
    const episodeId = String(input?.episodeId ?? '').trim();
    if (!animeId || !episodeId) throw new AppError('Episódio inválido para o mini player.', 'BAD_REQUEST');
    const rawPosition = Number(input?.position);
    const position = Number.isFinite(rawPosition) ? Math.max(0, rawPosition) : 0;
    const route = `/assistir/${encodeURIComponent(episodeId)}?anime=${encodeURIComponent(animeId)}&mini=1&t=${Math.floor(position)}`;
    const url = this.hashUrl(route);

    if (this.miniWindow && !this.miniWindow.isDestroyed()) {
      void this.miniWindow.loadURL(url);
      this.miniWindow.setAlwaysOnTop(true, 'floating');
      this.miniWindow.show();
      this.miniWindow.focus();
      return;
    }

    const win = new BrowserWindow({
      width: 440,
      height: 280,
      minWidth: 320,
      minHeight: 190,
      title: 'Banana Ani — Mini player',
      icon: this.opts.windowIconPath,
      backgroundColor: '#0c0d0f',
      alwaysOnTop: true,
      autoHideMenuBar: true,
      minimizable: true,
      maximizable: false,
      fullscreenable: false,
      show: false,
      webPreferences: {
        preload: this.opts.preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
        spellcheck: false,
        webSecurity: true,
        backgroundThrottling: false,
      },
    });
    this.miniWindow = win;
    win.setMenuBarVisibility(false);
    win.setAlwaysOnTop(true, 'floating');
    win.webContents.setWindowOpenHandler(({ url: target }) => {
      if (/^https?:\/\//i.test(target)) void shell.openExternal(target);
      return { action: 'deny' };
    });
    win.on('closed', () => {
      if (this.miniWindow === win) this.miniWindow = null;
    });
    win.once('ready-to-show', () => {
      if (!win.isDestroyed()) win.show();
    });
    void win.loadURL(url);
    // Devolve o foco à janela principal para o usuário continuar navegando no catálogo.
    const main = this.opts.getMainWindow();
    if (main && !main.isDestroyed()) {
      main.show();
      main.focus();
    }
  }

  closeMiniPlayer(): void {
    if (this.miniWindow && !this.miniWindow.isDestroyed()) {
      this.miniWindow.destroy();
    }
    this.miniWindow = null;
  }

  // ------------------------------------------------------------------ Notificações nativas
  /**
   * Evita repetir a mesma notificação (inclusive entre reinícios) usando uma
   * chave persistida em `settings` (SQLite). Mantém no máximo 200 chaves por 30 dias.
   */
  private isDuplicateNotification(dedupeKey: string): boolean {
    if (!dedupeKey) return false;
    try {
      const raw = this.opts.service.db.getRawSetting('notification_dedupe');
      const parsed = raw ? JSON.parse(raw) : {};
      const now = Date.now();
      const maxAge = 30 * 24 * 60 * 60 * 1000;
      const entries: Record<string, number> = {};
      if (parsed && typeof parsed === 'object') {
        for (const [key, at] of Object.entries(parsed)) {
          if (typeof at === 'number' && Number.isFinite(at) && now - at < maxAge) entries[key] = at;
        }
      }
      if (entries[dedupeKey]) return true;
      entries[dedupeKey] = now;
      const keys = Object.keys(entries);
      if (keys.length > 200) {
        keys.sort((a, b) => entries[a] - entries[b]);
        for (const key of keys.slice(0, keys.length - 200)) delete entries[key];
      }
      this.opts.service.db.setRawSetting('notification_dedupe', JSON.stringify(entries));
      return false;
    } catch {
      return false;
    }
  }

  showNotification(input: DesktopNotificationInput): void {
    try {
      const settings = this.opts.service.db.getSettings();
      // Notificações nativas são opt-in: o padrão é não incomodar.
      if (settings.desktopNotifications !== true) return;
      if (!Notification.isSupported()) return;
      // Com a janela em primeiro plano, o próprio app já mostra banner/toast/badge.
      const main = this.opts.getMainWindow();
      if (main && !main.isDestroyed() && main.isVisible() && main.isFocused()) return;
      const dedupeKey = typeof input?.dedupeKey === 'string' ? input.dedupeKey.trim().slice(0, 300) : '';
      if (this.isDuplicateNotification(dedupeKey)) return;
      const title = String(input?.title ?? 'Banana Ani').slice(0, 120) || 'Banana Ani';
      const body = String(input?.body ?? '').slice(0, 400);
      const route = typeof input?.route === 'string' ? input.route : '';
      const notification = new Notification({ title, body, icon: this.opts.iconPath, silent: true });
      notification.on('click', () => {
        this.opts.showMainWindow();
        if (route) {
          this.sendToMain('app:open-route', route);
        }
      });
      notification.show();
    } catch (err) {
      console.warn('[desktop] falha ao mostrar notificação nativa:', err);
    }
  }

  // ------------------------------------------------------------------ Controles de mídia / barra de tarefas
  private getIcons(): Record<IconKind, NativeImage> {
    if (this.icons) return this.icons;
    const resize = (kind: IconKind): NativeImage => {
      try {
        return nativeImage.createFromBuffer(makePngIcon(kind)).resize({ width: 16, height: 16 });
      } catch {
        try {
          return nativeImage.createFromPath(this.opts.iconPath).resize({ width: 16, height: 16 });
        } catch {
          return nativeImage.createEmpty();
        }
      }
    };
    this.icons = {
      play: resize('play'),
      pause: resize('pause'),
      next: resize('next'),
      prev: resize('prev'),
      stop: resize('stop'),
    };
    return this.icons;
  }

  private sendToMain(channel: string, ...args: unknown[]): void {
    const main = this.opts.getMainWindow();
    if (main && !main.isDestroyed()) main.webContents.send(channel, ...args);
  }

  broadcast(channel: string, ...args: unknown[]): void {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) win.webContents.send(channel, ...args);
    }
  }

  setMediaState(sender: WebContents, state: MediaState | null): void {
    if (state === null || state === undefined) {
      if (this.mediaOwner && this.mediaOwner.id === sender.id) {
        this.mediaOwner = null;
        this.mediaState = null;
        this.applyThumbar(this.opts.getMainWindow());
      }
      return;
    }
    this.mediaOwner = sender;
    this.mediaState = {
      episodeId: state.episodeId ? String(state.episodeId) : undefined,
      title: String(state.title ?? 'Banana Ani'),
      subtitle: state.subtitle ? String(state.subtitle) : undefined,
      artwork: state.artwork ? String(state.artwork) : undefined,
      playing: !!state.playing,
      position: Number.isFinite(Number(state.position)) ? Number(state.position) : undefined,
      duration: Number.isFinite(Number(state.duration)) ? Number(state.duration) : undefined,
      canNext: !!state.canNext,
      canPrev: !!state.canPrev,
    };
    if (!this.watchedSenders.has(sender)) {
      this.watchedSenders.add(sender);
      sender.once('destroyed', () => {
        if (this.mediaOwner === sender) {
          this.mediaOwner = null;
          this.mediaState = null;
          this.applyThumbar(this.opts.getMainWindow());
        }
      });
    }
    this.applyThumbar(this.opts.getMainWindow());
  }

  private applyThumbar(win: BrowserWindow | null): void {
    if (process.platform !== 'win32' || !win || win.isDestroyed()) return;
    try {
      if (!this.mediaState) {
        win.setThumbarButtons([]);
        return;
      }
      const icons = this.getIcons();
      const state = this.mediaState;
      const buttons: ThumbarButton[] = [
        {
          tooltip: 'Faixa anterior',
          icon: icons.prev,
          flags: state.canPrev ? ['enabled'] : ['disabled'],
          click: () => this.sendMediaCommand('previous'),
        },
        {
          tooltip: state.playing ? 'Pausar' : 'Reproduzir',
          icon: state.playing ? icons.pause : icons.play,
          flags: ['enabled'],
          click: () => this.sendMediaCommand('play-pause'),
        },
        {
          tooltip: 'Próxima faixa',
          icon: icons.next,
          flags: state.canNext ? ['enabled'] : ['disabled'],
          click: () => this.sendMediaCommand('next'),
        },
      ];
      win.setThumbarButtons(buttons);
    } catch (err) {
      console.warn('[desktop] não foi possível atualizar os botões da barra de tarefas:', err);
    }
  }

  sendMediaCommand(command: MediaCommand): void {
    const owner = this.mediaOwner && !this.mediaOwner.isDestroyed() ? this.mediaOwner : null;
    if (owner) owner.send('app:media-command', command);
  }

  private registerGlobalShortcuts(): void {
    const register = (accelerator: string, command: MediaCommand): void => {
      try {
        globalShortcut.register(accelerator, () => this.sendMediaCommand(command));
      } catch {
        /* tecla já em uso por outro app */
      }
    };
    register('MediaPlayPause', 'play-pause');
    register('MediaNextTrack', 'next');
    register('MediaPreviousTrack', 'previous');
    register('MediaStop', 'stop');
  }

  dispose(): void {
    this.closeMiniPlayer();
    try {
      this.tray?.destroy();
    } catch {
      /* ignore */
    }
    this.tray = null;
    for (const accelerator of ['MediaPlayPause', 'MediaNextTrack', 'MediaPreviousTrack', 'MediaStop']) {
      try {
        globalShortcut.unregister(accelerator);
      } catch {
        /* ignore */
      }
    }
  }
}
