import fs from 'node:fs';
import path from 'node:path';

/** Marcador gravado pelo instalador Inno Setup na pasta de instalação (build/installer.iss). */
export const INSTALL_MARKER_FILE = 'bananaani-install.json';

/**
 * Confirma que a cópia em execução foi instalada pelo instalador do Banana Ani
 * (e não é apenas uma pasta portátil/descompactada ou o build de desenvolvimento).
 */
export function isInstalledCopy(
  exeDir: string,
  appId: string,
  packaged: boolean,
  platform: string = process.platform,
): boolean {
  if (!packaged || platform !== 'win32') return false;
  try {
    const raw = fs.readFileSync(path.join(exeDir, INSTALL_MARKER_FILE), 'utf8');
    const data = JSON.parse(raw) as { appId?: unknown } | null;
    return !!data && typeof data === 'object' && data.appId === appId;
  } catch {
    return false;
  }
}
