import { useEffect, useState } from 'react';
import {
  Database,
  Download,
  Info,
  Languages,
  LogOut,
  RefreshCw,
  ShieldAlert,
  Smartphone,
  Sparkles,
  Unlink,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { DriverDostSummary, Language } from '../../shared/types';
import { ApiError, api, exportUrl } from '../lib/api';
import {
  connectDriverDost,
  currentDriverDostUser,
  disconnectDriverDost,
  driverDostErrorDetail,
  driverDostErrorKey,
  formatDriverDostAmount,
  preloadDriverDostAuth,
  takeDriverDostRedirectError,
  type DriverDostUser,
} from '../lib/driverDost';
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
  const [ddUser, setDdUser] = useState<DriverDostUser | null>(null);
  const [ddSummary, setDdSummary] = useState<DriverDostSummary | null>(null);
  const [ddChecking, setDdChecking] = useState(true);
  const [ddBusy, setDdBusy] = useState(false);
  const [ddLoadingSummary, setDdLoadingSummary] = useState(false);
  const [ddErrorKey, setDdErrorKey] = useState('');
  const [ddErrorDetail, setDdErrorDetail] = useState('');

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

  const loadDriverDostSummary = async (fresh: boolean) => {
    setDdLoadingSummary(true);
    try {
      const data = await api.driverDostSummary(fresh);
      setDdSummary(data.summary);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'unauthorized') {
        props.onUnauthorized();
        return;
      }
      setDdSummary(null);
    } finally {
      setDdLoadingSummary(false);
    }
  };

  useEffect(() => {
    void preloadDriverDostAuth();
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const redirectError = takeDriverDostRedirectError();
        if (redirectError) {
          setDdErrorKey(driverDostErrorKey(redirectError));
          setDdErrorDetail(driverDostErrorDetail(redirectError));
        }
        const user = await currentDriverDostUser();
        if (cancelled) return;
        if (!user) return;
        setDdUser(user);
        const status = await api.driverDostStatus();
        if (cancelled) return;
        if (!status.connected) {
          setDdUser(null);
          return;
        }
        void loadDriverDostSummary(false);
      } catch (err) {
        if (cancelled) return;
        if (err instanceof ApiError && err.code === 'unauthorized') {
          props.onUnauthorized();
          return;
        }
        setDdUser(null);
        setDdErrorKey(driverDostErrorKey(err));
        setDdErrorDetail(driverDostErrorDetail(err));
      } finally {
        if (!cancelled) setDdChecking(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const connectDd = async () => {
    if (ddBusy) return;
    setDdBusy(true);
    setDdErrorKey('');
    setDdErrorDetail('');
    try {
      const user = await connectDriverDost();
      if (!user) return;
      setDdUser(user);
      const status = await api.driverDostStatus();
      if (!status.connected) {
        setDdUser(null);
        setDdErrorKey('dd.errSession');
        setDdErrorDetail('Google sign-in succeeded but Munshi received no Driver Dost token. Please try again.');
        return;
      }
      await loadDriverDostSummary(true);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'unauthorized') {
        props.onUnauthorized();
        return;
      }
      setDdUser(null);
      setDdSummary(null);
      setDdErrorKey(driverDostErrorKey(err));
      setDdErrorDetail(driverDostErrorDetail(err));
    } finally {
      setDdBusy(false);
    }
  };

  const disconnectDd = async () => {
    if (ddBusy) return;
    setDdBusy(true);
    setDdErrorKey('');
    setDdErrorDetail('');
    try {
      await disconnectDriverDost();
    } finally {
      setDdUser(null);
      setDdSummary(null);
      setDdBusy(false);
    }
  };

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

      <div className="card settings-card">
        <div className="settings-card-head">
          <Database size={19} aria-hidden="true" />
          <div>
            <h2>{t('settings.driverDost')}</h2>
            <p>{t('settings.driverDostHint')}</p>
          </div>
        </div>
        {ddErrorKey ? (
          <ErrorBanner
            message={t(ddErrorKey)}
            onDismiss={() => {
              setDdErrorKey('');
              setDdErrorDetail('');
            }}
          />
        ) : null}
        {ddErrorDetail ? <p className="hint-line dd-error-detail" dir="ltr">{ddErrorDetail}</p> : null}
        {ddChecking ? (
          <p className="hint-line">{t('common.loading')}</p>
        ) : ddUser ? (
          <div className="dd-connected">
            <div className="dd-connected-head">
              <Badge tone="green">{t('settings.driverDostConnected')}</Badge>
              <span className="dd-email">{ddUser.email}</span>
            </div>
            {ddLoadingSummary ? (
              <p className="hint-line">{t('settings.driverDostLoading')}</p>
            ) : ddSummary ? (
              <div className="dd-stats">
                <div className="dd-stat">
                  <span>{t('dd.bilties')}</span>
                  <strong>{ddSummary.operations.bilties.count}</strong>
                </div>
                <div className="dd-stat">
                  <span>{t('dd.toReceive')}</span>
                  <strong>{formatDriverDostAmount(ddSummary.money.ledger.totalReceivable, language)}</strong>
                </div>
                <div className="dd-stat">
                  <span>{t('dd.toPay')}</span>
                  <strong>{formatDriverDostAmount(ddSummary.money.ledger.totalPayable, language)}</strong>
                </div>
                <div className="dd-stat">
                  <span>{t('dd.vehicles')}</span>
                  <strong>{ddSummary.operations.fleet.vehiclesCount}</strong>
                </div>
              </div>
            ) : null}
            <p className="hint-line">{t('settings.driverDostReadOnly')}</p>
            <div className="settings-actions">
              <button
                type="button"
                className="btn btn-outline btn-block"
                onClick={() => void loadDriverDostSummary(true)}
                disabled={ddLoadingSummary}
              >
                <RefreshCw size={16} aria-hidden="true" /> {t('settings.driverDostRefresh')}
              </button>
              <button
                type="button"
                className="btn btn-danger-outline btn-block"
                onClick={() => void disconnectDd()}
                disabled={ddBusy}
              >
                <Unlink size={16} aria-hidden="true" /> {t('settings.driverDostDisconnect')}
              </button>
            </div>
          </div>
        ) : (
          <div className="settings-actions">
            <button
              type="button"
              className="btn btn-primary btn-block"
              onClick={() => void connectDd()}
              disabled={ddBusy}
            >
              <Database size={17} aria-hidden="true" />{' '}
              {ddBusy ? t('settings.driverDostConnecting') : t('settings.driverDostConnect')}
            </button>
            <p className="hint-line">{t('settings.driverDostSetup')}</p>
          </div>
        )}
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
