import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AnimeCard,
  AuthResult,
  DownloadItem,
  HistoryEntry,
  LoginInput,
  MangaCard,
  MangaChapterMeta,
  MangaFavorite,
  MangaHistoryEntry,
  MangaProgress,
  MangaProgressInput,
  Mode,
  Profile,
  ProgressInput,
  RegisterInput,
  Settings,
  UpdateCheckResult,
  UpdateInstallState,
  UpdatesFeed,
} from '@shared/types';
import { ACCENTS, APP_VERSION, DEFAULT_SETTINGS } from '@shared/defaults';
import { normalizeUpdateServerUrl, type UpdateServerConfig } from '@shared/version';
import {
  CONTENT_AUTO_INTERVAL_MS,
  CONTENT_FOCUS_MIN_INTERVAL_MS,
  UPDATE_AUTO_INITIAL_DELAY_MS,
  UPDATE_AUTO_INTERVAL_MS,
  UPDATE_FOCUS_MIN_INTERVAL_MS,
  shouldRunScheduledCheck,
} from '@shared/updateSchedule';
import { api, errMsg } from '../api';
import { isUpdateInstallRunning } from '../lib/updates';

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastItem {
  id: number;
  kind: 'success' | 'error' | 'info';
  message: string;
  action?: ToastAction;
}

interface AppContextValue {
  ready: boolean;
  fatalError: string | null;
  mode: Mode;
  profile: Profile | null;
  settings: Settings;
  autostart: boolean;
  userDataPath: string;
  version: string;
  toasts: ToastItem[];
  authNotice: string | null;
  libraryLoading: boolean;
  libraryError: string | null;
  history: HistoryEntry[];
  favorites: AnimeCard[];
  searchHistory: string[];
  mangaFavorites: MangaFavorite[];
  mangaHistory: MangaHistoryEntry[];
  mangaProgress: MangaProgress[];
  downloads: DownloadItem[];
  updates: UpdatesFeed | null;
  updateCheck: UpdateCheckResult | null;
  updateBusy: boolean;
  /** Servidor de atualizações efetivo (endereço + origem: ambiente, Configurações ou build). */
  updateServer: UpdateServerConfig;
  /** Download/instalação automática em andamento ou com erro (acompanhado por polling). */
  updateInstall: UpdateInstallState | null;
  checkForUpdates(): Promise<UpdateCheckResult>;
  /** Inicia (ou reinicia) o download, a verificação e a instalação da atualização encontrada. */
  installUpdate(): Promise<UpdateInstallState>;
  showToast(message: string, kind?: ToastItem['kind'], action?: ToastAction): void;
  dismissToast(id: number): void;
  clearAuthNotice(): void;
  login(input: LoginInput): Promise<AuthResult>;
  register(input: RegisterInput): Promise<AuthResult>;
  logout(): Promise<void>;
  /** Salva preferências; devolve false (e mostra toast) quando o processo principal rejeita. */
  updateSettings(patch: Partial<Settings>): Promise<boolean>;
  resetSettings(): Promise<void>;
  toggleSidebar(): void;
  refreshLibrary(): Promise<void>;
  refreshHistory(): Promise<void>;
  refreshFavorites(): Promise<void>;
  refreshSearchHistory(): Promise<void>;
  refreshMangaFavorites(): Promise<void>;
  refreshMangaHistory(): Promise<void>;
  refreshMangaProgress(): Promise<void>;
  refreshDownloads(): Promise<void>;
  refreshUpdates(opts?: { refresh?: boolean }): Promise<UpdatesFeed | null>;
  markUpdatesSeen(mangaId?: string): Promise<UpdatesFeed | null>;
  toggleFavorite(animeId: string): Promise<boolean>;
  toggleMangaFavorite(card: MangaCard): Promise<boolean>;
  saveProgress(input: ProgressInput): Promise<HistoryEntry>;
  saveMangaProgress(input: MangaProgressInput): Promise<MangaProgress>;
  setMangaChapterRead(mangaId: string, chapterId: string, read: boolean, meta?: MangaChapterMeta): Promise<void>;
  setEpisodeWatched(input: ProgressInput, watched: boolean): Promise<void>;
  setEpisodesWatched(inputs: ProgressInput[], watched: boolean): Promise<void>;
  reloadAfterImport(): Promise<void>;
  removeHistory(episodeId: string): Promise<void>;
  removeMangaHistory(mangaId: string, chapterId: string): Promise<void>;
  clearHistory(): Promise<void>;
  clearSearchHistory(): Promise<void>;
  setAutostart(enabled: boolean): Promise<void>;
  clearCache(): Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp deve ser usado dentro de AppProvider');
  return ctx;
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [fatalError, setFatalError] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>('none');
  const [profile, setProfile] = useState<Profile | null>(null);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [autostart, setAutostartState] = useState(false);
  const [userDataPath, setUserDataPath] = useState('');
  const [bootUpdateServer, setBootUpdateServer] = useState<UpdateServerConfig>({ url: '', source: 'none' });
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [libraryLoading, setLibraryLoading] = useState(false);
  const [libraryError, setLibraryError] = useState<string | null>(null);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [favorites, setFavorites] = useState<AnimeCard[]>([]);
  const [searchHistory, setSearchHistory] = useState<string[]>([]);
  const [mangaFavorites, setMangaFavorites] = useState<MangaFavorite[]>([]);
  const [mangaHistory, setMangaHistory] = useState<MangaHistoryEntry[]>([]);
  const [mangaProgress, setMangaProgress] = useState<MangaProgress[]>([]);
  const [downloads, setDownloads] = useState<DownloadItem[]>([]);
  const [updates, setUpdates] = useState<UpdatesFeed | null>(null);
  const [updateCheck, setUpdateCheck] = useState<UpdateCheckResult | null>(null);
  const [updateBusy, setUpdateBusy] = useState(false);
  const [updateInstall, setUpdateInstall] = useState<UpdateInstallState | null>(null);
  const toastId = useRef(1);
  const validatedRef = useRef(false);
  const modeRef = useRef<Mode>('none');
  modeRef.current = mode;
  const updateInFlightRef = useRef<Promise<UpdateCheckResult> | null>(null);
  const lastUpdateCheckAtRef = useRef(0);
  const lastContentRefreshAtRef = useRef(0);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const notifiedChaptersRef = useRef<Map<string, string> | null>(null);
  const lastNotifiedUpdateRef = useRef<string>('');

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback(
    (message: string, kind: ToastItem['kind'] = 'info', action?: ToastAction) => {
      const id = toastId.current++;
      setToasts((prev) => [...prev.slice(-3), { id, kind, message, ...(action ? { action } : {}) }]);
      const timeout = action ? 8000 : kind === 'error' ? 5200 : 3200;
      window.setTimeout(() => dismissToast(id), timeout);
    },
    [dismissToast],
  );

