import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  Bookmark,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Columns2,
  List,
  RefreshCw,
  Rows3,
  SkipForward,
  SlidersHorizontal,
  Square,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { MangaProgressInput, MangaReaderChapter } from '@shared/types';
import { api, errMsg } from '../api';
import { useApp } from '../state/AppContext';
import { Spinner } from '../components/ui';

type ReaderMode = 'scroll' | 'single' | 'double';
type ReaderFit = 'free' | 'width' | 'height';
type ReaderFilter = 'none' | 'sepia' | 'grayscale' | 'high-contrast' | 'warm';

interface ReaderPrefs {
  mode: ReaderMode;
  zoom: number;
  autoAdvance: boolean;
  fit: ReaderFit;
  rtl: boolean;
  brightness: number;
  filter: ReaderFilter;
  webtoonGap: number;
}

const PREFS_KEY = 'bananaani:mangaReaderPrefs:v1';
const LEGACY_PREFS_KEY = 'tomapc:mangaReaderPrefs:v1';
const BOOKMARKS_KEY = 'bananaani:mangaBookmarks:v1';

const READER_FILTERS: ReaderFilter[] = ['none', 'sepia', 'grayscale', 'high-contrast', 'warm'];

/** Filtro CSS complementar; `contrast(1)` é neutro para manter a lista de filtros sempre válida. */
const FILTER_CSS: Record<ReaderFilter, string> = {
  none: 'contrast(1)',
  sepia: 'sepia(0.75)',
  grayscale: 'grayscale(1)',
  'high-contrast': 'contrast(1.35)',
  warm: 'sepia(0.25) saturate(1.15) hue-rotate(-8deg)',
};

function loadPrefs(): ReaderPrefs {
  const defaults: ReaderPrefs = {
    mode: 'scroll',
    zoom: 100,
    autoAdvance: false,
    fit: 'free',
    rtl: false,
    brightness: 100,
    filter: 'none',
    webtoonGap: 10,
  };
  try {
    let raw = localStorage.getItem(PREFS_KEY);
    if (raw === null) {
      // Migra as preferências do leitor salvas pelo TomaPC 1.3.0.
      const legacy = localStorage.getItem(LEGACY_PREFS_KEY);
      if (legacy !== null) {
        raw = legacy;
        localStorage.setItem(PREFS_KEY, legacy);
        localStorage.removeItem(LEGACY_PREFS_KEY);
      }
    }
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    const mode: ReaderMode = parsed?.mode === 'single' || parsed?.mode === 'double' || parsed?.mode === 'scroll' ? parsed.mode : 'scroll';
    const zoomRaw = Number(parsed?.zoom);
    const zoom = Number.isFinite(zoomRaw) ? Math.min(200, Math.max(60, Math.round(zoomRaw / 10) * 10)) : 100;
    const fit: ReaderFit = parsed?.fit === 'width' || parsed?.fit === 'height' ? parsed.fit : 'free';
    const brightnessRaw = Number(parsed?.brightness);
    const brightness = Number.isFinite(brightnessRaw) ? Math.min(150, Math.max(50, Math.round(brightnessRaw))) : 100;
    const filter: ReaderFilter = READER_FILTERS.includes(parsed?.filter) ? parsed.filter : 'none';
    const gapRaw = Number(parsed?.webtoonGap);
    const webtoonGap = Number.isFinite(gapRaw) ? Math.min(48, Math.max(0, Math.round(gapRaw))) : 10;
    return {
      mode,
      zoom,
      autoAdvance: !!parsed?.autoAdvance,
      fit,
      rtl: !!parsed?.rtl,
      brightness,
      filter,
      webtoonGap,
    };
  } catch {
    return defaults;
  }
}

function loadBookmarks(): Record<string, number> {
  try {
    const raw = localStorage.getItem(BOOKMARKS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, number> = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      const page = Number(value);
      if (Number.isFinite(page) && page >= 0) out[key] = Math.floor(page);
    }
    return out;
  } catch {
    return {};
  }
}

function saveBookmarks(map: Record<string, number>): void {
  try {
    localStorage.setItem(BOOKMARKS_KEY, JSON.stringify(map));
  } catch {
    /* marcadores locais são opcionais */
  }
}

/** Páginas passam pelo protocolo local (banana-media://) para usar o cache em disco. */
export function mangaPageSrc(url: string, attempt = 0): string {
  return `banana-media://page/?u=${encodeURIComponent(url)}${attempt > 0 ? `&r=${attempt}` : ''}`;
}

