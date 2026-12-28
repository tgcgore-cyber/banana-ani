import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import Hls from 'hls.js';
import { Captions } from 'lucide-react';
import type { AnimeIntroRange, ContentPref, Episode, Settings, StreamInfo, StreamQuality } from '@shared/types';
import { SHORTCUT_ACTIONS, SUBTITLE_COLORS, SUBTITLE_SIZES, matchesShortcut } from '@shared/defaults';
import { canSkipIntro, formatIntroRange, resolveIntroRange } from '@shared/intro';
import { isSubtitleFilename } from '@shared/subtitles';
import { initialPlayerTime, isMiniPlayerWindow } from '../lib/mini';
import { api, errMsg } from '../api';
import { useApp } from '../state/AppContext';
import { formatTime } from '../lib/format';
import { cuesAt } from '../lib/subtitles';
import { PlayerControls } from './player/PlayerControls';
import { PlayerPanel } from './player/PlayerPanel';
import {
  CenterLayer,
  EndedOverlay,
  NextEpisodeButton,
  PlayerHud,
  PlayerTopbar,
  SkipIntroButton,
  StatusOverlay,
  SubtitleOverlay,
} from './player/PlayerOverlays';
import { useSubtitleSync } from './player/useSubtitleSync';
import { useEpisodePanel } from './player/useEpisodePanel';
import type { AudioUiTrack, EndState, PanelTab, PlayerRouteState } from './player/types';

const SHORTCUT_IDS = SHORTCUT_ACTIONS.map((a) => a.id);

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function pickInitialQuality(info: StreamInfo, pref: string): string {
  if (!info.qualities.length) return '';
  const direct = info.qualities.find((q) => q.id === pref);
  if (direct) return direct.id;
  if (pref === 'fhd' || pref === 'mhd' || pref === 'shd') {
    const wanted = pref === 'fhd' ? 1080 : pref === 'mhd' ? 720 : 480;
    const closest = [...info.qualities].sort(
      (a, b) => Math.abs((a.height ?? 0) - wanted) - Math.abs((b.height ?? 0) - wanted),
    )[0];
    if (closest) return closest.id;
  }
  return info.qualities[0].id;
}

