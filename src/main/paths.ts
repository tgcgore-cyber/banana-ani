import { app } from 'electron';
import fs from 'node:fs';
import path from 'node:path';

/** Pasta de recursos: em desenvolvimento fica no projeto; empacotado usa process.resourcesPath. */
export function resourcesDir(): string {
  return app.isPackaged ? process.resourcesPath : path.join(app.getAppPath(), 'resources');
}

export function iconPath(): string {
  return path.join(resourcesDir(), 'icon.png');
}

/**
 * Ícone da janela/bandeja. No Windows, o formato ICO evita que o taskbar e o
 * Alt+Tab caiam no ícone padrão do Electron ao rodar sem empacotar.
 */
export function windowIconPath(): string {
  if (process.platform === 'win32' && !app.isPackaged) {
    const ico = path.join(app.getAppPath(), 'build', 'icon.ico');
    if (fs.existsSync(ico)) return ico;
  }
  return iconPath();
}

export function dataDir(): string {
  return app.getPath('userData');
}
