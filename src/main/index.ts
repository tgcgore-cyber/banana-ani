import { app, BrowserWindow, Menu, protocol, screen, session, shell } from 'electron';
import path from 'node:path';
import { iconPath, windowIconPath } from './paths';
import { AppService } from './service';
import { DesktopIntegration } from './desktop';
import { registerIpc } from './ipc';
import { handleMediaProtocol } from './mediaCache';
import { startRendererServer, type RendererServer } from './rendererServer';

// Protocolo próprio para servir páginas de mangá com cache local em disco.
// Precisa ser declarado antes do evento "ready" do Electron.
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'banana-media',
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true },
  },
]);

// Permite que testes automatizados isolem os dados do usuário.
// Fora dos testes, usa a pasta padrão do sistema (%APPDATA%\Banana Ani).
if (process.env.BANANAANI_USER_DATA) {
  app.setPath('userData', process.env.BANANAANI_USER_DATA);
}

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
// O AUMID empacotado é novo ("com.bananaani.pc.app") para não reutilizar o cache
// de ícones que o Windows contaminou com "com.bananaani.pc" em execuções antigas
// de desenvolvimento com electron.exe. O AppId do instalador e o marcador de
// instalação continuam em "com.bananaani.pc". Em desenvolvimento, o AUMID próprio
// evita compartilhar o cache da cópia instalada.
const PACKAGED_AUMID = 'com.bananaani.pc.app';
if (process.platform === 'win32') {
  app.setAppUserModelId(app.isPackaged ? PACKAGED_AUMID : 'com.bananaani.pc.dev');
} else {
  app.setAppUserModelId(PACKAGED_AUMID);
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

let mainWindow: BrowserWindow | null = null;
let service: AppService | null = null;
let desktop: DesktopIntegration | null = null;
let rendererServer: RendererServer | null = null;
let rendererEntryUrl = '';
let rendererOrigin = '';
const isDev = !app.isPackaged && !!process.env.ELECTRON_RENDERER_URL;

function showMainWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function rendererBaseUrl(): string {
  return isDev ? process.env.ELECTRON_RENDERER_URL || '' : rendererEntryUrl;
}

interface SavedBounds {
  x: number;
  y: number;
  width: number;
  height: number;
  maximized: boolean;
}

function loadSavedBounds(): { bounds: Partial<SavedBounds>; maximized: boolean } {
  try {
    const raw = service?.db.getRawSetting('window_bounds');
    if (!raw) return { bounds: {}, maximized: false };
    const saved = JSON.parse(raw) as SavedBounds;
    if (![saved.x, saved.y, saved.width, saved.height].every((n) => Number.isFinite(n))) return { bounds: {}, maximized: false };
    const width = Math.max(1024, Math.min(saved.width, 6000));
    const height = Math.max(700, Math.min(saved.height, 4000));
    // Garante que pelo menos uma parte da janela esteja visível em algum monitor conectado.
    const displays = screen.getAllDisplays();
    const visible = displays.some((d) => {
      const wa = d.workArea;
      const overlapX = Math.min(saved.x + width, wa.x + wa.width) - Math.max(saved.x, wa.x);
      const overlapY = Math.min(saved.y + height, wa.y + wa.height) - Math.max(saved.y, wa.y);
      return overlapX >= 160 && overlapY >= 80;
    });
    if (!visible) return { bounds: { width, height }, maximized: !!saved.maximized };
    return { bounds: { x: Math.round(saved.x), y: Math.round(saved.y), width, height }, maximized: !!saved.maximized };
  } catch {
    return { bounds: {}, maximized: false };
  }
}

function persistBounds(win: BrowserWindow): void {
  if (!service || win.isDestroyed() || win.isMinimized()) return;
  try {
    const normal = win.getNormalBounds();
    const data: SavedBounds = {
      x: normal.x,
      y: normal.y,
      width: normal.width,
      height: normal.height,
      maximized: win.isMaximized(),
    };
    service.db.setRawSetting('window_bounds', JSON.stringify(data));
  } catch (err) {
    console.warn('[window] não foi possível salvar os limites:', err);
  }
}

function createWindow(): void {
  const saved = loadSavedBounds();
  const primary = screen.getPrimaryDisplay().workArea;
  const width = saved.bounds.width ?? Math.min(1440, primary.width - 80);
  const height = saved.bounds.height ?? Math.min(900, primary.height - 80);
  const x = saved.bounds.x ?? Math.round(primary.x + (primary.width - width) / 2);
  const y = saved.bounds.y ?? Math.round(primary.y + (primary.height - height) / 2);

  const win = new BrowserWindow({
    width,
    height,
    x,
    y,
    minWidth: 1024,
    minHeight: 700,
    show: false,
    backgroundColor: '#0c0d0f',
    title: 'Banana Ani',
    icon: windowIconPath(),
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#0c0d0f', symbolColor: '#f1f2f4', height: 40 },
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
      webSecurity: true,
      backgroundThrottling: false,
    },
  });
  mainWindow = win;
  win.setMenuBarVisibility(false);

  win.once('ready-to-show', () => {
    win.show();
    if (saved.maximized) win.maximize();
  });

  let saveTimer: NodeJS.Timeout | null = null;
  const scheduleSave = (): void => {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveTimer = null;
      persistBounds(win);
    }, 350);
  };
  win.on('resize', scheduleSave);
  win.on('move', scheduleSave);
  win.on('maximize', scheduleSave);
  win.on('unmaximize', scheduleSave);
  win.on('close', (event) => {
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    if (desktop?.shouldHideToTray()) {
      // Mantém o app (e o monitoramento) rodando na bandeja do sistema.
      event.preventDefault();
      win.hide();
      return;
    }
    persistBounds(win);
  });
  win.on('minimize', () => {
    if (desktop?.shouldHideToTray()) {
      win.hide();
    }
  });
  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null;
  });
  // Botões voltar/avançar do mouse (Windows/Linux) viram navegação no histórico do app.
  win.on('app-command', (_event, command) => {
    if (command === 'browser-backward') {
      win.webContents.send('app:navigate', { action: 'back' });
    } else if (command === 'browser-forward') {
      win.webContents.send('app:navigate', { action: 'forward' });
    }
  });

  // Links externos abrem no navegador padrão; a janela do app não navega para fora.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    const current = win.webContents.getURL();
    let sameOrigin = false;
    try {
      const target = new URL(url);
      sameOrigin = !!rendererOrigin && target.origin === rendererOrigin;
      if (isDev && process.env.ELECTRON_RENDERER_URL) {
        sameOrigin = sameOrigin || target.origin === new URL(process.env.ELECTRON_RENDERER_URL).origin;
      }
    } catch {
      sameOrigin = false;
    }
    if (url !== current && !sameOrigin) {
      event.preventDefault();
      if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    }
  });

  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    if (isDev && input.key === 'F12') {
      win.webContents.toggleDevTools();
      event.preventDefault();
    }
    if (isDev && input.control && input.shift && input.key.toLowerCase() === 'i') {
      win.webContents.toggleDevTools();
      event.preventDefault();
    }
  });

  if (isDev) {
    void win.loadURL(process.env.ELECTRON_RENDERER_URL as string);
  } else {
    // A interface é servida por http://127.0.0.1 (não file://) para que o hCaptcha
    // do login oficial reconheça a origem e funcione corretamente no Electron.
    void win.loadURL(rendererEntryUrl);
  }
}

