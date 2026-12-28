import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  Eye,
  EyeOff,
  Lock,
  LogIn,
  Mail,
  ShieldCheck,
  UserPlus,
  UserRound,
} from 'lucide-react';
import { useApp } from '../state/AppContext';
import { LogoMark, Spinner } from '../components/ui';

const HCAPTCHA_SITEKEY = 'd0706611-1d89-4b8c-af79-3caf0f14feba';
let hcaptchaLoader: Promise<void> | null = null;

function loadHCaptcha(): Promise<void> {
  if (window.hcaptcha) return Promise.resolve();
  if (!hcaptchaLoader) {
    hcaptchaLoader = new Promise<void>((resolve, reject) => {
      const existing = document.querySelector<HTMLScriptElement>('script[data-hcaptcha]');
      if (existing) {
        existing.addEventListener('load', () => resolve());
        existing.addEventListener('error', () => reject(new Error('Falha ao carregar hCaptcha.')));
        return;
      }
      const script = document.createElement('script');
      script.src = 'https://js.hcaptcha.com/1/api.js?render=explicit&hl=pt-BR';
      script.async = true;
      script.defer = true;
      script.dataset.hcaptcha = 'true';
      script.onload = () => resolve();
      script.onerror = () => {
        hcaptchaLoader = null;
        reject(new Error('Falha ao carregar hCaptcha.'));
      };
      document.head.appendChild(script);
    });
  }
  return hcaptchaLoader;
}

