import { useEffect, useState } from 'react';
import {
  Download,
  Info,
  Languages,
  LogOut,
  ShieldAlert,
  Smartphone,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { Language } from '../../shared/types';
import { ApiError, api, exportUrl } from '../lib/api';
import { languageOptions, tr } from '../lib/i18n';
import { speechOutputSupported } from '../lib/speech';
import { Badge, ErrorBanner } from './ui';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

function isStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const media = window.matchMedia?.('(display-mode: standalone)').matches ?? false;
  const iosStandalone = (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return media || iosStandalone;
}

export function SettingsView(props: {
  language: Language;
  onChangeLanguage: (language: Language) => void;
  voiceEnabled: boolean;
  onToggleVoice: () => void;
  aiConfigured: boolean;
  onLogout: () => void;
  onUnauthorized: () => void;
}) {
  const { language } = props;
  const t = (key: string) => tr(language, key);
  const [error, setError] = useState('');
  const [loggingOut, setLoggingOut] = useState(false);
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState<boolean>(isStandalone);
  const [showInstallHelp, setShowInstallHelp] = useState(false);

  useEffect(() => {
    const onPrompt = (event: Event) => {
      event.preventDefault();
      setDeferredPrompt(event as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setInstalled(true);
      setDeferredPrompt(null);
      setShowInstallHelp(false);
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const install = async () => {
    if (deferredPrompt) {
      try {
        await deferredPrompt.prompt();
        const choice = await deferredPrompt.userChoice;
        if (choice.outcome === 'accepted') setInstalled(true);
      } catch {
        setShowInstallHelp(true);
      }
      setDeferredPrompt(null);
      return;
    }
    setShowInstallHelp(true);
  };

  const logout = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    setError('');
    try {
      await api.logout();
      props.onLogout();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        props.onLogout();
        return;
      }
      setError(err instanceof Error ? err.message : t('chat.error'));
    } finally {
      setLoggingOut(false);
    }
  };

  return (
    <section className="page-view">
      <header className="page-head">
        <div>
          <h1>{t('settings.title')}</h1>
        </div>
      </header>

      {error ? <ErrorBanner message={error} onDismiss={() => setError('')} /> : null}

      <div className="card settings-card">
        <div className="settings-card-head">
          <Languages size={19} aria-hidden="true" />
          <div>
            <h2>{t('settings.language')}</h2>
            <p>{t('settings.languageHint')}</p>
          </div>
        </div>
        <div className="segmented" role="radiogroup" aria-label={t('settings.language')}>
          {languageOptions.map((option) => (
            <button
              key={option.id}
              type="button"
              role="radio"
              aria-checked={language === option.id}
              className={`segment ${language === option.id ? 'active' : ''}`}
              onClick={() => props.onChangeLanguage(option.id)}
            >
              {t(option.labelKey)}
            </button>
          ))}
        </div>
      </div>

      <div className="card settings-card">
        <div className="settings-row">
          <div className="settings-card-head">
            {props.voiceEnabled ? (
              <Volume2 size={19} aria-hidden="true" />
            ) : (
              <VolumeX size={19} aria-hidden="true" />
            )}
            <div>
              <h2>{t('settings.voice')}</h2>
              <p>{t('settings.voiceHint')}</p>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={props.voiceEnabled}
            aria-label={t('settings.voice')}
            className={`switch ${props.voiceEnabled ? 'on' : ''}`}
            onClick={props.onToggleVoice}
            disabled={!speechOutputSupported()}
          >
            <span className="switch-knob" />
          </button>
        </div>
      </div>

      <div className="card settings-card">
        <div className="settings-card-head">
          <Sparkles size={19} aria-hidden="true" />
          <div>
            <h2>{t('settings.ai')}</h2>
            <div className="ai-status">
              <Badge tone={props.aiConfigured ? 'green' : 'amber'}>
                {props.aiConfigured ? t('settings.aiReady') : t('settings.aiMissing')}
              </Badge>
            </div>
          </div>
        </div>
      </div>

      <div className="card settings-card rate-card">
        <div className="settings-card-head">
          <ShieldAlert size={19} aria-hidden="true" />
          <div>
            <h2>{t('settings.rateRule')}</h2>
            <p>{t('settings.rateRuleBody')}</p>
          </div>
        </div>
      </div>

      <div className="card settings-card">
        <div className="settings-card-head">
          <Smartphone size={19} aria-hidden="true" />
          <div>
            <h2>{t('settings.install')}</h2>
            <p>{installed ? t('settings.installed') : t('settings.installHint')}</p>
          </div>
        </div>
        {!installed ? (
          <div className="settings-actions">
            <button type="button" className="btn btn-primary btn-block" onClick={() => void install()}>
              <Download size={17} aria-hidden="true" /> {t('settings.installButton')}
            </button>
            {showInstallHelp ? <p className="hint-line">{t('settings.installHelp')}</p> : null}
          </div>
        ) : null}
      </div>

      <div className="card settings-card">
        <h2>{t('settings.account')}</h2>
        <div className="settings-actions">
          <a className="btn btn-outline btn-block" href={exportUrl()} download>
            <Download size={17} aria-hidden="true" /> {t('settings.export')}
          </a>
          <button type="button" className="btn btn-danger-outline btn-block" onClick={logout} disabled={loggingOut}>
            <LogOut size={17} aria-hidden="true" />{' '}
            {loggingOut ? t('common.loading') : t('settings.logout')}
          </button>
        </div>
      </div>

      <div className="card settings-card about-card">
        <div className="settings-card-head">
          <Info size={19} aria-hidden="true" />
          <div>
            <h2>{t('settings.about')}</h2>
            <p>{t('settings.aboutBody')}</p>
            <p className="muted">{t('settings.version')}</p>
          </div>
        </div>
      </div>
    </section>
  );
}
