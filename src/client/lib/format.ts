import type { Language } from '../../shared/types';

const localeFor: Record<Language, string> = {
  en: 'en-PK',
  ur: 'ur-PK',
  roman: 'en-PK',
};

export function formatDateTime(timestamp: number, language: Language): string {
  const date = new Date(timestamp);
  try {
    return new Intl.DateTimeFormat(localeFor[language], {
      day: 'numeric',
      month: 'short',
      hour: 'numeric',
      minute: '2-digit',
      timeZone: 'Asia/Karachi',
    }).format(date);
  } catch {
    return date.toLocaleString();
  }
}

export function formatDate(timestamp: number, language: Language): string {
  const date = new Date(timestamp);
  try {
    return new Intl.DateTimeFormat(localeFor[language], {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      timeZone: 'Asia/Karachi',
    }).format(date);
  } catch {
    return date.toLocaleDateString();
  }
}

export function formatTime(timestamp: number, language: Language): string {
  const date = new Date(timestamp);
  try {
    return new Intl.DateTimeFormat(localeFor[language], {
      hour: 'numeric',
      minute: '2-digit',
      timeZone: 'Asia/Karachi',
    }).format(date);
  } catch {
    return date.toLocaleTimeString();
  }
}

export function relativeDay(timestamp: number, language: Language, todayLabel: string): string {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const target = new Date(timestamp);
  const targetDay = new Date(target.getFullYear(), target.getMonth(), target.getDate()).getTime();
  const diffDays = Math.round((targetDay - today) / (24 * 60 * 60 * 1000));
  if (diffDays === 0) return todayLabel;
  return formatDate(timestamp, language);
}

/** Convert a `YYYY-MM-DD` input value into a timestamp (9:00 AM local time). */
export function dateInputToTimestamp(value: string): number | null {
  if (!value) return null;
  const parsed = Date.parse(`${value}T09:00:00`);
  return Number.isFinite(parsed) ? parsed : null;
}

/** Convert a timestamp into a `YYYY-MM-DD` value for <input type="date">. */
export function timestampToDateInput(timestamp: number | null): string {
  if (!timestamp) return '';
  const date = new Date(timestamp);
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}