export default function LoginPage() {
  const navigate = useNavigate();
  const { login, register, authNotice, clearAuthNotice, showToast } = useApp();
  const [tab, setTab] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [username, setUsername] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [captchaToken, setCaptchaToken] = useState('');
  const [captchaStatus, setCaptchaStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [captchaError, setCaptchaError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const widgetIdRef = useRef<string | undefined>(undefined);
  const firstInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (authNotice) {
      setNotice(authNotice);
      clearAuthNotice();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authNotice]);

  useEffect(() => {
    const t = window.setTimeout(() => firstInputRef.current?.focus(), 120);
    return () => window.clearTimeout(t);
  }, [tab]);

  // Widget hCaptcha (recriado ao alternar entre Entrar/Criar conta)
  useEffect(() => {
    let cancelled = false;
    setCaptchaToken('');
    setCaptchaError('');
    setCaptchaStatus('loading');
    const container = containerRef.current;
    if (!container) return;
    container.innerHTML = '';
    loadHCaptcha()
      .then(() => {
        if (cancelled || !containerRef.current || !window.hcaptcha) return;
        try {
          widgetIdRef.current = window.hcaptcha.render(containerRef.current, {
            sitekey: HCAPTCHA_SITEKEY,
            theme: 'dark',
            hl: 'pt-BR',
            callback: (token: string) => {
              if (cancelled) return;
              setCaptchaToken(token);
              setCaptchaError('');
            },
            'expired-callback': () => {
              if (!cancelled) setCaptchaToken('');
            },
            'chal-expired-callback': () => {
              if (!cancelled) setCaptchaToken('');
            },
            'error-callback': () => {
              if (!cancelled) {
                setCaptchaStatus('error');
                setCaptchaError('A verificação hCaptcha encontrou um erro. Recarregue a página e tente novamente.');
              }
            },
          });
          if (!cancelled) setCaptchaStatus('ready');
        } catch {
          if (!cancelled) {
            setCaptchaStatus('error');
            setCaptchaError('Não foi possível exibir o hCaptcha neste ambiente. Verifique sua conexão e tente novamente.');
          }
        }
      })
      .catch(() => {
        if (!cancelled) {
          setCaptchaStatus('error');
          setCaptchaError('Não foi possível carregar o hCaptcha. Verifique sua conexão e tente novamente.');
        }
      });
    return () => {
      cancelled = true;
      try {
        if (widgetIdRef.current && window.hcaptcha?.remove) window.hcaptcha.remove(widgetIdRef.current);
      } catch {
        /* ignore */
      }
      widgetIdRef.current = undefined;
      container.innerHTML = '';
    };
  }, [tab]);

  const switchTab = (next: 'login' | 'register') => {
    if (next === tab) return;
    setTab(next);
    setError(null);
    setPassword('');
    setConfirm('');
    setShowPass(false);
  };

  const resetCaptcha = () => {
    setCaptchaToken('');
    try {
      if (widgetIdRef.current) window.hcaptcha?.reset(widgetIdRef.current);
    } catch {
      /* ignore */
    }
  };

  const captchaMissingMessage = () => {
    if (captchaStatus === 'error') return captchaError || 'A verificação hCaptcha não está disponível neste momento. Tente novamente em instantes.';
    if (!captchaToken) return 'Conclua a verificação "Não sou um robô" para continuar.';
    return '';
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (tab === 'login') {
      if (!email.trim() || !password) {
        setError('Informe seu e-mail e sua senha.');
        return;
      }
      if (!/^\S+@\S+\.\S+$/.test(email.trim())) {
        setError('Digite um e-mail válido.');
        return;
      }
      const capMsg = captchaMissingMessage();
      if (capMsg) {
        setError(capMsg);
        return;
      }
      setSubmitting(true);
      try {
        const res = await login({ email: email.trim(), password, captchaToken });
        if (res.ok) {
          showToast(`Bem-vindo(a), ${res.profile?.name ?? ''}!`, 'success');
          navigate('/', { replace: true });
        } else {
          setError(res.error ?? 'Não foi possível entrar.');
          resetCaptcha();
        }
      } finally {
        setSubmitting(false);
      }
    } else {
      const cleanUsername = username.trim();
      if (cleanUsername.length < 3) {
        setError('Escolha um nome de usuário com pelo menos 3 caracteres.');
        return;
      }
      if (cleanUsername.length > 24) {
        setError('O nome de usuário pode ter no máximo 24 caracteres.');
        return;
      }
      const normalizedUsername = cleanUsername
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-zA-Z0-9 ]/g, '')
        .trim();
      if (normalizedUsername.length < 3) {
        setError('Nome de usuário inválido. Use pelo menos 3 letras ou números.');
        return;
      }
      if (!/^\S+@\S+\.\S+$/.test(email.trim())) {
        setError('Digite um e-mail válido.');
        return;
      }
      if (password.length < 6) {
        setError('A senha precisa ter pelo menos 6 caracteres.');
        return;
      }
      if (password.length >= 128) {
        setError('A senha pode ter no máximo 127 caracteres.');
        return;
      }
      if (password !== confirm) {
        setError('As senhas não coincidem.');
        return;
      }
      const capMsg = captchaMissingMessage();
      if (capMsg) {
        setError(capMsg);
        return;
      }
      setSubmitting(true);
      try {
        const res = await register({ username: username.trim(), email: email.trim(), password, captchaToken });
        if (res.ok) {
          showToast('Conta criada com sucesso. Bem-vindo(a) ao Banana Ani!', 'success');
          navigate('/', { replace: true });
        } else {
          setError(res.error ?? 'Não foi possível criar a conta.');
          resetCaptcha();
        }
      } finally {
        setSubmitting(false);
      }
    }
  };

  return (
    <div className="login-page">
      <div className="login-dragbar" aria-hidden="true" />

      <div className="login-shell">
        <section className="login-card" aria-label="Acesso ao Banana Ani">
          <div className="login-brand">
            <LogoMark size={32} />
            <div className="login-brand-text">
              <span className="login-brand-name">Banana</span>{' '}
              <span className="login-brand-tag">Ani</span>
            </div>
          </div>

          <h1 className="login-title">{tab === 'login' ? 'Entrar na sua conta' : 'Criar sua conta'}</h1>
          <p className="auth-sub">
            {tab === 'login'
              ? 'Use sua conta do Tomato Animes. A autenticação acontece direto nos servidores oficiais.'
              : 'O cadastro usa o mesmo sistema oficial do Tomato Animes, com verificação hCaptcha.'}
          </p>

          <div className="auth-tabs" role="tablist" aria-label="Entrar ou criar conta">
            <button type="button" role="tab" aria-selected={tab === 'login'} className={`auth-tab ${tab === 'login' ? 'is-active' : ''}`} onClick={() => switchTab('login')} data-testid="tab-login">
              Entrar
            </button>
            <button type="button" role="tab" aria-selected={tab === 'register'} className={`auth-tab ${tab === 'register' ? 'is-active' : ''}`} onClick={() => switchTab('register')} data-testid="tab-register">
              Criar conta
            </button>
          </div>

          {notice && (
            <div className="alert alert-info" role="status">
              <AlertCircle size={17} />
              <span>{notice}</span>
            </div>
          )}
          {error && (
            <div className="alert alert-error" role="alert" data-testid="auth-error">
              <AlertCircle size={17} />
              <span>{error}</span>
            </div>
          )}

          <form className="auth-form" onSubmit={handleSubmit} noValidate>
            {tab === 'register' && (
              <label className="field">
                <span className="field-label">Nome de usuário</span>
                <div className="field-control">
                  <UserRound size={17} />
                  <input
                    ref={tab === 'register' ? firstInputRef : undefined}
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="Como devemos chamar você?"
                    autoComplete="username"
                    spellCheck={false}
                    maxLength={24}
                    data-testid="register-username"
                  />
                </div>
              </label>
            )}

            <label className="field">
              <span className="field-label">E-mail</span>
              <div className="field-control">
                <Mail size={17} />
                <input
                  ref={tab === 'login' ? firstInputRef : undefined}
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="voce@email.com"
                  autoComplete="email"
                  spellCheck={false}
                  data-testid={tab === 'login' ? 'login-email' : 'register-email'}
                />
              </div>
            </label>

            <label className="field">
              <span className="field-label">Senha</span>
              <div className="field-control">
                <Lock size={17} />
                <input
                  type={showPass ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={tab === 'register' ? 'Mínimo de 6 caracteres' : 'Sua senha'}
                  autoComplete={tab === 'login' ? 'current-password' : 'new-password'}
                  maxLength={tab === 'register' ? 127 : undefined}
                  data-testid={tab === 'login' ? 'login-password' : 'register-password'}
                />
                <button type="button" className="field-reveal" onClick={() => setShowPass((v) => !v)} aria-label={showPass ? 'Ocultar senha' : 'Mostrar senha'} tabIndex={-1}>
                  {showPass ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </div>
            </label>

            {tab === 'register' && (
              <label className="field">
                <span className="field-label">Confirmar senha</span>
                <div className="field-control">
                  <Lock size={17} />
                  <input
                    type={showPass ? 'text' : 'password'}
                    value={confirm}
                    onChange={(e) => setConfirm(e.target.value)}
                    placeholder="Repita a senha"
                    autoComplete="new-password"
                    data-testid="register-confirm"
                  />
                </div>
              </label>
            )}

            <div className="captcha-block">
              <span className="field-label">
                <ShieldCheck size={14} /> Verificação de segurança
              </span>
              <div className="captcha-shell" data-testid="hcaptcha-shell">
                <div ref={containerRef} className="captcha-widget" data-testid="hcaptcha-container" />
                {captchaStatus === 'loading' && (
                  <div className="captcha-overlay">
                    <Spinner size={16} /> Carregando verificação hCaptcha...
                  </div>
                )}
                {captchaStatus === 'error' && (
                  <div className="captcha-overlay captcha-error">
                    <AlertCircle size={16} />
                    <span>{captchaError}</span>
                  </div>
                )}
              </div>
              <p className="captcha-note">
                A verificação é a mesma usada pelo aplicativo oficial do Tomato Animes. Conclua o desafio para liberar o acesso.
              </p>
            </div>

            <button type="submit" className="btn btn-primary btn-lg auth-submit" disabled={submitting} data-testid="auth-submit">
              {submitting ? <Spinner size={18} /> : tab === 'login' ? <LogIn size={19} /> : <UserPlus size={19} />}
              {submitting ? (tab === 'login' ? 'Entrando...' : 'Criando conta...') : tab === 'login' ? 'Entrar' : 'Criar conta'}
            </button>
          </form>

          <p className="auth-footnote">
            Cliente desktop não oficial para Windows. Histórico e preferências ficam salvos apenas neste computador.
          </p>
        </section>
      </div>
    </div>
  );
}
