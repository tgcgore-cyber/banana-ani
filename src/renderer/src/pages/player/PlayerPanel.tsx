import React, { useEffect, useState } from 'react';
import {
  Captions,
  Check,
  CheckCircle2,
  Clock3,
  Info,
  ListVideo,
  MonitorPlay,
  Settings as SettingsIcon,
  Timer,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import type {
  AnimeIntroRange,
  Episode,
  ExternalPlayerInfo,
  HistoryEntry,
  StreamInfo,
  StreamQuality,
  SubtitleTrack,
} from '@shared/types';
import { formatIntroRange, introLength, resolveIntroRange } from '@shared/intro';
import { api, errMsg } from '../../api';
import { formatDurationLabel, formatOffset, formatSpeed, formatTime } from '../../lib/format';
import { Spinner } from '../../components/ui';
import type { AudioUiTrack, PanelTab } from './types';
import type { EpisodePanelState } from './useEpisodePanel';
import type { SubtitleController } from './useSubtitleSync';

const RATES = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];

const SOURCE_LABEL: Record<SubtitleTrack['source'], string> = {
  bundled: 'Embutida',
  sidecar: 'Convertida',
  api: 'Online',
  local: 'Arquivo local',
};

function rateTestId(rate: number): string {
  return `rate-${String(rate).replace('.', '_')}`;
}

function SyncControls({
  offset,
  onAdjust,
  onReset,
}: {
  offset: number;
  onAdjust: (delta: number) => void;
  onReset: () => void;
}) {
  return (
    <div className="panel-sync" role="group" aria-label="Sincronia das legendas">
      <button type="button" className="sync-step" onClick={() => onAdjust(-0.5)} aria-label="Adiantar legendas em 0,5 segundo" data-testid="subtitle-offset-minus">
        −0,5s
      </button>
      <span className="sync-value" data-testid="subtitle-offset-value" data-offset={offset}>
        {formatOffset(offset)}
      </span>
      <button type="button" className="sync-step" onClick={() => onAdjust(0.5)} aria-label="Atrasar legendas em 0,5 segundo" data-testid="subtitle-offset-plus">
        +0,5s
      </button>
      <button type="button" className="sync-reset" onClick={onReset} disabled={Math.abs(offset) < 0.05} data-testid="subtitle-offset-reset">
        Zerar
      </button>
    </div>
  );
}

export interface PlayerPanelProps {
  tab: PanelTab;
  onTab: (tab: PanelTab) => void;
  onClose: () => void;
  info: StreamInfo;
  currentEpisodeId: string;
  history: HistoryEntry[];
  onPlayEpisode: (episode: Episode) => void;
  selectedQualityId: string;
  onChooseQuality: (quality: StreamQuality) => void;
  rate: number;
  onChooseRate: (rate: number) => void;
  audioTracks: AudioUiTrack[];
  selectedAudio: number;
  onChooseAudio: (index: number) => void;
  /** Intervalo da abertura configurado para este anime (null = não configurado). */
  intro: AnimeIntroRange | null;
  onSetIntro: (range: AnimeIntroRange | null) => void;
  /** Posição atual do vídeo em segundos (usada para capturar início/fim da abertura). */
  getCurrentTime: () => number;
  showToast: (message: string, kind?: 'success' | 'error' | 'info') => void;
  subs: SubtitleController;
  panelData: EpisodePanelState;
}