function MangaPageImage({
  url,
  index,
  total,
  widthPercent,
}: {
  url: string;
  index: number;
  total: number;
  widthPercent: number;
}) {
  const [status, setStatus] = useState<'loading' | 'loaded' | 'error'>('loading');
  const [attempt, setAttempt] = useState(0);
  const src = mangaPageSrc(url, attempt);
  const eager = index < 2;

  const retry = () => {
    setStatus('loading');
    setAttempt((a) => a + 1);
  };

  return (
    <figure
      className={`manga-page-frame is-${status}`}
      data-testid="manga-page-frame"
      data-page-number={index + 1}
      style={{ width: `${Math.max(20, widthPercent)}%` }}
    >
      {status === 'loading' && (
        <div className="manga-page-placeholder" aria-hidden="true">
          <Spinner size={18} label={`Página ${index + 1}`} />
        </div>
      )}
      {status === 'error' && (
        <div className="manga-page-error" role="alert">
          <AlertTriangle size={20} />
          <span>Não foi possível carregar a página {index + 1}.</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={retry} data-testid="manga-page-retry">
            <RefreshCw size={14} /> Tentar novamente
          </button>
        </div>
      )}
      {status !== 'error' && (
        <img
          key={`${url}#${attempt}`}
          src={src}
          alt={`Página ${index + 1} de ${total}`}
          className="manga-reader-image"
          data-testid="manga-reader-image"
          loading={eager ? 'eager' : 'lazy'}
          decoding="async"
          referrerPolicy="no-referrer"
          draggable={false}
          onLoad={() => setStatus('loaded')}
          onError={() => setStatus('error')}
        />
      )}
    </figure>
  );
}

