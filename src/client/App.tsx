import { useCallback, useEffect, useState, type ReactNode } from 'react';
import {
  BookOpen,
  ClipboardList,
  MessageSquareText,
  Settings as SettingsIcon,
  TrendingUp,
  WifiOff,
} from 'lucide-react';
import type { Bootstrap, Language, ViewName } from '../shared/types';
import { ApiError, api } from './lib/api';
import { completeDriverDostRedirect } from './lib/driverDost';
import { tr } from './lib/i18n';
import { speechOutputSupported } from './lib/speech';
import { ChatView, type ChatSeed } from './components/ChatView';
import { DeskView } from './components/DeskView';
import { GrowthView } from './components/GrowthView';
import { KnowledgeView } from './components/KnowledgeView';
import { Login } from './components/Login';
import { SettingsView } from './components/SettingsView';
import { ErrorBanner, Spinner } from './components/ui';

const LANG_KEY = 'munshi_language';
const VOICE_KEY = 'munshi_voice';

function storedLanguage(): Language {
  const saved = window.localStorage.getItem(LANG_KEY);
  return saved === 'ur' || saved === 'roman' ? saved : 'en';
}

function storedVoice(): boolean {
  if (!speechOutputSupported()) return false;
  return window.localStorage.getItem(VOICE_KEY) !== '0';
}

