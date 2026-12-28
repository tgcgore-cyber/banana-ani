import React from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Info,
  Minimize2,
  Play,
  RotateCcw,
  SkipForward,
  WifiOff,
} from 'lucide-react';
import type { Episode, StreamInfo } from '@shared/types';
import { Spinner } from '../../components/ui';

export function PlayerTopbar({
  title,
  subtitle,
  onBack,
  onOpenMini,
  offline = false,
}: {
  title: string;
  subtitle: string;
  onBack: () => void;
  /** Abre a janela compacta (mini player). Ausente na própria janela compacta. */
  onOpenMini?: () => void;
  offline?: boolean;
}) {
  return (
    <header className="player-topbar" data-testid="player-topbar">
      <button type="button" className="player-back-btn" onClick={onBack} aria-label="Voltar para os detalhes do anime" title="Voltar para os detalhes do anime" data-testid="player-back">
        <ArrowLeft size={21} />
      </button>
      <div className="player-topbar-text">
        <strong data-testid="player-anime-title">{title}</strong>
        <span data-testid="player-episode-title">{subtitle}</span>
      </div>
      <div className="player-topbar-right">
        {offline && (
          <span className="player-offline-badge" data-testid="player-offline-badge" title="Reproduzindo do armazenamento offline">
            <WifiOff size={13} /> Offline
          </span>
        )}
        {onOpenMini && (
          <button
            type="button"
            className="player-topbar-btn"
            onClick={onOpenMini}
            aria-label="Abrir no mini player"
            title="Abrir em uma janela compacta sempre no topo para continuar navegando"
            data-testid="player-mini-btn"
          >
            <Minimize2 size={17} /> <span>Mini player</span>
          </button>
        )}
      </div>
      <div className="player-window-space" aria-hidden="true" />
    </header>
  );
}

export function SubtitleOverlay({
  cues,
  color,
  fontSize,
  backgroundClass,
}: {
  cues: { start: number; end: number; text: string }[];
  color: string;
  fontSize: string;
  backgroundClass: string;
}) {
  if (!cues.length) return null;
  return (
    <div
      className={`subtitle-overlay ${backgroundClass}`}
      data-testid="subtitle-overlay"
      data-cue-count={cues.length}
      style={{ color, fontSize }}
      aria-live="off"
    >
      {cues.map((cue, i) => (
        <p className="subtitle-cue" key={`${cue.start}-${i}`}>
          {cue.text}
        </p>
      ))}
    </div>
  );
}

export function CenterLayer({
  waiting,
  showPlay,
  onPlay,
}: {
  waiting: boolean;
  showPlay: boolean;
  onPlay: () => void;
}) {
  if (waiting) {
    return (
      <div className="player-buffering" data-testid="player-buffering" role="status" aria-live="polite">
        <span className="player-spinner" aria-hidden="true" />
        <span>Carregando vídeo...</span>
      </div>
    );
  }
  if (showPlay) {
    return (
      <button type="button" className="player-center-play" onClick={onPlay} aria-label="Reproduzir" title="Reproduzir" data-testid="center-play">
        <Play size={36} fill="currentColor" />
      </button>
    );
  }
  return null;
}

