import { useCallback, useMemo, useRef, useState } from 'react';
import type { Settings, StreamInfo, SubtitleTrack } from '@shared/types';
import { subtitleTextToVtt } from '@shared/subtitles';
import { api, errMsg } from '../../api';
import { formatOffset } from '../../lib/format';
import { parseVtt, type SubtitleCue } from '../../lib/subtitles';

export type SubtitleStatus = 'idle' | 'loading' | 'ready' | 'error';

interface Params {
  info: StreamInfo | null;
  settings: Settings;
  updateSettings: (patch: Partial<Settings>) => Promise<boolean>;
  showToast: (message: string, kind?: 'success' | 'error' | 'info') => void;
  showHud: (text: string) => void;
  /** Chamado quando o usuário escolhe uma legenda (ou desliga), para salvar a preferência do conteúdo. */
  onSubtitleChoice?: (subtitleId: string) => void;
}

export interface SubtitleController {
  localTracks: SubtitleTrack[];
  tracks: SubtitleTrack[];
  activeId: string;
  activeTrack: SubtitleTrack | null;
  cues: SubtitleCue[];
  status: SubtitleStatus;
  error: string;
  picking: boolean;
  offset: number;
  selectSubtitle: (track: SubtitleTrack) => void;
  turnSubtitlesOff: () => void;
  toggleSubtitles: () => void;
  pickLocalSubtitle: () => Promise<void>;
  /** Adiciona uma legenda local a partir do texto (ex.: arquivo arrastado .srt/.vtt). */
  addLocalSubtitleText: (name: string, text: string) => Promise<void>;
  retrySubtitle: () => void;
  initSubtitlesForEpisode: (info: StreamInfo, preferredSubtitleId?: string) => void;
  clearActiveSubtitle: () => void;
  adjustSubtitleOffset: (delta: number) => void;
  resetSubtitleOffset: () => void;
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

/**
 * Controla faixas de legenda do episódio: seleção, arquivo local, carregamento
 * assíncrono (conteúdo embutido ou URL), cache por faixa e sincronia (offset).
 */
export function useSubtitleSync({ info, settings, updateSettings, showToast, showHud, onSubtitleChoice }: Params): SubtitleController {
  const [localTracks, setLocalTracks] = useState<SubtitleTrack[]>([]);
  const [activeId, setActiveId] = useState('off');
  const [cues, setCues] = useState<SubtitleCue[]>([]);
  const [status, setStatus] = useState<SubtitleStatus>('idle');
  const [error, setError] = useState('');
  const [picking, setPicking] = useState(false);

  const localTracksRef = useRef<SubtitleTrack[]>([]);
  const activeIdRef = useRef('off');
  const prefRef = useRef<string | null>(null); // null = automático; 'off' = desligado; texto = idioma preferido
  const tokenRef = useRef(0);
  const cacheRef = useRef(new WeakMap<SubtitleTrack, SubtitleCue[]>());
  const offsetRef = useRef(settings.subtitleOffset);
  offsetRef.current = settings.subtitleOffset;
  const onChoiceRef = useRef(onSubtitleChoice);
  onChoiceRef.current = onSubtitleChoice;
  const notifyChoice = useCallback((id: string) => {
    try {
      onChoiceRef.current?.(id);
    } catch {
      /* preferência é complementar */
    }
  }, []);

  const tracks = useMemo<SubtitleTrack[]>(
    () => [...(info?.subtitles ?? []), ...localTracks],
    [info, localTracks],
  );
  const tracksRef = useRef<SubtitleTrack[]>(tracks);
  tracksRef.current = tracks;

  const activeTrack = useMemo(() => tracks.find((t) => t.id === activeId) ?? null, [tracks, activeId]);

  const activateSubtitle = useCallback(async (track: SubtitleTrack | null) => {
    const token = ++tokenRef.current;
    if (!track) {
      activeIdRef.current = 'off';
      setActiveId('off');
      setCues([]);
      setStatus('idle');
      setError('');
      return;
    }
    activeIdRef.current = track.id;
    setActiveId(track.id);
    setError('');
    const cached = cacheRef.current.get(track);
    if (cached) {
      setCues(cached);
      if (cached.length) setStatus('ready');
      else {
        setStatus('error');
        setError('Esta legenda não possui linhas de texto.');
      }
      return;
    }
    setCues([]);
    setStatus('loading');
    try {
      let text = track.content;
      if (text == null) {
        if (!track.url) throw new Error('Legenda sem conteúdo ou endereço.');
        const res = await fetch(track.url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        text = await res.text();
      }
      const parsed = parseVtt(text);
      cacheRef.current.set(track, parsed);
      if (token !== tokenRef.current) return;
      setCues(parsed);
      if (parsed.length) {
        setStatus('ready');
      } else {
        setStatus('error');
        setError('Não encontramos linhas de legenda neste arquivo.');
      }
    } catch {
      if (token === tokenRef.current) {
        setStatus('error');
        setError('Não foi possível carregar esta legenda. Verifique a conexão e tente novamente.');
      }
    }
  }, []);

  const clearActiveSubtitle = useCallback(() => {
    tokenRef.current += 1;
    activeIdRef.current = 'off';
    setActiveId('off');
    setCues([]);
    setStatus('idle');
    setError('');
  }, []);

  const initSubtitlesForEpisode = useCallback(
    (newInfo: StreamInfo, preferredSubtitleId?: string) => {
      const pool = [...newInfo.subtitles, ...localTracksRef.current];
      const defaultPick = (): SubtitleTrack | null =>
        pool.find((t) => /^pt/i.test(t.lang)) ?? pool.find((t) => /^pt/i.test(t.label)) ?? null;
      const pref = preferredSubtitleId !== undefined ? preferredSubtitleId : prefRef.current;
      let chosen: SubtitleTrack | null = null;
      if (pref === 'off') {
        chosen = null;
      } else if (pref) {
        chosen = pool.find((t) => t.id === pref) ?? pool.find((t) => t.lang === pref) ?? null;
        // Preferência salva para um arquivo local que não existe mais na sessão: usa o padrão.
        if (!chosen) chosen = defaultPick();
      } else {
        chosen = defaultPick();
      }
      void activateSubtitle(chosen);
    },
    [activateSubtitle],
  );

  const selectSubtitle = useCallback(
    (track: SubtitleTrack) => {
      prefRef.current = track.lang || track.id;
      notifyChoice(track.id);
      void activateSubtitle(track);
      showHud(`Legendas: ${track.label}`);
    },
    [activateSubtitle, notifyChoice, showHud],
  );

  const turnSubtitlesOff = useCallback(() => {
    prefRef.current = 'off';
    notifyChoice('off');
    void activateSubtitle(null);
    showHud('Legendas desativadas');
  }, [activateSubtitle, notifyChoice, showHud]);

  const toggleSubtitles = useCallback(() => {
    if (activeIdRef.current !== 'off') {
      prefRef.current = 'off';
      notifyChoice('off');
      void activateSubtitle(null);
      showHud('Legendas desativadas');
      return;
    }
    const pool = tracksRef.current;
    const pref = prefRef.current;
    let track: SubtitleTrack | null = pref && pref !== 'off' ? pool.find((t) => t.lang === pref) ?? null : null;
    if (!track) track = pool.find((t) => /^pt/i.test(t.lang)) ?? pool[0] ?? null;
    if (!track) {
      showHud('Nenhuma legenda disponível');
      return;
    }
    prefRef.current = track.lang || track.id;
    notifyChoice(track.id);
    void activateSubtitle(track);
    showHud(`Legendas: ${track.label}`);
  }, [activateSubtitle, notifyChoice, showHud]);

  const pickLocalSubtitle = useCallback(async () => {
    if (picking) return;
    setPicking(true);
    try {
      const picked = await api().probeLocalSubtitle();
      if (!picked) return;
      const track: SubtitleTrack = { ...picked, source: 'local' };
      const idx = localTracksRef.current.findIndex((t) => t.id === track.id);
      const next = idx >= 0 ? localTracksRef.current.map((t) => (t.id === track.id ? track : t)) : [...localTracksRef.current, track];
      localTracksRef.current = next;
      setLocalTracks(next);
      prefRef.current = track.lang || track.id;
      notifyChoice(track.id);
      await activateSubtitle(track);
      showToast(`Legenda local carregada: ${track.label}`, 'success');
      showHud('Legenda local carregada');
    } catch (err) {
      showToast(errMsg(err, 'Não foi possível carregar a legenda local.'), 'error');
    } finally {
      setPicking(false);
    }
  }, [activateSubtitle, notifyChoice, picking, showHud, showToast]);

  const addLocalSubtitleText = useCallback(
    async (name: string, text: string) => {
      const vtt = subtitleTextToVtt(name, text);
      const parsed = parseVtt(vtt);
      if (!parsed.length) {
        showToast('Nenhuma linha de legenda foi encontrada no arquivo.', 'error');
        return;
      }
      const cleanName = String(name || 'Legenda local').replace(/^.*[\\/]/, '');
      const label = cleanName.replace(/\.(srt|vtt)$/i, '') || 'Legenda local';
      const langToken = /[\s._-]([a-z]{2,3})(?:[\s._-]|$)/i.exec(label)?.[1]?.toLowerCase();
      const track: SubtitleTrack = {
        id: `local-drop-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
        label: `${label} (arquivo local)`,
        lang: langToken || 'pt',
        source: 'local',
        content: vtt,
      };
      cacheRef.current.set(track, parsed);
      const next = [...localTracksRef.current, track];
      localTracksRef.current = next;
      setLocalTracks(next);
      prefRef.current = track.lang;
      notifyChoice(track.id);
      await activateSubtitle(track);
      showToast(`Legenda local carregada: ${label}`, 'success');
      showHud('Legenda local carregada');
    },
    [activateSubtitle, notifyChoice, showHud, showToast],
  );

  const retrySubtitle = useCallback(() => {
    const current = tracksRef.current.find((t) => t.id === activeIdRef.current);
    if (!current) return;
    cacheRef.current.delete(current);
    void activateSubtitle(current);
  }, [activateSubtitle]);

  const adjustSubtitleOffset = useCallback(
    (delta: number) => {
      const next = clamp(Math.round((offsetRef.current + delta) * 10) / 10, -10, 10);
      offsetRef.current = next;
      void updateSettings({ subtitleOffset: next });
      showHud(`Sincronia das legendas: ${formatOffset(next)}`);
    },
    [showHud, updateSettings],
  );

  const resetSubtitleOffset = useCallback(() => {
    offsetRef.current = 0;
    void updateSettings({ subtitleOffset: 0 });
    showHud('Sincronia das legendas: 0,0s');
  }, [showHud, updateSettings]);

  return {
    localTracks,
    tracks,
    activeId,
    activeTrack,
    cues,
    status,
    error,
    picking,
    offset: settings.subtitleOffset,
    selectSubtitle,
    turnSubtitlesOff,
    toggleSubtitles,
    pickLocalSubtitle,
    addLocalSubtitleText,
    retrySubtitle,
    initSubtitlesForEpisode,
    clearActiveSubtitle,
    adjustSubtitleOffset,
    resetSubtitleOffset,
  };
}
