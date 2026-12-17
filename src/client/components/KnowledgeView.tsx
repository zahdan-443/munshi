import { useEffect, useState, type FormEvent } from 'react';
import { BookOpen, Plus, Search, Trash2 } from 'lucide-react';
import type { KnowledgeEntry, Language } from '../../shared/types';
import { ApiError, api } from '../lib/api';
import { formatDateTime } from '../lib/format';
import { tr } from '../lib/i18n';
import { Badge, EmptyState, ErrorBanner, Spinner } from './ui';

export function KnowledgeView(props: {
  language: Language;
  onUnauthorized: () => void;
  refreshBootstrap: () => void;
}) {
  const { language } = props;
  const t = (key: string) => tr(language, key);
  const [entries, setEntries] = useState<KnowledgeEntry[]>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [showForm, setShowForm] = useState(false);

  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [tags, setTags] = useState('');

  const handleError = (err: unknown) => {
    if (err instanceof ApiError && err.status === 401) {
      props.onUnauthorized();
      return;
    }
    setError(err instanceof Error ? err.message : t('chat.error'));
  };

  const load = async (q: string) => {
    setLoading(true);
    setError('');
    try {
      const res = await api.knowledge(q.trim() || undefined);
      setEntries(res.knowledge);
    } catch (err) {
      handleError(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load(query);
    }, 350);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  const addEntry = async (event: FormEvent) => {
    event.preventDefault();
    if (!title.trim() || !content.trim() || saving) return;
    setSaving(true);
    setError('');
    try {
      await api.createKnowledge({
        title: title.trim(),
        content: content.trim(),
        tags: tags.trim(),
        source: 'manual',
      });
      setTitle('');
      setContent('');
      setTags('');
      setShowForm(false);
      props.refreshBootstrap();
      await load(query);
    } catch (err) {
      handleError(err);
    } finally {
      setSaving(false);
    }
  };

  const removeEntry = async (entry: KnowledgeEntry) => {
    if (!window.confirm(`${t('common.delete')}: ${entry.title}?`)) return;
    try {
      await api.deleteKnowledge(entry.id);
      setEntries((prev) => prev.filter((item) => item.id !== entry.id));
      props.refreshBootstrap();
    } catch (err) {
      handleError(err);
    }
  };

  return (
    <section className="page-view">
      <header className="page-head">
        <div>
          <h1>{t('knowledge.title')}</h1>
          <p>{t('knowledge.subtitle')}</p>
        </div>
      </header>

      {error ? <ErrorBanner message={error} onDismiss={() => setError('')} /> : null}

      <div className="search-row">
        <div className="search-input">
          <Search size={17} aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t('knowledge.search')}
            aria-label={t('knowledge.search')}
          />
        </div>
        <button type="button" className="btn btn-primary" onClick={() => setShowForm((v) => !v)}>
          <Plus size={17} aria-hidden="true" /> {t('knowledge.add')}
        </button>
      </div>

      {showForm ? (
        <form className="card form-card" onSubmit={addEntry}>
          <label className="field">
            <span className="field-label">{t('knowledge.entryTitle')}</span>
            <input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={200} autoFocus />
          </label>
          <label className="field">
            <span className="field-label">{t('knowledge.entryContent')}</span>
            <textarea
              value={content}
              onChange={(event) => setContent(event.target.value)}
              rows={5}
              maxLength={8000}
            />
          </label>
          <label className="field">
            <span className="field-label">{t('knowledge.tags')}</span>
            <input value={tags} onChange={(event) => setTags(event.target.value)} maxLength={300} />
          </label>
          <p className="hint-line">{t('knowledge.rateNote')}</p>
          <div className="form-actions">
            <button type="button" className="btn btn-ghost" onClick={() => setShowForm(false)}>
              {t('common.cancel')}
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving || !title.trim() || !content.trim()}>
              {saving ? t('common.saving') : t('common.save')}
            </button>
          </div>
        </form>
      ) : null}

      {loading && entries.length === 0 ? (
        <Spinner label={t('common.loading')} />
      ) : entries.length === 0 ? (
        <EmptyState icon={<BookOpen size={28} />} title={t('knowledge.noEntries')} />
      ) : (
        <ul className="item-list">
          {entries.map((entry) => (
            <li key={entry.id} className="card knowledge-card">
              <div className="knowledge-head">
                <h3>{entry.title}</h3>
                <div className="knowledge-head-right">
                  <Badge tone={entry.source === 'website' ? 'blue' : entry.source === 'manual' ? 'amber' : 'gray'}>
                    {entry.source}
                  </Badge>
                  <button
                    type="button"
                    className="icon-btn danger"
                    aria-label={t('common.delete')}
                    onClick={() => removeEntry(entry)}
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              </div>
              <p className="knowledge-content">{entry.content}</p>
              <div className="item-meta">
                {entry.tags
                  ? entry.tags
                      .split(',')
                      .map((tag) => tag.trim())
                      .filter(Boolean)
                      .slice(0, 6)
                      .map((tag) => (
                        <Badge key={tag} tone="gray">
                          {tag}
                        </Badge>
                      ))
                  : null}
                <span>{formatDateTime(entry.updatedAt, language)}</span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