  /** Notifica nativamente quando um mangá acompanhado ganha capítulo novo. */
  const notifyNewChapters = useCallback((feed: UpdatesFeed | null) => {
    if (!feed) return;
    const current = new Map<string, string>();
    for (const item of feed.items ?? []) {
      if (item && item.mangaId) current.set(String(item.mangaId), String(item.latestChapterId ?? ''));
    }
    const previous = notifiedChaptersRef.current;
    notifiedChaptersRef.current = current;
    if (previous === null) return; // primeira carga só registra a linha de base
    if (!settingsRef.current.desktopNotifications) return;
    const fresh = (feed.items ?? []).filter(
      (item) => previous.get(String(item.mangaId)) !== String(item.latestChapterId ?? ''),
    );
    if (!fresh.length) return;
    const chapters = fresh.reduce((sum, item) => sum + Math.max(1, item.newChapters?.length ?? 0), 0);
    const dedupeKey = `chapters:${fresh
      .map((item) => `${item.mangaId}:${item.latestChapterId ?? ''}`)
      .sort()
      .join('|')}`;
    const single = fresh.length === 1 ? fresh[0] : null;
    const payload = single
      ? {
          title: `Novo capítulo: ${single.mangaTitle}`,
          body: single.latestChapterTitle || 'Capítulo novo disponível',
          route: `/manga/${encodeURIComponent(single.mangaId)}`,
          dedupeKey,
        }
      : {
          title: 'Capítulos novos',
          body:
            chapters === 1
              ? '1 capítulo novo em um mangá acompanhado.'
              : `${chapters} capítulos novos em ${fresh.length} mangás acompanhados.`,
          route: '/atualizacoes',
          dedupeKey,
        };
    void api().showNotification(payload).catch(() => undefined);
  }, []);

