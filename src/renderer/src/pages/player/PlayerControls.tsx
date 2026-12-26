import React from 'react';
import {
  Captions,
  ListVideo,
  Maximize,
  Minimize,
  Pause,
  PictureInPicture2,
  Play,
  RotateCcw,
  RotateCw,
  Settings as SettingsIcon,
  SkipBack,
  SkipForward,
  Volume1,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { formatTime } from '../../lib/format';
import type { PanelTab } from './types';

interface PlayerControlsProps {
  playing: boolean;
  hasPrev: boolean;
  hasNext: boolean;
  currentTime: number;
  duration: number;
  bufferedEnd: number;
  volume: number;
  muted: boolean;
  panel: PanelTab | null;
  pipSupported: boolean;
  isPip: boolean;
  isFullscreen: boolean;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSkip: (delta: number) => void;
  onSeek: (time: number) => void;
  onToggleMute: () => void;
  onVolume: (value: number) => void;
  onTogglePanel: (tab: PanelTab) => void;
  onTogglePip: () => void;
  onToggleFullscreen: () => void;
  /** Ações contextuais do episódio (Pular abertura / Próximo episódio), exibidas na barra inferior. */
  quickActions?: React.ReactNode;
}

export function PlayerControls({
  playing,
  hasPrev,
  hasNext,
  currentTime,
  duration,
  bufferedEnd,
  volume,
  muted,
  panel,
  pipSupported,
  isPip,
  isFullscreen,
  onTogglePlay,
  onPrev,
  onNext,
  onSkip,
  onSeek,
  onToggleMute,
  onVolume,
  onTogglePanel,
  onTogglePip,
  onToggleFullscreen,
  quickActions,
}: PlayerControlsProps) {
  const playedPct = duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;
  const bufferedPct = duration > 0 ? Math.min(100, Math.max(0, (bufferedEnd / duration) * 100)) : 0;
  const effectiveVolume = muted ? 0 : volume;
  const VolumeIcon = effectiveVolume <= 0.001 ? VolumeX : effectiveVolume < 0.5 ? Volume1 : Volume2;

  return (
    <div className="player-controls" data-testid="player-controls" role="group" aria-label="Controles de reprodução">
      <div className="seek-row">
        <div className="seek-wrap">
          <div className="seek-track" aria-hidden="true">
            <span className="seek-buffered" style={{ width: `${bufferedPct}%` }} />
            <span className="seek-played" style={{ width: `${playedPct}%` }}>
              <span className="seek-thumb" />
            </span>
          </div>
          <input
            type="range"
            className="seek-input"
            min={0}
            max={duration > 0 ? duration : 0}
            step={0.01}
            value={duration > 0 ? Math.min(currentTime, duration) : 0}
            onChange={(e) => onSeek(Number(e.target.value))}
            disabled={duration <= 0}
            aria-label="Progresso do episódio"
            aria-valuetext={`${formatTime(currentTime)} de ${formatTime(duration)}`}
            data-testid="seek-bar"
          />
        </div>
      </div>

      <div className="controls-main">
        <div className="controls-group controls-left">
          <button
            type="button"
            className="pctrl-btn"
            onClick={onPrev}
            disabled={!hasPrev}
            aria-label="Episódio anterior"
            title="Episódio anterior"
            data-testid="prev-episode"
          >
            <SkipBack size={19} />
          </button>
          <button
            type="button"
            className="pctrl-btn pctrl-play"
            onClick={onTogglePlay}
            aria-label={playing ? 'Pausar' : 'Reproduzir'}
            title={playing ? 'Pausar' : 'Reproduzir'}
            data-testid="play-pause"
          >
            {playing ? <Pause size={22} fill="currentColor" /> : <Play size={22} fill="currentColor" />}
          </button>
          <button
            type="button"
            className="pctrl-btn"
            onClick={onNext}
            disabled={!hasNext}
            aria-label="Próximo episódio"
            title="Próximo episódio"
            data-testid="next-episode"
          >
            <SkipForward size={19} />
          </button>
          <button
            type="button"
            className="pctrl-btn pctrl-skip"
            onClick={() => onSkip(-10)}
            aria-label="Voltar 10 segundos"
            title="Voltar 10 segundos"
            data-testid="skip-back"
          >
            <RotateCcw size={18} />
            <span>10</span>
          </button>
          <button
            type="button"
            className="pctrl-btn pctrl-skip"
            onClick={() => onSkip(10)}
            aria-label="Avançar 10 segundos"
            title="Avançar 10 segundos"
            data-testid="skip-forward"
          >
            <RotateCw size={18} />
            <span>10</span>
          </button>

          <div className="volume-group">
            <button
              type="button"
              className="pctrl-btn"
              onClick={onToggleMute}
              aria-label={muted ? 'Ativar som' : 'Silenciar'}
              title={muted ? 'Ativar som' : 'Silenciar'}
              data-testid="mute-btn"
            >
              <VolumeIcon size={19} />
            </button>
            <input
              type="range"
              className="volume-input"
              min={0}
              max={1}
              step={0.01}
              value={effectiveVolume}
              onChange={(e) => onVolume(Number(e.target.value))}
              aria-label="Volume"
              aria-valuetext={`${Math.round(effectiveVolume * 100)}%`}
              data-testid="volume-slider"
              style={{ ['--vol' as any]: `${effectiveVolume * 100}%` }}
            />
          </div>

          <div className="player-time" data-testid="player-time">
            <span className="time-current">{formatTime(currentTime)}</span>
            <span className="time-sep">/</span>
            <span className="time-total">{formatTime(duration)}</span>
          </div>
        </div>

        <div className="controls-group controls-right">
          {quickActions}
          <button
            type="button"
            className={`pctrl-btn pctrl-labeled ${panel === 'episodes' ? 'is-active' : ''}`}
            onClick={() => onTogglePanel('episodes')}
            aria-label="Episódios"
            aria-pressed={panel === 'episodes'}
            title="Escolher episódio"
            data-testid="episodes-btn"
          >
            <ListVideo size={19} />
            <span className="pctrl-label">Episódios</span>
          </button>
          <button
            type="button"
            className={`pctrl-btn pctrl-labeled ${panel === 'subtitles' ? 'is-active' : ''}`}
            onClick={() => onTogglePanel('subtitles')}
            aria-label="Legendas"
            aria-pressed={panel === 'subtitles'}
            title="Legendas e sincronia"
            data-testid="subtitles-btn"
          >
            <Captions size={19} />
            <span className="pctrl-label">Legendas</span>
          </button>
          <button
            type="button"
            className={`pctrl-btn pctrl-labeled ${panel === 'settings' ? 'is-active' : ''}`}
            onClick={() => onTogglePanel('settings')}
            aria-label="Configurações do player"
            aria-pressed={panel === 'settings'}
            title="Qualidade, velocidade e áudio"
            data-testid="settings-btn"
          >
            <SettingsIcon size={19} />
            <span className="pctrl-label">Ajustes</span>
          </button>
          {pipSupported && (
            <button
              type="button"
              className={`pctrl-btn ${isPip ? 'is-active' : ''}`}
              onClick={onTogglePip}
              aria-label={isPip ? 'Sair do Picture-in-Picture' : 'Picture-in-Picture'}
              title={isPip ? 'Sair do Picture-in-Picture' : 'Picture-in-Picture'}
              data-testid="pip-btn"
            >
              <PictureInPicture2 size={19} />
            </button>
          )}
          <button
            type="button"
            className="pctrl-btn"
            onClick={onToggleFullscreen}
            aria-label={isFullscreen ? 'Sair da tela cheia' : 'Tela cheia'}
            title={isFullscreen ? 'Sair da tela cheia' : 'Tela cheia'}
            data-testid="fullscreen-btn"
          >
            {isFullscreen ? <Minimize size={19} /> : <Maximize size={19} />}
          </button>
        </div>
      </div>
    </div>
  );
}