export default function App() {
  const [stage, setStage] = useState<'loading' | 'login' | 'ready' | 'error'>('loading');
  const [configured, setConfigured] = useState(true);
  const [bootstrap, setBootstrap] = useState<Bootstrap | null>(null);
  const [view, setView] = useState<ViewName>('chat');
  const [language, setLanguage] = useState<Language>(storedLanguage);
  const [voiceEnabled, setVoiceEnabled] = useState<boolean>(storedVoice);
  const [online, setOnline] = useState<boolean>(() => navigator.onLine);
  const [seed, setSeed] = useState<ChatSeed | null>(null);
  const [initError, setInitError] = useState('');
  const [bootError, setBootError] = useState('');

  const t = (key: string) => tr(language, key);

  useEffect(() => {
    document.documentElement.lang = language === 'ur' ? 'ur' : 'en';
    document.documentElement.dir = language === 'ur' ? 'rtl' : 'ltr';
    window.localStorage.setItem(LANG_KEY, language);
  }, [language]);

  useEffect(() => {
    window.localStorage.setItem(VOICE_KEY, voiceEnabled ? '1' : '0');
  }, [voiceEnabled]);

  useEffect(() => {
    const goOnline = () => setOnline(true);
    const goOffline = () => setOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);

  useEffect(() => {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => undefined);
    }
  }, []);

  useEffect(() => {
    void completeDriverDostRedirect();
  }, []);

  const loadBootstrap = useCallback(async () => {
    try {
      const data = await api.bootstrap();
      setBootstrap(data);
      setBootError('');
      setStage('ready');
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setStage('login');
        return;
      }
      setBootError(err instanceof Error ? err.message : t('chat.error'));
      setStage('ready');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const init = useCallback(async () => {
    setStage('loading');
    setInitError('');
    try {
      const session = await api.session();
      setConfigured(session.configured);
      if (session.authenticated) {
        await loadBootstrap();
      } else {
        setStage('login');
      }
    } catch (err) {
      setInitError(err instanceof Error ? err.message : t('chat.error'));
      setStage('error');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadBootstrap]);

  useEffect(() => {
    void init();
  }, [init]);

  const onUnauthorized = useCallback(() => {
    setBootstrap(null);
    setStage('login');
  }, []);

  const refreshBootstrap = useCallback(() => {
    api
      .bootstrap()
      .then((data) => setBootstrap(data))
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) onUnauthorized();
      });
  }, [onUnauthorized]);

  const onBriefingRead = useCallback(() => {
    setBootstrap((prev) => {
      if (!prev || !prev.latestBriefing) return prev;
      return { ...prev, latestBriefing: { ...prev.latestBriefing, readAt: Date.now() } };
    });
  }, []);

  const askMunshi = (prompt: string) => {
    setSeed({ text: prompt, nonce: Date.now() });
    setView('chat');
  };

  if (stage === 'loading') {
    return (
      <div className="login-page">
        <div className="login-card center-card">
          <div className="brand-mark brand-mark-lg" aria-hidden="true">
            م
          </div>
          <Spinner label={t('common.loading')} />
        </div>
      </div>
    );
  }

  if (stage === 'error') {
    return (
      <div className="login-page">
        <div className="login-card">
          <div className="brand-mark brand-mark-lg" aria-hidden="true">
            م
          </div>
          <h1 className="login-title">Munshi</h1>
          <ErrorBanner message={initError || t('chat.error')} />
          <button type="button" className="btn btn-primary btn-block" onClick={() => void init()}>
            {t('common.retry')}
          </button>
        </div>
      </div>
    );
  }

  if (stage === 'login') {
    return (
      <Login
        language={language}
        configured={configured}
        onSuccess={() => {
          void loadBootstrap();
        }}
      />
    );
  }

  const unreadBriefing = Boolean(bootstrap?.latestBriefing && !bootstrap.latestBriefing.readAt);

  const navItems: Array<{ id: ViewName; label: string; icon: ReactNode }> = [
    { id: 'chat', label: t('nav.chat'), icon: <MessageSquareText size={21} /> },
    { id: 'desk', label: t('nav.desk'), icon: <ClipboardList size={21} /> },
    { id: 'growth', label: t('nav.growth'), icon: <TrendingUp size={21} /> },
    { id: 'knowledge', label: t('nav.knowledge'), icon: <BookOpen size={21} /> },
    { id: 'settings', label: t('nav.settings'), icon: <SettingsIcon size={21} /> },
  ];

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="app-brand">
          <div className="brand-mark" aria-hidden="true">
            م
          </div>
          <div className="app-brand-text">
            <span className="app-brand-name">
              {bootstrap?.appName ?? 'Munshi'} <span className="urdu-inline">منشی</span>
            </span>
            <span className="app-brand-tag">{t('app.tagline')}</span>
          </div>
        </div>
        {!online ? (
          <span className="offline-pill">
            <WifiOff size={13} aria-hidden="true" /> {t('app.offline')}
          </span>
        ) : null}
      </header>

      {bootError ? (
        <div className="boot-error">
          <ErrorBanner message={bootError} onDismiss={() => setBootError('')} />
        </div>
      ) : null}

      <main className="app-main">
        <div className={view === 'chat' ? 'view-slot' : 'view-slot view-hidden'}>
          <ChatView
            language={language}
            voiceEnabled={voiceEnabled}
            onToggleVoice={() => setVoiceEnabled((v) => !v)}
            briefing={bootstrap?.latestBriefing ?? null}
            onBriefingRead={onBriefingRead}
            refreshBootstrap={refreshBootstrap}
            onUnauthorized={onUnauthorized}
            seed={seed}
            onSeedConsumed={() => setSeed(null)}
          />
        </div>
        {view === 'desk' ? (
          <DeskView language={language} onUnauthorized={onUnauthorized} refreshBootstrap={refreshBootstrap} />
        ) : null}
        {view === 'growth' ? (
          <GrowthView
            language={language}
            onAskMunshi={askMunshi}
            onUnauthorized={onUnauthorized}
            refreshBootstrap={refreshBootstrap}
          />
        ) : null}
        {view === 'knowledge' ? (
          <KnowledgeView language={language} onUnauthorized={onUnauthorized} refreshBootstrap={refreshBootstrap} />
        ) : null}
        {view === 'settings' ? (
          <SettingsView
            language={language}
            onChangeLanguage={setLanguage}
            voiceEnabled={voiceEnabled}
            onToggleVoice={() => setVoiceEnabled((v) => !v)}
            aiConfigured={Boolean(bootstrap?.aiConfigured)}
            onLogout={onUnauthorized}
            onUnauthorized={onUnauthorized}
          />
        ) : null}
      </main>

      <nav className="bottom-nav" aria-label="Main navigation">
        {navItems.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`nav-btn ${view === item.id ? 'active' : ''}`}
            aria-current={view === item.id ? 'page' : undefined}
            onClick={() => setView(item.id)}
          >
            <span className="nav-icon">
              {item.icon}
              {item.id === 'chat' && unreadBriefing ? <span className="nav-dot" aria-hidden="true" /> : null}
            </span>
            <span className="nav-label">{item.label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}