  const notifyAppUpdate = useCallback((result: UpdateCheckResult | null) => {
    if (!result || result.status !== 'available' || !result.latestVersion) return;
    if (!settingsRef.current.desktopNotifications) return;
    const version = result.latestVersion;
    if (lastNotifiedUpdateRef.current === version) return;
    lastNotifiedUpdateRef.current = version;
    void api()
      .showNotification({
        title: 'Atualização disponível',
        body: `Banana Ani ${version} está disponível para download.`,
        route: '/atualizacoes',
        dedupeKey: `update:${version}`,
      })
      .catch(() => undefined);
  }, []);

  const clearDomain = useCallback(() => {
    setHistory([]);
    setFavorites([]);
    setSearchHistory([]);
    setMangaFavorites([]);
    setMangaHistory([]);
    setMangaProgress([]);
    setUpdates(null);
    setLibraryError(null);
  }, []);

  const refreshHistory = useCallback(async () => {
    try {
      setHistory(await api().getHistory());
    } catch (err) {
      setLibraryError(errMsg(err));
    }
  }, []);

  const refreshFavorites = useCallback(async () => {
    try {
      setFavorites(await api().getFavorites());
    } catch (err) {
      setLibraryError(errMsg(err));
    }
  }, []);

  const refreshSearchHistory = useCallback(async () => {
    try {
      setSearchHistory(await api().getSearchHistory());
    } catch {
      /* histórico de busca é opcional */
    }
  }, []);

  const refreshMangaFavorites = useCallback(async () => {
    try {
      setMangaFavorites(await api().getMangaFavorites());
    } catch (err) {
      setLibraryError(errMsg(err));
    }
  }, []);

  const refreshMangaHistory = useCallback(async () => {
    try {
      setMangaHistory(await api().getMangaHistory());
    } catch (err) {
      setLibraryError(errMsg(err));
    }
  }, []);

  const refreshMangaProgress = useCallback(async () => {
    try {
      setMangaProgress(await api().getMangaProgressList());
    } catch {
      /* progresso de leitura é opcional */
    }
  }, []);

  const refreshUpdates = useCallback(async (opts?: { refresh?: boolean }): Promise<UpdatesFeed | null> => {
    if (modeRef.current !== 'live') return null;
    lastContentRefreshAtRef.current = Date.now();
    try {
      const feed = await api().getUpdates(opts);
      setUpdates(feed);
      notifyNewChapters(feed);
      return feed;
    } catch {
      return null;
    }
  }, [notifyNewChapters]);

  const refreshDownloads = useCallback(async (): Promise<void> => {
    try {
      setDownloads(await api().getDownloads());
    } catch {
      /* downloads são opcionais */
    }
  }, []);

  // Mantém a lista de downloads sincronizada com o processo principal.
  useEffect(() => {
    let alive = true;
    api()
      .getDownloads()
      .then((items) => {
        if (alive) setDownloads(items);
      })
      .catch(() => undefined);
    let unsubscribe: (() => void) | null = null;
    try {
      unsubscribe = api().onDownloadsChanged((items) => {
        if (alive) setDownloads(items);
      });
    } catch {
      /* ponte indisponível em testes isolados */
    }
    return () => {
      alive = false;
      unsubscribe?.();
    };
  }, []);

  const checkForUpdates = useCallback((): Promise<UpdateCheckResult> => {
    if (updateInFlightRef.current) return updateInFlightRef.current;
    setUpdateBusy(true);
    lastUpdateCheckAtRef.current = Date.now();
    const request = (async (): Promise<UpdateCheckResult> => {
      try {
        const result = await api().checkForUpdates();
        setUpdateCheck(result);
        setUpdateInstall(result.install ?? null);
        notifyAppUpdate(result);
        return result;
      } catch (err) {
        const result: UpdateCheckResult = {
          status: 'error',
          currentVersion: APP_VERSION,
          checkedAt: Date.now(),
          message: errMsg(err, 'Não foi possível verificar atualizações.'),
        };
        setUpdateCheck(result);
        throw err;
      } finally {
        setUpdateBusy(false);
        updateInFlightRef.current = null;
      }
    })();
    updateInFlightRef.current = request;
    return request;
  }, [notifyAppUpdate]);