app.on('second-instance', () => {
  showMainWindow();
});

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);
  service = new AppService();
  desktop = new DesktopIntegration({
    service,
    getMainWindow: () => mainWindow,
    rendererUrl: rendererBaseUrl,
    preloadPath: path.join(__dirname, '../preload/index.js'),
    iconPath: iconPath(),
    windowIconPath: windowIconPath(),
    showMainWindow,
    quitApp: () => {
      desktop?.markQuitting();
      app.quit();
    },
  });
  protocol.handle('banana-media', (request) =>
    handleMediaProtocol(request, (episodeId) => service?.getOfflineMedia(episodeId) ?? null),
  );
  registerIpc(service, desktop);

  if (isDev) {
    rendererOrigin = new URL(process.env.ELECTRON_RENDERER_URL as string).origin;
  } else {
    rendererServer = await startRendererServer(path.join(__dirname, '../renderer'));
    rendererEntryUrl = rendererServer.url;
    rendererOrigin = rendererServer.origin;
  }

  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
    const allowed = new Set(['fullscreen', 'clipboard-sanitized-write']);
    callback(allowed.has(permission));
  });

  createWindow();

  app.on('activate', () => {
    if (!mainWindow || mainWindow.isDestroyed()) createWindow();
    else showMainWindow();
  });
}).catch((err) => {
  console.error('[main] falha fatal na inicialização:', err);
  app.quit();
});

app.on('window-all-closed', () => {
  if (!desktop?.shouldKeepAlive()) app.quit();
});

app.on('before-quit', () => {
  desktop?.markQuitting();
  if (mainWindow && !mainWindow.isDestroyed()) persistBounds(mainWindow);
  try {
    desktop?.dispose();
  } catch {
    /* ignore */
  }
  desktop = null;
  try {
    service?.dispose();
  } catch {
    /* ignore */
  }
  service = null;
  void rendererServer?.close();
  rendererServer = null;
});

process.on('uncaughtException', (err) => {
  console.error('[main] uncaughtException:', err);
});
process.on('unhandledRejection', (err) => {
  console.error('[main] unhandledRejection:', err);
});
