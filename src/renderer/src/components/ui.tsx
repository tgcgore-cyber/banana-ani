import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, CheckCircle2, Film, Info, X, XCircle } from 'lucide-react';
import { useApp } from '../state/AppContext';

export function LogoMark({ size = 34 }: { size?: number }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" className="logo-mark">
      <defs>
        <linearGradient id={`bg-${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#1d1a12" />
          <stop offset="0.55" stopColor="#111113" />
          <stop offset="1" stopColor="#08080a" />
        </linearGradient>
        <radialGradient id={`glow-${id}`} cx="0.5" cy="0.46" r="0.62">
          <stop offset="0" stopColor="#ffd43b" stopOpacity="0.32" />
          <stop offset="0.58" stopColor="#f5c518" stopOpacity="0.08" />
          <stop offset="1" stopColor="#f5c518" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`peel-${id}`} x1="0.15" y1="0.1" x2="0.82" y2="0.95">
          <stop offset="0" stopColor="#fff08a" />
          <stop offset="0.34" stopColor="#ffd84a" />
          <stop offset="0.72" stopColor="#f5c518" />
          <stop offset="1" stopColor="#cf9300" />
        </linearGradient>
        <linearGradient id={`shade-${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#b77a00" stopOpacity="0" />
          <stop offset="1" stopColor="#9a6400" stopOpacity="0.55" />
        </linearGradient>
        <linearGradient id={`stem-${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#8a6a2f" />
          <stop offset="1" stopColor="#4a3413" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="60" height="60" rx="14" fill={`url(#bg-${id})`} />
      <rect x="2" y="2" width="60" height="60" rx="14" fill={`url(#glow-${id})`} />
      <rect x="2.5" y="2.5" width="59" height="59" rx="13.5" fill="none" stroke="#ffd43b" strokeOpacity="0.16" strokeWidth="0.75" />
      <path d="M19.25 16.5C14 30.75 20 47.75 37.5 54.5 46.5 58 56.5 55.75 60 47.25 60.75 45.25 58.75 43.75 56.75 45 51.25 49.5 41.5 49.75 34 45.5 25.5 40.75 22.25 29.25 24 19 24.5 16.75 21 14.5 19.25 16.5Z" fill={`url(#peel-${id})`} />
      <path d="M24 19C22.25 29.25 25.5 40.75 34 45.5 41.5 49.75 51.25 49.5 56.75 45 50 48.25 41.25 47.5 35.25 43.75 28 39.25 25.25 29.5 26.5 20.5Z" fill={`url(#shade-${id})`} opacity="0.8" />
      <path d="M20.4 25.75C20 35.25 24.5 44.75 34.25 50" fill="none" stroke="#fff7bf" strokeWidth="1.6" strokeLinecap="round" opacity="0.62" />
      <path d="M23.25 29C23.75 38.75 29.25 46.25 38.5 49.75" fill="none" stroke="#c38b00" strokeWidth="0.65" strokeLinecap="round" opacity="0.38" />
      <path d="M18.75 16.75C18.25 13.25 19.25 10.5 21.75 8.5 23.75 7 25.5 6.5 26.75 7.5 25 8.5 24.25 10.5 24.5 12.75L24.5 16.5Z" fill={`url(#stem-${id})`} />
      <path d="M19.75 14.5C19.5 12.25 20.5 10 22.25 8.75" fill="none" stroke="#c9a55c" strokeWidth="0.45" strokeLinecap="round" opacity="0.55" />
      <path d="M57 45C58.75 46 60.5 45.75 61.25 47.5 61.5 48.75 60.25 50 58.75 50.25 58 48.25 57 46.75 55.75 45.75Z" fill="#6b4a16" />
      <circle cx="36.5" cy="34.75" r="10.75" fill="#101012" stroke="#ffd43b" strokeWidth="0.75" />
      <circle cx="36.5" cy="34.75" r="9.5" fill="#151519" />
      <path d="M33.25 29C33.25 28 34.375 27.5 35.25 28L42.5 32.75C43.375 33.25 43.375 34.5 42.5 35L35.25 39.75C34.375 40.25 33.25 39.75 33.25 38.75Z" fill="#ffd43b" />
    </svg>
  );
}

export function LazyImage({
  src,
  alt = '',
  className = '',
  fit = 'cover',
  fallback,
}: {
  src?: string;
  alt?: string;
  className?: string;
  fit?: 'cover' | 'contain';
  fallback?: React.ReactNode;
}) {
  const key = src || '';
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
  const [errorSrc, setErrorSrc] = useState<string | null>(null);
  const loaded = !!key && loadedSrc === key;
  const failed = !key || errorSrc === key;
  const state = failed ? 'error' : loaded ? 'loaded' : 'loading';
  return (
    <span className={`lazy-img ${loaded ? 'is-loaded' : ''} ${failed ? 'is-error' : ''} ${className}`} style={{ ['--img-fit' as any]: fit }}>
      {!failed && (
        <img
          key={key}
          src={key}
          alt={alt}
          loading="lazy"
          decoding="async"
          draggable={false}
          onLoad={() => setLoadedSrc(key)}
          onError={() => setErrorSrc(key)}
          ref={(el) => {
            // Imagens já em cache podem completar antes do React anexar o onLoad.
            if (el && el.complete && el.naturalWidth > 0) {
              setLoadedSrc((prev) => (prev === key ? prev : key));
            }
          }}
        />
      )}
      {state === 'loading' && <span className="lazy-img-skeleton" aria-hidden="true" />}
      {state === 'error' && <span className="lazy-img-fallback" aria-label={alt || 'Imagem indisponível'}>{fallback ?? <Film size={24} />}</span>}
    </span>
  );
}

export function Spinner({ size = 22, label }: { size?: number; label?: string }) {
  return (
    <span className="spinner-wrap" role="status" aria-live="polite">
      <span className="spinner" style={{ width: size, height: size }} aria-hidden="true" />
      {label && <span className="spinner-label">{label}</span>}
    </span>
  );
}

export function Skeleton({ width, height, radius = 12, className = '', style }: { width?: number | string; height?: number | string; radius?: number; className?: string; style?: React.CSSProperties }) {
  return <span className={`skeleton ${className}`} style={{ width, height, borderRadius: radius, ...style }} aria-hidden="true" />;
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="empty-state">
      <div className="empty-icon">{icon}</div>
      <h3>{title}</h3>
      {description && <p>{description}</p>}
      {action && <div className="empty-action">{action}</div>}
    </div>
  );
}

export function ErrorState({ message, onRetry, retryLabel = 'Tentar novamente' }: { message: string; onRetry?: () => void; retryLabel?: string }) {
  return (
    <div className="error-state" role="alert">
      <div className="error-icon">
        <AlertTriangle size={26} />
      </div>
      <h3>Não foi possível carregar</h3>
      <p>{message}</p>
      {onRetry && (
        <button type="button" className="btn btn-primary" onClick={onRetry}>
          {retryLabel}
        </button>
      )}
    </div>
  );
}

export function Switch({
  checked,
  onChange,
  disabled,
  label,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      className={`switch ${checked ? 'is-on' : ''}`}
      onClick={() => onChange(!checked)}
    >
      <span className="switch-thumb" />
    </button>
  );
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = 'Confirmar',
  cancelLabel = 'Cancelar',
  danger = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
}) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  const cancelHandlerRef = useRef(onCancel);
  cancelHandlerRef.current = onCancel;
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    setBusy(false);
    cancelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        cancelHandlerRef.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  if (!open) return null;
  return createPortal(
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onCancel(); }}>
      <div className="modal-card" role="dialog" aria-modal="true" aria-label={title}>
        <h3>{title}</h3>
        {description && <p>{description}</p>}
        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onCancel} ref={cancelRef} disabled={busy}>
            {cancelLabel}
          </button>
          {onConfirm && (
            <button
              type="button"
              className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`}
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await onConfirm();
                } finally {
                  setBusy(false);
                }
              }}
            >
              {busy ? 'Aguarde...' : confirmLabel}
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

export function Toasts() {
  const { toasts, dismissToast } = useApp();
  if (!toasts.length) return null;
  return (
    <div className="toasts" aria-live="polite" aria-atomic="false">
      {toasts.map((t) => (
        <div key={t.id} className={`toast toast-${t.kind}`} role="status">
          <span className="toast-icon">
            {t.kind === 'success' ? <CheckCircle2 size={18} /> : t.kind === 'error' ? <XCircle size={18} /> : <Info size={18} />}
          </span>
          <span className="toast-msg">{t.message}</span>
          {t.action && (
            <button
              type="button"
              className="toast-action"
              onClick={() => {
                const action = t.action;
                dismissToast(t.id);
                action?.onClick();
              }}
            >
              {t.action.label}
            </button>
          )}
          <button type="button" className="toast-close" onClick={() => dismissToast(t.id)} aria-label="Fechar aviso">
            <X size={15} />
          </button>
        </div>
      ))}
    </div>
  );
}

export function InfoPill({ children, tone = 'default' }: { children: React.ReactNode; tone?: 'default' | 'accent' | 'success' | 'warn' }) {
  return <span className={`pill pill-${tone}`}>{children}</span>;
}
