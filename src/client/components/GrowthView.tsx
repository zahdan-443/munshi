import { useEffect, useState, type FormEvent } from 'react';
import { Check, Copy, Lightbulb, Megaphone, Plus, Sparkles } from 'lucide-react';
import type { Draft, Language } from '../../shared/types';
import { ApiError, api } from '../lib/api';
import { copyText, formatDateTime } from '../lib/format';
import { tr } from '../lib/i18n';
import { Badge, EmptyState, ErrorBanner, Spinner } from './ui';

const PLATFORMS = ['general', 'facebook', 'instagram', 'youtube', 'seo', 'whatsapp'];

const IDEAS_PROMPT: Record<Language, string> = {
  en: 'Give me 3 practical growth ideas for Warraich Goods Transport this week. For each, include the goal, the action, and a short draft I can post or send. Remember: never suggest a rate.',
  ur: 'اس ہفتے وڑائچ گڈز ٹرانسپورٹ کی ترقی کے لیے 3 عملی آئیڈیاز دیں۔ ہر آئیڈیا کا مقصد، اقدام اور ایک مختصر ڈرافٹ لکھیں۔ یاد رہے: کرایہ کبھی تجویز نہ کریں۔',
  roman: 'Is hafte Warraich Goods Transport ki growth ke liye 3 practical ideas dein. Har idea ka goal, action aur ek chhota draft likhein. Yaad rahe: rate kabhi suggest na karein.',
};

const PLATFORM_LABEL: Record<string, string> = {
  general: 'General',
  facebook: 'Facebook',
  instagram: 'Instagram',
  youtube: 'YouTube',
  seo: 'SEO / Website',
  whatsapp: 'WhatsApp',
};

export function GrowthView(props: {
  language: Language;
  onAskMunshi: (prompt: string) => void;
  onUnauthorized: () => void;
  refreshBootstrap: () => void;
}) {
  const { language } = props;
  const t = (key: string) => tr(language, key);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [platform, setPlatform] = useState('facebook');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [draftLanguage, setDraftLanguage] = useState<Language>(language);

  const handleError = (err: unknown) => {
    if (err instanceof ApiError && err.status === 401) {
      props.onUnauthorized();
      return;
    }
    setError(err instanceof Error ? err.message : t('chat.error'));
  };

  useEffect(() => {
    api
      .drafts()
      .then((res) => setDrafts(res.drafts))
      .catch(handleError)
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const addDraft = async (event: FormEvent) => {
    event.preventDefault();
    if (!title.trim() || !body.trim() || saving) return;
    setSaving(true);
    setError('');
    try {
      const res = await api.createDraft({
        platform,
        title: title.trim(),
        body: body.trim(),
        language: draftLanguage,
        status: 'draft',
      });
      setDrafts((prev) => [res.draft, ...prev]);
      setTitle('');
      setBody('');
      setShowForm(false);
      props.refreshBootstrap();
    } catch (err) {
      handleError(err);
    } finally {
      setSaving(false);
    }
  };

  const changeStatus = async (draft: Draft, status: Draft['status']) => {
    try {
      const res = await api.updateDraft(draft.id, { status });
      setDrafts((prev) => prev.map((item) => (item.id === draft.id ? res.draft : item)));
      props.refreshBootstrap();
    } catch (err) {
      handleError(err);
    }
  };

  const copyDraft = async (draft: Draft) => {
    const ok = await copyText(draft.body);
    if (ok) {
      setCopiedId(draft.id);
      window.setTimeout(() => setCopiedId((current) => (current === draft.id ? null : current)), 1600);
    }
  };

  return (
    <section className="page-view">
      <header className="page-head">
        <div>
          <h1>{t('growth.title')}</h1>
          <p>{t('growth.subtitle')}</p>
        </div>
      </header>

      {error ? <ErrorBanner message={error} onDismiss={() => setError('')} /> : null}

      <div className="action-row">
        <button type="button" className="btn btn-primary" onClick={() => props.onAskMunshi(IDEAS_PROMPT[language])}>
          <Lightbulb size={17} aria-hidden="true" /> {t('growth.ideas')}
        </button>
        <button type="button" className="btn btn-outline" onClick={() => setShowForm((v) => !v)}>
          <Plus size={17} aria-hidden="true" /> {t('growth.newDraft')}
        </button>
      </div>

      {showForm ? (
        <form className="card form-card" onSubmit={addDraft}>
          <div className="form-row">
            <label className="field">
              <span className="field-label">{t('draft.platform')}</span>
              <select value={platform} onChange={(event) => setPlatform(event.target.value)}>
                {PLATFORMS.map((item) => (
                  <option key={item} value={item}>
                    {PLATFORM_LABEL[item] ?? item}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="field-label">{t('draft.language')}</span>
              <select
                value={draftLanguage}
                onChange={(event) => setDraftLanguage(event.target.value as Language)}
              >
                <option value="en">{t('lang.en')}</option>
                <option value="ur">{t('lang.ur')}</option>
                <option value="roman">{t('lang.roman')}</option>
              </select>
            </label>
          </div>
          <label className="field">
            <span className="field-label">{t('draft.title')}</span>
            <input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={240} autoFocus />
          </label>
          <label className="field">
            <span className="field-label">{t('draft.body')}</span>
            <textarea value={body} onChange={(event) => setBody(event.target.value)} rows={6} maxLength={8000} />
          </label>
          <div className="form-actions">
            <button type="button" className="btn btn-ghost" onClick={() => setShowForm(false)}>
              {t('common.cancel')}
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving || !title.trim() || !body.trim()}>
              {saving ? t('common.saving') : t('common.save')}
            </button>
          </div>
        </form>
      ) : null}

      {loading ? (
        <Spinner label={t('common.loading')} />
      ) : drafts.length === 0 ? (
        <EmptyState icon={<Megaphone size={28} />} title={t('growth.noDrafts')} />
      ) : (
        <ul className="item-list">
          {drafts.map((draft) => (
            <li key={draft.id} className="card draft-card">
              <div className="draft-head">
                <div className="draft-badges">
                  <Badge tone="amber">
                    <Sparkles size={12} aria-hidden="true" /> {PLATFORM_LABEL[draft.platform] ?? draft.platform}
                  </Badge>
                  <Badge tone="gray">{t(`lang.${draft.language}`)}</Badge>
                </div>
                <button
                  type="button"
                  className="btn btn-small btn-outline"
                  onClick={() => copyDraft(draft)}
                  aria-label={t('draft.copy')}
                >
                  {copiedId === draft.id ? <Check size={15} /> : <Copy size={15} />}
                  {copiedId === draft.id ? t('common.copied') : t('draft.copy')}
                </button>
              </div>
              <h3 className="draft-title">{draft.title}</h3>
              <p className="draft-body">{draft.body}</p>
              <div className="draft-foot">
                <span className="muted">{formatDateTime(draft.updatedAt, language)}</span>
                <label className="inline-select">
                  <span className="sr-only">{t('draft.status')}</span>
                  <select
                    value={draft.status}
                    onChange={(event) => changeStatus(draft, event.target.value as Draft['status'])}
                  >
                    <option value="draft">{t('draft.statusDraft')}</option>
                    <option value="ready">{t('draft.statusReady')}</option>
                    <option value="published">{t('draft.statusPublished')}</option>
                  </select>
                </label>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
