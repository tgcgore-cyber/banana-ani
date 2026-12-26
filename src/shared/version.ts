export interface UpdateManifest {
  version: string;
  url?: string;
  /** SHA-256 (hex, 64 caracteres) do instalador; obrigatório para a atualização automática. */
  sha256?: string;
  /** Tamanho do instalador em bytes (opcional; conferido após o download). */
  size?: number;
  notes?: string;
}

/** Limite de segurança para o instalador baixado pelo autoatualizador (512 MiB). */
export const MAX_INSTALLER_BYTES = 512 * 1024 * 1024;

/** Converte "v1.2.3-beta.1" em [1, 2, 3] (partes não numéricas são ignoradas). */
export function parseVersion(value: string): number[] {
  const clean = String(value ?? '').trim().replace(/^v/i, '').split(/[-+]/)[0];
  if (!clean) return [];
  return clean.split('.').map((part) => {
    const n = Number.parseInt(part, 10);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  });
}

/** Compara versões: positivo se `a` > `b`, negativo se `a` < `b`, zero se iguais. */
export function compareVersions(a: string, b: string): number {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i += 1) {
    const da = pa[i] ?? 0;
    const db = pb[i] ?? 0;
    if (da !== db) return da > db ? 1 : -1;
  }
  return 0;
}

export function isNewerVersion(latest: string, current: string): boolean {
  return compareVersions(latest, current) > 0;
}

export function isSha256Hex(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{64}$/i.test(value.trim());
}

/** Hosts de loopback aceitos em HTTP apenas para testes locais do autoatualizador. */
export function isLoopbackHost(hostname: string): boolean {
  const host = String(hostname ?? '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  return host === 'localhost' || host === '127.0.0.1' || host === '::1';
}

/**
 * URL de download aceita pelo autoatualizador: sempre HTTPS (ou HTTP em loopback,
 * usado somente por testes locais). Nunca aceita credenciais embutidas.
 */
export function isSecureUpdateUrl(value: string): boolean {
  try {
    const u = new URL(String(value ?? '').trim());
    if (u.username || u.password) return false;
    if (u.protocol === 'https:') return true;
    if (u.protocol === 'http:') return isLoopbackHost(u.hostname);
    return false;
  } catch {
    return false;
  }
}

/** Valida o manifesto JSON publicado pelo servidor de atualizações (nunca confia no conteúdo). */
export function parseUpdateManifest(raw: unknown): UpdateManifest {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Manifesto de atualização inválido.');
  }
  const obj = raw as Record<string, unknown>;
  const version = typeof obj.version === 'string' ? obj.version.trim() : '';
  if (!/^v?\d+(\.\d+){0,3}([-+][\w.-]+)?$/i.test(version)) {
    throw new Error('Manifesto de atualização sem versão válida.');
  }
  let url: string | undefined;
  if (typeof obj.url === 'string' && obj.url.trim()) {
    if (!/^https?:\/\//i.test(obj.url.trim())) throw new Error('Endereço de download inválido no manifesto.');
    url = obj.url.trim();
  }
  let sha256: string | undefined;
  if (typeof obj.sha256 === 'string' && obj.sha256.trim()) {
    if (!isSha256Hex(obj.sha256)) throw new Error('Hash SHA-256 inválido no manifesto de atualização.');
    sha256 = obj.sha256.trim().toLowerCase();
  } else if (obj.sha256 !== undefined && obj.sha256 !== null && obj.sha256 !== '') {
    throw new Error('Hash SHA-256 inválido no manifesto de atualização.');
  }
  let size: number | undefined;
  if (typeof obj.size === 'number' && Number.isInteger(obj.size) && obj.size > 0 && obj.size <= MAX_INSTALLER_BYTES) {
    size = obj.size;
  }
  const notes = typeof obj.notes === 'string' ? obj.notes.slice(0, 2000) : undefined;
  return {
    version: version.replace(/^v/i, ''),
    url,
    ...(sha256 ? { sha256 } : {}),
    ...(size !== undefined ? { size } : {}),
    notes,
  };
}

export type UpdateServerSource = 'env' | 'settings' | 'build' | 'none';

export interface UpdateServerConfig {
  /** Endereço efetivo do manifesto (latest.json); vazio quando não configurado. */
  url: string;
  /** De onde veio o endereço: variável de ambiente, Configurações, build ou nenhum. */
  source: UpdateServerSource;
}

/**
 * Resolve o endereço do manifesto de atualizações. Prioridade:
 * 1. BANANAANI_UPDATE_URL no ambiente de execução;
 * 2. URL salva pelo usuário em Configurações (updateServerUrl);
 * 3. URL embutida no build (__BANANAANI_BUILD_UPDATE_URL__).
 */
export function resolveUpdateServer(input: {
  runtimeUrl?: string | null;
  settingUrl?: string | null;
  buildUrl?: string | null;
}): UpdateServerConfig {
  const runtime = typeof input.runtimeUrl === 'string' ? input.runtimeUrl.trim() : '';
  if (runtime) return { url: runtime, source: 'env' };
  const setting = normalizeUpdateServerUrl(input.settingUrl);
  if (setting) return { url: setting, source: 'settings' };
  const build = typeof input.buildUrl === 'string' ? input.buildUrl.trim() : '';
  if (build) return { url: build, source: 'build' };
  return { url: '', source: 'none' };
}

/** Valida a URL do manifesto configurada pelo usuário (HTTPS ou HTTP só em loopback). */
export function updateServerUrlError(value: unknown): string | null {
  const raw = typeof value === 'string' ? value.trim() : '';
  if (!raw) return null;
  if (raw.length > 2048) return 'O endereço do servidor de atualizações é longo demais.';
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return 'Informe uma URL completa, como https://atualizacoes.exemplo.com/latest.json.';
  }
  if (parsed.username || parsed.password) return 'O endereço não pode conter usuário ou senha.';
  if (!isSecureUpdateUrl(raw)) {
    return 'Use HTTPS. HTTP só é aceito para um servidor local (localhost, 127.0.0.1 ou [::1]).';
  }
  return null;
}

