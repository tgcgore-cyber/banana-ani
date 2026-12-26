import { app } from 'electron';
import path from 'node:path';

/** Pasta de recursos: em desenvolvimento fica no projeto; empacotado usa process.resourcesPath. */
export function resourcesDir(): string {
  return app.isPackaged ? process.resourcesPath : path.join(app.getAppPath(), 'resources');
}

export function iconPath(): string {
  return path.join(resourcesDir(), 'icon.png');
}

export function dataDir(): string {
  return app.getPath('userData');
}