  const installUpdate = useCallback((): Promise<UpdateInstallState> => {
    const request = (async (): Promise<UpdateInstallState> => {
      try {
        const state = await api().installUpdate();
        setUpdateInstall(state);
        return state;
      } catch (err) {
        showToast(errMsg(err, 'Não foi possível iniciar a atualização.'), 'error');
        throw err;
      }
    })();
    return request;
  }, [showToast]);

  // Recupera uma atualização que já esteja em andamento (ex.: janela recarregada).
  useEffect(() => {
    if (!ready) return;
    let alive = true;
    api()
      .getUpdateInstallState()
      .then((state) => {
        if (alive) setUpdateInstall(state && state.phase !== 'idle' ? state : null);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [ready]);

  // Enquanto o processo principal baixa/verifica/instala, acompanha o estado por polling.
  const installPhase = updateInstall?.phase;
  useEffect(() => {
    if (!installPhase || !updateInstall || !isUpdateInstallRunning(updateInstall)) return;
    let cancelled = false;
    const tick = async () => {
      try {
        const state = await api().getUpdateInstallState();
        if (!cancelled) setUpdateInstall(state && state.phase !== 'idle' ? state : null);
      } catch {
        /* tenta novamente no próximo intervalo */
      }
    };
    const timer = window.setInterval(() => void tick(), 300);
    void tick();
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [installPhase]);

  // Checagem automática de novas versões do aplicativo: em cópias instaladas com a
  // atualização automática ativa, o processo principal já baixa, confere e instala sozinho.
  useEffect(() => {
    if (!ready) return;
    let started = false;
    const run = () => {
      started = true;
      void checkForUpdates().catch(() => undefined);
    };
    const initialTimer = window.setTimeout(run, UPDATE_AUTO_INITIAL_DELAY_MS);
    const interval = window.setInterval(run, UPDATE_AUTO_INTERVAL_MS);
    const onFocus = () => {
      if (!started || document.visibilityState === 'hidden') return;
      if (!shouldRunScheduledCheck(lastUpdateCheckAtRef.current, Date.now(), UPDATE_FOCUS_MIN_INTERVAL_MS)) return;
      run();
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(interval);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [ready, checkForUpdates]);

  // Mantém capítulos novos e badge de atualizações em dia durante sessões longas.
  useEffect(() => {
    if (!ready || mode !== 'live') return;
    lastContentRefreshAtRef.current = Date.now();
    const run = () => {
      if (modeRef.current !== 'live') return;
      void refreshUpdates({ refresh: true });
    };
    const interval = window.setInterval(run, CONTENT_AUTO_INTERVAL_MS);
    const onFocus = () => {
      if (document.visibilityState === 'hidden') return;
      if (!shouldRunScheduledCheck(lastContentRefreshAtRef.current, Date.now(), CONTENT_FOCUS_MIN_INTERVAL_MS)) return;
      run();
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [ready, mode, refreshUpdates]);

  const refreshLibrary = useCallback(async () => {
    setLibraryLoading(true);
    setLibraryError(null);
    try {
      const [h, f, s, mf, mh, mp] = await Promise.allSettled([
        api().getHistory(),
        api().getFavorites(),
        api().getSearchHistory(),
        api().getMangaFavorites(),
        api().getMangaHistory(),
        api().getMangaProgressList(),
      ]);
      if (h.status === 'fulfilled') setHistory(h.value);
      if (f.status === 'fulfilled') setFavorites(f.value);
      else setLibraryError(errMsg(f.reason));
      if (s.status === 'fulfilled') setSearchHistory(s.value);
      if (mf.status === 'fulfilled') setMangaFavorites(mf.value);
      if (mh.status === 'fulfilled') setMangaHistory(mh.value);
      if (mp.status === 'fulfilled') setMangaProgress(mp.value);
    } finally {
      setLibraryLoading(false);
    }
    void refreshUpdates();
  }, [refreshUpdates]);

  const applyBootstrap = useCallback(async () => {
    const b = await api().bootstrap();
    setSettings(b.settings);
    setMode(b.mode);
    setProfile(b.profile);
    setAutostartState(b.autostart);
    setUserDataPath(b.userDataPath);
    setBootUpdateServer(b.updateServer ?? { url: '', source: 'none' });
    return b;
  }, []);

  // Endereço do servidor de atualizações: a última checagem reflete o ambiente
  // em tempo real; antes dela, vale a origem carregada no bootstrap + a URL salva.
  const updateServer = useMemo<UpdateServerConfig>(() => {
    const checked = updateCheck?.serverSource;
    if (checked === 'env' && updateCheck?.serverUrl) return { url: updateCheck.serverUrl, source: 'env' };
    if (checked === 'none') return { url: '', source: 'none' };
    if (bootUpdateServer.source === 'env' && !checked) return bootUpdateServer;
    const saved = normalizeUpdateServerUrl(settings.updateServerUrl);
    if (saved) return { url: saved, source: 'settings' };
    if (checked === 'build' && updateCheck?.serverUrl) return { url: updateCheck.serverUrl, source: 'build' };
    if (bootUpdateServer.source === 'build') return bootUpdateServer;
    return { url: '', source: 'none' };
  }, [updateCheck, bootUpdateServer, settings.updateServerUrl]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const b = await applyBootstrap();
        if (cancelled) return;
        setReady(true);
        if (b.mode !== 'none') {
          void refreshLibrary();
          if (b.mode === 'live' && !validatedRef.current) {
            validatedRef.current = true;
            try {
              const res = await api().validateSession();
              if (!cancelled && res.valid === false) {
                setAuthNotice(res.reason ?? 'Sua sessão expirou. Entre novamente para continuar.');
                setMode('none');
                setProfile(null);
                clearDomain();
              }
            } catch {
              /* falha ao validar não desconecta */
            }
          }
        }
      } catch (err) {
        if (!cancelled) {
          setFatalError(errMsg(err, 'Não foi possível iniciar o aplicativo.'));
          setReady(true);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [applyBootstrap, refreshLibrary, clearDomain]);

  // Aplica o tema (cor de destaque e redução de animações) em tempo real.
  useEffect(() => {
    const accent = ACCENTS.find((a) => a.id === settings.accent) ?? ACCENTS[0];
    const root = document.documentElement;
    root.style.setProperty('--accent', accent.main);
    root.style.setProperty('--accent-strong', accent.strong);
    root.style.setProperty('--accent-deep', accent.deep);
    root.style.setProperty('--accent-soft', accent.soft);
    root.style.setProperty('--accent-ink', accent.ink);
    root.style.setProperty('--accent-rgb', accent.rgb);
    root.dataset.reduceMotion = settings.reduceMotion ? 'true' : 'false';
  }, [settings.accent, settings.reduceMotion]);

  useEffect(() => {
    document.title = 'Banana Ani';
  }, [mode]);

  const login = useCallback(
    async (input: LoginInput): Promise<AuthResult> => {
      const res = await api().login(input);
      if (res.ok) {
        setAuthNotice(null);
        await applyBootstrap();
        await refreshLibrary();
      }
      return res;
    },
    [applyBootstrap, refreshLibrary],
  );

  const register = useCallback(
    async (input: RegisterInput): Promise<AuthResult> => {
      const res = await api().register(input);
      if (res.ok) {
        setAuthNotice(null);
        await applyBootstrap();
        await refreshLibrary();
      }
      return res;
    },
    [applyBootstrap, refreshLibrary],
  );

  const logout = useCallback(async () => {
    try {
      await api().logout();
    } catch {
      /* ignore */
    }
    setMode('none');
    setProfile(null);
    setAuthNotice(null);
    clearDomain();
  }, [clearDomain]);

  const updateSettings = useCallback(
    async (patch: Partial<Settings>): Promise<boolean> => {
      const previous = settingsRef.current;
      setSettings((prev) => ({ ...prev, ...patch, shortcuts: { ...prev.shortcuts, ...(patch.shortcuts ?? {}) } }));
      try {
        const saved = await api().updateSettings(patch);
        setSettings(saved);
        return true;
      } catch (err) {
        // Reverte a alteração otimista para a interface não ficar diferente do que foi salvo.
        setSettings(previous);
        showToast(errMsg(err, 'Não foi possível salvar as configurações.'), 'error');
        return false;
      }
    },
    [showToast],
  );

  const resetSettings = useCallback(async () => {
    try {
      const s = await api().resetSettings();
      setSettings(s);
      showToast('Configurações restauradas para o padrão.', 'success');
    } catch (err) {
      showToast(errMsg(err, 'Não foi possível restaurar as configurações.'), 'error');
    }
  }, [showToast]);

  const toggleSidebar = useCallback(() => {
    void updateSettings({ sidebarCollapsed: !settings.sidebarCollapsed });
  }, [settings.sidebarCollapsed, updateSettings]);

  const toggleFavorite = useCallback(
    async (animeId: string): Promise<boolean> => {
      const res = await api().toggleFavorite(animeId);
      await refreshFavorites();
      return res.favorited;
    },
    [refreshFavorites],
  );

  const toggleMangaFavorite = useCallback(
    async (card: MangaCard): Promise<boolean> => {
      const favorited = await api().toggleMangaFavorite(card);
      await refreshMangaFavorites();
      void refreshUpdates();
      return favorited;
    },
    [refreshMangaFavorites, refreshUpdates],
  );

  const saveProgress = useCallback(async (input: ProgressInput): Promise<HistoryEntry> => {
    const entry = await api().saveProgress(input);
    setHistory((prev) => {
      const next = [entry, ...prev.filter((h) => h.episodeId !== entry.episodeId)];
      next.sort((a, b) => b.updatedAt - a.updatedAt);
      return next.slice(0, 200);
    });
    return entry;
  }, []);

  const saveMangaProgress = useCallback(async (input: MangaProgressInput): Promise<MangaProgress> => {
    const saved = await api().saveMangaProgress(input);
    setMangaProgress((prev) => {
      const next = [saved, ...prev.filter((p) => p.mangaId !== saved.mangaId)];
      next.sort((a, b) => b.updatedAt - a.updatedAt);
      return next.slice(0, 20);
    });
    setMangaHistory((prev) => {
      const entry: MangaHistoryEntry = {
        mangaId: saved.mangaId,
        mangaTitle: saved.mangaTitle,
        mangaCover: saved.mangaCover,
        chapterId: saved.chapterId,
        chapterTitle: saved.chapterTitle,
        chapterNumber: saved.chapterNumber,
        page: saved.page,
        totalPages: saved.totalPages,
        progress: saved.pageProgress,
        updatedAt: saved.updatedAt,
        completed: saved.completed,
      };
      const next = [entry, ...prev.filter((h) => !(h.mangaId === saved.mangaId && h.chapterId === saved.chapterId))];
      next.sort((a, b) => b.updatedAt - a.updatedAt);
      return next.slice(0, 200);
    });
    return saved;
  }, []);

  const setMangaChapterRead = useCallback(async (mangaId: string, chapterId: string, read: boolean, meta?: MangaChapterMeta): Promise<void> => {
    await api().setMangaChapterRead(mangaId, chapterId, read, meta);
    void refreshMangaHistory();
    void refreshMangaProgress();
  }, [refreshMangaHistory, refreshMangaProgress]);

  const setEpisodeWatched = useCallback(async (input: ProgressInput, watched: boolean): Promise<void> => {
    await api().setEpisodeWatched(input, watched);
    await refreshHistory();
  }, [refreshHistory]);

  const setEpisodesWatched = useCallback(async (inputs: ProgressInput[], watched: boolean): Promise<void> => {
    await api().setEpisodesWatched(inputs, watched);
    await refreshHistory();
  }, [refreshHistory]);

  const markUpdatesSeen = useCallback(async (mangaId?: string): Promise<UpdatesFeed | null> => {
    try {
      const feed = await api().markUpdatesSeen(mangaId);
      setUpdates(feed);
      notifyNewChapters(feed);
      return feed;
    } catch {
      return null;
    }
  }, [notifyNewChapters]);

  const reloadAfterImport = useCallback(async () => {
    await applyBootstrap();
    await refreshLibrary();
  }, [applyBootstrap, refreshLibrary]);

  const removeHistory = useCallback(async (episodeId: string) => {
    await api().removeHistory(episodeId);
    setHistory((prev) => prev.filter((h) => h.episodeId !== episodeId));
  }, []);

  const removeMangaHistory = useCallback(async (mangaId: string, chapterId: string) => {
    await api().removeMangaHistory(mangaId, chapterId);
    setMangaHistory((prev) => prev.filter((h) => !(h.mangaId === mangaId && h.chapterId === chapterId)));
  }, []);

  const clearHistory = useCallback(async () => {
    await api().clearHistory();
    setHistory([]);
  }, []);

  const clearSearchHistory = useCallback(async () => {
    await api().clearSearchHistory();
    setSearchHistory([]);
  }, []);

  const setAutostart = useCallback(
    async (enabled: boolean) => {
      try {
        const result = await api().setAutostart(enabled);
        setAutostartState(result);
        showToast(result ? 'O Banana Ani vai iniciar junto com o Windows.' : 'Inicialização automática desativada.', 'success');
      } catch (err) {
        showToast(errMsg(err, 'Não foi possível alterar a inicialização automática.'), 'error');
      }
    },
    [showToast],
  );

  const clearCache = useCallback(async () => {
    try {
      await api().clearCache();
      showToast('Cache de imagens e catálogo limpo.', 'success');
    } catch (err) {
      showToast(errMsg(err, 'Não foi possível limpar o cache.'), 'error');
    }
  }, [showToast]);

  const value = useMemo<AppContextValue>(
    () => ({
      ready,
      fatalError,
      mode,
      profile,
      settings,
      autostart,
      userDataPath,
      version: APP_VERSION,
      toasts,
      authNotice,
      libraryLoading,
      libraryError,
      history,
      favorites,
      searchHistory,
      mangaFavorites,
      mangaHistory,
      mangaProgress,
      downloads,
      updates,
      updateCheck,
      updateBusy,
      updateServer,
      updateInstall,
      checkForUpdates,
      installUpdate,
      showToast,
      dismissToast,
      clearAuthNotice: () => setAuthNotice(null),
      login,
      register,
      logout,
      updateSettings,
      resetSettings,
      toggleSidebar,
      refreshLibrary,
      refreshHistory,
      refreshFavorites,
      refreshSearchHistory,
      refreshMangaFavorites,
      refreshMangaHistory,
      refreshMangaProgress,
      refreshDownloads,
      refreshUpdates,
      markUpdatesSeen,
      toggleFavorite,
      toggleMangaFavorite,
      saveProgress,
      saveMangaProgress,
      setMangaChapterRead,
      setEpisodeWatched,
      setEpisodesWatched,
      reloadAfterImport,
      removeHistory,
      removeMangaHistory,
      clearHistory,
      clearSearchHistory,
      setAutostart,
      clearCache,
    }),
    [
      ready, fatalError, mode, profile, settings, autostart, userDataPath, toasts, authNotice, libraryLoading, libraryError,
      history, favorites, searchHistory, mangaFavorites, mangaHistory, mangaProgress, downloads, updates, updateCheck, updateBusy,
      updateServer, updateInstall, checkForUpdates, installUpdate, showToast, dismissToast, login,
      register, logout, updateSettings, resetSettings, toggleSidebar, refreshLibrary, refreshHistory, refreshFavorites,
      refreshSearchHistory, refreshMangaFavorites, refreshMangaHistory, refreshMangaProgress, refreshDownloads, refreshUpdates, markUpdatesSeen,
      toggleFavorite, toggleMangaFavorite, saveProgress, saveMangaProgress, setMangaChapterRead, setEpisodeWatched, setEpisodesWatched,
      reloadAfterImport, removeHistory, removeMangaHistory, clearHistory, clearSearchHistory, setAutostart, clearCache,
    ],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}