export default function PlayerPage() {
  const { episodeId = '' } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { settings, updateSettings, saveProgress, showToast, history, mode } = useApp();
  const mini = isMiniPlayerWindow();

  const routeState = (location.state ?? {}) as PlayerRouteState;
  const animeIdParam = searchParams.get('anime') ?? routeState.animeId ?? '';

  // ------------------------------------------------------------------ Estado
  const [info, setInfo] = useState<StreamInfo | null>(null);
  const [infoLoading, setInfoLoading] = useState(true);
  const [infoError, setInfoError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [selectedQualityId, setSelectedQualityId] = useState('');
  const [playing, setPlaying] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [bufferedEnd, setBufferedEnd] = useState(0);
  const [volume, setVolume] = useState(() => clamp(settings.defaultVolume, 0, 1));
  const [muted, setMuted] = useState(false);
  const [rate, setRate] = useState(settings.defaultRate);
  const [playbackError, setPlaybackError] = useState<string | null>(null);
  const [playbackNonce, setPlaybackNonce] = useState(0);
  const [panel, setPanel] = useState<PanelTab | null>(null);
  const [endState, setEndState] = useState<EndState>('none');
  const [autoCountdown, setAutoCountdown] = useState(0);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isPip, setIsPip] = useState(false);
  const [hlsAudioTracks, setHlsAudioTracks] = useState<AudioUiTrack[]>([]);
  const [selectedAudio, setSelectedAudio] = useState(-1);
  const [hud, setHud] = useState<{ id: number; text: string } | null>(null);
  const [dragActive, setDragActive] = useState(false);

  // ------------------------------------------------------------------ Refs
  const dragDepthRef = useRef(0);
  const videoRef = useRef<HTMLVideoElement>(null);
  const shellRef = useRef<HTMLDivElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const infoRef = useRef<StreamInfo | null>(null);
  const playbackRef = useRef({ currentTime: 0, duration: 0 });
  const playbackTokenRef = useRef(0);
  const pendingStartRef = useRef(0);
  const shouldAutoPlayRef = useRef(true);
  const suppressVideoErrorRef = useRef(false);
  const episodeTokenRef = useRef(0);
  const lastSavedRef = useRef('');
  const hudSeqRef = useRef(0);
  const hudTimerRef = useRef<number | null>(null);
  const controlsTimerRef = useRef<number | null>(null);
  /** Chave do último intervalo já pulado automaticamente (1x por episódio/intervalo). */
  const autoSkipDoneRef = useRef('');

  const playingRef = useRef(false);
  const waitingRef = useRef(false);
  const panelRef = useRef<PanelTab | null>(null);
  const endStateRef = useRef<EndState>('none');
  const controlsVisibleRef = useRef(true);
  const volumeRef = useRef(volume);
  const mutedRef = useRef(false);
  const rateRef = useRef(rate);
  const infoLoadingRef = useRef(true);
  const infoErrorRef = useRef<string | null>(null);
  const playbackErrorRef = useRef<string | null>(null);
  const hasPlayableRef = useRef(false);
  const currentTimeRef = useRef(0);

  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const historyRef = useRef(history);
  historyRef.current = history;
  const animeIdRef = useRef(animeIdParam);
  animeIdRef.current = animeIdParam;
  const searchParamsRef = useRef(searchParams);
  searchParamsRef.current = searchParams;
  const routeStateRef = useRef(routeState);
  routeStateRef.current = routeState;
  infoRef.current = info;

  // ------------------------------------------------------------------ Derivados
  const shownInfo = info && info.episodeId === episodeId ? info : null;
  const selectedQuality =
    shownInfo && !shownInfo.unavailable
      ? shownInfo.qualities.find((q) => q.id === selectedQualityId) ??
        shownInfo.qualities.find((q) => q.id === settings.defaultQuality) ??
        shownInfo.qualities[0] ??
        null
      : null;
  const sourceUrl = selectedQuality?.url ?? '';
  const shownEpisodeId = shownInfo?.episodeId ?? '';
  const hasPlayable = !!shownInfo && !shownInfo.unavailable && !!sourceUrl;

  const selectedQualityRef = useRef('');
  selectedQualityRef.current = selectedQuality?.id ?? '';
  const selectedAudioRef = useRef(-1);
  selectedAudioRef.current = selectedAudio;
  const activeSubtitleRef = useRef('off');
  playingRef.current = playing;
  waitingRef.current = waiting;
  panelRef.current = panel;
  endStateRef.current = endState;
  controlsVisibleRef.current = controlsVisible;
  volumeRef.current = volume;
  mutedRef.current = muted;
  rateRef.current = rate;
  infoLoadingRef.current = infoLoading;
  infoErrorRef.current = infoError;
  playbackErrorRef.current = playbackError;
  hasPlayableRef.current = hasPlayable;
  currentTimeRef.current = currentTime;

  // ------------------------------------------------------------------ HUD e vibração dos controles
  const showHud = useCallback((text: string) => {
    if (hudTimerRef.current) {
      window.clearTimeout(hudTimerRef.current);
      hudTimerRef.current = null;
    }
    hudSeqRef.current += 1;
    setHud({ id: hudSeqRef.current, text });
    hudTimerRef.current = window.setTimeout(() => {
      hudTimerRef.current = null;
      setHud(null);
    }, 1100);
  }, []);

  const clearHideTimer = useCallback(() => {
    if (controlsTimerRef.current) {
      window.clearTimeout(controlsTimerRef.current);
      controlsTimerRef.current = null;
    }
  }, []);

  const scheduleHide = useCallback(
    (delay = 2800) => {
      clearHideTimer();
      if (!playingRef.current || panelRef.current || endStateRef.current !== 'none') return;
      if (infoLoadingRef.current || infoErrorRef.current || playbackErrorRef.current) return;
      controlsTimerRef.current = window.setTimeout(() => {
        controlsTimerRef.current = null;
        setControlsVisible(false);
      }, delay);
    },
    [clearHideTimer],
  );

  const bumpActivity = useCallback(
    (e?: { target?: EventTarget | null }) => {
      setControlsVisible(true);
      clearHideTimer();
      // Enquanto o ponteiro está sobre a barra de controles, o topo ou um painel,
      // a barra não some sozinha (evita cliques perdidos e melhora a usabilidade).
      const target = e?.target;
      const overPlayerUi =
        !!target &&
        typeof (target as Element).closest === 'function' &&
        !!(target as Element).closest('.player-controls, .player-topbar, .player-panel');
      if (overPlayerUi) return;
      if (
        playingRef.current &&
        !panelRef.current &&
        endStateRef.current === 'none' &&
        !infoLoadingRef.current &&
        !infoErrorRef.current &&
        !playbackErrorRef.current
      ) {
        controlsTimerRef.current = window.setTimeout(() => {
          controlsTimerRef.current = null;
          setControlsVisible(false);
        }, 2800);
      }
    },
    [clearHideTimer],
  );

  // ------------------------------------------------------------------ Preferências por conteúdo (qualidade/áudio/legenda)
  const persistPrefs = useCallback((patch: Partial<ContentPref>) => {
    const i = infoRef.current;
    if (!i?.animeId) return;
    const quality = patch.quality !== undefined ? patch.quality : selectedQualityRef.current;
    const audio = patch.audio !== undefined ? patch.audio : selectedAudioRef.current >= 0 ? String(selectedAudioRef.current) : undefined;
    const subtitleId = patch.subtitleId !== undefined ? patch.subtitleId : activeSubtitleRef.current;
    const pref: ContentPref = {};
    if (quality) pref.quality = quality;
    if (audio) pref.audio = audio;
    if (subtitleId) pref.subtitleId = subtitleId;
    void api().saveContentPref(i.animeId, pref).catch(() => undefined);
  }, []);

  // ------------------------------------------------------------------ Hooks auxiliares
  const subs = useSubtitleSync({
    info: shownInfo,
    settings,
    updateSettings,
    showToast,
    showHud,
    onSubtitleChoice: (subtitleId) => {
      activeSubtitleRef.current = subtitleId;
      persistPrefs({ subtitleId });
    },
  });
  activeSubtitleRef.current = subs.activeId;
  const { clearActiveSubtitle, initSubtitlesForEpisode, toggleSubtitles } = subs;
  const panelData = useEpisodePanel(panel === 'episodes', shownInfo);

  // ------------------------------------------------------------------ Salvar progresso
  const saveNow = useCallback(
    async (completed = false) => {
      const i = infoRef.current;
      if (!i || i.unavailable) return;
      const v = videoRef.current;
      const dur = v && Number.isFinite(v.duration) && v.duration > 0 ? v.duration : playbackRef.current.duration;
      if (!(dur > 0)) return;
      const livePos =
        v && !suppressVideoErrorRef.current && Number.isFinite(v.currentTime)
          ? v.currentTime
          : playbackRef.current.currentTime;
      let pos = completed ? dur : livePos;
      if (!Number.isFinite(pos)) return;
      pos = clamp(pos, 0, dur);
      if (!completed && pos < 0.4) return;
      const bucket = Math.round(pos);
      const key = `${i.episodeId}|${completed ? 'done' : bucket}`;
      if (lastSavedRef.current === key) return;
      lastSavedRef.current = key;
      try {
        await saveProgress({
          animeId: i.animeId,
          animeTitle: i.animeTitle,
          animeCover: i.animeCover || '',
          episodeId: i.episodeId,
          seasonId: i.seasonId,
          seasonName: i.seasonName,
          episodeNumber: i.episodeNumber || '',
          episodeTitle: i.episodeTitle || '',
          thumbnail: i.episodeThumbnail || i.animeCover || undefined,
          position: pos,
          duration: dur,
        });
      } catch (err) {
        console.warn('[player] falha ao salvar progresso:', err);
        lastSavedRef.current = '';
      }
    },
    [saveProgress],
  );
  const saveNowRef = useRef(saveNow);
  saveNowRef.current = saveNow;

  // ------------------------------------------------------------------ Ações de reprodução
  const togglePlay = useCallback(() => {
    const v = videoRef.current;
    if (!v || !infoRef.current || infoRef.current.unavailable || endStateRef.current !== 'none') return;
    if (playbackErrorRef.current) return;
    bumpActivity();
    if (v.paused || v.ended) {
      const p = v.play();
      if (p && typeof p.catch === 'function') p.catch(() => setPlaying(false));
    } else {
      v.pause();
    }
  }, [bumpActivity]);

  const seekTo = useCallback(
    (time: number) => {
      const v = videoRef.current;
      if (!v) return;
      const dur =
        Number.isFinite(v.duration) && v.duration > 0 ? v.duration : playbackRef.current.duration;
      const target = clamp(time, 0, Math.max(0, dur || time));
      try {
        v.currentTime = target;
      } catch {
        /* ignore */
      }
      playbackRef.current.currentTime = target;
      currentTimeRef.current = target;
      setCurrentTime(target);
      if (endStateRef.current !== 'none' && (!dur || target < dur - 0.2)) {
        setEndState('none');
        setAutoCountdown(0);
      }
      bumpActivity();
    },
    [bumpActivity],
  );

  const seekBy = useCallback(
    (delta: number) => {
      const v = videoRef.current;
      if (!v) return;
      const base = Number.isFinite(v.currentTime) ? v.currentTime : playbackRef.current.currentTime;
      const dur =
        Number.isFinite(v.duration) && v.duration > 0 ? v.duration : playbackRef.current.duration;
      const target = clamp(base + delta, 0, dur > 0 ? dur : Math.max(0, base + delta));
      seekTo(target);
      showHud(`${delta > 0 ? '+' : '−'}${Math.abs(delta)}s`);
    },
    [seekTo, showHud],
  );

  const skipIntro = useCallback(
    (auto = false) => {
      const v = videoRef.current;
      if (!v || endStateRef.current !== 'none') return;
      const range = resolveIntroRange(infoRef.current?.intro);
      if (!range) {
        showHud('Abertura não configurada para este anime');
        bumpActivity();
        return;
      }
      const dur =
        Number.isFinite(v.duration) && v.duration > 0 ? v.duration : playbackRef.current.duration;
      const current = Number.isFinite(v.currentTime) ? v.currentTime : currentTimeRef.current;
      const target = dur > 0 ? Math.min(dur - 0.5, range.end) : range.end;
      if (!(target > current + 0.5)) {
        showHud('Abertura não pode ser pulada agora');
        bumpActivity();
        return;
      }
      const previous = current;
      const jump = target - current;
      // O botão leva direto ao fim da abertura configurada para este anime.
      seekTo(target);
      showHud(`Abertura pulada (+${formatTime(jump)})`);
      showToast(
        auto ? 'Abertura pulada automaticamente.' : 'Abertura pulada.',
        'info',
        {
          label: 'Desfazer',
          onClick: () => {
            seekTo(previous);
            showHud('Abertura restaurada');
          },
        },
      );
    },
    [bumpActivity, seekTo, showHud, showToast],
  );

  const toggleMute = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    v.muted = !v.muted;
    showHud(v.muted ? 'Som silenciado' : `Volume ${Math.round(v.volume * 100)}%`);
    bumpActivity();
  }, [bumpActivity, showHud]);

  const adjustVolume = useCallback(
    (delta: number) => {
      const v = videoRef.current;
      if (!v) return;
      const next = clamp(Math.round((v.volume + delta) * 100) / 100, 0, 1);
      v.volume = next;
      if (next > 0) v.muted = false;
      volumeRef.current = next;
      setVolume(next);
      void updateSettings({ defaultVolume: next });
      showHud(`Volume ${Math.round(next * 100)}%`);
      bumpActivity();
    },
    [bumpActivity, showHud, updateSettings],
  );

  const setVolumeTo = useCallback(
    (value: number) => {
      const v = videoRef.current;
      if (!v) return;
      const next = clamp(value, 0, 1);
      v.volume = next;
      if (next > 0) v.muted = false;
      volumeRef.current = next;
      setVolume(next);
      void updateSettings({ defaultVolume: next });
      bumpActivity();
    },
    [bumpActivity, updateSettings],
  );

  const applyRate = useCallback(
    (next: number) => {
      const v = videoRef.current;
      if (!v) return;
      v.playbackRate = next;
      rateRef.current = next;
      setRate(next);
      void updateSettings({ defaultRate: next });
      showHud(`Velocidade: ${next}x`);
      bumpActivity();
    },
    [bumpActivity, showHud, updateSettings],
  );

  const chooseQuality = useCallback(
    (q: StreamQuality) => {
      if (selectedQualityRef.current === q.id) return;
      const v = videoRef.current;
      const wasActive = endStateRef.current === 'none';
      void saveNow(false);
      pendingStartRef.current = wasActive && v && Number.isFinite(v.currentTime) ? v.currentTime : 0;
      shouldAutoPlayRef.current = wasActive && !!(v && (!v.paused || waitingRef.current || playingRef.current));
      if (!wasActive) {
        setEndState('none');
        setAutoCountdown(0);
      }
      setSelectedQualityId(q.id);
      if (['fhd', 'mhd', 'shd'].includes(q.id)) {
        void updateSettings({ defaultQuality: q.id as Settings['defaultQuality'] });
      }
      persistPrefs({ quality: q.id });
      showHud(`Qualidade: ${q.label}`);
      bumpActivity();
    },
    [bumpActivity, persistPrefs, saveNow, showHud, updateSettings],
  );

  const chooseAudio = useCallback(
    (index: number) => {
      const hls = hlsRef.current as unknown as { audioTracks?: { name?: string }[]; audioTrack?: number } | null;
      if (!hls || !Array.isArray(hls.audioTracks) || !hls.audioTracks[index]) return;
      if (hls.audioTrack === index) return;
      hls.audioTrack = index;
      setSelectedAudio(index);
      persistPrefs({ audio: String(index) });
      showHud(`Áudio: ${hls.audioTracks[index]?.name || `Faixa ${index + 1}`}`);
      bumpActivity();
    },
    [bumpActivity, persistPrefs, showHud],
  );

  const setIntroRange = useCallback(
    async (range: AnimeIntroRange | null) => {
      const i = infoRef.current;
      if (!i?.animeId) return;
      const normalized = range ? resolveIntroRange(range) : null;
      if (range && !normalized) {
        showToast('Intervalo de abertura inválido: o fim deve ser maior que o início.', 'error');
        return;
      }
      try {
        await api().setAnimeIntro(i.animeId, normalized);
        setInfo((prev) => (prev && prev.episodeId === i.episodeId ? { ...prev, intro: normalized } : prev));
        showToast(
          normalized
            ? `Abertura de ${formatIntroRange(normalized)} salva para este anime.`
            : 'Abertura deste anime removida.',
          'success',
        );
      } catch (err) {
        showToast(errMsg(err, 'Não foi possível salvar a abertura deste anime.'), 'error');
      }
    },
    [showToast],
  );

  // ------------------------------------------------------------------ Arrastar e soltar legenda (.srt/.vtt)
  const dragHasFiles = (e: React.DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('Files');
  const onShellDragEnter = (e: React.DragEvent) => {
    if (!dragHasFiles(e)) return;
    e.preventDefault();
    dragDepthRef.current += 1;
    setDragActive(true);
  };
  const onShellDragOver = (e: React.DragEvent) => {
    if (!dragHasFiles(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  };
  const onShellDragLeave = (e: React.DragEvent) => {
    if (!dragHasFiles(e)) return;
    e.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setDragActive(false);
  };
  const onShellDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = 0;
    setDragActive(false);
    const files = Array.from(e.dataTransfer?.files ?? []);
    if (!files.length) return;
    const file = files.find((f) => isSubtitleFilename(f.name));
    if (!file) {
      showToast('Solte um arquivo de legenda .srt ou .vtt para carregar.', 'error');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      showToast('O arquivo de legenda é grande demais (limite de 10 MB).', 'error');
      return;
    }
    try {
      const text = await file.text();
      await subs.addLocalSubtitleText(file.name, text);
    } catch (err) {
      showToast(errMsg(err, 'Não foi possível ler o arquivo de legenda.'), 'error');
    }
  };

  const toggleFullscreen = useCallback(async () => {
    const el = shellRef.current;
    if (!el) return;
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await el.requestFullscreen();
    } catch {
      showToast('Não foi possível ativar a tela cheia.', 'error');
    }
    bumpActivity();
  }, [bumpActivity, showToast]);

  const togglePip = useCallback(async () => {
    const v = videoRef.current as (HTMLVideoElement & { requestPictureInPicture?: () => Promise<unknown> }) | null;
    if (!v) return;
    try {
      const doc = document as Document & { pictureInPictureElement?: unknown; exitPictureInPicture?: () => Promise<void> };
      if (doc.pictureInPictureElement) await doc.exitPictureInPicture?.();
      else if (typeof v.requestPictureInPicture === 'function') await v.requestPictureInPicture();
    } catch {
      showToast('Não foi possível abrir o Picture-in-Picture.', 'error');
    }
    bumpActivity();
  }, [bumpActivity, showToast]);

  const replay = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    setEndState('none');
    setAutoCountdown(0);
    try {
      v.currentTime = 0;
    } catch {
      /* ignore */
    }
    playbackRef.current.currentTime = 0;
    setCurrentTime(0);
    pendingStartRef.current = 0;
    const p = v.play();
    if (p && typeof p.catch === 'function') {
      p.catch(() => {
        shouldAutoPlayRef.current = true;
        setPlaybackNonce((n) => n + 1);
      });
    }
    bumpActivity();
  }, [bumpActivity]);

  const goToEpisode = useCallback(
    (ep: Episode) => {
      const i = infoRef.current;
      const animeId = ep.animeId || i?.animeId || animeIdRef.current || '';
      void saveNow(false);
      setEndState('none');
      setAutoCountdown(0);
      setPanel(null);
      navigate(
        `/assistir/${encodeURIComponent(ep.id)}?anime=${encodeURIComponent(animeId)}${mini ? '&mini=1' : ''}`,
        {
          state: {
            animeId,
            seasonId: ep.seasonId ?? i?.seasonId,
            animeTitle: i?.animeTitle ?? routeStateRef.current.animeTitle,
          },
        },
      );
    },
    [mini, navigate, saveNow],
  );

  const goBack = useCallback(() => {
    void saveNow(false);
    if (mini) {
      // Na janela compacta, voltar fecha o mini player e devolve o foco à janela principal.
      void api().closeMiniPlayer().catch(() => undefined);
      void api().showMainWindow().catch(() => undefined);
      return;
    }
    const id = infoRef.current?.animeId || animeIdRef.current || routeStateRef.current.animeId;
    try {
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    } catch {
      /* ignore */
    }
    if (id) navigate(`/anime/${encodeURIComponent(id)}`);
    else navigate('/');
  }, [mini, navigate, saveNow]);

  const openMini = useCallback(() => {
    if (mini) return;
    const i = infoRef.current;
    if (!i?.animeId) return;
    const v = videoRef.current;
    const position = v && Number.isFinite(v.currentTime) ? v.currentTime : currentTimeRef.current;
    const title = `${i.animeTitle}${i.episodeNumber ? ` • Ep. ${i.episodeNumber}` : ''}`;
    void saveNow(false);
    try {
      v?.pause();
    } catch {
      /* ignore */
    }
    void api()
      .openMiniPlayer({ animeId: i.animeId, episodeId: i.episodeId, position, title })
      .then(() => {
        void api().setMediaState(null).catch(() => undefined);
        navigate(`/anime/${encodeURIComponent(i.animeId)}`);
      })
      .catch((err) => {
        showToast(errMsg(err, 'Não foi possível abrir o mini player.'), 'error');
      });
  }, [mini, navigate, saveNow, showToast]);

  const retryPlayback = useCallback(() => {
    void saveNow(false);
    setPlaybackError(null);
    setWaiting(true);
    const v = videoRef.current;
    pendingStartRef.current =
      v && Number.isFinite(v.currentTime) ? v.currentTime : playbackRef.current.currentTime;
    if (playbackRef.current.duration > 0 && pendingStartRef.current >= playbackRef.current.duration - 1) {
      pendingStartRef.current = 0;
    }
    shouldAutoPlayRef.current = true;
    setPlaybackNonce((n) => n + 1);
    bumpActivity();
  }, [bumpActivity, saveNow]);

  const openPanel = useCallback(
    (tab: PanelTab) => {
      setPanel((prev) => (prev === tab ? null : tab));
      bumpActivity();
    },
    [bumpActivity],
  );

  const handleEnded = useCallback(() => {
    setPlaying(false);
    setWaiting(false);
    void saveNow(true);
    const i = infoRef.current;
    if (i?.nextEpisode && settingsRef.current.autoPlayNext) {
      setAutoCountdown(Math.max(1, Math.round(settingsRef.current.autoNextDelay || 5)));
      setEndState('auto');
    } else {
      setAutoCountdown(0);
      setEndState('ended');
    }
  }, [saveNow]);

  // ------------------------------------------------------------------ Efeitos
  // Salvamento ao fechar/desmontar e limpeza de timers.
  useEffect(() => {
    const onUnload = () => {
      void saveNowRef.current(false);
    };
    window.addEventListener('beforeunload', onUnload);
    return () => {
      window.removeEventListener('beforeunload', onUnload);
      void saveNowRef.current(false);
      if (hudTimerRef.current) window.clearTimeout(hudTimerRef.current);
      if (controlsTimerRef.current) window.clearTimeout(controlsTimerRef.current);
      try {
        if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
      } catch {
        /* ignore */
      }
    };
  }, []);

  useEffect(() => {
    const onChange = () => {
      setIsFullscreen(!!document.fullscreenElement && document.fullscreenElement === shellRef.current);
      bumpActivity();
    };
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, [bumpActivity]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const enter = () => setIsPip(true);
    const leave = () => setIsPip(false);
    v.addEventListener('enterpictureinpicture', enter);
    v.addEventListener('leavepictureinpicture', leave);
    return () => {
      v.removeEventListener('enterpictureinpicture', enter);
      v.removeEventListener('leavepictureinpicture', leave);
    };
  }, []);

  useEffect(() => {
    if (!shownInfo) return;
    const previous = document.title;
    const label = shownInfo.episodeNumber ? `Ep. ${shownInfo.episodeNumber}` : 'Episódio';
    document.title = `${label} • ${shownInfo.animeTitle} — Banana Ani`;
    return () => {
      document.title = previous;
    };
  }, [shownInfo]);

  // Carrega os dados do episódio (fontes, qualidades, legendas, próximo/anterior).
  useEffect(() => {
    const token = ++episodeTokenRef.current;
    void saveNow(false);
    infoRef.current = null;
    setInfo(null);
    setInfoLoading(true);
    setInfoError(null);
    setSelectedQualityId('');
    setPlaybackError(null);
    setPlaybackNonce(0);
    setPanel(null);
    setEndState('none');
    setAutoCountdown(0);
    setHlsAudioTracks([]);
    setSelectedAudio(-1);
    setPlaying(false);
    setWaiting(false);
    setCurrentTime(0);
    setDuration(0);
    setBufferedEnd(0);
    playbackRef.current = { currentTime: 0, duration: 0 };
    pendingStartRef.current = 0;
    shouldAutoPlayRef.current = true;
    lastSavedRef.current = '';
    autoSkipDoneRef.current = '';
    clearActiveSubtitle();

    (async () => {
      try {
        const res = await api().getStream({ animeId: animeIdRef.current, episodeId });
        if (token !== episodeTokenRef.current) return;
        infoRef.current = res;
        setInfo(res);
        setInfoLoading(false);

        if (res.animeId && searchParamsRef.current.get('anime') !== res.animeId) {
          const next = new URLSearchParams(searchParamsRef.current);
          next.set('anime', res.animeId);
          setSearchParams(next, { replace: true });
        }

        const playable = !res.unavailable && res.qualities.length > 0;
        if (playable) {
          let startAt = 0;
          const miniStart = mini ? initialPlayerTime() : null;
          if (miniStart !== null) {
            startAt = miniStart;
          } else if (settingsRef.current.resumePlayback) {
            const entry = historyRef.current.find((h) => h.episodeId === res.episodeId);
            if (entry && entry.duration > 0 && entry.position > 2 && entry.position < entry.duration * 0.95) {
              startAt = Math.min(entry.position, Math.max(0, entry.duration - 1));
            }
          }
          pendingStartRef.current = startAt;
          shouldAutoPlayRef.current = true;
          setWaiting(true);
          setSelectedQualityId(pickInitialQuality(res, res.prefs?.quality ?? settingsRef.current.defaultQuality));
          activeSubtitleRef.current = res.prefs?.subtitleId ?? 'off';
          initSubtitlesForEpisode(res, res.prefs?.subtitleId);
        } else {
          setWaiting(false);
          clearActiveSubtitle();
        }
      } catch (err) {
        if (token !== episodeTokenRef.current) return;
        setInfoError(errMsg(err, 'Não foi possível carregar este episódio.'));
        setInfoLoading(false);
        setWaiting(false);
      }
    })();
  }, [episodeId, reloadKey, mini, saveNow, clearActiveSubtitle, initSubtitlesForEpisode, setSearchParams]);

  // Anexa a fonte de vídeo atual (HLS via hls.js ou MP4 nativo) ao elemento <video>.
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !sourceUrl || !shownInfo || shownInfo.unavailable) return;

    let disposed = false;
    const token = ++playbackTokenRef.current;
    suppressVideoErrorRef.current = false;
    setPlaybackError(null);
    setWaiting(true);
    setBufferedEnd(0);

    try {
      video.volume = volumeRef.current;
      video.muted = mutedRef.current;
      video.playbackRate = rateRef.current;
    } catch {
      /* ignore */
    }

    const startAt = pendingStartRef.current ?? 0;
    pendingStartRef.current = 0;
    const autoPlay = shouldAutoPlayRef.current;
    shouldAutoPlayRef.current = true;

    const isHls = /\.m3u8(\?|#|$)/i.test(sourceUrl);
    const applyStart = () => {
      if (disposed || token !== playbackTokenRef.current) return;
      const v = videoRef.current;
      if (!v) return;
      try {
        const dur = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 0;
        let target = startAt;
        if (target > 0.15) {
          if (dur > 0 && target >= dur - 1) target = 0;
          try {
            v.currentTime = target;
          } catch {
            target = 0;
          }
        } else {
          target = 0;
        }
        playbackRef.current.currentTime = target;
        currentTimeRef.current = target;
        setCurrentTime(target);
        const known = dur > 0 ? dur : playbackRef.current.duration;
        if (known > 0) setDuration(known);
        if (autoPlay) {
          const p = v.play();
          if (p && typeof p.catch === 'function') {
            p.catch(() => {
              if (!disposed) {
                setPlaying(false);
                setWaiting(false);
              }
            });
          }
        } else {
          setWaiting(false);
        }
      } catch {
        setWaiting(false);
      }
    };

    let cleanupExtra = () => undefined as void;

    if (isHls && Hls.isSupported()) {
      const hls = new Hls({ enableWorker: true, backBufferLength: 90, maxBufferLength: 30 });
      hlsRef.current = hls;
      const MAX_NETWORK_RETRIES = 3;
      let networkRetries = 0;
      let mediaRetries = 0;
      let retryTimer: number | null = null;
      const clearRetryTimer = () => {
        if (retryTimer !== null) {
          window.clearTimeout(retryTimer);
          retryTimer = null;
        }
      };

      hls.on(Hls.Events.MEDIA_ATTACHED, () => {
        if (!disposed) hls.loadSource(sourceUrl);
      });

      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        if (disposed || token !== playbackTokenRef.current) return;
        const raw = hls as unknown as {
          audioTracks?: { name?: string; lang?: string }[];
          audioTrack?: number;
          levels?: { details?: { totalduration?: number } }[];
        };
        const audio = Array.isArray(raw.audioTracks)
          ? raw.audioTracks.map((t, i) => ({
              id: String(i),
              label: String(t.name || t.lang || `Áudio ${i + 1}`),
              lang: t.lang,
            }))
          : [];
        setHlsAudioTracks(audio);
        // Aplica a faixa de áudio preferida deste anime, se ainda existir no stream.
        const prefAudio = infoRef.current?.prefs?.audio;
        let appliedAudio = typeof raw.audioTrack === 'number' ? raw.audioTrack : audio.length ? 0 : -1;
        if (prefAudio && /^\d+$/.test(prefAudio)) {
          const wanted = Number(prefAudio);
          if (wanted >= 0 && wanted < audio.length) {
            try {
              hls.audioTrack = wanted;
              appliedAudio = wanted;
            } catch {
              /* faixa indisponível: mantém a padrão */
            }
          }
        }
        setSelectedAudio(appliedAudio);
        const total = raw.levels?.[0]?.details?.totalduration;
        if (Number.isFinite(total) && (total as number) > 0) {
          playbackRef.current.duration = total as number;
          setDuration(total as number);
        }
        applyStart();
      });

      hls.on(Hls.Events.AUDIO_TRACK_SWITCHED, (_ev, data: { id?: number }) => {
        if (!disposed && typeof data?.id === 'number') setSelectedAudio(data.id);
      });

      const failHls = (data: { type?: string }) => {
        const msg =
          data.type === Hls.ErrorTypes.NETWORK_ERROR
            ? 'Não foi possível carregar o vídeo. Verifique sua conexão e tente novamente.'
            : 'Não foi possível reproduzir este vídeo neste computador. O formato ou a codificação podem não ser suportados.';
        setPlaybackError(msg);
        setWaiting(false);
        setPlaying(false);
      };

      hls.on(Hls.Events.ERROR, (_ev, data: any) => {
        if (disposed || token !== playbackTokenRef.current || !data?.fatal) return;
        // Falha de rede/HLS: tenta reconectar automaticamente algumas vezes antes de exibir erro.
        if (data.type === Hls.ErrorTypes.NETWORK_ERROR && networkRetries < MAX_NETWORK_RETRIES) {
          networkRetries += 1;
          setWaiting(true);
          showHud(`Reconectando... tentativa ${networkRetries}/${MAX_NETWORK_RETRIES}`);
          const manifestError =
            data.details === Hls.ErrorDetails.MANIFEST_LOAD_ERROR ||
            data.details === Hls.ErrorDetails.MANIFEST_LOAD_TIMEOUT ||
            data.details === Hls.ErrorDetails.MANIFEST_PARSING_ERROR;
          clearRetryTimer();
          retryTimer = window.setTimeout(() => {
            retryTimer = null;
            if (disposed || token !== playbackTokenRef.current) return;
            try {
              if (manifestError) hls.loadSource(sourceUrl);
              else hls.startLoad();
            } catch {
              failHls(data);
            }
          }, 450 * networkRetries);
          return;
        }
        if (data.type === Hls.ErrorTypes.MEDIA_ERROR && mediaRetries < 2) {
          mediaRetries += 1;
          try {
            if (mediaRetries === 1) {
              hls.recoverMediaError();
            } else {
              hls.swapAudioCodec();
              hls.recoverMediaError();
            }
            return;
          } catch {
            /* segue para mensagem de erro */
          }
        }
        clearRetryTimer();
        failHls(data);
      });

      cleanupExtra = () => clearRetryTimer();
      hls.attachMedia(video);
    } else if (isHls && video.canPlayType('application/vnd.apple.mpegurl')) {
      const onMeta = () => {
        video.removeEventListener('loadedmetadata', onMeta);
        applyStart();
      };
      video.addEventListener('loadedmetadata', onMeta);
      cleanupExtra = () => video.removeEventListener('loadedmetadata', onMeta);
      video.src = sourceUrl;
      video.load();
    } else if (!isHls) {
      const onMeta = () => {
        video.removeEventListener('loadedmetadata', onMeta);
        applyStart();
      };
      video.addEventListener('loadedmetadata', onMeta);
      cleanupExtra = () => video.removeEventListener('loadedmetadata', onMeta);
      video.src = sourceUrl;
      video.load();
    } else {
      setPlaybackError('Este formato de vídeo (HLS) não é suportado neste computador.');
      setWaiting(false);
    }

    return () => {
      disposed = true;
      cleanupExtra();
      suppressVideoErrorRef.current = true;
      const currentHls = hlsRef.current;
      if (currentHls) {
        try {
          currentHls.destroy();
        } catch {
          /* ignore */
        }
        hlsRef.current = null;
      }
      try {
        video.pause();
      } catch {
        /* ignore */
      }
      try {
        video.removeAttribute('src');
        video.load();
      } catch {
        /* ignore */
      }
    };
  }, [sourceUrl, shownEpisodeId, playbackNonce, showHud]);

  // Atualiza tempo/progresso suavemente enquanto reproduz.
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let last = 0;
    const tick = (ts: number) => {
      const v = videoRef.current;
      if (v && ts - last >= 100) {
        last = ts;
        const t = v.currentTime;
        if (Number.isFinite(t)) {
          playbackRef.current.currentTime = t;
          setCurrentTime((prev) => (Math.abs(prev - t) > 0.04 ? t : prev));
        }
        if (Number.isFinite(v.duration) && v.duration > 0) {
          const d = v.duration;
          playbackRef.current.duration = d;
          setDuration((prev) => (Math.abs(prev - d) > 0.05 ? d : prev));
        }
      }
      raf = window.requestAnimationFrame(tick);
    };
    raf = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(raf);
  }, [playing]);

  // Salvamento periódico enquanto o vídeo avança.
  useEffect(() => {
    if (!playing || !shownInfo || shownInfo.unavailable) return;
    const id = window.setInterval(() => {
      void saveNow(false);
    }, 4000);
    return () => window.clearInterval(id);
  }, [playing, shownInfo, saveNow]);

  // Pula automaticamente a abertura configurada para este anime (1x por episódio/intervalo).
  useEffect(() => {
    if (!playing || !shownInfo || endState !== 'none') return;
    if (!settings.autoSkipIntro || !settings.skipIntroEnabled) return;
    const range = resolveIntroRange(shownInfo.intro);
    if (!range) return;
    if (currentTime < range.start - 0.5 || currentTime >= range.end - 0.5) return;
    if (duration > 0 && range.end > duration - 1) return;
    const key = `${shownInfo.episodeId}:${range.start}:${range.end}`;
    if (autoSkipDoneRef.current === key) return;
    autoSkipDoneRef.current = key;
    skipIntro(true);
  }, [playing, shownInfo, settings.autoSkipIntro, settings.skipIntroEnabled, endState, currentTime, duration, skipIntro]);

  // ------------------------------------------------------------------ Mídia do sistema (barra de tarefas/teclas multimídia)
  const mediaHandlersRef = useRef<Record<string, () => void>>({});
  mediaHandlersRef.current = {
    'play-pause': togglePlay,
    next: () => {
      const ep = infoRef.current?.nextEpisode;
      if (ep) goToEpisode(ep);
      else showHud('Não há próximo episódio');
    },
    previous: () => {
      const ep = infoRef.current?.previousEpisode;
      if (ep) goToEpisode(ep);
      else showHud('Não há episódio anterior');
    },
    stop: () => {
      const v = videoRef.current;
      if (v && !v.paused) v.pause();
      void saveNow(false);
      showHud('Reprodução parada');
    },
  };

  useEffect(() => {
    let off: (() => void) | null = null;
    try {
      off = api().onMediaCommand((command) => {
        if (command === 'play-pause' || command === 'next' || command === 'previous' || command === 'stop') {
          mediaHandlersRef.current[command]?.();
        }
      });
    } catch {
      /* ponte indisponível */
    }
    return () => {
      off?.();
      void api()
        .setMediaState(null)
        .catch(() => undefined);
    };
  }, []);

  // Estado de reprodução para a barra de tarefas do Windows (botões anterior/play/próximo).
  useEffect(() => {
    if (!shownInfo) {
      void api()
        .setMediaState(null)
        .catch(() => undefined);
      return;
    }
    const v = videoRef.current;
    const position = v && Number.isFinite(v.currentTime) ? v.currentTime : currentTimeRef.current;
    const total = duration > 0 ? duration : playbackRef.current.duration;
    void api()
      .setMediaState({
        episodeId: shownInfo.episodeId,
        title: shownInfo.animeTitle,
        subtitle: `${shownInfo.seasonName ? `${shownInfo.seasonName} • ` : ''}Ep. ${shownInfo.episodeNumber || '?'}${
          shownInfo.episodeTitle ? ` — ${shownInfo.episodeTitle}` : ''
        }`,
        artwork: shownInfo.animeCover || shownInfo.episodeThumbnail,
        playing,
        position: Number.isFinite(position) ? position : undefined,
        duration: total > 0 ? total : undefined,
        canNext: !!shownInfo.nextEpisode,
        canPrev: !!shownInfo.previousEpisode,
      })
      .catch(() => undefined);
  }, [shownInfo, playing, duration > 0]);

  // Media Session (teclas multimídia do teclado e sobreposições do sistema).
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const session = navigator.mediaSession;
    if (typeof MediaMetadata !== 'undefined') {
      try {
        const art = shownInfo?.animeCover || shownInfo?.episodeThumbnail;
        session.metadata = new MediaMetadata({
          title: shownInfo
            ? `${shownInfo.animeTitle}${shownInfo.episodeNumber ? ` — Ep. ${shownInfo.episodeNumber}` : ''}`
            : 'Banana Ani',
          artist: shownInfo?.episodeTitle || shownInfo?.animeTitle || 'Banana Ani',
          album: shownInfo?.seasonName || 'Banana Ani',
          artwork: art ? [{ src: art, sizes: '512x512', type: 'image/jpeg' }] : [],
        });
      } catch {
        /* metadados opcionais */
      }
    }
    const register = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
      try {
        session.setActionHandler(action, handler);
      } catch {
        /* ação não suportada neste sistema */
      }
    };
    register('play', () => {
      if (!playingRef.current) togglePlay();
    });
    register('pause', () => {
      if (playingRef.current) togglePlay();
    });
    register('previoustrack', () => mediaHandlersRef.current.previous?.());
    register('nexttrack', () => mediaHandlersRef.current.next?.());
    register('seekbackward', (details) => seekBy(-(details.seekOffset || 10)));
    register('seekforward', (details) => seekBy(details.seekOffset || 10));
    register('seekto', (details) => {
      if (typeof details.seekTime === 'number') seekTo(details.seekTime);
    });
    return () => {
      for (const action of ['play', 'pause', 'previoustrack', 'nexttrack', 'seekbackward', 'seekforward', 'seekto'] as MediaSessionAction[]) {
        register(action, null);
      }
    };
  }, [shownInfo, seekBy, seekTo, togglePlay]);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.playbackState = shownInfo ? (playing ? 'playing' : 'paused') : 'none';
    } catch {
      /* ignore */
    }
  }, [playing, shownInfo]);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    if (!(duration > 0) || !Number.isFinite(currentTime)) return;
    try {
      navigator.mediaSession.setPositionState({
        duration,
        playbackRate: rate > 0 ? rate : 1,
        position: Math.min(duration, Math.max(0, currentTime)),
      });
    } catch {
      /* ignore */
    }
  }, [Math.floor(currentTime), Math.floor(duration), rate, shownInfo]);

  // Contagem regressiva do próximo episódio automático.
  useEffect(() => {
    if (endState !== 'auto') return;
    if (autoCountdown <= 0) {
      const next = infoRef.current?.nextEpisode;
      if (next) goToEpisode(next);
      return;
    }
    const t = window.setTimeout(() => setAutoCountdown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [endState, autoCountdown, goToEpisode]);

  // Mostra/oculta os controles automaticamente.
  useEffect(() => {
    if (!playing || waiting || panel || endState !== 'none' || infoLoading || infoError || playbackError) {
      clearHideTimer();
      setControlsVisible(true);
      return;
    }
    scheduleHide();
    return clearHideTimer;
  }, [playing, waiting, panel, endState, infoLoading, infoError, playbackError, scheduleHide, clearHideTimer]);

  // Atalhos de teclado configuráveis.
  const handlersRef = useRef<Record<string, () => void>>({});
  handlersRef.current = {
    playPause: togglePlay,
    seekForward: () => seekBy(10),
    seekBackward: () => seekBy(-10),
    volumeUp: () => adjustVolume(0.05),
    volumeDown: () => adjustVolume(-0.05),
    mute: toggleMute,
    fullscreen: () => void toggleFullscreen(),
    subtitles: () => toggleSubtitles(),
    nextEpisode: () => {
      const ep = infoRef.current?.nextEpisode;
      if (ep) goToEpisode(ep);
      else showHud('Não há próximo episódio');
    },
    previousEpisode: () => {
      const ep = infoRef.current?.previousEpisode;
      if (ep) goToEpisode(ep);
      else showHud('Não há episódio anterior');
    },
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.body.dataset.recordingShortcut === '1') return;
      const target = e.target as HTMLElement | null;
      if (target) {
        const tag = target.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable) return;
        if (
          (e.code === 'Space' || e.code === 'Enter') &&
          target.closest('button, a, [role="button"], [role="tab"], [role="switch"]')
        ) {
          return;
        }
      }
      if (e.code === 'Escape') {
        if (panelRef.current) {
          e.preventDefault();
          setPanel(null);
          bumpActivity();
        }
        return;
      }
      const shortcuts = settingsRef.current.shortcuts;
      for (const id of SHORTCUT_IDS) {
        if (matchesShortcut(e, shortcuts[id])) {
          e.preventDefault();
          e.stopPropagation();
          handlersRef.current[id]?.();
          return;
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [bumpActivity]);

  // ------------------------------------------------------------------ Eventos do <video>
  const onSurfaceClick = () => {
    if (panelRef.current) {
      setPanel(null);
      return;
    }
    if (!controlsVisibleRef.current) {
      bumpActivity();
      return;
    }
    bumpActivity();
    if (hasPlayableRef.current && !playbackErrorRef.current && endStateRef.current === 'none') togglePlay();
  };

  const onSurfaceDoubleClick = () => {
    if (panelRef.current || !hasPlayableRef.current || playbackErrorRef.current) return;
    void toggleFullscreen();
  };

  const handlePlaying = () => {
    setPlaying(true);
    setWaiting(false);
  };

  const handlePause = () => {
    setPlaying(false);
    if (!suppressVideoErrorRef.current) void saveNow(false);
  };

  const handleTimeUpdate = () => {
    const v = videoRef.current;
    if (!v) return;
    const t = v.currentTime;
    if (Number.isFinite(t)) {
      playbackRef.current.currentTime = t;
      currentTimeRef.current = t;
      setCurrentTime(t);
    }
    if (Number.isFinite(v.duration) && v.duration > 0) {
      const d = v.duration;
      playbackRef.current.duration = d;
      setDuration((prev) => (Math.abs(prev - d) > 0.05 ? d : prev));
    }
  };

  const handleDuration = () => {
    const v = videoRef.current;
    if (!v) return;
    if (Number.isFinite(v.duration) && v.duration > 0) {
      playbackRef.current.duration = v.duration;
      setDuration(v.duration);
    }
  };

  const handleProgress = () => {
    const v = videoRef.current;
    if (!v) return;
    let end = 0;
    try {
      for (let i = 0; i < v.buffered.length; i++) {
        const e = v.buffered.end(i);
        if (e > end) end = e;
      }
    } catch {
      /* ignore */
    }
    if (end > 0) setBufferedEnd(end);
  };

  const handleVolumeChange = () => {
    const v = videoRef.current;
    if (!v) return;
    volumeRef.current = v.volume;
    mutedRef.current = v.muted;
    setVolume(v.volume);
    setMuted(v.muted);
  };

  const handleRateChange = () => {
    const v = videoRef.current;
    if (!v) return;
    rateRef.current = v.playbackRate;
    setRate(v.playbackRate);
  };

  const handleVideoError = () => {
    if (suppressVideoErrorRef.current) return;
    const v = videoRef.current;
    const err = v?.error;
    if (!v || !err || err.code === 1) return;
    setPlaying(false);
    setWaiting(false);
    const msg =
      err.code === 2
        ? 'Falha de rede ao carregar o vídeo. Verifique sua conexão e tente novamente.'
        : err.code === 3
          ? 'O vídeo não pôde ser decodificado neste computador. O formato ou a codificação podem não ser suportados.'
          : 'O formato deste vídeo não é suportado pelo player.';
    setPlaybackError(msg);
  };

  // ------------------------------------------------------------------ Cues ativas
  const activeCues = useMemo(
    () =>
      subs.activeId !== 'off' && subs.status === 'ready'
        ? cuesAt(subs.cues, currentTime - settings.subtitleOffset)
        : [],
    [subs.activeId, subs.status, subs.cues, currentTime, settings.subtitleOffset],
  );

  // ------------------------------------------------------------------ Render
  const isUnavailable = !!shownInfo && (shownInfo.unavailable || !sourceUrl);
  const showControls = hasPlayable && !infoLoading && !infoError && !playbackError;
  const showCenter = hasPlayable && !infoLoading && !infoError && !playbackError && endState === 'none';
  const controlsHidden =
    playing &&
    !controlsVisible &&
    !panel &&
    endState === 'none' &&
    hasPlayable &&
    !infoLoading &&
    !infoError &&
    !playbackError;
  const subtitleSize = SUBTITLE_SIZES[settings.subtitleSize] ?? 32;
  const subtitleFontSize = `clamp(${Math.round(subtitleSize * 0.55)}px, ${(subtitleSize / 16).toFixed(2)}vw + 4px, ${Math.round(subtitleSize * 1.3)}px)`;
  const subtitleColor = SUBTITLE_COLORS[settings.subtitleColor] ?? '#ffffff';
  const subtitleBgClass = `subtitle-bg-${settings.subtitleBackground}`;
  const pipSupported = typeof document !== 'undefined' && !!(document as Document & { pictureInPictureEnabled?: boolean }).pictureInPictureEnabled;
  const headerTitle = shownInfo?.animeTitle || routeState.animeTitle || (infoLoading ? 'Carregando episódio...' : 'Player');
  const headerSubtitle = shownInfo
    ? `${shownInfo.seasonName ? `${shownInfo.seasonName} • ` : ''}Ep. ${shownInfo.episodeNumber || '?'} — ${shownInfo.episodeTitle || ''}`
    : infoLoading
      ? 'Buscando dados do episódio...'
      : 'Episódio';
  const introRange = resolveIntroRange(shownInfo?.intro);
  const nextEpisode = shownInfo?.nextEpisode ?? null;
  const showSkipIntro =
    settings.skipIntroEnabled &&
    showControls &&
    endState === 'none' &&
    !panel &&
    !waiting &&
    !!introRange &&
    canSkipIntro(introRange, currentTime, duration);
  const showQuickNext =
    showControls &&
    endState === 'none' &&
    !panel &&
    !waiting &&
    !!nextEpisode;

  return (
    <div className={`player-page ${mini ? 'is-mini' : ''}`} data-testid="player-page" data-mini={mini ? 'true' : undefined}>
      <div
        ref={shellRef}
        className={`player-shell ${controlsHidden ? 'controls-hidden' : ''} ${panel ? 'has-panel' : ''} ${isFullscreen ? 'is-fullscreen' : ''} ${dragActive ? 'is-drag-over' : ''}`}
        onMouseMove={bumpActivity}
        onPointerDown={bumpActivity}
        onDragEnter={onShellDragEnter}
        onDragOver={onShellDragOver}
        onDragLeave={onShellDragLeave}
        onDrop={(e) => void onShellDrop(e)}
        onMouseLeave={() => {
          if (playingRef.current && !panelRef.current && endStateRef.current === 'none') scheduleHide(700);
        }}
        data-testid="player-shell"
      >
        <div className="video-surface" onClick={onSurfaceClick} onDoubleClick={onSurfaceDoubleClick} data-testid="video-surface">
          <video
            ref={videoRef}
            className="player-video"
            playsInline
            preload="metadata"
            poster={shownInfo?.animeCover || undefined}
            onPlay={() => {
              setPlaying(true);
              setEndState('none');
            }}
            onPlaying={handlePlaying}
            onPause={handlePause}
            onWaiting={() => {
              if (hasPlayableRef.current && !playbackErrorRef.current) setWaiting(true);
            }}
            onCanPlay={() => {
              if (!playbackErrorRef.current) setWaiting(false);
            }}
            onSeeking={() => {
              if (!playbackErrorRef.current) setWaiting(true);
            }}
            onSeeked={() => setWaiting(false)}
            onTimeUpdate={handleTimeUpdate}
            onDurationChange={handleDuration}
            onLoadedMetadata={handleDuration}
            onProgress={handleProgress}
            onVolumeChange={handleVolumeChange}
            onRateChange={handleRateChange}
            onEnded={handleEnded}
            onError={handleVideoError}
          />
        </div>

        {showCenter && (
          <CenterLayer waiting={waiting} showPlay={!playing && !waiting} onPlay={togglePlay} />
        )}

        {hasPlayable && !playbackError && endState === 'none' && activeCues.length > 0 && (
          <SubtitleOverlay cues={activeCues} color={subtitleColor} fontSize={subtitleFontSize} backgroundClass={subtitleBgClass} />
        )}

        {infoLoading && (
          <StatusOverlay kind="loading" onBack={goBack} />
        )}
        {!infoLoading && infoError && (
          <StatusOverlay kind="info-error" message={infoError} onRetry={() => setReloadKey((k) => k + 1)} onBack={goBack} />
        )}
        {!infoLoading && !infoError && shownInfo && isUnavailable && (
          <StatusOverlay
            kind="unavailable"
            message={shownInfo.message}
            nextEpisode={shownInfo.nextEpisode}
            onNext={shownInfo.nextEpisode ? () => goToEpisode(shownInfo.nextEpisode!) : undefined}
            onRetry={() => setReloadKey((k) => k + 1)}
            onBack={goBack}
          />
        )}
        {!infoLoading && !infoError && shownInfo && !isUnavailable && playbackError && (
          <StatusOverlay kind="playback-error" message={playbackError} onRetry={retryPlayback} onBack={goBack} />
        )}

        {endState !== 'none' && shownInfo && (
          <EndedOverlay
            mode={endState}
            info={shownInfo}
            countdown={autoCountdown}
            onNow={() => {
              const next = shownInfo.nextEpisode;
              if (next) goToEpisode(next);
            }}
            onCancel={() => {
              setEndState('ended');
              setAutoCountdown(0);
              bumpActivity();
            }}
            onPlayNext={() => {
              const next = shownInfo.nextEpisode;
              if (next) goToEpisode(next);
            }}
            onReplay={replay}
            onBack={goBack}
          />
        )}

        <PlayerTopbar
          title={headerTitle}
          subtitle={headerSubtitle}
          onBack={goBack}
          offline={!!shownInfo?.offline}
          onOpenMini={!mini && shownInfo && !shownInfo.unavailable ? openMini : undefined}
        />

        {panel && shownInfo && (
          <PlayerPanel
            tab={panel}
            onTab={(tab) => setPanel(tab)}
            onClose={() => {
              setPanel(null);
              bumpActivity();
            }}
            info={shownInfo}
            currentEpisodeId={episodeId}
            history={history}
            onPlayEpisode={goToEpisode}
            selectedQualityId={selectedQuality?.id ?? ''}
            onChooseQuality={chooseQuality}
            rate={rate}
            onChooseRate={applyRate}
            audioTracks={hlsAudioTracks}
            selectedAudio={selectedAudio}
            onChooseAudio={chooseAudio}
            intro={shownInfo.intro ?? null}
            onSetIntro={(range) => void setIntroRange(range)}
            getCurrentTime={() => {
              const v = videoRef.current;
              return v && Number.isFinite(v.currentTime) ? v.currentTime : currentTimeRef.current;
            }}
            showToast={showToast}
            subs={subs}
            panelData={panelData}
          />
        )}

        {dragActive && (
          <div className="player-drop-overlay" data-testid="player-drop-overlay" role="status" aria-live="polite">
            <span className="player-drop-icon">
              <Captions size={34} />
            </span>
            <strong>Solte a legenda para carregar</strong>
            <span>Arquivos .srt ou .vtt são convertidos e ativados na hora</span>
          </div>
        )}

        {showControls && (
          <PlayerControls
            playing={playing}
            hasPrev={!!shownInfo?.previousEpisode}
            hasNext={!!shownInfo?.nextEpisode}
            currentTime={currentTime}
            duration={duration}
            bufferedEnd={bufferedEnd}
            volume={volume}
            muted={muted}
            panel={panel}
            pipSupported={pipSupported}
            isPip={isPip}
            isFullscreen={isFullscreen}
            onTogglePlay={togglePlay}
            onPrev={() => {
              const ep = shownInfo?.previousEpisode;
              if (ep) goToEpisode(ep);
            }}
            onNext={() => {
              const ep = shownInfo?.nextEpisode;
              if (ep) goToEpisode(ep);
            }}
            onSkip={seekBy}
            onSeek={seekTo}
            onToggleMute={toggleMute}
            onVolume={setVolumeTo}
            onTogglePanel={openPanel}
            onTogglePip={() => void togglePip()}
            onToggleFullscreen={() => void toggleFullscreen()}
            quickActions={
              showSkipIntro || showQuickNext ? (
                <div className="player-quick-actions" data-testid="player-quick-actions">
                  {showSkipIntro && introRange && (
                    <SkipIntroButton onClick={() => skipIntro(false)} durationLabel={formatTime(introRange.end)} />
                  )}
                  {showQuickNext && nextEpisode && (
                    <NextEpisodeButton episode={nextEpisode} onClick={() => goToEpisode(nextEpisode)} />
                  )}
                </div>
              ) : null
            }
          />
        )}

        <PlayerHud text={hud?.text ?? null} />
      </div>
    </div>
  );
}
