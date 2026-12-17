import { useState, type FormEvent } from 'react';
import { Eye, EyeOff, LockKeyhole, ShieldCheck } from 'lucide-react';
import type { Language } from '../../shared/types';
import { tr } from '../lib/i18n';
import { ApiError, api } from '../lib/api';

export function Login(props: {
  language: Language;
  configured: boolean;
  onSuccess: () => void;
}) {
  const { language } = props;
  const t = (key: string) => tr(language, key);
  const [passcode, setPasscode] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!passcode.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      await api.login(passcode);
      setPasscode('');
      props.onSuccess();
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.code === 'not_configured') setError(t('auth.notConfigured'));
        else if (err.code === 'invalid_passcode') setError(t('auth.wrong'));
        else if (err.code === 'too_many_attempts') setError(t('auth.tooMany'));
        else setError(err.message);
      } else {
        setError(t('chat.error'));
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login-page">
      <div className="login-card">
        <div className="brand-mark brand-mark-lg" aria-hidden="true">
          م
        </div>
        <h1 className="login-title">
          Munshi <span className="urdu-inline">منشی</span>
        </h1>
        <p className="login-welcome">{t('auth.welcome')}</p>
        <p className="login-subtitle">{t('auth.subtitle')}</p>

        {!props.configured ? (
          <div className="error-banner" role="alert">
            {t('auth.notConfigured')}
          </div>
        ) : null}

        <form onSubmit={submit} className="login-form">
          <label className="field" htmlFor="passcode">
            <span className="field-label">{t('auth.passcode')}</span>
            <div className="input-with-icon">
              <LockKeyhole size={18} aria-hidden="true" />
              <input
                id="passcode"
                type={show ? 'text' : 'password'}
                autoComplete="current-password"
                value={passcode}
                onChange={(event) => setPasscode(event.target.value)}
                placeholder={t('auth.passcodePlaceholder')}
                disabled={busy}
                autoFocus
              />
              <button
                type="button"
                className="icon-btn"
                onClick={() => setShow((v) => !v)}
                aria-label={show ? 'Hide passcode' : 'Show passcode'}
              >
                {show ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
          </label>

          {error ? (
            <div className="error-banner" role="alert">
              {error}
            </div>
          ) : null}

          <button
            type="submit"
            className="btn btn-primary btn-block"
            disabled={busy || !passcode.trim() || !props.configured}
          >
            {busy ? t('auth.signingIn') : t('auth.signin')}
          </button>
        </form>

        <p className="login-privacy">
          <ShieldCheck size={16} aria-hidden="true" /> {t('auth.privacy')}
        </p>
      </div>
    </div>
  );
}
