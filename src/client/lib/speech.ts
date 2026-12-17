import type { Language } from '../../shared/types';

// Minimal typings for the Web Speech API (not in all TS DOM libs).
interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence: number;
}
interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}
interface SpeechRecognitionEventLike extends Event {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}
interface SpeechRecognitionErrorEventLike extends Event {
  error: string;
}
interface SpeechRecognitionLike extends EventTarget {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  onstart: (() => void) | null;
}
type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function recognitionCtor(): SpeechRecognitionCtor | null {
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function speechInputSupported(): boolean {
  return recognitionCtor() !== null;
}

export function speechOutputSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

const recognitionLang: Record<Language, string> = {
  en: 'en-US',
  ur: 'ur-PK',
  roman: 'en-US',
};

export interface ListenHandlers {
  onPartial?: (text: string) => void;
  onFinal: (text: string) => void;
  onError: (message: string) => void;
  onEnd: () => void;
}

export interface ListenSession {
  stop: () => void;
}

export function startListening(language: Language, handlers: ListenHandlers): ListenSession | null {
  const Ctor = recognitionCtor();
  if (!Ctor) {
    handlers.onError('not_supported');
    handlers.onEnd();
    return null;
  }
  const recognition = new Ctor();
  recognition.lang = recognitionLang[language];
  recognition.continuous = false;
  recognition.interimResults = true;
  recognition.maxAlternatives = 1;

  let finalText = '';
  let finished = false;

  recognition.onresult = (event) => {
    let interim = '';
    for (let i = event.resultIndex; i < event.results.length; i += 1) {
      const result = event.results[i];
      const transcript = result[0]?.transcript ?? '';
      if (result.isFinal) finalText += transcript;
      else interim += transcript;
    }
    handlers.onPartial?.((finalText + interim).trim());
  };
  recognition.onerror = (event) => {
    if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
      handlers.onError('permission');
    } else if (event.error === 'no-speech') {
      handlers.onError('no_speech');
    } else if (event.error === 'network') {
      handlers.onError('network');
    } else if (event.error !== 'aborted') {
      handlers.onError(event.error || 'unknown');
    }
  };
  recognition.onend = () => {
    if (finished) return;
    finished = true;
    handlers.onEnd();
    const text = finalText.trim();
    if (text) handlers.onFinal(text);
  };

  try {
    recognition.start();
  } catch {
    handlers.onError('unknown');
    handlers.onEnd();
    return null;
  }

  return {
    stop: () => {
      try {
        recognition.stop();
      } catch {
        // Ignore: already stopped.
      }
    },
  };
}

/** Strip markdown so spoken replies sound natural. */
export function textForSpeech(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/(\*\*|__)(.*?)\1/g, '$2')
    .replace(/(\*|_)(.*?)\1/g, '$2')
    .replace(/[|#*_~]/g, ' ')
    .replace(/\n{2,}/g, '. ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 3500);
}

const TTS_LANG: Record<Language, string[]> = {
  en: ['en-PK', 'en-IN', 'en-GB', 'en-US', 'en'],
  ur: ['ur-PK', 'ur-IN', 'ur', 'hi-IN', 'hi'],
  roman: ['en-PK', 'en-IN', 'en-GB', 'en-US', 'hi-IN', 'hi', 'en'],
};

function pickVoice(language: Language): SpeechSynthesisVoice | null {
  const voices = window.speechSynthesis.getVoices();
  if (voices.length === 0) return null;
  const wanted = TTS_LANG[language];
  for (const lang of wanted) {
    const exact = voices.find((v) => v.lang.toLowerCase() === lang.toLowerCase());
    if (exact) return exact;
  }
  for (const lang of wanted) {
    const prefix = voices.find((v) => v.lang.toLowerCase().startsWith(lang.toLowerCase()));
    if (prefix) return prefix;
  }
  return null;
}

let activeUtterance: SpeechSynthesisUtterance | null = null;

export function stopSpeaking(): void {
  if (!speechOutputSupported()) return;
  activeUtterance = null;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // Ignore.
  }
}

export function speak(text: string, language: Language, onEnd?: () => void): boolean {
  if (!speechOutputSupported()) return false;
  const clean = textForSpeech(text);
  if (!clean) return false;
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(clean);
    const voice = pickVoice(language);
    if (voice) utterance.voice = voice;
    utterance.lang = voice?.lang ?? (language === 'ur' ? 'ur-PK' : 'en-US');
    utterance.rate = language === 'ur' ? 0.92 : 1;
    utterance.pitch = 1;
    activeUtterance = utterance;
    const finish = () => {
      if (activeUtterance === utterance) activeUtterance = null;
      onEnd?.();
    };
    utterance.onend = finish;
    utterance.onerror = finish;
    window.speechSynthesis.speak(utterance);
    return true;
  } catch {
    return false;
  }
}

export function isSpeaking(): boolean {
  if (!speechOutputSupported()) return false;
  return activeUtterance !== null;
}

// Voices load asynchronously in Chrome; warm them up once.
if (typeof window !== 'undefined' && speechOutputSupported()) {
  window.speechSynthesis.getVoices();
  window.speechSynthesis.onvoiceschanged = () => {
    window.speechSynthesis.getVoices();
  };
}