export function PlayerPanel({
  tab,
  onTab,
  onClose,
  info,
  currentEpisodeId,
  history,
  onPlayEpisode,
  selectedQualityId,
  onChooseQuality,
  rate,
  onChooseRate,
  audioTracks,
  selectedAudio,
  onChooseAudio,
  intro,
  onSetIntro,
  getCurrentTime,
  showToast,
  subs,
  panelData,
}: PlayerPanelProps) {
  const watched = new Map<string, HistoryEntry>();
  history.forEach((h) => watched.set(h.episodeId, h));

  const introRange = resolveIntroRange(intro);
  const [introStart, setIntroStart] = useState<number>(() => introRange?.start ?? 0);
  const [introEnd, setIntroEnd] = useState<number>(() => introRange?.end ?? 90);
  const [introError, setIntroError] = useState<string | null>(null);
  useEffect(() => {
    const range = resolveIntroRange(intro);
    setIntroStart(range?.start ?? 0);
    setIntroEnd(range?.end ?? 90);
    setIntroError(null);
  }, [intro]);

  const [externalPlayers, setExternalPlayers] = useState<ExternalPlayerInfo[]>([]);
  const [externalLoading, setExternalLoading] = useState(false);
  const [externalBusy, setExternalBusy] = useState(false);
  useEffect(() => {
    if (tab !== 'settings') return;
    let alive = true;
    setExternalLoading(true);
    api()
      .getExternalPlayers()
      .then((list) => {
        if (alive) setExternalPlayers(Array.isArray(list) ? list : []);
      })
      .catch(() => {
        if (alive) setExternalPlayers([]);
      })
      .finally(() => {
        if (alive) setExternalLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [tab]);

  const captureIntroStart = () => {
    const now = Math.max(0, Math.floor(getCurrentTime()));
    setIntroStart(now);
    setIntroError(null);
  };
  const captureIntroEnd = () => {
    const now = Math.max(1, Math.ceil(getCurrentTime()));
    setIntroEnd(now);
    setIntroError(null);
  };
  const saveIntro = () => {
    if (!Number.isFinite(introStart) || !Number.isFinite(introEnd)) {
      setIntroError('Informe números válidos para o início e o fim da abertura.');
      return;
    }
    const range = resolveIntroRange({ start: introStart, end: introEnd });
    if (!range) {
      setIntroError('O fim da abertura deve ser maior que o início (mínimo de 1 segundo).');
      return;
    }
    setIntroError(null);
    onSetIntro(range);
  };
  const openExternal = async () => {
    if (externalBusy) return;
    setExternalBusy(true);
    try {
      await api().openExternalPlayer({ animeId: info.animeId, episodeId: info.episodeId });
      showToast('Episódio aberto no player externo.', 'success');
    } catch (err) {
      showToast(errMsg(err, 'Nenhum player externo disponível. Instale o VLC ou o MPV.'), 'error');
    } finally {
      setExternalBusy(false);
    }
  };
  const introStartSafe = Number.isFinite(introStart) ? introStart : 0;
  const introEndSafe = Number.isFinite(introEnd) ? introEnd : 0;

  return (
    <aside className="player-panel" data-testid="player-panel" data-panel={tab} role="dialog" aria-label="Painel do player">
      <div className="player-panel-tabs" role="tablist" aria-label="Seções do painel">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'episodes'}
          className={`player-panel-tab ${tab === 'episodes' ? 'is-active' : ''}`}
          onClick={() => onTab('episodes')}
          data-testid="panel-tab-episodes"
        >
          <ListVideo size={17} /> Episódios
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'subtitles'}
          className={`player-panel-tab ${tab === 'subtitles' ? 'is-active' : ''}`}
          onClick={() => onTab('subtitles')}
          data-testid="panel-tab-subtitles"
        >
          <Captions size={17} /> Legendas
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'settings'}
          className={`player-panel-tab ${tab === 'settings' ? 'is-active' : ''}`}
          onClick={() => onTab('settings')}
          data-testid="panel-tab-settings"
        >
          <SettingsIcon size={17} /> Ajustes
        </button>
        <button type="button" className="player-panel-close" onClick={onClose} aria-label="Fechar painel" title="Fechar painel" data-testid="panel-close">
          <X size={18} />
        </button>
      </div>

      <div className="player-panel-body">
        {tab === 'episodes' && (
          <div className="panel-section" data-testid="panel-content-episodes">
            <div className="panel-anime-heading">
              <strong>{info.animeTitle}</strong>
              <span>Escolha um episódio para assistir</span>
            </div>

            {panelData.seasons.length > 0 && (
              <label className="panel-field" htmlFor="player-season-select">
                <span>Temporada</span>
                <select
                  id="player-season-select"
                  className="select"
                  value={panelData.seasonId}
                  onChange={(e) => panelData.chooseSeason(e.target.value)}
                  data-testid="player-season-select"
                >
                  {panelData.seasons.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                      {s.dubbed ? ' • Dublado' : ''}
                    </option>
                  ))}
                </select>
              </label>
            )}

            {panelData.loading && (
              <div className="panel-loading" role="status">
                <Spinner size={18} label="Carregando episódios..." />
              </div>
            )}

            {!panelData.loading && panelData.error && (
              <div className="panel-error" role="alert">
                <p>{panelData.error}</p>
                <button type="button" className="btn btn-glass btn-sm" onClick={panelData.retry} data-testid="panel-episodes-retry">
                  Tentar novamente
                </button>
              </div>
            )}

            {!panelData.loading && !panelData.error && panelData.episodes.length === 0 && (
              <p className="panel-empty">Nenhum episódio disponível nesta temporada.</p>
            )}

            {!panelData.loading && !panelData.error && panelData.episodes.length > 0 && (
              <div className="player-episode-list">
                {panelData.episodes.map((ep) => {
                  const current = ep.id === info.episodeId;
                  const entry = watched.get(ep.id);
                  const done = !!entry && entry.percentage >= 0.95;
                  const partial = !!entry && entry.percentage > 0.004 && entry.percentage < 0.95;
                  return (
                    <button
                      type="button"
                      key={ep.id}
                      className={`player-episode-item ${current ? 'is-current' : ''}`}
                      onClick={() => (current ? onClose() : onPlayEpisode(ep))}
                      aria-current={current ? 'true' : undefined}
                      data-testid={`player-episode-${ep.id}`}
                      data-episode-id={ep.id}
                    >
                      <span className="pe-num">EP {ep.numberLabel || ep.number}</span>
                      <span className="pe-text">
                        <strong title={ep.title}>{ep.title}</strong>
                        <small>
                          {ep.durationMinutes > 0 && (
                            <>
                              <Clock3 size={12} /> {formatDurationLabel(ep.durationMinutes)}
                            </>
                          )}
                          {ep.dubbed && <span className="pe-tag">DUB</span>}
                          {current && <span className="pe-tag pe-tag-current">Assistindo agora</span>}
                          {partial && <span className="pe-progress">{Math.round(entry!.percentage * 100)}%</span>}
                        </small>
                      </span>
                      <span className="pe-status">
                        {done && <CheckCircle2 size={17} aria-label="Assistido" />}
                        {current && <span className="pe-playing-bars" aria-hidden="true"><i /><i /><i /></span>}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {tab === 'settings' && (
          <div className="panel-section" data-testid="panel-content-settings">
            <div className="panel-group">
              <h4>Qualidade do vídeo</h4>
              <div className="panel-options">
                {info.qualities.map((q) => {
                  const active = selectedQualityId === q.id;
                  return (
                    <button
                      key={q.id}
                      type="button"
                      className={`panel-option ${active ? 'is-active' : ''}`}
                      onClick={() => onChooseQuality(q)}
                      aria-pressed={active}
                      data-testid={`quality-${q.id}`}
                    >
                      <span>{q.label}</span>
                      {active ? <Check size={15} /> : q.height && !/\d+\s*p/i.test(q.label) ? <small>{q.height}p</small> : null}
                    </button>
                  );
                })}
              </div>
              <p className="panel-hint">Trocar a qualidade mantém a posição atual da reprodução.</p>
            </div>

            <div className="panel-group">
              <h4>Velocidade de reprodução</h4>
              <div className="panel-chips">
                {RATES.map((r) => {
                  const active = Math.abs(rate - r) < 0.001;
                  return (
                    <button
                      key={r}
                      type="button"
                      className={`panel-chip ${active ? 'is-active' : ''}`}
                      onClick={() => onChooseRate(r)}
                      aria-pressed={active}
                      data-testid={rateTestId(r)}
                    >
                      {formatSpeed(r)}
                    </button>
                  );
                })}
              </div>
            </div>

            {audioTracks.length > 0 && (
              <div className="panel-group">
                <h4>
                  <Volume2 size={15} /> Faixa de áudio
                </h4>
                {audioTracks.length > 1 ? (
                  <div className="panel-options">
                    {audioTracks.map((a, i) => {
                      const active = selectedAudio === i;
                      return (
                        <button
                          key={a.id}
                          type="button"
                          className={`panel-option ${active ? 'is-active' : ''}`}
                          onClick={() => onChooseAudio(i)}
                          aria-pressed={active}
                          data-testid={`audio-track-${i}`}
                        >
                          <span>{a.label}</span>
                          {active && <Check size={15} />}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <p className="panel-hint">{audioTracks[0].label} (faixa original deste episódio).</p>
                )}
              </div>
            )}

            <div className="panel-group" data-testid="intro-range-group">
              <h4>
                <Timer size={15} /> Abertura deste anime
              </h4>
              <div className="panel-intro-range">
                <div className="panel-intro-field">
                  <label htmlFor="intro-start-input">
                    Início · {formatTime(Math.max(0, introStartSafe))}
                  </label>
                  <div className="panel-intro-input-row">
                    <input
                      id="intro-start-input"
                      type="number"
                      className="input panel-intro-input"
                      min={0}
                      max={599}
                      step={1}
                      value={introStart}
                      onChange={(e) => {
                        setIntroStart(Number(e.target.value));
                        setIntroError(null);
                      }}
                      aria-label="Início da abertura em segundos"
                      data-testid="intro-start-input"
                    />
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={captureIntroStart}
                      title="Usar a posição atual do vídeo como início da abertura"
                      data-testid="intro-start-now"
                    >
                      Agora
                    </button>
                  </div>
                </div>
                <div className="panel-intro-field">
                  <label htmlFor="intro-end-input">
                    Fim · {formatTime(Math.max(0, introEndSafe))}
                  </label>
                  <div className="panel-intro-input-row">
                    <input
                      id="intro-end-input"
                      type="number"
                      className="input panel-intro-input"
                      min={1}
                      max={600}
                      step={1}
                      value={introEnd}
                      onChange={(e) => {
                        setIntroEnd(Number(e.target.value));
                        setIntroError(null);
                      }}
                      aria-label="Fim da abertura em segundos"
                      data-testid="intro-end-input"
                    />
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={captureIntroEnd}
                      title="Usar a posição atual do vídeo como fim da abertura"
                      data-testid="intro-end-now"
                    >
                      Agora
                    </button>
                  </div>
                </div>
              </div>
              {introError && (
                <p className="panel-intro-error" role="alert" data-testid="intro-range-error">
                  {introError}
                </p>
              )}
              <div className="panel-intro-actions">
                <button
                  type="button"
                  className="btn btn-glass btn-sm"
                  onClick={saveIntro}
                  data-testid="intro-range-save"
                >
                  Salvar abertura
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => onSetIntro(null)}
                  disabled={!introRange}
                  data-testid="intro-range-clear"
                >
                  Remover
                </button>
              </div>
              <p className="panel-hint" data-testid="intro-range-summary">
                {introRange
                  ? `Abertura configurada: ${formatIntroRange(introRange)} (${introLength(introRange)}s). O botão “Pular abertura” aparece só dentro desse intervalo e leva direto ao fim.`
                  : 'Nenhuma abertura configurada para este anime. Informe início e fim em segundos ou capture a posição atual do vídeo.'}
              </p>
            </div>

            <div className="panel-group" data-testid="external-player-group">
              <h4>
                <MonitorPlay size={15} /> Player externo
              </h4>
              <p className="panel-hint" data-testid="external-players-status">
                {externalLoading
                  ? 'Procurando VLC e MPV...'
                  : externalPlayers.length === 0
                    ? 'Não foi possível verificar os players instalados.'
                    : externalPlayers
                        .map((p) => `${p.name}: ${p.available ? 'disponível' : 'não encontrado'}`)
                        .join(' · ')}
              </p>
              <button
                type="button"
                className="btn btn-glass panel-wide-btn"
                onClick={() => void openExternal()}
                disabled={externalBusy || externalLoading}
                data-testid="external-player-btn"
              >
                {externalBusy ? <Spinner size={15} /> : <MonitorPlay size={16} />}
                {externalBusy ? 'Abrindo...' : 'Abrir em player externo (VLC/MPV)'}
              </button>
              <p className="panel-hint">
                Usa o arquivo baixado quando o episódio está disponível offline; caso contrário, abre o stream na qualidade
                escolhida nas Configurações.
              </p>
            </div>

            <div className="panel-group">
              <h4>
                <Captions size={15} /> Sincronia das legendas
              </h4>
              <SyncControls offset={subs.offset} onAdjust={subs.adjustSubtitleOffset} onReset={subs.resetSubtitleOffset} />
              <p className="panel-hint">Positivo atrasa, negativo adianta. Ajuste fino também disponível na aba Legendas.</p>
              <button type="button" className="btn btn-ghost btn-sm panel-link-btn" onClick={() => onTab('subtitles')}>
                Escolher faixa de legenda
              </button>
            </div>

            <p className="panel-footnote">
              <Info size={14} /> Qualidade e velocidade escolhidas aqui ficam salvas como preferência para os próximos episódios.
            </p>
          </div>
        )}

        {tab === 'subtitles' && (
          <div className="panel-section" data-testid="panel-content-subtitles">
            <div className="panel-group">
              <h4>Faixas de legenda</h4>
              <div className="subtitle-options">
                <button
                  type="button"
                  className={`subtitle-option ${subs.activeId === 'off' ? 'is-active' : ''}`}
                  onClick={subs.turnSubtitlesOff}
                  aria-pressed={subs.activeId === 'off'}
                  data-testid="subtitle-off"
                >
                  <span className="subtitle-option-main">
                    <strong>Desligadas</strong>
                    <small>Assistir sem legendas</small>
                  </span>
                  {subs.activeId === 'off' && <Check size={16} />}
                </button>
                {subs.tracks.map((track) => {
                  const active = subs.activeId === track.id;
                  return (
                    <button
                      key={track.id}
                      type="button"
                      className={`subtitle-option ${active ? 'is-active' : ''}`}
                      onClick={() => subs.selectSubtitle(track)}
                      aria-pressed={active}
                      data-testid={`subtitle-option-${track.id}`}
                      data-lang={track.lang}
                      data-source={track.source}
                    >
                      <span className="subtitle-option-main">
                        <strong>{track.label}</strong>
                        <small>
                          {track.lang.toUpperCase()} • {SOURCE_LABEL[track.source] ?? track.source}
                        </small>
                      </span>
                      {active && <Check size={16} />}
                    </button>
                  );
                })}
                {subs.tracks.length === 0 && <p className="panel-empty">Nenhuma legenda disponível para este episódio.</p>}
              </div>

              {subs.status === 'loading' && (
                <div className="panel-loading" role="status">
                  <Spinner size={16} label="Carregando legenda..." />
                </div>
              )}
              {subs.status === 'error' && (
                <div className="panel-error" role="alert">
                  <p>{subs.error || 'Não foi possível carregar a legenda.'}</p>
                  <button type="button" className="btn btn-glass btn-sm" onClick={subs.retrySubtitle} data-testid="subtitle-retry">
                    Tentar novamente
                  </button>
                </div>
              )}

              <button
                type="button"
                className="btn btn-glass panel-wide-btn"
                onClick={() => void subs.pickLocalSubtitle()}
                disabled={subs.picking}
                data-testid="subtitle-local-pick"
              >
                {subs.picking ? <Spinner size={16} /> : <Upload size={16} />}
                {subs.picking ? 'Abrindo arquivo...' : 'Carregar legenda do computador (.vtt ou .srt)'}
              </button>
              <p className="panel-hint">Arquivos SRT são convertidos automaticamente para WebVTT e a legenda fica disponível durante esta sessão.</p>
            </div>

            <div className="panel-group">
              <h4>Sincronia das legendas</h4>
              <SyncControls offset={subs.offset} onAdjust={subs.adjustSubtitleOffset} onReset={subs.resetSubtitleOffset} />
              <p className="panel-hint">
                Ajuste em passos de 0,5s. Valores positivos <strong>atrasam</strong> as legendas; negativos <strong>adiantam</strong> o texto para aparecer antes.
              </p>
            </div>

            <p className="panel-footnote">
              <Info size={14} /> Tamanho, cor e fundo das legendas podem ser alterados em Configurações › Legendas.
            </p>
          </div>
        )}
      </div>
    </aside>
  );
}