export function EndedOverlay({
  mode,
  info,
  countdown,
  onNow,
  onCancel,
  onPlayNext,
  onReplay,
  onBack,
}: {
  mode: 'auto' | 'ended';
  info: StreamInfo;
  countdown: number;
  onNow: () => void;
  onCancel: () => void;
  onPlayNext: () => void;
  onReplay: () => void;
  onBack: () => void;
}) {
  const next = info.nextEpisode;
  const auto = mode === 'auto' && !!next;
  const seasonName = info.seasonName;
  const nextMeta = next
    ? `Ep. ${next.numberLabel || next.number}${next.title ? ` — ${next.title}` : ''}`
    : '';
  return (
    <div className="ended-overlay" data-testid="ended-overlay" data-mode={mode}>
      <div className="ended-card">
        <span className="ended-kicker">{auto ? 'A seguir' : 'Episódio concluído'}</span>
        {next ? (
          <>
            <h2>{info.animeTitle}</h2>
            <p className="ended-episode" data-testid="ended-next-title">
              {seasonName ? `${seasonName} • ` : ''}
              {nextMeta}
            </p>
          </>
        ) : (
          <h2>Você concluiu os episódios disponíveis deste anime.</h2>
        )}

        {auto ? (
          <>
            <div className="auto-next-row">
              <span className="auto-next-count" data-testid="autonext-count">
                {countdown}
              </span>
              <span>
                {countdown === 1 ? 'segundo para o próximo episódio começar' : 'segundos para o próximo episódio começar'}
              </span>
            </div>
            <div className="ended-actions">
              <button type="button" className="btn btn-primary btn-lg" onClick={onNow} data-testid="autonext-now">
                <Play size={18} fill="currentColor" /> Assistir agora
              </button>
              <button type="button" className="btn btn-glass btn-lg" onClick={onCancel} data-testid="autonext-cancel">
                Cancelar
              </button>
            </div>
          </>
        ) : (
          <div className="ended-actions">
            {next && (
              <button type="button" className="btn btn-primary btn-lg" onClick={onPlayNext} data-testid="next-episode-btn">
                <SkipForward size={18} /> Próximo episódio
              </button>
            )}
            <button type="button" className="btn btn-glass btn-lg" onClick={onReplay} data-testid="replay-btn">
              <RotateCcw size={17} /> Reassistir
            </button>
            <button type="button" className="btn btn-ghost btn-lg" onClick={onBack} data-testid="back-to-anime-btn">
              <ArrowLeft size={17} /> Voltar ao anime
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export function StatusOverlay({
  kind,
  message,
  nextEpisode,
  onNext,
  onRetry,
  onBack,
}: {
  kind: 'loading' | 'info-error' | 'unavailable' | 'playback-error';
  message?: string;
  nextEpisode?: Episode | null;
  onNext?: () => void;
  onRetry?: () => void;
  onBack: () => void;
}) {
  if (kind === 'loading') {
    return (
      <div className="player-status player-status-loading" data-testid="player-loading" role="status" aria-live="polite">
        <Spinner size={34} label="Carregando episódio..." />
        <p>Buscando fontes, qualidades e legendas...</p>
      </div>
    );
  }

  const title =
    kind === 'info-error'
      ? 'Não foi possível carregar o episódio'
      : kind === 'unavailable'
        ? 'Episódio indisponível'
        : 'Não foi possível reproduzir o vídeo';
  const text =
    message ||
    (kind === 'unavailable'
      ? 'Este episódio está indisponível para reprodução no momento. Tente novamente mais tarde ou escolha outro episódio.'
      : 'Ocorreu um erro inesperado. Tente novamente.');
  const testId =
    kind === 'info-error' ? 'player-info-error' : kind === 'unavailable' ? 'player-unavailable' : 'player-playback-error';
  const retryTestId = kind === 'playback-error' ? 'player-retry-playback' : 'player-retry';

  return (
    <div className={`player-status player-status-${kind}`} data-testid={testId} role="alert">
      <span className="player-status-icon">
        {kind === 'unavailable' ? <Info size={30} /> : <AlertTriangle size={30} />}
      </span>
      <h2>{title}</h2>
      <p>{text}</p>
      <div className="player-status-actions">
        {kind === 'unavailable' && nextEpisode && onNext && (
          <button type="button" className="btn btn-primary btn-lg" onClick={onNext} data-testid="player-unavailable-next">
            <SkipForward size={18} /> Próximo episódio
          </button>
        )}
        {onRetry && (
          <button
            type="button"
            className={`btn btn-lg ${kind === 'unavailable' && nextEpisode ? 'btn-glass' : 'btn-primary'}`}
            onClick={onRetry}
            data-testid={retryTestId}
          >
            <RotateCcw size={17} /> Tentar novamente
          </button>
        )}
        <button type="button" className="btn btn-ghost btn-lg" onClick={onBack} data-testid="player-status-back">
          <ArrowLeft size={17} /> Voltar ao anime
        </button>
      </div>
    </div>
  );
}

export function SkipIntroButton({
  onClick,
  durationLabel,
}: {
  onClick: () => void;
  durationLabel: string;
}) {
  return (
    <button
      type="button"
      className="quick-action-btn skip-intro-btn"
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      onDoubleClick={(e) => e.stopPropagation()}
      aria-label="Pular abertura"
      title={`Pular abertura (até ${durationLabel}) — disponível durante a abertura configurada para este anime`}
      data-testid="skip-intro-btn"
    >
      <span className="quick-action-icon" aria-hidden="true">
        <SkipForward size={15} />
      </span>
      <span className="quick-action-text">
        <strong>Pular abertura</strong>
        <small>até {durationLabel}</small>
      </span>
    </button>
  );
}

export function NextEpisodeButton({
  onClick,
  episode,
}: {
  onClick: () => void;
  episode: Episode;
}) {
  const label = `Ep. ${episode.numberLabel || episode.number}${episode.title ? ` — ${episode.title}` : ''}`;
  return (
    <button
      type="button"
      className="quick-action-btn next-episode-quick"
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      onDoubleClick={(e) => e.stopPropagation()}
      aria-label={`Próximo episódio: ${label}`}
      title={`Ir para o próximo episódio (${label}) — o progresso atual é salvo`}
      data-testid="next-episode-quick"
    >
      <span className="quick-action-icon" aria-hidden="true">
        <SkipForward size={15} />
      </span>
      <span className="quick-action-text">
        <strong>Próximo episódio</strong>
        <small>{label}</small>
      </span>
    </button>
  );
}

export function PlayerHud({ text }: { text: string | null }) {
  if (!text) return null;
  return (
    <div className="player-hud" data-testid="player-hud" role="status" aria-live="polite">
      {text}
    </div>
  );
}
