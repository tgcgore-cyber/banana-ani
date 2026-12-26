import React, { useEffect, useState } from 'react';
import {
  Captions,
  Check,
  CheckCircle2,
  Clock3,
  Info,
  ListVideo,
  Settings as SettingsIcon,
  Timer,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import type { Episode, HistoryEntry, StreamInfo, StreamQuality, SubtitleTrack } from '@shared/types';
import { resolveIntroDuration } from '@shared/intro';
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
  /** Duração personalizada da abertura deste anime (null = usa o padrão global). */
  introOverride: number | null;
  globalIntroDuration: number;
  onSetIntroOverride: (seconds: number | null) => void;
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
  introOverride,
  globalIntroDuration,
  onSetIntroOverride,
  subs,
  panelData,
}: PlayerPanelProps) {
  const watched = new Map<string, HistoryEntry>();
  history.forEach((h) => watched.set(h.episodeId, h));
  const effectiveIntro = resolveIntroDuration(introOverride, globalIntroDuration);
  const [introInput, setIntroInput] = useState<number>(introOverride ?? effectiveIntro);
  useEffect(() => {
    setIntroInput(introOverride ?? resolveIntroDuration(null, globalIntroDuration));
  }, [introOverride, globalIntroDuration]);
  const introInputSafe = Math.min(300, Math.max(5, Math.round(Number(introInput) || effectiveIntro)));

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

            <div className="panel-group">
              <h4>
                <Timer size={15} /> Abertura deste anime
              </h4>
              <div className="panel-intro-row">
                <input
                  type="number"
                  className="input panel-intro-input"
                  min={5}
                  max={300}
                  step={1}
                  value={introInput}
                  onChange={(e) => setIntroInput(Number(e.target.value))}
                  aria-label="Duração da abertura deste anime em segundos"
                  data-testid="intro-override-input"
                />
                <span className="panel-intro-unit">segundos</span>
                <button
                  type="button"
                  className="btn btn-glass btn-sm"
                  onClick={() => onSetIntroOverride(introInputSafe)}
                  data-testid="intro-override-save"
                >
                  Salvar
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => onSetIntroOverride(null)}
                  disabled={introOverride === null}
                  data-testid="intro-override-clear"
                >
                  Padrão global
                </button>
              </div>
              <p className="panel-hint" data-testid="intro-override-summary">
                {introOverride === null
                  ? `Usando o padrão global: ${formatTime(effectiveIntro)} (${effectiveIntro}s).`
                  : `Personalizado para este anime: ${formatTime(effectiveIntro)} (${effectiveIntro}s).`}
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
