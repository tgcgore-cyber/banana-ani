import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import {
  Captions,
  Check,
  Database,
  Download,
  Eye,
  ExternalLink,
  FolderOpen,
  Gauge,
  HardDrive,
  Keyboard,
  MonitorUp,
  Palette,
  PlayCircle,
  Plus,
  RefreshCw,
  RotateCcw,
  Server,
  SlidersHorizontal,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { AccentId, BackupFileInfo, Settings, StorageCategoryId, StorageUsage } from '@shared/types';
import {
  ACCENTS,
  DEFAULT_SHORTCUTS,
  SHORTCUT_ACTIONS,
  SUBTITLE_COLORS,
  SUBTITLE_SIZES,
  eventToCombo,
  formatKeyCombo,
} from '@shared/defaults';
import { updateServerUrlError } from '@shared/version';
import { formatDate, formatOffset, formatSpeed } from '../lib/format';
import {
  formatBytes,
  isUpdateInstallFor,
  isUpdateInstallRunning,
  updateAvailableHint,
  updateInstallPhaseText,
  updateProgressPercent,
  updateServerSourceLabel,
  updateStatusText,
} from '../lib/updates';
import { api, errMsg } from '../api';
import { useApp } from '../state/AppContext';
import { ConfirmDialog, InfoPill, Spinner, Switch } from '../components/ui';
import { UpdateNotes } from '../components/UpdateNotes';

function SettingRow({
  label,
  description,
  children,
  htmlFor,
  testId,
}: {
  label: string;
  description?: string;
  children: React.ReactNode;
  htmlFor?: string;
  testId?: string;
}) {
  return (
    <div className="setting-row" data-testid={testId}>
      <div className="setting-row-text">
        <label className="setting-label" htmlFor={htmlFor}>
          {label}
        </label>
        {description && <p className="setting-desc">{description}</p>}
      </div>
      <div className="setting-control">{children}</div>
    </div>
  );
}

const COLOR_LABELS: Record<string, string> = {
  white: 'Branco',
  yellow: 'Amarelo',
  green: 'Verde',
  cyan: 'Ciano',
};

const QUALITY_OPTIONS: { value: Settings['defaultQuality']; label: string }[] = [
  { value: 'auto', label: 'Automática (melhor disponível)' },
  { value: 'fhd', label: '1080p (Full HD)' },
  { value: 'mhd', label: '720p (HD)' },
  { value: 'shd', label: '480p (SD)' },
];

const RATE_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
const NEXT_DELAYS = [3, 5, 8, 10];

const STORAGE_ORDER: StorageCategoryId[] = ['catalog', 'covers', 'mangaPages', 'downloads', 'updates', 'other'];
const STORAGE_LABEL: Record<StorageCategoryId, string> = {
  catalog: 'Catálogo e banco de dados',
  covers: 'Capas e cache',
  mangaPages: 'Páginas de mangá',
  downloads: 'Downloads offline',
  updates: 'Atualizações',
  other: 'Outros',
};
const STORAGE_DESC: Record<StorageCategoryId, string> = {
  catalog: 'Índice do catálogo e respostas salvas. Histórico, favoritos e configurações são mantidos.',
  covers: 'Capas, imagens e cache de navegação do Chromium.',
  mangaPages: 'Páginas baixadas para leitura de mangás.',
  downloads: 'Episódios baixados para assistir sem internet. Remove todos os downloads.',
  updates: 'Instaladores temporários de atualizações do aplicativo.',
  other: 'Backups, configurações e arquivos auxiliares. Não é apagado por aqui.',
};

export default function SettingsPage() {
  const {
    settings,
    updateSettings,
    resetSettings,
    autostart,
    setAutostart,
    clearCache,
    reloadAfterImport,
    refreshDownloads,
    showToast,
    userDataPath,
    version,
    updateCheck: updateResult,
    updateBusy,
    updateServer,
    updateInstall,
    checkForUpdates,
    installUpdate,
  } = useApp();

  const location = useLocation();
  const [recordingId, setRecordingId] = useState<string | null>(null);
  const [resetOpen, setResetOpen] = useState(false);
  const [cacheBusy, setCacheBusy] = useState(false);
  const [folderBusy, setFolderBusy] = useState(false);
  const [backupBusy, setBackupBusy] = useState<'export' | 'import' | null>(null);
  const [serverInput, setServerInput] = useState(settings.updateServerUrl);
  const [serverError, setServerError] = useState<string | null>(null);
  const [serverSaving, setServerSaving] = useState(false);
  const [backups, setBackups] = useState<BackupFileInfo[]>([]);
  const [createBackupBusy, setCreateBackupBusy] = useState(false);
  const [restoreTarget, setRestoreTarget] = useState<BackupFileInfo | null>(null);
  const [storage, setStorage] = useState<StorageUsage | null>(null);
  const [storageLoading, setStorageLoading] = useState(false);
  const [storageBusy, setStorageBusy] = useState<StorageCategoryId | null>(null);
  const [clearTarget, setClearTarget] = useState<StorageCategoryId | null>(null);
  const serverInputRef = useRef<HTMLInputElement>(null);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const loadBackups = useCallback(async () => {
    try {
      setBackups(await api().listBackups());
    } catch {
      /* lista de backups é opcional */
    }
  }, []);

  const loadStorage = useCallback(async () => {
    setStorageLoading(true);
    try {
      setStorage(await api().getStorageUsage());
    } catch (err) {
      showToast(errMsg(err, 'Não foi possível calcular o uso de armazenamento.'), 'error');
    } finally {
      setStorageLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadBackups();
    void loadStorage();
  }, [loadBackups, loadStorage]);

  const handleCreateBackup = async () => {
    if (createBackupBusy) return;
    setCreateBackupBusy(true);
    try {
      const info = await api().createBackupNow();
      await loadBackups();
      await loadStorage();
      showToast(`Backup local criado: ${info.name}.`, 'success');
    } catch (err) {
      showToast(errMsg(err, 'Não foi possível criar o backup local.'), 'error');
    } finally {
      setCreateBackupBusy(false);
    }
  };

  const handleRestoreBackup = async () => {
    const target = restoreTarget;
    if (!target) return;
    setRestoreTarget(null);
    try {
      const res = await api().importBackup(target.path);
      if (res.canceled) return;
      await reloadAfterImport();
      await loadBackups();
      await loadStorage();
      showToast('Backup restaurado. Histórico, favoritos, progresso e configurações foram atualizados.', 'success');
    } catch (err) {
      showToast(
        errMsg(err, 'Não foi possível restaurar o backup. Verifique se o arquivo ainda é um backup válido do Banana Ani.'),
        'error',
      );
    }
  };

  const handleClearStorage = async () => {
    const target = clearTarget;
    if (!target) return;
    setClearTarget(null);
    setStorageBusy(target);
    try {
      const usage = await api().clearStorage(target);
      setStorage(usage);
      if (target === 'downloads') await refreshDownloads();
      await loadBackups();
      showToast(`${STORAGE_LABEL[target]} limpo.`, 'success');
    } catch (err) {
      showToast(errMsg(err, 'Não foi possível limpar este item.'), 'error');
    } finally {
      setStorageBusy(null);
    }
  };

  // Sincroniza o campo com o valor persistido (importação de backup, restaurar padrões etc.).
  useEffect(() => {
    setServerInput(settings.updateServerUrl);
    setServerError(null);
  }, [settings.updateServerUrl]);

  // Vindo da página Atualizações pelo botão "Configurar servidor": rola até a seção e foca o campo.
  const focusUpdateServer = (location.state as { focusUpdateServer?: boolean } | null)?.focusUpdateServer;
  useEffect(() => {
    if (!focusUpdateServer) return;
    const timer = window.setTimeout(() => {
      document.querySelector('[data-testid="settings-update-section"]')?.scrollIntoView({ block: 'center' });
      serverInputRef.current?.focus();
    }, 160);
    return () => window.clearTimeout(timer);
  }, [focusUpdateServer]);

  const changeShortcut = useCallback(
    async (actionId: string, combo: string) => {
      const action = SHORTCUT_ACTIONS.find((a) => a.id === actionId);
      const shortcuts = { ...settingsRef.current.shortcuts, [actionId]: combo };
      await updateSettings({ shortcuts });
      if (action) {
        showToast(
          combo ? `Atalho de “${action.label}” definido como ${formatKeyCombo(combo)}.` : `Atalho de “${action.label}” removido.`,
          'success',
        );
      }
    },
    [showToast, updateSettings],
  );

  // Captura a próxima combinação de teclas enquanto o usuário configura um atalho.
  useEffect(() => {
    if (!recordingId) return;
    document.body.dataset.recordingShortcut = '1';
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (e.code === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setRecordingId(null);
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      if (e.code === 'Backspace' || e.code === 'Delete') {
        const id = recordingId;
        setRecordingId(null);
        void changeShortcut(id, '');
        return;
      }
      const combo = eventToCombo(e);
      if (!combo) return; // aguarda uma tecla que não seja apenas modificador
      const conflict = SHORTCUT_ACTIONS.find(
        (a) => a.id !== recordingId && settingsRef.current.shortcuts[a.id] === combo,
      );
      if (conflict) {
        showToast(`A combinação ${formatKeyCombo(combo)} já está em uso por “${conflict.label}”. Escolha outra.`, 'error');
        return;
      }
      const id = recordingId;
      setRecordingId(null);
      void changeShortcut(id, combo);
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      delete document.body.dataset.recordingShortcut;
    };
  }, [recordingId, changeShortcut, showToast]);

  const restoreShortcuts = async () => {
    setRecordingId(null);
    await updateSettings({ shortcuts: { ...DEFAULT_SHORTCUTS } });
    showToast('Atalhos restaurados para o padrão.', 'success');
  };

  const handleClearCache = async () => {
    setCacheBusy(true);
    try {
      await clearCache();
      await loadStorage();
    } finally {
      setCacheBusy(false);
    }
  };

  const handleOpenFolder = async () => {
    setFolderBusy(true);
    try {
      await api().openDataFolder();
    } catch (err) {
      showToast(errMsg(err, 'Não foi possível abrir a pasta de dados.'), 'error');
    } finally {
      setFolderBusy(false);
    }
  };

  const handleReset = async () => {
    setRecordingId(null);
    await resetSettings();
    setResetOpen(false);
  };

  const handleExportBackup = async () => {
    if (backupBusy) return;
    setBackupBusy('export');
    try {
      const res = await api().exportBackup();
      if (res.canceled || !res.path) {
        showToast('Exportação de backup cancelada.', 'info');
        return;
      }
      const c = res.counts;
      const detail = c
        ? ` ${c.history} ${c.history === 1 ? 'episódio' : 'episódios'}, ${c.favorites} ${c.favorites === 1 ? 'anime favorito' : 'animes favoritos'}, ${c.mangaFavorites} ${c.mangaFavorites === 1 ? 'mangá favorito' : 'mangás favoritos'} e ${c.mangaProgress} ${c.mangaProgress === 1 ? 'progresso de leitura' : 'progressos de leitura'}. Nenhuma senha ou token é incluído.`
        : ' Nenhuma senha ou token é incluído.';
      showToast(`Backup salvo em ${res.path}.${detail}`, 'success');
    } catch (err) {
      showToast(errMsg(err, 'Não foi possível exportar o backup.'), 'error');
    } finally {
      setBackupBusy(null);
    }
  };

  const handleImportBackup = async () => {
    if (backupBusy) return;
    setBackupBusy('import');
    try {
      const res = await api().importBackup();
      if (res.canceled) {
        showToast('Importação de backup cancelada.', 'info');
        return;
      }
      await reloadAfterImport();
      await loadBackups();
      await loadStorage();
      showToast('Backup importado. Histórico, favoritos, progresso de leitura e configurações foram atualizados.', 'success');
    } catch (err) {
      showToast(
        errMsg(err, 'Não foi possível importar o backup. Verifique se o arquivo é um backup válido do Banana Ani.'),
        'error',
      );
    } finally {
      setBackupBusy(null);
    }
  };

  const handleCheckUpdates = async () => {
    if (updateBusy) return;
    try {
      const result = await checkForUpdates();
      if (result.status === 'available') {
        showToast(`Nova versão ${result.latestVersion} disponível (atual: ${result.currentVersion}).`, 'success');
      }
    } catch (err) {
      showToast(errMsg(err, 'Não foi possível verificar atualizações.'), 'error');
    }
  };

  const handleOpenUpdateUrl = async (url: string) => {
    try {
      await api().openExternal(url);
    } catch (err) {
      showToast(errMsg(err, 'Não foi possível abrir o endereço de download.'), 'error');
    }
  };

  const handleInstallUpdate = async () => {
    if (updateBusy) return;
    try {
      await installUpdate();
    } catch {
      /* o toast de erro já foi exibido pelo AppContext */
    }
  };

  const handleSaveServer = async (value?: string) => {
    if (serverSaving) return;
    const raw = (value !== undefined ? value : serverInput).trim();
    const error = updateServerUrlError(raw);
    if (error) {
      setServerError(error);
      return;
    }
    setServerError(null);
    setServerSaving(true);
    try {
      const envPriority = updateServer.source === 'env';
      const ok = await updateSettings({ updateServerUrl: raw });
      if (!ok) return;
      setServerInput(raw);
      showToast(
        envPriority
          ? 'Servidor salvo como alternativa. A variável de ambiente BANANAANI_UPDATE_URL está ativa e tem prioridade.'
          : raw
            ? 'Servidor de atualizações salvo. Verificando...'
            : 'Servidor padrão restaurado. Verificando...',
        'success',
      );
      await checkForUpdates().catch(() => undefined);
    } finally {
      setServerSaving(false);
    }
  };

  const serverDirty = serverInput.trim() !== settings.updateServerUrl;

  const installForVersion = isUpdateInstallFor(updateResult, updateInstall) ? updateInstall : null;
  const installRunning = isUpdateInstallRunning(installForVersion);
  const installFailed = installForVersion?.phase === 'error';
  const installPercent = updateProgressPercent(installForVersion);
  const installText = installForVersion ? updateInstallPhaseText(installForVersion) : '';

  const previewFontSize = Math.round(SUBTITLE_SIZES[settings.subtitleSize] * 0.58);

  return (
    <div className="page settings-page" data-testid="settings-page">
      <header className="page-header">
        <div>
          <span className="page-eyebrow">
            <SlidersHorizontal size={15} /> Preferências
          </span>
          <h1>Configurações</h1>
          <p className="page-subtitle">Ajuste a aparência, a reprodução, as legendas e os atalhos do Banana Ani. Tudo é salvo automaticamente.</p>
        </div>
        <div className="page-header-actions">
          <button type="button" className="btn btn-danger-ghost btn-sm" onClick={() => setResetOpen(true)} data-testid="reset-settings">
            <RotateCcw size={15} /> Restaurar padrões
          </button>
        </div>
      </header>

      <div className="settings-grid">
        <section className="panel-card settings-card" aria-labelledby="settings-appearance">
          <div className="panel-card-head">
            <h3 id="settings-appearance">
              <Palette size={18} /> Aparência
            </h3>
            <InfoPill>Visual</InfoPill>
          </div>

          <div className="accent-picker">
            <span className="setting-label">Cor de destaque</span>
            <p className="setting-desc">Aplicada em botões, destaques, progresso e detalhes em todo o aplicativo.</p>
            <div className="accent-options" role="group" aria-label="Cor de destaque">
              {ACCENTS.map((a) => {
                const active = settings.accent === a.id;
                return (
                  <button
                    key={a.id}
                    type="button"
                    className={`accent-option ${active ? 'is-active' : ''}`}
                    aria-pressed={active}
                    aria-label={`Cor ${a.label}`}
                    title={a.label}
                    onClick={() => void updateSettings({ accent: a.id as AccentId })}
                    data-testid={`accent-${a.id}`}
                  >
                    <span className="accent-swatch" style={{ background: `linear-gradient(135deg, ${a.main}, ${a.strong})`, color: a.ink }}>
                      {active && <Check size={16} />}
                    </span>
                    <span className="accent-name">{a.label.split(' ')[0]}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="settings-rows">
            <SettingRow label="Reduzir animações" description="Desativa transições e movimentos para uma interface mais estável." testId="setting-reduce-motion-row">
              <Switch
                checked={settings.reduceMotion}
                onChange={(v) => void updateSettings({ reduceMotion: v })}
                label="Reduzir animações"
              />
            </SettingRow>
            <SettingRow label="Menu lateral recolhido" description="Deixa a navegação lateral compacta, exibindo apenas os ícones." testId="setting-sidebar-row">
              <Switch
                checked={settings.sidebarCollapsed}
                onChange={(v) => void updateSettings({ sidebarCollapsed: v })}
                label="Menu lateral recolhido"
              />
            </SettingRow>
            <SettingRow
              label="Mostrar “Continuar assistindo” na página inicial"
              description="Exibe seus episódios em andamento no topo da página inicial."
              testId="setting-show-continue-row"
            >
              <Switch
                checked={settings.showContinueOnHome}
                onChange={(v) => void updateSettings({ showContinueOnHome: v })}
                label="Mostrar continuar assistindo na página inicial"
              />
            </SettingRow>
          </div>
        </section>

        <section className="panel-card settings-card" aria-labelledby="settings-playback">
          <div className="panel-card-head">
            <h3 id="settings-playback">
              <PlayCircle size={18} /> Reprodução
            </h3>
            <InfoPill>Player</InfoPill>
          </div>

          <div className="settings-rows">
            <SettingRow label="Qualidade preferida" description="Qualidade inicial ao abrir um episódio, quando disponível." htmlFor="setting-quality" testId="setting-quality-row">
              <select
                id="setting-quality"
                className="select"
                value={settings.defaultQuality}
                onChange={(e) => void updateSettings({ defaultQuality: e.target.value as Settings['defaultQuality'] })}
                data-testid="setting-quality"
              >
                {QUALITY_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </SettingRow>

            <SettingRow label="Velocidade padrão" description="Velocidade de reprodução ao iniciar um episódio." htmlFor="setting-rate" testId="setting-rate-row">
              <select
                id="setting-rate"
                className="select"
                value={settings.defaultRate}
                onChange={(e) => void updateSettings({ defaultRate: Number(e.target.value) })}
                data-testid="setting-rate"
              >
                {RATE_OPTIONS.map((r) => (
                  <option key={r} value={r}>
                    {formatSpeed(r)}
                  </option>
                ))}
              </select>
            </SettingRow>

            <SettingRow label="Volume padrão" description={`Volume inicial do player: ${Math.round(settings.defaultVolume * 100)}%.`} htmlFor="setting-volume" testId="setting-volume-row">
              <div className="range-control">
                <input
                  id="setting-volume"
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={settings.defaultVolume}
                  onChange={(e) => void updateSettings({ defaultVolume: Number(e.target.value) })}
                  aria-label="Volume padrão"
                  data-testid="setting-volume"
                />
                <span className="range-value">{Math.round(settings.defaultVolume * 100)}%</span>
              </div>
            </SettingRow>

            <SettingRow label="Reproduzir próximo episódio automaticamente" description="Ao terminar um episódio, inicia o próximo após uma contagem regressiva." testId="setting-autonext-row">
              <Switch
                checked={settings.autoPlayNext}
                onChange={(v) => void updateSettings({ autoPlayNext: v })}
                label="Reproduzir próximo episódio automaticamente"
              />
            </SettingRow>

            <SettingRow label="Espera antes do próximo episódio" description="Tempo da contagem regressiva para cancelar, se quiser." htmlFor="setting-autonext-delay" testId="setting-autonext-delay-row">
              <select
                id="setting-autonext-delay"
                className="select"
                value={settings.autoNextDelay}
                onChange={(e) => void updateSettings({ autoNextDelay: Number(e.target.value) })}
                data-testid="setting-autonext-delay"
                disabled={!settings.autoPlayNext}
              >
                {NEXT_DELAYS.map((s) => (
                  <option key={s} value={s}>
                    {s} segundos
                  </option>
                ))}
              </select>
            </SettingRow>

            <SettingRow label="Retomar de onde parou" description="Ao reabrir um episódio, continua a partir do último ponto salvo." testId="setting-resume-row">
              <Switch
                checked={settings.resumePlayback}
                onChange={(v) => void updateSettings({ resumePlayback: v })}
                label="Retomar de onde parou"
              />
            </SettingRow>

            <SettingRow
              label="Pular abertura"
              description="Exibe o botão “Pular abertura” somente durante a abertura configurada para cada anime. O início e o fim são definidos por anime no player (Ajustes › Abertura deste anime); não há duração global."
              testId="setting-skip-intro-row"
            >
              <Switch
                checked={settings.skipIntroEnabled}
                onChange={(v) => void updateSettings({ skipIntroEnabled: v })}
                label="Pular abertura"
              />
            </SettingRow>

            <SettingRow
              label="Pular abertura automaticamente"
              description="Ao chegar ao início da abertura configurada para o anime, pula direto para o fim do intervalo. Um aviso permite desfazer."
              testId="setting-auto-skip-intro-row"
            >
              <Switch
                checked={settings.autoSkipIntro}
                onChange={(v) => void updateSettings({ autoSkipIntro: v })}
                label="Pular abertura automaticamente"
              />
            </SettingRow>

            <SettingRow
              label="Player externo padrão"
              description="Player usado pelo botão “Abrir em player externo (VLC/MPV)” no player."
              htmlFor="setting-external-player"
              testId="setting-external-player-row"
            >
              <select
                id="setting-external-player"
                className="select"
                value={settings.externalPlayer}
                onChange={(e) => void updateSettings({ externalPlayer: e.target.value as Settings['externalPlayer'] })}
                data-testid="setting-external-player"
              >
                <option value="auto">Automático (primeiro disponível)</option>
                <option value="vlc">VLC media player</option>
                <option value="mpv">MPV</option>
              </select>
            </SettingRow>
          </div>
        </section>

        <section className="panel-card settings-card settings-card-wide" aria-labelledby="settings-subtitles">
          <div className="panel-card-head">
            <h3 id="settings-subtitles">
              <Captions size={18} /> Legendas
            </h3>
            <InfoPill>Acessibilidade</InfoPill>
          </div>

          <div className="subtitle-settings-layout">
            <div className="settings-rows subtitle-rows">
              <SettingRow label="Tamanho do texto" htmlFor="setting-subtitle-size" testId="setting-subtitle-size-row">
                <select
                  id="setting-subtitle-size"
                  className="select"
                  value={settings.subtitleSize}
                  onChange={(e) => void updateSettings({ subtitleSize: e.target.value as Settings['subtitleSize'] })}
                  data-testid="setting-subtitle-size"
                >
                  <option value="small">Pequeno</option>
                  <option value="medium">Médio</option>
                  <option value="large">Grande</option>
                  <option value="xlarge">Muito grande</option>
                </select>
              </SettingRow>

              <SettingRow label="Cor do texto" testId="setting-subtitle-color-row">
                <div className="color-swatches" role="group" aria-label="Cor das legendas">
                  {Object.entries(SUBTITLE_COLORS).map(([id, hex]) => {
                    const active = settings.subtitleColor === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        className={`color-swatch ${active ? 'is-active' : ''}`}
                        aria-pressed={active}
                        aria-label={`Legenda ${COLOR_LABELS[id] ?? id}`}
                        title={COLOR_LABELS[id] ?? id}
                        onClick={() => void updateSettings({ subtitleColor: id as Settings['subtitleColor'] })}
                        data-testid={`setting-subtitle-color-${id}`}
                      >
                        <span style={{ background: hex }} />
                        {active && <Check size={14} />}
                      </button>
                    );
                  })}
                </div>
              </SettingRow>

              <SettingRow label="Fundo" htmlFor="setting-subtitle-background" testId="setting-subtitle-background-row">
                <select
                  id="setting-subtitle-background"
                  className="select"
                  value={settings.subtitleBackground}
                  onChange={(e) => void updateSettings({ subtitleBackground: e.target.value as Settings['subtitleBackground'] })}
                  data-testid="setting-subtitle-background"
                >
                  <option value="dark">Escura translúcida</option>
                  <option value="light">Clara translúcida</option>
                  <option value="none">Sem fundo</option>
                </select>
              </SettingRow>

              <SettingRow
                label="Sincronia (atraso)"
                description="Valores positivos atrasam as legendas; negativos adiantam. Também ajustável durante a reprodução."
                htmlFor="setting-subtitle-offset"
                testId="setting-subtitle-offset-row"
              >
                <div className="range-control">
                  <input
                    id="setting-subtitle-offset"
                    type="range"
                    min={-10}
                    max={10}
                    step={0.5}
                    value={settings.subtitleOffset}
                    onChange={(e) => void updateSettings({ subtitleOffset: Number(e.target.value) })}
                    aria-label="Sincronia das legendas em segundos"
                    data-testid="setting-subtitle-offset"
                  />
                  <span className="range-value" data-testid="setting-subtitle-offset-value">
                    {formatOffset(settings.subtitleOffset)}
                  </span>
                </div>
              </SettingRow>
            </div>

            <div className="subtitle-preview-wrap">
              <span className="setting-label">Pré-visualização</span>
              <div className="subtitle-preview-stage" data-testid="subtitle-preview">
                <div className="subtitle-preview-bg" aria-hidden="true" />
                <span
                  className={`subtitle-preview-line subtitle-bg-${settings.subtitleBackground}`}
                  style={{ color: SUBTITLE_COLORS[settings.subtitleColor], fontSize: previewFontSize }}
                >
                  Assim ficarão suas legendas no player.
                </span>
              </div>
              <p className="setting-desc">Tamanho e cor também podem ser ajustados nas configurações do player durante o episódio.</p>
            </div>
          </div>
        </section>

        <section className="panel-card settings-card settings-card-wide" aria-labelledby="settings-shortcuts">
          <div className="panel-card-head">
            <h3 id="settings-shortcuts">
              <Keyboard size={18} /> Atalhos de teclado do player
            </h3>
            <div className="panel-card-head-actions">
              <InfoPill tone={recordingId ? 'accent' : 'default'}>{recordingId ? 'Gravando atalho...' : 'Configurável'}</InfoPill>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => void restoreShortcuts()} data-testid="shortcuts-restore">
                <RotateCcw size={14} /> Restaurar atalhos
              </button>
            </div>
          </div>
          <p className="panel-card-text">
            Clique em <strong>Alterar</strong> e pressione a combinação desejada (por exemplo, <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + uma tecla). Use <kbd>Esc</kbd> para cancelar ou <kbd>Backspace</kbd> para deixar a ação sem atalho. Combinações repetidas são recusadas.
          </p>

          <div className="shortcuts-list" data-testid="shortcuts-list">
            {SHORTCUT_ACTIONS.map((action) => {
              const combo = settings.shortcuts[action.id] ?? '';
              const recording = recordingId === action.id;
              const otherRecording = !!recordingId && !recording;
              return (
                <div className={`shortcut-row ${recording ? 'is-recording' : ''}`} key={action.id} data-testid={`shortcut-row-${action.id}`}>
                  <div className="shortcut-text">
                    <strong>{action.label}</strong>
                    <small>{action.description}</small>
                  </div>
                  <div className="shortcut-controls">
                    <span className={`keycap ${recording ? 'is-recording' : ''} ${!combo ? 'is-empty' : ''}`} data-testid={`shortcut-value-${action.id}`} data-combo={combo}>
                      {recording ? 'Pressione as teclas...' : combo ? formatKeyCombo(combo) : 'Sem atalho'}
                    </span>
                    {recording ? (
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setRecordingId(null)} data-testid={`shortcut-cancel-${action.id}`}>
                        <X size={14} /> Cancelar
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="btn btn-glass btn-sm"
                          onClick={() => setRecordingId(action.id)}
                          disabled={otherRecording}
                          data-testid={`shortcut-btn-${action.id}`}
                        >
                          Alterar
                        </button>
                        {combo && (
                          <button
                            type="button"
                            className="icon-btn shortcut-clear-btn"
                            onClick={() => void changeShortcut(action.id, '')}
                            disabled={otherRecording}
                            title={`Remover atalho de ${action.label}`}
                            aria-label={`Remover atalho de ${action.label}`}
                            data-testid={`shortcut-clear-${action.id}`}
                          >
                            <X size={15} />
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          <p className="shortcut-note">
            <strong>Dica:</strong> fora do player, pressione <kbd>/</kbd> em qualquer página para ir direto ao campo de busca.
          </p>
        </section>

        <section className="panel-card settings-card" aria-labelledby="settings-system">
          <div className="panel-card-head">
            <h3 id="settings-system">
              <MonitorUp size={18} /> Sistema
            </h3>
            <InfoPill>Windows</InfoPill>
          </div>
          <div className="settings-rows">
            <SettingRow
              label="Minimizar para a bandeja"
              description="Ao fechar ou minimizar a janela, o Banana Ani continua rodando na bandeja do sistema para monitorar capítulos novos e atualizações. Use o ícone na bandeja para reabrir ou sair."
              testId="setting-minimize-to-tray-row"
            >
              <Switch
                checked={settings.minimizeToTray}
                onChange={(v) => void updateSettings({ minimizeToTray: v })}
                label="Minimizar para a bandeja"
              />
            </SettingRow>
            <SettingRow
              label="Notificações do Windows"
              description="Mostra notificações nativas para capítulos novos de mangás acompanhados e atualizações do aplicativo. Ficam desligadas por padrão, são silenciosas e só aparecem com o app em segundo plano; clicar abre a tela correspondente."
              testId="setting-desktop-notifications-row"
            >
              <Switch
                checked={settings.desktopNotifications}
                onChange={(v) => void updateSettings({ desktopNotifications: v })}
                label="Notificações do Windows"
              />
            </SettingRow>
            <SettingRow
              label="Lembrar última tela"
              description="Ao reabrir o aplicativo, volta para a última tela visitada (exceto login e player)."
              testId="setting-remember-last-screen-row"
            >
              <Switch
                checked={settings.rememberLastScreen}
                onChange={(v) => void updateSettings({ rememberLastScreen: v })}
                label="Lembrar última tela"
              />
            </SettingRow>
            <SettingRow label="Iniciar com o Windows" description="Abre o Banana Ani automaticamente ao entrar no Windows." testId="setting-autostart-row">
              <Switch checked={autostart} onChange={(v) => void setAutostart(v)} label="Iniciar com o Windows" />
            </SettingRow>
            <SettingRow label="Limpar cache" description="Remove capas, respostas de catálogo e arquivos temporários de navegação. Histórico e favoritos são mantidos." testId="setting-cache-row">
              <button type="button" className="btn btn-glass btn-sm" onClick={() => void handleClearCache()} disabled={cacheBusy} data-testid="clear-cache">
                <Trash2 size={15} /> {cacheBusy ? 'Limpando...' : 'Limpar cache'}
              </button>
            </SettingRow>
            <SettingRow label="Pasta de dados" description={userDataPath || 'Banco local, sessão e cache do aplicativo.'} testId="setting-folder-row">
              <button type="button" className="btn btn-glass btn-sm" onClick={() => void handleOpenFolder()} disabled={folderBusy} data-testid="open-data-folder">
                <FolderOpen size={15} /> Abrir pasta
              </button>
            </SettingRow>
          </div>
          <div className="settings-subsection" data-testid="settings-backup-section">
            <h4>Backup e restauração</h4>
            <p className="panel-hint">
              Exporta histórico, favoritos, progresso de leitura, preferências do player e configurações em um arquivo JSON local. Senhas, tokens e sessão nunca são incluídos; na importação, os dados são mesclados com os atuais.
            </p>
            <div className="settings-inline-actions">
              <button
                type="button"
                className="btn btn-glass btn-sm"
                onClick={() => void handleExportBackup()}
                disabled={backupBusy !== null}
                data-testid="backup-export-btn"
              >
                <Download size={15} /> {backupBusy === 'export' ? 'Exportando...' : 'Exportar backup (.json)'}
              </button>
              <button
                type="button"
                className="btn btn-glass btn-sm"
                onClick={() => void handleImportBackup()}
                disabled={backupBusy !== null}
                data-testid="backup-import-btn"
              >
                <Upload size={15} /> {backupBusy === 'import' ? 'Importando...' : 'Importar backup'}
              </button>
            </div>

            <div className="backup-auto" data-testid="backup-auto">
              <h5>Backup automático local</h5>
              <div className="settings-rows">
                <SettingRow
                  label="Backups automáticos locais"
                  description="Gera backups periódicos na pasta de backups dentro da pasta de dados do aplicativo. Os 5 backups automáticos mais recentes são mantidos."
                  testId="setting-auto-backup-row"
                >
                  <Switch
                    checked={settings.autoBackup}
                    onChange={(v) => void updateSettings({ autoBackup: v })}
                    label="Backups automáticos locais"
                  />
                </SettingRow>
                <SettingRow
                  label="Frequência do backup automático"
                  description="Diário gera um backup por dia; semanal, um por semana."
                  htmlFor="setting-backup-frequency"
                  testId="setting-backup-frequency-row"
                >
                  <select
                    id="setting-backup-frequency"
                    className="select"
                    value={settings.autoBackupFrequency}
                    onChange={(e) =>
                      void updateSettings({ autoBackupFrequency: e.target.value as Settings['autoBackupFrequency'] })
                    }
                    disabled={!settings.autoBackup}
                    data-testid="setting-backup-frequency"
                  >
                    <option value="daily">Diário</option>
                    <option value="weekly">Semanal</option>
                  </select>
                </SettingRow>
              </div>
              <div className="settings-inline-actions">
                <button
                  type="button"
                  className="btn btn-glass btn-sm"
                  onClick={() => void handleCreateBackup()}
                  disabled={createBackupBusy}
                  data-testid="backup-create-btn"
                >
                  {createBackupBusy ? <Spinner size={14} /> : <Database size={15} />}{' '}
                  {createBackupBusy ? 'Criando...' : 'Criar backup agora'}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => void loadBackups()}
                  data-testid="backup-refresh-btn"
                >
                  <RefreshCw size={14} /> Atualizar lista
                </button>
              </div>
              {backups.length > 0 ? (
                <ul className="backup-list" data-testid="backup-list">
                  {backups.map((b, i) => (
                    <li
                      key={b.path}
                      className="backup-item"
                      data-testid={`backup-item-${i}`}
                      data-auto={b.auto ? 'true' : 'false'}
                    >
                      <div className="backup-item-info">
                        <span className={`backup-item-tag ${b.auto ? 'is-auto' : 'is-manual'}`}>
                          {b.auto ? 'Automático' : 'Manual'}
                        </span>
                        <strong title={b.path}>{b.name}</strong>
                        <small>
                          {formatDate(b.modifiedAt)} · {formatBytes(b.size)}
                        </small>
                      </div>
                      <button
                        type="button"
                        className="btn btn-glass btn-sm"
                        onClick={() => setRestoreTarget(b)}
                        data-testid={`backup-restore-${i}`}
                      >
                        <RotateCcw size={14} /> Restaurar
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="backup-empty" data-testid="backup-empty">
                  Nenhum backup local ainda. Use “Criar backup agora” ou mantenha os backups automáticos ativados.
                </p>
              )}
            </div>
          </div>
          <div className="settings-subsection" data-testid="settings-update-section">
            <h4>Atualizações do aplicativo</h4>
            <div className="settings-rows">
              <SettingRow
                label="Baixar e instalar atualizações automaticamente"
                description="Em cópias instaladas pelo instalador, o Banana Ani baixa, confere o SHA-256, instala e reinicia sozinho ao encontrar uma versão nova. Desative para apenas avisar."
                testId="setting-auto-update-row"
              >
                <Switch
                  checked={settings.autoUpdate}
                  onChange={(v) => void updateSettings({ autoUpdate: v })}
                  label="Baixar e instalar atualizações automaticamente"
                />
              </SettingRow>
            </div>
            <div className="update-server-config" data-testid="update-server-config">
              <div>
                <label className="setting-label" htmlFor="update-server-url">
                  Servidor de atualizações
                </label>
                <p className="setting-desc" id="update-server-url-help">
                  Endereço do manifesto <code>latest.json</code>. Use HTTPS; HTTP só é aceito para servidor local
                  (localhost/127.0.0.1). Em branco, vale a URL embutida no build.
                </p>
              </div>
              <div className="update-server-input-row">
                <input
                  ref={serverInputRef}
                  id="update-server-url"
                  className="update-server-input"
                  type="url"
                  inputMode="url"
                  spellCheck={false}
                  autoComplete="off"
                  placeholder="https://atualizacoes.exemplo.com/latest.json"
                  value={serverInput}
                  onChange={(e) => {
                    setServerInput(e.target.value);
                    if (serverError) setServerError(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleSaveServer();
                    }
                  }}
                  aria-describedby={serverError ? 'update-server-url-help update-server-error' : 'update-server-url-help'}
                  aria-invalid={serverError ? true : undefined}
                  data-testid="update-server-url"
                />
                <button
                  type="button"
                  className="btn btn-glass btn-sm"
                  onClick={() => void handleSaveServer()}
                  disabled={serverSaving || !serverDirty}
                  data-testid="save-update-server-btn"
                >
                  {serverSaving ? <RefreshCw size={14} className="spin" /> : <Server size={14} />} Salvar servidor
                </button>
                {settings.updateServerUrl ? (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => void handleSaveServer('')}
                    disabled={serverSaving}
                    data-testid="clear-update-server-btn"
                  >
                    Limpar
                  </button>
                ) : null}
              </div>
              {serverError && (
                <p className="update-server-error" id="update-server-error" role="alert" data-testid="update-server-error">
                  {serverError}
                </p>
              )}
              <p className="update-server-current" data-testid="update-server-current" data-source={updateServer.source}>
                <Server size={13} aria-hidden="true" />
                <span>
                  {updateServer.url ? (
                    <>
                      Servidor ativo: <span className="update-server-url">{updateServer.url}</span>{' '}
                      <span className="update-server-origin">
                        ({updateServerSourceLabel(updateServer.source)}
                        {updateServer.source === 'env' ? ' — tem prioridade' : ''})
                      </span>
                    </>
                  ) : (
                    'Nenhum servidor configurado: o status das atualizações fica “não configurado”.'
                  )}
                </span>
              </p>
            </div>
            <div className="settings-inline-actions">
              <button
                type="button"
                className="btn btn-glass btn-sm"
                onClick={() => void handleCheckUpdates()}
                disabled={updateBusy}
                data-testid="check-updates-btn"
              >
                <RefreshCw size={15} className={updateBusy ? 'spin' : ''} />{' '}
                {updateBusy ? 'Verificando...' : 'Verificar atualizações'}
              </button>
              {updateResult?.status === 'available' &&
                updateResult.canAutoUpdate &&
                (installRunning ? (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled
                    data-testid="update-installing-btn"
                  >
                    <RefreshCw size={15} className="spin" /> Atualizando...
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => void handleInstallUpdate()}
                    disabled={updateBusy}
                    title="Baixa o instalador, confere o SHA-256, instala e reinicia o Banana Ani"
                    data-testid="update-install-btn"
                  >
                    {installFailed ? <RefreshCw size={15} /> : <Download size={15} />}{' '}
                    {installFailed ? 'Tentar novamente' : 'Baixar e instalar'}
                  </button>
                ))}
              {updateResult?.status === 'available' &&
                updateResult.url &&
                (!updateResult.canAutoUpdate || installFailed) && (
                  <button
                    type="button"
                    className={`btn btn-sm ${updateResult.canAutoUpdate ? 'btn-glass' : 'btn-primary'}`}
                    onClick={() => void handleOpenUpdateUrl(updateResult.url as string)}
                    data-testid="update-download-btn"
                  >
                    <ExternalLink size={15} /> Abrir página de download
                  </button>
                )}
            </div>
            {updateResult && (
              <p
                className={`settings-update-result is-${updateResult.status}`}
                role="status"
                aria-live="polite"
                data-testid="update-status"
                data-status={updateResult.status}
              >
                {updateStatusText(updateResult)}
              </p>
            )}
            {updateResult?.status === 'available' && updateResult.url && (
              <p className="update-release-meta" data-testid="update-release-meta">
                <span>Tamanho: {updateResult.size ? formatBytes(updateResult.size) : 'não informado'}</span>
                <span>
                  SHA-256:{' '}
                  <code title={updateResult.sha256}>
                    {updateResult.sha256 ? `${updateResult.sha256.slice(0, 12)}…` : 'não informado'}
                  </code>
                </span>
              </p>
            )}
            {updateResult?.status === 'available' && (
              <UpdateNotes version={updateResult.latestVersion} notes={updateResult.notes} testId="update-notes" />
            )}
            {installForVersion && (installRunning || installFailed) && (
              <div
                className={`app-update-install ${installFailed ? 'is-error' : ''}`}
                data-testid="update-install-status"
                data-phase={installForVersion.phase}
              >
                {installRunning && (
                  <div
                    className={`app-update-progress ${installPercent === null ? 'is-indeterminate' : ''}`}
                    role="progressbar"
                    aria-label="Progresso do download da atualização"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={installPercent ?? undefined}
                    data-testid="update-install-progress"
                  >
                    <span style={installPercent === null ? undefined : { width: `${installPercent}%` }} />
                  </div>
                )}
                <p className="app-update-install-text" role="status" aria-live="polite">
                  {installText}
                </p>
              </div>
            )}
            {updateResult?.status === 'available' && !installFailed && (
              <p className="panel-hint" data-testid="update-hint">
                {installRunning
                  ? 'O Banana Ani baixa o instalador oficial, confere o SHA-256 e reinicia para concluir a atualização. Seus dados locais são preservados.'
                  : updateAvailableHint(updateResult, settings.autoUpdate)}
              </p>
            )}
            <p className="panel-hint">
              O Banana Ani verifica atualizações ao abrir, a cada 6 horas e ao voltar o foco. A checagem consulta o manifesto
              do servidor ativo: variável <code>BANANAANI_UPDATE_URL</code> (prioridade), endereço salvo aqui ou URL embutida
              no build.
            </p>
          </div>
          <div className="settings-version">
            <Gauge size={15} /> Banana Ani versão {version} • banco local SQLite
          </div>
        </section>

        <section
          className="panel-card settings-card settings-card-wide"
          aria-labelledby="settings-storage"
          data-testid="settings-storage-section"
        >
          <div className="panel-card-head">
            <h3 id="settings-storage">
              <HardDrive size={18} /> Armazenamento
            </h3>
            <div className="panel-card-head-actions">
              {storage && <InfoPill>{formatBytes(storage.totalBytes)}</InfoPill>}
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => void loadStorage()}
                disabled={storageLoading}
                data-testid="storage-refresh"
              >
                <RefreshCw size={14} className={storageLoading ? 'spin' : ''} /> Atualizar
              </button>
            </div>
          </div>
          <p className="panel-card-text">
            Veja quanto espaço cada categoria ocupa e limpe apenas o que precisar. Histórico, favoritos, configurações e
            backups não são apagados ao limpar catálogo, capas ou páginas de mangá.
          </p>
          {storage ? (
            <>
              <div className="storage-summary" data-testid="storage-summary">
                <span>
                  <strong>{formatBytes(storage.totalBytes)}</strong> usados pelo aplicativo
                </span>
                {typeof storage.diskFreeBytes === 'number' && (
                  <span data-testid="storage-disk-free">
                    <strong>{formatBytes(storage.diskFreeBytes)}</strong> livres no disco
                    {typeof storage.diskTotalBytes === 'number' ? ` de ${formatBytes(storage.diskTotalBytes)}` : ''}
                  </span>
                )}
              </div>
              <div className="storage-list" data-testid="storage-list">
                {STORAGE_ORDER.map((id) => {
                  const cat = storage.categories.find((c) => c.id === id);
                  const bytes = cat?.bytes ?? 0;
                  const canClear = id !== 'other';
                  const items = typeof cat?.items === 'number' ? cat.items : 0;
                  return (
                    <div className="storage-row" key={id} data-testid={`storage-row-${id}`}>
                      <div className="storage-row-text">
                        <strong>{STORAGE_LABEL[id]}</strong>
                        <small>
                          {STORAGE_DESC[id]}
                          {id !== 'catalog' && items > 0
                            ? ` · ${items} ${items === 1 ? 'arquivo' : 'arquivos'}`
                            : ''}
                        </small>
                      </div>
                      <div className="storage-row-size" data-testid={`storage-size-${id}`}>
                        {formatBytes(bytes)}
                      </div>
                      {canClear ? (
                        <button
                          type="button"
                          className="btn btn-danger-ghost btn-sm"
                          onClick={() => setClearTarget(id)}
                          disabled={storageBusy !== null || bytes <= 0}
                          data-testid={`storage-clear-${id}`}
                        >
                          {storageBusy === id ? <Spinner size={14} /> : <Trash2 size={14} />}
                          {storageBusy === id ? 'Limpando...' : 'Limpar'}
                        </button>
                      ) : (
                        <span
                          className="storage-protected"
                          title="Inclui backups, configurações e outros dados que não são apagados por aqui."
                        >
                          Protegido
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
              <p className="panel-hint">
                Pasta de dados: <code>{storage.dataPath}</code>
              </p>
            </>
          ) : (
            <div className="panel-loading" role="status">
              <Spinner size={18} label={storageLoading ? 'Calculando uso de armazenamento...' : 'Uso indisponível.'} />
            </div>
          )}
        </section>

        <section className="panel-card settings-card about-reset-card">
          <div className="panel-card-head">
            <h3>
              <Database size={18} /> Sobre as configurações
            </h3>
          </div>
          <p className="panel-card-text">
            As preferências são gravadas no banco de dados local e continuam valendo depois de fechar e reabrir o aplicativo. Restaurar os padrões redefine aparência, reprodução, legendas e atalhos, sem apagar histórico, favoritos ou a opção de iniciar com o Windows.
          </p>
          <div className="about-reset-actions">
            <button type="button" className="btn btn-danger-ghost" onClick={() => setResetOpen(true)} data-testid="reset-settings-bottom">
              <RotateCcw size={16} /> Restaurar configurações padrão
            </button>
          </div>
          <div className="settings-tip">
            <Eye size={15} />
            <span>As mudanças de cor e de legendas aparecem imediatamente em todo o aplicativo e no player.</span>
          </div>
        </section>
      </div>

      <ConfirmDialog
        open={resetOpen}
        title="Restaurar configurações padrão?"
        description="Aparência, reprodução, legendas e atalhos voltam aos valores originais. Seu histórico, favoritos e a inicialização com o Windows não serão alterados."
        confirmLabel="Restaurar padrões"
        danger
        onCancel={() => setResetOpen(false)}
        onConfirm={handleReset}
      />

      <ConfirmDialog
        open={restoreTarget !== null}
        title="Restaurar este backup?"
        description={
          restoreTarget
            ? `Os dados de ${restoreTarget.name} serão mesclados aos atuais (histórico, favoritos, progresso de leitura, preferências e configurações).`
            : undefined
        }
        confirmLabel="Restaurar backup"
        onCancel={() => setRestoreTarget(null)}
        onConfirm={handleRestoreBackup}
      />

      <ConfirmDialog
        open={clearTarget !== null}
        title={clearTarget ? `Limpar ${STORAGE_LABEL[clearTarget]}?` : 'Limpar dados?'}
        description={
          clearTarget
            ? `${STORAGE_DESC[clearTarget]} Esta ação não pode ser desfeita.`
            : undefined
        }
        confirmLabel="Limpar"
        danger
        onCancel={() => setClearTarget(null)}
        onConfirm={handleClearStorage}
      />
    </div>
  );
}