export default function MangaReaderPage() {
  const { mangaId = '', chapterId = '' } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { saveMangaProgress, setMangaChapterRead, showToast } = useApp();
  const routeState = location.state as { mangaTitle?: string } | null;

  const [data, setData] = useState<MangaReaderChapter | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [prefs, setPrefs] = useState<ReaderPrefs>(() => loadPrefs());
  const [currentPage, setCurrentPage] = useState(0);
  const [isRead, setIsRead] = useState(false);
  const [readBusy, setReadBusy] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [bookmarks, setBookmarks] = useState<Record<string, number>>(() => loadBookmarks());

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const seqRef = useRef(0);
  const initialPageRef = useRef(0);
  const scrollRafRef = useRef(0);
  const pendingRef = useRef<MangaProgressInput | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const lastSavedKeyRef = useRef('');
  const leavingRef = useRef(false);

  const mangaTitle = data?.mangaTitle || routeState?.mangaTitle || 'Mangá';
  const detailPath = `/manga/${encodeURIComponent(mangaId)}`;

  useEffect(() => {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch {
      /* preferências locais são opcionais */
    }
  }, [prefs]);

  useEffect(() => {
    const seq = ++seqRef.current;
    setLoading(true);
    setError(null);
    setData(null);
    setCurrentPage(0);
    setIsRead(false);
    lastSavedKeyRef.current = '';
    pendingRef.current = null;
    api()
      .getMangaChapter(mangaId, chapterId)
      .then((res) => {
        if (seq !== seqRef.current) return;
        const total = Math.max(1, res.pages.length);
        const wantsPage = Number.parseInt(new URLSearchParams(location.search).get('p') ?? '', 10);
        const initial = Number.isFinite(wantsPage) ? Math.min(total - 1, Math.max(0, wantsPage)) : 0;
        initialPageRef.current = initial;
        setCurrentPage(initial);
        setIsRead(!!res.read);
        setData(res);
      })
      .catch((err) => {
        if (seq !== seqRef.current) return;
        setError(errMsg(err, 'Não foi possível carregar este capítulo.'));
      })
      .finally(() => {
        if (seq === seqRef.current) setLoading(false);
      });
  }, [mangaId, chapterId, reloadTick, location.search]);

  // Salva o progresso pendente ao sair do capítulo/desmontar o leitor.
  useEffect(() => {
    leavingRef.current = false;
    return () => {
      leavingRef.current = true;
      if (saveTimerRef.current) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      const pending = pendingRef.current;
      pendingRef.current = null;
      if (pending) void api().saveMangaProgress(pending).catch(() => undefined);
    };
  }, [chapterId]);

  // Restaura a página inicial (link "Continuar lendo" com ?p=).
  useEffect(() => {
    if (!data) return;
    const root = scrollRef.current;
    if (!root) return;
    const initial = initialPageRef.current;
    if (initial > 0) {
      const timer = window.setTimeout(() => {
        const frame = root.querySelector<HTMLElement>(`[data-page-number="${initial + 1}"]`);
        frame?.scrollIntoView({ block: 'start' });
      }, 60);
      return () => window.clearTimeout(timer);
    }
    root.scrollTo({ top: 0 });
  }, [data]);

  useEffect(() => {
    if (!data) return;
    document.title = `${data.chapter.title} — ${mangaTitle} — Banana Ani`;
    return () => {
      document.title = 'Banana Ani';
    };
  }, [data, mangaTitle]);

  // Envia as primeiras páginas para o cache local e adianta as próximas.
  useEffect(() => {
    if (!data || !data.pages.length) return;
    void api().prefetchMangaPages(data.pages.slice(0, 8)).catch(() => undefined);
  }, [data]);

  const totalPages = data?.pages.length ?? 0;
  const lastPage = Math.max(0, totalPages - 1);
  const bookmarkKey = `${data?.mangaId ?? mangaId}:${data?.chapter.id ?? chapterId}`;
  const bookmarkedPage = bookmarks[bookmarkKey];
  const hasBookmark =
    typeof bookmarkedPage === 'number' && bookmarkedPage >= 0 && bookmarkedPage < totalPages;
  const isBookmarkedCurrent = hasBookmark && bookmarkedPage === currentPage;
  const pageStep = prefs.mode === 'double' ? 2 : 1;
  const prefetchBucket = Math.floor(currentPage / 2);
  useEffect(() => {
    if (!data) return;
    const next = data.pages.slice(currentPage + 1, currentPage + 5);
    if (next.length) void api().prefetchMangaPages(next).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, prefetchBucket]);

  const isAtEnd = useCallback(
    (pageIndex: number): boolean => {
      if (!data) return false;
      const total = data.pages.length;
      if (total <= 0) return false;
      const extra = prefs.mode === 'double' ? 1 : 0;
      return Math.min(total - 1, pageIndex + extra) >= total - 1;
    },
    [data, prefs.mode],
  );

  const buildProgress = useCallback(
    (pageIndex: number, completed?: boolean): MangaProgressInput | null => {
      if (!data) return null;
      const total = Math.max(1, data.pages.length);
      const safePage = Math.min(total - 1, Math.max(0, pageIndex));
      const nextCh = data.nextChapterId ? data.chapters.find((c) => c.id === data.nextChapterId) : undefined;
      return {
        mangaId: data.mangaId,
        mangaTitle: data.mangaTitle,
        mangaCover: data.mangaCover ?? '',
        chapterId: data.chapter.id,
        chapterTitle: data.chapter.title,
        chapterNumber: data.chapter.number,
        page: safePage,
        totalPages: total,
        nextChapterId: data.nextChapterId,
        nextChapterTitle: nextCh?.title,
        completed: completed ?? safePage >= total - 1,
      };
    },
    [data],
  );

  const persistPending = useCallback(async () => {
    const payload = pendingRef.current;
    if (!payload) return;
    pendingRef.current = null;
    try {
      await saveMangaProgress(payload);
    } catch {
      /* progresso é salvo silenciosamente; novas tentativas ocorrem ao rolar */
    }
  }, [saveMangaProgress]);

  const scheduleSave = useCallback(
    (pageIndex: number) => {
      const payload = buildProgress(pageIndex, isAtEnd(pageIndex));
      if (!payload) return;
      const key = `${payload.chapterId}:${payload.page}:${payload.completed ? 1 : 0}:${payload.nextChapterId ?? ''}`;
      if (key === lastSavedKeyRef.current) return;
      lastSavedKeyRef.current = key;
      pendingRef.current = payload;
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = window.setTimeout(() => {
        saveTimerRef.current = null;
        if (leavingRef.current) return;
        void persistPending();
      }, 600);
    },
    [buildProgress, isAtEnd, persistPending],
  );

  // Sempre que a página atual muda, agenda o salvamento do progresso.
  useEffect(() => {
    if (!data) return;
    scheduleSave(currentPage);
    if (isAtEnd(currentPage)) setIsRead((prev) => prev || true);
  }, [data, currentPage, scheduleSave, isAtEnd]);

  const goChapter = useCallback(
    (id: string) => {
      if (!id || id === chapterId) return;
      if (saveTimerRef.current) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      const pending = pendingRef.current;
      pendingRef.current = null;
      if (pending) void api().saveMangaProgress(pending).catch(() => undefined);
      navigate(`/manga/${encodeURIComponent(mangaId)}/capitulo/${encodeURIComponent(id)}`, {
        state: { mangaTitle },
      });
    },
    [chapterId, mangaId, mangaTitle, navigate],
  );

  const prevChapter = useMemo(
    () => (data?.prevChapterId ? data.chapters.find((c) => c.id === data.prevChapterId) : undefined),
    [data],
  );
  const nextChapter = useMemo(
    () => (data?.nextChapterId ? data.chapters.find((c) => c.id === data.nextChapterId) : undefined),
    [data],
  );

  const goPage = useCallback(
    (target: number) => {
      if (!data) return;
      const total = data.pages.length;
      if (!total) return;
      const clamped = Math.min(total - 1, Math.max(0, target));
      const root = scrollRef.current;
      if (prefs.mode === 'scroll') {
        const frame = root?.querySelector<HTMLElement>(`[data-page-number="${clamped + 1}"]`);
        if (frame) frame.scrollIntoView({ behavior: 'smooth', block: 'start' });
        setCurrentPage(clamped);
        return;
      }
      setCurrentPage(clamped);
      root?.scrollTo({ top: 0 });
    },
    [data, prefs.mode],
  );

  const toggleBookmark = useCallback(() => {
    if (!data || !data.pages.length) return;
    const key = `${data.mangaId}:${data.chapter.id}`;
    const safePage = Math.min(data.pages.length - 1, Math.max(0, currentPage));
    setBookmarks((prev) => {
      const next = { ...prev };
      if (prev[key] === safePage) {
        delete next[key];
        showToast('Marcador removido deste capítulo.', 'info');
      } else {
        next[key] = safePage;
        showToast(`Página ${safePage + 1} marcada como marcador.`, 'success');
      }
      saveBookmarks(next);
      return next;
    });
  }, [currentPage, data, showToast]);

  const jumpToBookmark = useCallback(() => {
    if (!data || !data.pages.length) return;
    const key = `${data.mangaId}:${data.chapter.id}`;
    const saved = bookmarks[key];
    if (typeof saved !== 'number') return;
    const target = Math.min(data.pages.length - 1, Math.max(0, saved));
    goPage(target);
    showToast(`Marcador: página ${target + 1}.`, 'info');
  }, [bookmarks, data, goPage, showToast]);

  const handleScroll = useCallback(() => {
    if (prefs.mode !== 'scroll' || !data) return;
    if (scrollRafRef.current) return;
    scrollRafRef.current = window.requestAnimationFrame(() => {
      scrollRafRef.current = 0;
      const root = scrollRef.current;
      if (!root || !data) return;
      const total = data.pages.length;
      if (!total) return;
      if (root.scrollHeight > root.clientHeight && root.scrollTop + root.clientHeight >= root.scrollHeight - 24) {
        setCurrentPage(total - 1);
        return;
      }
      const rootRect = root.getBoundingClientRect();
      const midY = rootRect.top + rootRect.height * 0.45;
      const frames = Array.from(root.querySelectorAll<HTMLElement>('[data-page-number]'));
      if (!frames.length) return;
      let found = -1;
      for (const frame of frames) {
        const rect = frame.getBoundingClientRect();
        if (midY >= rect.top && midY < rect.bottom) {
          found = Number(frame.dataset.pageNumber || '1') - 1;
          break;
        }
      }
      if (found < 0) {
        // Acima da primeira página ou em espaço entre páginas: usa a mais próxima.
        let bestDist = Number.POSITIVE_INFINITY;
        for (const frame of frames) {
          const rect = frame.getBoundingClientRect();
          const dist = Math.min(Math.abs(rect.top - midY), Math.abs(rect.bottom - midY));
          if (dist < bestDist) {
            bestDist = dist;
            found = Number(frame.dataset.pageNumber || '1') - 1;
          }
        }
      }
      if (found >= 0) setCurrentPage((prev) => (prev === found ? prev : Math.min(total - 1, found)));
    });
  }, [data, prefs.mode]);

  // Avanço automático de capítulo (desligado por padrão; ligado pelo usuário no leitor).
  useEffect(() => {
    if (!data || !prefs.autoAdvance || !data.nextChapterId || !isAtEnd(currentPage)) return;
    const nextId = data.nextChapterId;
    const timer = window.setTimeout(() => {
      goChapter(nextId);
    }, 1800);
    return () => window.clearTimeout(timer);
  }, [data, prefs.autoAdvance, currentPage, isAtEnd, goChapter]);

  const toggleRead = useCallback(async () => {
    if (!data || readBusy) return;
    const next = !isRead;
    setReadBusy(true);
    if (saveTimerRef.current) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    pendingRef.current = null;
    try {
      if (next) {
        await setMangaChapterRead(data.mangaId, data.chapter.id, true, {
          mangaTitle: data.mangaTitle,
          mangaCover: data.mangaCover,
          chapterTitle: data.chapter.title,
          chapterNumber: data.chapter.number,
        });
        const payload = buildProgress(data.pages.length - 1, true);
        if (payload) {
          await saveMangaProgress(payload);
          lastSavedKeyRef.current = `${payload.chapterId}:${payload.page}:1:${payload.nextChapterId ?? ''}`;
        }
        setCurrentPage(Math.max(0, data.pages.length - 1));
      } else {
        await setMangaChapterRead(data.mangaId, data.chapter.id, false);
      }
      setIsRead(next);
      showToast(next ? 'Capítulo marcado como lido.' : 'Capítulo marcado como não lido.', 'success');
    } catch (err) {
      showToast(errMsg(err, 'Não foi possível atualizar a leitura.'), 'error');
    } finally {
      setReadBusy(false);
    }
  }, [buildProgress, data, isRead, readBusy, saveMangaProgress, setMangaChapterRead, showToast]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toUpperCase() || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) return;
      const scroller = scrollRef.current;
      if (e.key === 'Escape') {
        e.preventDefault();
        navigate(detailPath, { state: { mangaTitle } });
        return;
      }
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === 'ArrowLeft' && data?.prevChapterId) {
        e.preventDefault();
        goChapter(data.prevChapterId);
      } else if (e.key === 'ArrowRight' && data?.nextChapterId) {
        e.preventDefault();
        goChapter(data.nextChapterId);
      } else if (scroller && (e.key === 'PageDown' || (e.key === ' ' && tag !== 'BUTTON' && tag !== 'A'))) {
        e.preventDefault();
        if (prefs.mode === 'scroll') scroller.scrollBy({ top: Math.round(scroller.clientHeight * 0.88), behavior: 'smooth' });
        else goPage(currentPage + pageStep);
      } else if (scroller && (e.key === 'PageUp' || (e.shiftKey && e.key === ' '))) {
        e.preventDefault();
        if (prefs.mode === 'scroll') scroller.scrollBy({ top: -Math.round(scroller.clientHeight * 0.88), behavior: 'smooth' });
        else goPage(currentPage - pageStep);
      } else if (scroller && e.key === 'Home') {
        e.preventDefault();
        if (prefs.mode === 'scroll') scroller.scrollTo({ top: 0, behavior: 'smooth' });
        else goPage(0);
      } else if (scroller && e.key === 'End') {
        e.preventDefault();
        if (prefs.mode === 'scroll') scroller.scrollTo({ top: scroller.scrollHeight, behavior: 'smooth' });
        else goPage(lastPage);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [currentPage, data, detailPath, goChapter, goPage, lastPage, mangaTitle, navigate, pageStep, prefs.mode]);

  const setMode = (mode: ReaderMode) => setPrefs((p) => ({ ...p, mode }));
  const updatePrefs = (patch: Partial<ReaderPrefs>) => setPrefs((p) => ({ ...p, ...patch }));
  const changeZoom = (delta: number) =>
    setPrefs((p) => ({ ...p, fit: 'free', zoom: Math.min(200, Math.max(60, p.zoom + delta)) }));

  const visibleIndexes = useMemo(() => {
    if (!data) return [] as number[];
    const total = data.pages.length;
    if (!total) return [];
    if (prefs.mode === 'single') return [Math.min(total - 1, currentPage)];
    if (prefs.mode === 'double') {
      const start = Math.min(total - 1, currentPage);
      return start + 1 < total ? [start, start + 1] : [start];
    }
    return data.pages.map((_, i) => i);
  }, [currentPage, data, prefs.mode]);

  const frameWidth = prefs.mode === 'double' ? prefs.zoom / 2 : prefs.zoom;
  const pageIndicator =
    prefs.mode === 'double' && totalPages > 1
      ? `Páginas ${Math.min(totalPages, currentPage + 1)}–${Math.min(totalPages, currentPage + 2)} de ${totalPages}`
      : `Página ${Math.min(totalPages || 1, currentPage + 1)} de ${totalPages || 1}`;

  return (
    <div className="manga-reader-page" data-testid="manga-reader-page">
      <header className="manga-reader-topbar">
        <div className="manga-reader-topbar-left">
          <Link
            to={detailPath}
            state={{ mangaTitle }}
            className="btn btn-ghost btn-sm manga-reader-back"
            data-testid="manga-reader-back"
            title="Voltar para os detalhes do mangá"
          >
            <ArrowLeft size={17} />
            <span>Voltar</span>
          </Link>
          <div className="manga-reader-topbar-heading">
            <span>{mangaTitle}</span>
            {data && <strong>{data.chapter.title}</strong>}
          </div>
        </div>

        {data && (
          <div className="manga-reader-topbar-right">
            <label className="manga-reader-select" title="Escolher capítulo">
              <List size={15} />
              <select
                value={data.chapter.id}
                onChange={(e) => goChapter(e.target.value)}
                aria-label="Escolher capítulo"
                data-testid="manga-reader-select"
              >
                {data.chapters.map((ch) => (
                  <option key={ch.id} value={ch.id}>
                    {ch.title}
                  </option>
                ))}
              </select>
            </label>
            <div className="manga-reader-nav">
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={!prevChapter}
                onClick={() => prevChapter && goChapter(prevChapter.id)}
                data-testid="manga-reader-prev"
                title="Capítulo anterior (←)"
              >
                <ChevronLeft size={17} />
                <span className="manga-reader-nav-label">Anterior</span>
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={!nextChapter}
                onClick={() => nextChapter && goChapter(nextChapter.id)}
                data-testid="manga-reader-next"
                title="Próximo capítulo (→)"
              >
                <span className="manga-reader-nav-label">Próximo</span>
                <ChevronRight size={17} />
              </button>
            </div>
          </div>
        )}
      </header>

      <div
        className="manga-reader-scroll"
        ref={scrollRef}
        tabIndex={-1}
        data-testid="manga-reader-scroll"
        onScroll={handleScroll}
      >
        {loading ? (
          <div className="manga-reader-state" role="status" aria-live="polite" data-testid="manga-reader-loading">
            <Spinner size={26} />
            <h2>Carregando capítulo...</h2>
            <p>Buscando as páginas do capítulo.</p>
          </div>
        ) : error ? (
          <div className="manga-reader-state" role="alert" data-testid="manga-reader-error">
            <div className="manga-reader-state-icon">
              <AlertTriangle size={26} />
            </div>
            <h2>Não foi possível abrir o capítulo</h2>
            <p>{error}</p>
            <div className="manga-reader-state-actions">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setReloadTick((t) => t + 1)}
                data-testid="manga-reader-retry"
              >
                <RefreshCw size={16} /> Tentar novamente
              </button>
              <Link to={detailPath} state={{ mangaTitle }} className="btn btn-ghost">
                <ArrowLeft size={16} /> Voltar ao mangá
              </Link>
            </div>
          </div>
        ) : data ? (
          <main className="manga-reader-main">
            <div className="manga-reader-banner">
              <div>
                <p className="manga-reader-eyebrow">
                  <BookOpen size={14} /> {mangaTitle}
                  {data.chapter.number ? ` · Capítulo ${data.chapter.number}` : ''}
                </p>
                <h1 data-testid="manga-reader-chapter-title">{data.chapter.title}</h1>
                <p className="manga-reader-meta" data-testid="manga-reader-meta">
                  {data.pages.length} {data.pages.length === 1 ? 'página' : 'páginas'} ·{' '}
                  {data.chapter.sourceName || 'Tomato Animes'}
                </p>
              </div>
              <span className="manga-reader-hint">← → trocar capítulo · Esc voltar</span>
            </div>

            <div className="manga-reader-tools" data-testid="manga-reader-tools" role="toolbar" aria-label="Ferramentas de leitura">
              <div className="manga-reader-mode-group" role="group" aria-label="Modo de leitura">
                <button
                  type="button"
                  className={`reader-tool-btn ${prefs.mode === 'scroll' ? 'is-active' : ''}`}
                  aria-pressed={prefs.mode === 'scroll'}
                  onClick={() => setMode('scroll')}
                  title="Rolagem contínua"
                  data-testid="manga-reader-mode-scroll"
                >
                  <Rows3 size={15} /> <span>Rolagem</span>
                </button>
                <button
                  type="button"
                  className={`reader-tool-btn ${prefs.mode === 'single' ? 'is-active' : ''}`}
                  aria-pressed={prefs.mode === 'single'}
                  onClick={() => setMode('single')}
                  title="Página única"
                  data-testid="manga-reader-mode-single"
                >
                  <Square size={15} /> <span>Página única</span>
                </button>
                <button
                  type="button"
                  className={`reader-tool-btn ${prefs.mode === 'double' ? 'is-active' : ''}`}
                  aria-pressed={prefs.mode === 'double'}
                  onClick={() => setMode('double')}
                  title="Página dupla"
                  data-testid="manga-reader-mode-double"
                >
                  <Columns2 size={15} /> <span>Dupla</span>
                </button>
              </div>

              <div className="manga-reader-zoom" role="group" aria-label="Zoom">
                <button
                  type="button"
                  className="reader-tool-btn reader-icon-btn"
                  onClick={() => changeZoom(-10)}
                  disabled={prefs.zoom <= 60}
                  aria-label="Diminuir zoom"
                  title="Diminuir zoom"
                  data-testid="manga-reader-zoom-out"
                >
                  <ZoomOut size={15} />
                </button>
                <span className="manga-reader-zoom-value" data-testid="manga-reader-zoom-value">
                  {prefs.zoom}%
                </span>
                <button
                  type="button"
                  className="reader-tool-btn reader-icon-btn"
                  onClick={() => changeZoom(10)}
                  disabled={prefs.zoom >= 200}
                  aria-label="Aumentar zoom"
                  title="Aumentar zoom"
                  data-testid="manga-reader-zoom-in"
                >
                  <ZoomIn size={15} />
                </button>
              </div>

              <div className="manga-reader-page-nav" role="group" aria-label="Páginas">
                <button
                  type="button"
                  className="reader-tool-btn reader-icon-btn"
                  onClick={() => goPage(currentPage - pageStep)}
                  disabled={currentPage <= 0}
                  aria-label="Página anterior"
                  title="Página anterior"
                  data-testid="manga-reader-page-prev"
                >
                  <ChevronLeft size={15} />
                </button>
                <span className="manga-reader-page-indicator" data-testid="manga-reader-page-indicator" aria-live="polite">
                  {pageIndicator}
                </span>
                <button
                  type="button"
                  className="reader-tool-btn reader-icon-btn"
                  onClick={() => goPage(currentPage + pageStep)}
                  disabled={currentPage >= lastPage}
                  aria-label="Próxima página"
                  title="Próxima página"
                  data-testid="manga-reader-page-next"
                >
                  <ChevronRight size={15} />
                </button>
              </div>

              <button
                type="button"
                className={`reader-tool-btn manga-reader-auto-btn ${prefs.autoAdvance ? 'is-active' : ''}`}
                aria-pressed={prefs.autoAdvance}
                onClick={() => setPrefs((p) => ({ ...p, autoAdvance: !p.autoAdvance }))}
                title="Avançar automaticamente para o próximo capítulo ao chegar ao fim"
                data-testid="manga-reader-auto-advance"
              >
                <SkipForward size={15} /> <span>Auto-avançar</span>
              </button>

              <button
                type="button"
                className={`reader-tool-btn manga-reader-read-btn ${isRead ? 'is-read' : ''}`}
                aria-pressed={isRead}
                onClick={() => void toggleRead()}
                disabled={readBusy}
                data-testid="manga-reader-toggle-read"
              >
                {isRead ? <CheckCircle2 size={15} /> : <Check size={15} />}{' '}
                <span>{isRead ? 'Lido' : 'Marcar como lido'}</span>
              </button>

              <button
                type="button"
                className={`reader-tool-btn manga-reader-options-toggle ${optionsOpen ? 'is-active' : ''}`}
                aria-expanded={optionsOpen}
                aria-controls="manga-reader-options"
                onClick={() => setOptionsOpen((v) => !v)}
                title="Ajustes de leitura: encaixe, RTL, brilho, filtro, espaçamento e marcador"
                data-testid="manga-reader-options-toggle"
              >
                <SlidersHorizontal size={15} /> <span>Opções</span>
              </button>
            </div>

            {optionsOpen && (
              <div className="manga-reader-options" id="manga-reader-options" data-testid="manga-reader-options">
                <div className="manga-reader-option-group">
                  <span className="manga-reader-option-label">Ajuste da página</span>
                  <div className="manga-reader-option-choices" role="group" aria-label="Ajuste da página">
                    <button
                      type="button"
                      className={`reader-tool-btn ${prefs.fit === 'free' ? 'is-active' : ''}`}
                      aria-pressed={prefs.fit === 'free'}
                      onClick={() => updatePrefs({ fit: 'free' })}
                      data-testid="manga-reader-fit-free"
                    >
                      Livre (zoom)
                    </button>
                    <button
                      type="button"
                      className={`reader-tool-btn ${prefs.fit === 'width' ? 'is-active' : ''}`}
                      aria-pressed={prefs.fit === 'width'}
                      onClick={() => updatePrefs({ fit: 'width' })}
                      data-testid="manga-reader-fit-width"
                    >
                      Ajustar à largura
                    </button>
                    <button
                      type="button"
                      className={`reader-tool-btn ${prefs.fit === 'height' ? 'is-active' : ''}`}
                      aria-pressed={prefs.fit === 'height'}
                      onClick={() => updatePrefs({ fit: 'height' })}
                      data-testid="manga-reader-fit-height"
                    >
                      Ajustar à altura
                    </button>
                  </div>
                </div>

                <div className="manga-reader-option-group">
                  <span className="manga-reader-option-label">Sentido de leitura</span>
                  <div className="manga-reader-option-choices">
                    <button
                      type="button"
                      className={`reader-tool-btn ${prefs.rtl ? 'is-active' : ''}`}
                      aria-pressed={prefs.rtl}
                      onClick={() => updatePrefs({ rtl: !prefs.rtl })}
                      title="Inverte a ordem das páginas no modo dupla (mangá japonês: direita para esquerda)"
                      data-testid="manga-reader-rtl"
                    >
                      <Columns2 size={15} /> Direita para esquerda (RTL)
                    </button>
                  </div>
                </div>

                <div className="manga-reader-option-group">
                  <label className="manga-reader-option-label" htmlFor="manga-reader-brightness">
                    Brilho <strong>{prefs.brightness}%</strong>
                  </label>
                  <input
                    id="manga-reader-brightness"
                    type="range"
                    min={50}
                    max={150}
                    step={5}
                    value={prefs.brightness}
                    onChange={(e) => updatePrefs({ brightness: Number(e.target.value) })}
                    data-testid="manga-reader-brightness"
                  />
                </div>

                <div className="manga-reader-option-group">
                  <label className="manga-reader-option-label" htmlFor="manga-reader-filter">
                    Filtro de cor
                  </label>
                  <select
                    id="manga-reader-filter"
                    className="select"
                    value={prefs.filter}
                    onChange={(e) => updatePrefs({ filter: e.target.value as ReaderFilter })}
                    data-testid="manga-reader-filter"
                  >
                    <option value="none">Sem filtro</option>
                    <option value="sepia">Sépia</option>
                    <option value="grayscale">Preto e branco</option>
                    <option value="high-contrast">Alto contraste</option>
                    <option value="warm">Quente (papel)</option>
                  </select>
                </div>

                <div className="manga-reader-option-group">
                  <label className="manga-reader-option-label" htmlFor="manga-reader-webtoon-gap">
                    Espaçamento (webtoon) <strong>{prefs.webtoonGap}px</strong>
                  </label>
                  <input
                    id="manga-reader-webtoon-gap"
                    type="range"
                    min={0}
                    max={48}
                    step={2}
                    value={prefs.webtoonGap}
                    onChange={(e) => updatePrefs({ webtoonGap: Number(e.target.value) })}
                    data-testid="manga-reader-webtoon-gap"
                  />
                </div>

                <div className="manga-reader-option-group manga-reader-bookmark-group">
                  <span className="manga-reader-option-label">
                    <Bookmark size={13} /> Marcador de página
                  </span>
                  <div className="manga-reader-option-choices">
                    <button
                      type="button"
                      className={`reader-tool-btn ${isBookmarkedCurrent ? 'is-active' : ''}`}
                      aria-pressed={isBookmarkedCurrent}
                      onClick={toggleBookmark}
                      disabled={!data || !data.pages.length}
                      data-testid="manga-reader-bookmark-toggle"
                    >
                      <Bookmark size={14} /> {isBookmarkedCurrent ? 'Remover marcador' : 'Marcar página atual'}
                    </button>
                    <button
                      type="button"
                      className="reader-tool-btn"
                      onClick={jumpToBookmark}
                      disabled={!hasBookmark}
                      data-testid="manga-reader-bookmark-jump"
                    >
                      Ir para o marcador
                    </button>
                  </div>
                  <p className="manga-reader-bookmark-label" data-testid="manga-reader-bookmark-label">
                    {hasBookmark
                      ? `Marcador na página ${bookmarkedPage + 1}.`
                      : 'Nenhum marcador neste capítulo.'}
                  </p>
                </div>
              </div>
            )}

            <div
              className={`manga-reader-pages mode-${prefs.mode} fit-${prefs.fit} ${prefs.rtl ? 'is-rtl' : ''}`}
              data-testid="manga-reader-pages"
              data-mode={prefs.mode}
              data-fit={prefs.fit}
              data-rtl={prefs.rtl ? 'true' : 'false'}
              style={{
                ['--manga-zoom' as any]: prefs.zoom,
                ['--manga-brightness' as any]: `${prefs.brightness}%`,
                ['--manga-extra-filter' as any]: FILTER_CSS[prefs.filter],
                ['--manga-gap' as any]: `${prefs.webtoonGap}px`,
              }}
            >
              {visibleIndexes.map((index) => (
                <MangaPageImage
                  key={`${data.chapter.id}-${index}`}
                  url={data.pages[index]}
                  index={index}
                  total={data.pages.length}
                  widthPercent={frameWidth}
                />
              ))}
            </div>

            <footer className="manga-reader-end" data-testid="manga-reader-end">
              <p>
                Fim de <strong>{data.chapter.title}</strong>.
              </p>
              <div className="manga-reader-end-actions">
                {prevChapter && (
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={() => goChapter(prevChapter.id)}
                    data-testid="manga-reader-prev-bottom"
                  >
                    <ChevronLeft size={17} /> {prevChapter.title}
                  </button>
                )}
                {nextChapter && (
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => goChapter(nextChapter.id)}
                    data-testid="manga-reader-next-bottom"
                  >
                    Próximo: {nextChapter.title} <ChevronRight size={17} />
                  </button>
                )}
                <Link to={detailPath} state={{ mangaTitle }} className="btn btn-ghost" data-testid="manga-reader-back-bottom">
                  Voltar ao mangá
                </Link>
              </div>
            </footer>
          </main>
        ) : null}
      </div>
    </div>
  );
}