/** Normaliza a URL configurada pelo usuário; valor inválido ou vazio vira '' (usa o padrão). */
export function normalizeUpdateServerUrl(value: unknown): string {
  const raw = typeof value === 'string' ? value.trim() : '';
  if (!raw || updateServerUrlError(raw)) return '';
  return raw;
}

/**
 * Resolve o endereço do manifesto de atualizações: a variável de ambiente em
 * tempo de execução tem prioridade sobre a URL embutida no build.
 */
export function resolveUpdateUrl(runtimeUrl: string | null | undefined, buildUrl: string | null | undefined): string {
  return resolveUpdateServer({ runtimeUrl, buildUrl }).url;
}

/** Nome de arquivo seguro para o instalador baixado (nunca usa caminhos do manifesto). */
export function installerFileName(version: string): string {
  const safe = String(version ?? '').trim().replace(/^v/i, '').replace(/[^0-9A-Za-z._-]/g, '');
  return `BananaAni-Setup-${safe || 'update'}.exe`;
}

export function installerLogFileName(version: string): string {
  const safe = String(version ?? '').trim().replace(/^v/i, '').replace(/[^0-9A-Za-z._-]/g, '');
  return `install-${safe || 'update'}.log`;
}

/**
 * Argumentos do instalador Inno Setup para atualização silenciosa e reinício:
 * instala sem janelas, não reinicia o Windows e reabre o Banana Ani ao final
 * (o instalador só relança com /RELAUNCH=1).
 *
 * Usa /NOCLOSEAPPLICATIONS de propósito: o Restart Manager do Windows não
 * consegue encerrar com segurança o Electron multiprocesso e, em modo
 * silencioso, o Inno Setup aborta a instalação quando algum processo continua
 * aberto. O próprio Banana Ani encerra logo após iniciar o instalador e o Inno
 * Setup repete a troca de arquivos em uso (até 4 tentativas, 1 s de intervalo)
 * até o executável ser liberado.
 */
export function buildInstallerArgs(opts: { logPath?: string } = {}): string[] {
  const args = ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/NOCLOSEAPPLICATIONS', '/RELAUNCH=1'];
  if (opts.logPath) args.push(`/LOG=${opts.logPath}`);
  return args;
}

export interface AutoUpdateSupportInput {
  packaged: boolean;
  platform: string;
  /** A pasta atual tem o marcador gravado pelo instalador do Banana Ani? */
  installedCopy: boolean;
  manifest: Pick<UpdateManifest, 'url' | 'sha256'>;
}

/**
 * Diz por que esta cópia não pode se atualizar sozinha, ou null quando pode.
 * A atualização automática exige cópia instalada pelo instalador no Windows,
 * instalador em HTTPS e hash SHA-256 no manifesto.
 */
export function autoUpdateUnavailableReason(input: AutoUpdateSupportInput): string | null {
  if (!input.packaged) {
    return 'A atualização automática só funciona na versão instalada do Banana Ani para Windows.';
  }
  if (input.platform !== 'win32') {
    return 'A atualização automática está disponível apenas no Windows.';
  }
  if (!input.installedCopy) {
    return 'Esta cópia não foi instalada pelo instalador do Banana Ani; baixe o instalador manualmente para ativar a atualização automática.';
  }
  if (!input.manifest.url) {
    return 'O manifesto de atualização não informa o endereço do instalador.';
  }
  if (!input.manifest.sha256) {
    return 'O manifesto de atualização não informa o hash SHA-256 do instalador; o download precisa ser feito manualmente.';
  }
  if (!isSecureUpdateUrl(input.manifest.url)) {
    return 'O endereço do instalador precisa usar HTTPS.';
  }
  return null;
}
