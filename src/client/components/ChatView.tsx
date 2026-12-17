import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import {
  Check,
  Copy,
  History,
  Mic,
  MicOff,
  Plus,
  Send,
  Square,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { Briefing, ChatSummary, Language, Message } from '../../shared/types';
import { ApiError, api } from '../lib/api';
import { copyText } from '../lib/format';
import { tr } from '../lib/i18n';
import {
  speak,
  speechInputSupported,
  speechOutputSupported,
  startListening,
  stopSpeaking,
  type ListenSession,
} from '../lib/speech';
import { Markdown } from './Markdown';
import { ErrorBanner, Modal } from './ui';

export interface ChatSeed {
  text: string;
  nonce: number;
}

export function ChatView(props: {
  language: Language;
  voiceEnabled: boolean;
  onToggleVoice: () => void;
  briefing: Briefing | null;
  onBriefingRead: () => void;
  refreshBootstrap: () => void;
  onUnauthorized: () => void;
  seed: ChatSeed | null;
  onSeedConsumed: () => void;
}) {
  const { language } = props;
  const t = (key: string) => tr(language, key);

  const [chatId, setChatId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [chats, setChats] = useState<ChatSummary[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [loadingChat, setLoadingChat] = useState(false);
  const [listening, setListening] = useState(false);
  const [partial, setPartial] = useState('');
  const [speaking, setSpeaking] = useState(false);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [chatsOpen, setChatsOpen] = useState(false);

  const sessionRef = useRef<ListenSession | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const sendRef = useRef<(text?: string) => void>(() => {});

  const loadChats = () => {
    api
      .chats()
      .then((data) => setChats(data.chats))
      .catch(() => undefined);
  };

  useEffect(() => {
    loadChats();
    return () => {
      sessionRef.current?.stop();
      stopSpeaking();
    };
  }, []);

  useEffect(() => {
    if (!props.seed) return;
    setInput(props.seed.text);
    props.onSeedConsumed();
    requestAnimationFrame(() => inputRef.current?.focus());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.seed?.nonce]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, sending, partial]);

  useEffect(() => {
    if (messages.length > 0) inputRef.current?.focus();
  }, [chatId]);

  const send = async (overrideText?: string) => {
    const text = (overrideText ?? input).trim();
    if (!text || sending) return;
    if (text.length > 6000) {
      setError(t('chat.tooLong'));
      return;
    }
    stopSpeaking();
    setSpeaking(false);
    setSpeakingId(null);
    setError('');
    setInput('');
    setSending(true);
    const optimistic: Message = {
      id: `local_user_${Date.now()}`,
      chatId: chatId ?? '',
      role: 'user',
      content: text,
      createdAt: Date.now(),
    };
    setMessages((prev) => [...prev, optimistic]);

    try {
      const response = await api.sendMessage({
        chatId: chatId ?? undefined,
        message: text,
        language,
      });
      setChatId(response.chatId);
      const assistant: Message = {
        id: `local_assistant_${Date.now()}`,
        chatId: response.chatId,
        role: 'assistant',
        content: response.reply,
        createdAt: Date.now(),
      };
      setMessages((prev) => [...prev, assistant]);
      loadChats();
      props.refreshBootstrap();
      if (props.voiceEnabled && speechOutputSupported()) {
        setSpeakingId(assistant.id);
        setSpeaking(true);
        const started = speak(response.reply, language, () => {
          setSpeaking(false);
          setSpeakingId(null);
        });
        if (!started) {
          setSpeaking(false);
          setSpeakingId(null);
        }
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        props.onUnauthorized();
        return;
      }
      setError(err instanceof Error ? err.message : t('chat.error'));
      setInput(text);
      setMessages((prev) => prev.filter((message) => message.id !== optimistic.id));
    } finally {
      setSending(false);
    }
  };
  sendRef.current = (text?: string) => void send(text);

  const selectChat = async (id: string) => {
    if (sending) return;
    stopSpeaking();
    setSpeaking(false);
    setSpeakingId(null);
    setChatsOpen(false);
    setLoadingChat(true);
    setError('');
    try {
      const data = await api.chat(id);
      setChatId(id);
      setMessages(data.messages);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        props.onUnauthorized();
        return;
      }
      setError(err instanceof Error ? err.message : t('chat.error'));
    } finally {
      setLoadingChat(false);
    }
  };

  const startNewChat = () => {
    if (sending) return;
    stopSpeaking();
    setSpeaking(false);
    setSpeakingId(null);
    setChatId(null);
    setMessages([]);
    setInput('');
    setError('');
    setChatsOpen(false);
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  const removeChat = async (id: string) => {
    if (sending) return;
    try {
      await api.deleteChat(id);
      setChats((prev) => prev.filter((chat) => chat.id !== id));
      if (id === chatId) startNewChat();
      props.refreshBootstrap();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('chat.error'));
    }
  };

  const toggleListening = () => {
    if (listening) {
      sessionRef.current?.stop();
      return;
    }
    stopSpeaking();
    setSpeaking(false);
    setSpeakingId(null);
    setError('');
    if (!speechInputSupported()) {
      setError(t('chat.micUnsupported'));
      return;
    }
    const session = startListening(language, {
      onPartial: (text) => setPartial(text),
      onFinal: (text) => {
        setPartial('');
        if (text.trim()) sendRef.current(text.trim());
      },
      onError: (code) => {
        if (code === 'permission') setError(t('chat.micError'));
        else if (code === 'no_speech') setError(t('chat.micNoSpeech'));
        else if (code === 'network') setError(t('chat.micNetwork'));
        else if (code !== 'not_supported') setError(t('chat.micError'));
      },
      onEnd: () => {
        setListening(false);
        setPartial('');
        sessionRef.current = null;
      },
    });
    if (session) {
      sessionRef.current = session;
      setListening(true);
    }
  };

  const stopVoice = () => {
    stopSpeaking();
    setSpeaking(false);
    setSpeakingId(null);
  };

  const readAloud = (message: Message) => {
    if (speakingId === message.id) {
      stopVoice();
      return;
    }
    if (!speechOutputSupported()) {
      setError(t('chat.micUnsupported'));
      return;
    }
    setSpeakingId(message.id);
    setSpeaking(true);
    const started = speak(message.content, language, () => {
      setSpeaking(false);
      setSpeakingId(null);
    });
    if (!started) {
      setSpeaking(false);
      setSpeakingId(null);
    }
  };

  const copyMessage = async (message: Message) => {
    const ok = await copyText(message.content);
    if (ok) {
      setCopiedId(message.id);
      window.setTimeout(() => setCopiedId((current) => (current === message.id ? null : current)), 1600);
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.ctrlKey && !event.metaKey) {
      event.preventDefault();
      sendRef.current();
    }
  };

  const markBriefingRead = async () => {
    if (!props.briefing) return;
    try {
      await api.markBriefingRead(props.briefing.id);
      props.onBriefingRead();
    } catch {
      // Not critical; keep the banner until next load.
    }
  };

  const quickPrompts = [t('chat.quick1'), t('chat.quick2'), t('chat.quick3'), t('chat.quick4')];
  const activeChat = chats.find((chat) => chat.id === chatId);
  const showBriefing = props.briefing && !props.briefing.readAt && messages.length === 0;

  return (
    <section className="chat-view" aria-label={t('nav.chat')}>
      <div className="chat-toolbar">
        <div className="chat-toolbar-title">
          <span className="chat-title">{activeChat ? activeChat.title : t('chat.newChat')}</span>
        </div>
        <div className="chat-toolbar-actions">
          <button
            type="button"
            className="icon-btn"
            aria-label={t('chat.recent')}
            onClick={() => {
              loadChats();
              setChatsOpen(true);
            }}
          >
            <History size={20} />
          </button>
          <button type="button" className="icon-btn" aria-label={t('chat.newChat')} onClick={startNewChat}>
            <Plus size={22} />
          </button>
          <button
            type="button"
            className={`icon-btn ${props.voiceEnabled ? 'icon-btn-active' : ''}`}
            aria-label={props.voiceEnabled ? t('chat.voiceOn') : t('chat.voiceOff')}
            aria-pressed={props.voiceEnabled}
            onClick={props.onToggleVoice}
          >
            {props.voiceEnabled ? <Volume2 size={20} /> : <VolumeX size={20} />}
          </button>
        </div>
      </div>

      <div className="chat-scroll" ref={scrollRef}>
        {showBriefing && props.briefing ? (
          <div className="briefing-card">
            <div className="briefing-head">
              <strong>{t('briefing.title')}</strong>
              <button type="button" className="link-btn" onClick={markBriefingRead}>
                <Check size={14} aria-hidden="true" /> {t('briefing.markRead')}
              </button>
            </div>
            <p className="briefing-body">{props.briefing.content}</p>
          </div>
        ) : null}

        {loadingChat ? (
          <div className="center-pad">
            <span className="spinner" aria-hidden="true" />
          </div>
        ) : messages.length === 0 ? (
          <div className="welcome">
            <div className="brand-mark brand-mark-lg" aria-hidden="true">
              م
            </div>
            <h2>{t('chat.welcomeTitle')}</h2>
            <p>{t('chat.welcomeBody')}</p>
            <div className="quick-grid">
              {quickPrompts.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  className="quick-btn"
                  onClick={() => sendRef.current(prompt)}
                  disabled={sending}
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="messages">
            {messages.map((message) => {
              const isUser = message.role === 'user';
              return (
                <div key={message.id} className={`msg-row ${isUser ? 'msg-user' : 'msg-assistant'}`}>
                  {!isUser ? (
                    <div className="msg-avatar" aria-hidden="true">
                      م
                    </div>
                  ) : null}
                  <div className={`msg-bubble ${isUser ? 'bubble-user' : 'bubble-assistant'}`}>
                    {isUser ? <p className="msg-text">{message.content}</p> : <Markdown text={message.content} />}
                    {!isUser ? (
                      <div className="msg-actions">
                        <button
                          type="button"
                          className="msg-action"
                          aria-label={copiedId === message.id ? t('common.copied') : t('common.copy')}
                          onClick={() => copyMessage(message)}
                        >
                          {copiedId === message.id ? <Check size={15} /> : <Copy size={15} />}
                        </button>
                        <button
                          type="button"
                          className="msg-action"
                          aria-label={speakingId === message.id ? t('chat.stopSpeaking') : t('chat.voiceOn')}
                          onClick={() => readAloud(message)}
                        >
                          {speakingId === message.id ? <Square size={14} /> : <Volume2 size={15} />}
                        </button>
                      </div>
                    ) : null}
                  </div>
                </div>
              );
            })}

            {sending ? (
              <div className="msg-row msg-assistant">
                <div className="msg-avatar" aria-hidden="true">
                  م
                </div>
                <div className="msg-bubble bubble-assistant typing">
                  <span className="dot" />
                  <span className="dot" />
                  <span className="dot" />
                  <span className="typing-label">{t('chat.thinking')}</span>
                </div>
              </div>
            ) : null}
          </div>
        )}
      </div>

      <div className="composer-wrap">
        {error ? <ErrorBanner message={error} onDismiss={() => setError('')} /> : null}
        {speaking ? (
          <button type="button" className="speaking-pill" onClick={stopVoice}>
            <Square size={13} aria-hidden="true" /> {t('chat.stopSpeaking')}
          </button>
        ) : null}
        {listening ? (
          <div className="listening-pill" role="status">
            <span className="pulse-dot" aria-hidden="true" /> {t('chat.listening')}
            {partial ? <span className="partial-text"> — {partial}</span> : null}
          </div>
        ) : null}
        <div className="composer">
          <textarea
            ref={inputRef}
            rows={1}
            value={input}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={onKeyDown}
            placeholder={listening ? partial || t('chat.listening') : t('chat.placeholder')}
            aria-label={t('chat.placeholder')}
            maxLength={6000}
            disabled={sending}
          />
          <button
            type="button"
            className={`round-btn mic-btn ${listening ? 'mic-active' : ''}`}
            aria-label={listening ? t('chat.listening') : t('chat.listening')}
            aria-pressed={listening}
            onClick={toggleListening}
            disabled={sending}
          >
            {listening ? <MicOff size={20} /> : <Mic size={20} />}
          </button>
          <button
            type="button"
            className="round-btn send-btn"
            aria-label={t('chat.send')}
            onClick={() => sendRef.current()}
            disabled={sending || !input.trim()}
          >
            <Send size={19} />
          </button>
        </div>
        <p className="composer-hint">{t('chat.saveHint')}</p>
      </div>

      {chatsOpen ? (
        <Modal title={t('chat.recent')} onClose={() => setChatsOpen(false)} closeLabel={t('common.close')}>
          <div className="chat-list">
            <button type="button" className="btn btn-primary btn-block" onClick={startNewChat}>
              <Plus size={17} aria-hidden="true" /> {t('chat.newChat')}
            </button>
            {chats.length === 0 ? (
              <p className="muted center-text">{t('chat.noChats')}</p>
            ) : (
              chats.map((chat) => (
                <div key={chat.id} className={`chat-list-item ${chat.id === chatId ? 'active' : ''}`}>
                  <button type="button" className="chat-list-open" onClick={() => selectChat(chat.id)}>
                    <span className="chat-list-title">{chat.title}</span>
                    {chat.lastMessage ? <span className="chat-list-last">{chat.lastMessage}</span> : null}
                  </button>
                  <button
                    type="button"
                    className="icon-btn danger"
                    aria-label={t('common.delete')}
                    onClick={() => removeChat(chat.id)}
                  >
                    <Trash2 size={17} />
                  </button>
                </div>
              ))
            )}
          </div>
        </Modal>
      ) : null}
    </section>
  );
}
