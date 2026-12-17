import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  CalendarDays,
  CheckCircle2,
  Circle,
  ClipboardList,
  FileText,
  Phone,
  Plus,
  Trash2,
  Truck,
  UserPlus,
} from 'lucide-react';
import type { Language, Lead, LeadStatus, Note, Task } from '../../shared/types';
import { ApiError, api } from '../lib/api';
import { dateInputToTimestamp, formatDateTime, relativeDay } from '../lib/format';
import { tr } from '../lib/i18n';
import { Badge, EmptyState, ErrorBanner, Spinner } from './ui';

type Tab = 'tasks' | 'notes' | 'leads';

const LEAD_STATUSES: LeadStatus[] = ['new', 'contacted', 'quoted', 'booked', 'delivered', 'lost'];
const STATUS_TONE: Record<LeadStatus, 'gray' | 'blue' | 'amber' | 'green' | 'red'> = {
  new: 'blue',
  contacted: 'gray',
  quoted: 'amber',
  booked: 'amber',
  delivered: 'green',
  lost: 'red',
};

export function DeskView(props: { language: Language; onUnauthorized: () => void; refreshBootstrap: () => void }) {
  const { language } = props;
  const t = (key: string) => tr(language, key);
  const [tab, setTab] = useState<Tab>('tasks');
  const [tasks, setTasks] = useState<Task[]>([]);
  const [notes, setNotes] = useState<Note[]>([]);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);

  // Task form
  const [taskTitle, setTaskTitle] = useState('');
  const [taskNotes, setTaskNotes] = useState('');
  const [taskDue, setTaskDue] = useState('');
  const [taskCategory, setTaskCategory] = useState<Task['category']>('work');
  const [taskPriority, setTaskPriority] = useState<Task['priority']>('normal');

  // Note form
  const [noteTitle, setNoteTitle] = useState('');
  const [noteContent, setNoteContent] = useState('');
  const [noteTags, setNoteTags] = useState('');

  // Lead form
  const [leadName, setLeadName] = useState('');
  const [leadPhone, setLeadPhone] = useState('');
  const [leadOrigin, setLeadOrigin] = useState('');
  const [leadDestination, setLeadDestination] = useState('');
  const [leadGoods, setLeadGoods] = useState('');
  const [leadTonnage, setLeadTonnage] = useState('');
  const [leadFollowUp, setLeadFollowUp] = useState('');
  const [leadStatus, setLeadStatus] = useState<LeadStatus>('new');
  const [leadNotes, setLeadNotes] = useState('');

  const handleError = (err: unknown) => {
    if (err instanceof ApiError && err.status === 401) {
      props.onUnauthorized();
      return;
    }
    setError(err instanceof Error ? err.message : t('chat.error'));
  };

  const loadAll = async () => {
    setLoading(true);
    setError('');
    try {
      const [taskRes, noteRes, leadRes] = await Promise.all([api.tasks(), api.notes(), api.leads()]);
      setTasks(taskRes.tasks);
      setNotes(noteRes.notes);
      setLeads(leadRes.leads);
    } catch (err) {
      handleError(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    setShowForm(false);
    setError('');
  }, [tab]);

  const sortTasks = (list: Task[]) =>
    [...list].sort((a, b) => {
      if (a.status !== b.status) return a.status === 'open' ? -1 : 1;
      if (a.dueAt === null && b.dueAt === null) return b.createdAt - a.createdAt;
      if (a.dueAt === null) return 1;
      if (b.dueAt === null) return -1;
      return a.dueAt - b.dueAt;
    });

  const addTask = async (event: FormEvent) => {
    event.preventDefault();
    if (!taskTitle.trim() || saving) return;
    setSaving(true);
    setError('');
    try {
      const res = await api.createTask({
        title: taskTitle.trim(),
        notes: taskNotes.trim(),
        dueAt: dateInputToTimestamp(taskDue),
        category: taskCategory,
        priority: taskPriority,
      });
      setTasks((prev) => sortTasks([res.task, ...prev]));
      setTaskTitle('');
      setTaskNotes('');
      setTaskDue('');
      setTaskCategory('work');
      setTaskPriority('normal');
      setShowForm(false);
      props.refreshBootstrap();
    } catch (err) {
      handleError(err);
    } finally {
      setSaving(false);
    }
  };

  const toggleTask = async (task: Task) => {
    const nextStatus = task.status === 'open' ? 'done' : 'open';
    try {
      const res = await api.updateTask(task.id, { status: nextStatus });
      setTasks((prev) => sortTasks(prev.map((item) => (item.id === task.id ? res.task : item))));
      props.refreshBootstrap();
    } catch (err) {
      handleError(err);
    }
  };

  const addNote = async (event: FormEvent) => {
    event.preventDefault();
    if (!noteTitle.trim() || !noteContent.trim() || saving) return;
    setSaving(true);
    setError('');
    try {
      const res = await api.createNote({ title: noteTitle.trim(), content: noteContent.trim(), tags: noteTags.trim() });
      setNotes((prev) => [res.note, ...prev]);
      setNoteTitle('');
      setNoteContent('');
      setNoteTags('');
      setShowForm(false);
      props.refreshBootstrap();
    } catch (err) {
      handleError(err);
    } finally {
      setSaving(false);
    }
  };

  const removeNote = async (note: Note) => {
    if (!window.confirm(`${t('common.delete')}: ${note.title}?`)) return;
    try {
      await api.deleteNote(note.id);
      setNotes((prev) => prev.filter((item) => item.id !== note.id));
      props.refreshBootstrap();
    } catch (err) {
      handleError(err);
    }
  };

  const addLead = async (event: FormEvent) => {
    event.preventDefault();
    if (!leadName.trim() || saving) return;
    setSaving(true);
    setError('');
    try {
      const res = await api.createLead({
        name: leadName.trim(),
        phone: leadPhone.trim(),
        origin: leadOrigin.trim(),
        destination: leadDestination.trim(),
        goods: leadGoods.trim(),
        tonnage: leadTonnage.trim(),
        status: leadStatus,
        nextFollowUp: dateInputToTimestamp(leadFollowUp),
        notes: leadNotes.trim(),
      });
      setLeads((prev) => [res.lead, ...prev]);
      setLeadName('');
      setLeadPhone('');
      setLeadOrigin('');
      setLeadDestination('');
      setLeadGoods('');
      setLeadTonnage('');
      setLeadFollowUp('');
      setLeadStatus('new');
      setLeadNotes('');
      setShowForm(false);
      props.refreshBootstrap();
    } catch (err) {
      handleError(err);
    } finally {
      setSaving(false);
    }
  };

  const changeLeadStatus = async (lead: Lead, status: LeadStatus) => {
    try {
      const res = await api.updateLead(lead.id, { status });
      setLeads((prev) => prev.map((item) => (item.id === lead.id ? res.lead : item)));
      props.refreshBootstrap();
    } catch (err) {
      handleError(err);
    }
  };

  const openTasks = useMemo(() => tasks.filter((task) => task.status === 'open').length, [tasks]);
  const activeLeads = useMemo(
    () => leads.filter((lead) => !['delivered', 'lost'].includes(lead.status)).length,
    [leads],
  );

  return (
    <section className="page-view">
      <header className="page-head">
        <div>
          <h1>{t('desk.title')}</h1>
          <p>{t('desk.subtitle')}</p>
        </div>
      </header>

      <div className="tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'tasks'}
          className={`tab ${tab === 'tasks' ? 'active' : ''}`}
          onClick={() => setTab('tasks')}
        >
          <ClipboardList size={17} aria-hidden="true" /> {t('desk.tasks')}
          {openTasks > 0 ? <span className="tab-count">{openTasks}</span> : null}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'notes'}
          className={`tab ${tab === 'notes' ? 'active' : ''}`}
          onClick={() => setTab('notes')}
        >
          <FileText size={17} aria-hidden="true" /> {t('desk.notes')}
          {notes.length > 0 ? <span className="tab-count">{notes.length}</span> : null}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'leads'}
          className={`tab ${tab === 'leads' ? 'active' : ''}`}
          onClick={() => setTab('leads')}
        >
          <Truck size={17} aria-hidden="true" /> {t('desk.leads')}
          {activeLeads > 0 ? <span className="tab-count">{activeLeads}</span> : null}
        </button>
      </div>

      {error ? <ErrorBanner message={error} onDismiss={() => setError('')} /> : null}

      {loading ? (
        <Spinner label={t('common.loading')} />
      ) : (
        <>
          {tab === 'tasks' ? (
            <div className="panel">
              <button
                type="button"
                className="btn btn-primary btn-block"
                onClick={() => setShowForm((v) => !v)}
              >
                <Plus size={18} aria-hidden="true" /> {t('desk.addTask')}
              </button>
              {showForm ? (
                <form className="card form-card" onSubmit={addTask}>
                  <label className="field">
                    <span className="field-label">{t('task.title')}</span>
                    <input
                      value={taskTitle}
                      onChange={(event) => setTaskTitle(event.target.value)}
                      placeholder={t('task.title')}
                      maxLength={240}
                      autoFocus
                    />
                  </label>
                  <label className="field">
                    <span className="field-label">{t('task.notes')}</span>
                    <textarea
                      value={taskNotes}
                      onChange={(event) => setTaskNotes(event.target.value)}
                      rows={2}
                      maxLength={2000}
                    />
                  </label>
                  <div className="form-row">
                    <label className="field">
                      <span className="field-label">{t('task.due')}</span>
                      <input type="date" value={taskDue} onChange={(event) => setTaskDue(event.target.value)} />
                    </label>
                    <label className="field">
                      <span className="field-label">{t('task.category')}</span>
                      <select
                        value={taskCategory}
                        onChange={(event) => setTaskCategory(event.target.value as Task['category'])}
                      >
                        <option value="work">{t('desk.work')}</option>
                        <option value="personal">{t('desk.personal')}</option>
                      </select>
                    </label>
                  </div>
                  <label className="field">
                    <span className="field-label">{t('task.priority')}</span>
                    <select
                      value={taskPriority}
                      onChange={(event) => setTaskPriority(event.target.value as Task['priority'])}
                    >
                      <option value="low">{t('task.low')}</option>
                      <option value="normal">{t('task.normal')}</option>
                      <option value="high">{t('task.high')}</option>
                    </select>
                  </label>
                  <div className="form-actions">
                    <button type="button" className="btn btn-ghost" onClick={() => setShowForm(false)}>
                      {t('common.cancel')}
                    </button>
                    <button type="submit" className="btn btn-primary" disabled={saving || !taskTitle.trim()}>
                      {saving ? t('common.saving') : t('common.save')}
                    </button>
                  </div>
                </form>
              ) : null}

              {tasks.length === 0 ? (
                <EmptyState icon={<ClipboardList size={28} />} title={t('desk.noTasks')} />
              ) : (
                <ul className="item-list">
                  {tasks.map((task) => (
                    <li key={task.id} className={`card item-card ${task.status === 'done' ? 'done' : ''}`}>
                      <button
                        type="button"
                        className="check-btn"
                        aria-label={task.status === 'done' ? t('desk.markOpen') : t('desk.markDone')}
                        onClick={() => toggleTask(task)}
                      >
                        {task.status === 'done' ? (
                          <CheckCircle2 size={22} aria-hidden="true" />
                        ) : (
                          <Circle size={22} aria-hidden="true" />
                        )}
                      </button>
                      <div className="item-main">
                        <p className="item-title">{task.title}</p>
                        {task.notes ? <p className="item-notes">{task.notes}</p> : null}
                        <div className="item-meta">
                          {task.dueAt ? (
                            <span>
                              <CalendarDays size={13} aria-hidden="true" />{' '}
                              {relativeDay(task.dueAt, language, t('time.today'))}
                            </span>
                          ) : null}
                          <Badge tone={task.category === 'personal' ? 'blue' : 'amber'}>
                            {task.category === 'personal' ? t('desk.personal') : t('desk.work')}
                          </Badge>
                          {task.priority === 'high' ? <Badge tone="red">{t('task.high')}</Badge> : null}
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : null}

          {tab === 'notes' ? (
            <div className="panel">
              <button
                type="button"
                className="btn btn-primary btn-block"
                onClick={() => setShowForm((v) => !v)}
              >
                <Plus size={18} aria-hidden="true" /> {t('desk.addNote')}
              </button>
              {showForm ? (
                <form className="card form-card" onSubmit={addNote}>
                  <label className="field">
                    <span className="field-label">{t('note.title')}</span>
                    <input
                      value={noteTitle}
                      onChange={(event) => setNoteTitle(event.target.value)}
                      maxLength={200}
                      autoFocus
                    />
                  </label>
                  <label className="field">
                    <span className="field-label">{t('note.content')}</span>
                    <textarea
                      value={noteContent}
                      onChange={(event) => setNoteContent(event.target.value)}
                      rows={4}
                      maxLength={6000}
                    />
                  </label>
                  <label className="field">
                    <span className="field-label">{t('note.tags')}</span>
                    <input value={noteTags} onChange={(event) => setNoteTags(event.target.value)} maxLength={300} />
                  </label>
                  <div className="form-actions">
                    <button type="button" className="btn btn-ghost" onClick={() => setShowForm(false)}>
                      {t('common.cancel')}
                    </button>
                    <button
                      type="submit"
                      className="btn btn-primary"
                      disabled={saving || !noteTitle.trim() || !noteContent.trim()}
                    >
                      {saving ? t('common.saving') : t('common.save')}
                    </button>
                  </div>
                </form>
              ) : null}

              {notes.length === 0 ? (
                <EmptyState icon={<FileText size={28} />} title={t('desk.noNotes')} />
              ) : (
                <ul className="item-list">
                  {notes.map((note) => (
                    <li key={note.id} className="card item-card note-card">
                      <div className="item-main">
                        <p className="item-title">{note.title}</p>
                        <p className="item-notes preserve-lines">{note.content}</p>
                        <div className="item-meta">
                          <span>{formatDateTime(note.updatedAt, language)}</span>
                          {note.tags
                            ? note.tags
                                .split(',')
                                .map((tag) => tag.trim())
                                .filter(Boolean)
                                .slice(0, 5)
                                .map((tag) => (
                                  <Badge key={tag} tone="gray">
                                    {tag}
                                  </Badge>
                                ))
                            : null}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="icon-btn danger"
                        aria-label={t('common.delete')}
                        onClick={() => removeNote(note)}
                      >
                        <Trash2 size={17} />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : null}

          {tab === 'leads' ? (
            <div className="panel">
              <button
                type="button"
                className="btn btn-primary btn-block"
                onClick={() => setShowForm((v) => !v)}
              >
                <Plus size={18} aria-hidden="true" /> {t('desk.addLead')}
              </button>
              <p className="hint-line">{t('lead.rateHint')}</p>
              {showForm ? (
                <form className="card form-card" onSubmit={addLead}>
                  <div className="form-row">
                    <label className="field">
                      <span className="field-label">{t('lead.name')}</span>
                      <input
                        value={leadName}
                        onChange={(event) => setLeadName(event.target.value)}
                        maxLength={160}
                        autoFocus
                      />
                    </label>
                    <label className="field">
                      <span className="field-label">{t('lead.phone')}</span>
                      <input
                        type="tel"
                        value={leadPhone}
                        onChange={(event) => setLeadPhone(event.target.value)}
                        maxLength={40}
                      />
                    </label>
                  </div>
                  <div className="form-row">
                    <label className="field">
                      <span className="field-label">{t('lead.origin')}</span>
                      <input
                        value={leadOrigin}
                        onChange={(event) => setLeadOrigin(event.target.value)}
                        maxLength={120}
                      />
                    </label>
                    <label className="field">
                      <span className="field-label">{t('lead.destination')}</span>
                      <input
                        value={leadDestination}
                        onChange={(event) => setLeadDestination(event.target.value)}
                        maxLength={120}
                      />
                    </label>
                  </div>
                  <div className="form-row">
                    <label className="field">
                      <span className="field-label">{t('lead.goods')}</span>
                      <input
                        value={leadGoods}
                        onChange={(event) => setLeadGoods(event.target.value)}
                        maxLength={200}
                      />
                    </label>
                    <label className="field">
                      <span className="field-label">{t('lead.tonnage')}</span>
                      <input
                        value={leadTonnage}
                        onChange={(event) => setLeadTonnage(event.target.value)}
                        maxLength={60}
                      />
                    </label>
                  </div>
                  <div className="form-row">
                    <label className="field">
                      <span className="field-label">{t('lead.followUp')}</span>
                      <input
                        type="date"
                        value={leadFollowUp}
                        onChange={(event) => setLeadFollowUp(event.target.value)}
                      />
                    </label>
                    <label className="field">
                      <span className="field-label">{t('lead.status')}</span>
                      <select
                        value={leadStatus}
                        onChange={(event) => setLeadStatus(event.target.value as LeadStatus)}
                      >
                        {LEAD_STATUSES.map((status) => (
                          <option key={status} value={status}>
                            {t(`lead.${status}`)}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <label className="field">
                    <span className="field-label">{t('lead.notes')}</span>
                    <textarea
                      value={leadNotes}
                      onChange={(event) => setLeadNotes(event.target.value)}
                      rows={2}
                      maxLength={2000}
                    />
                  </label>
                  <div className="form-actions">
                    <button type="button" className="btn btn-ghost" onClick={() => setShowForm(false)}>
                      {t('common.cancel')}
                    </button>
                    <button type="submit" className="btn btn-primary" disabled={saving || !leadName.trim()}>
                      {saving ? t('common.saving') : t('common.save')}
                    </button>
                  </div>
                </form>
              ) : null}

              {leads.length === 0 ? (
                <EmptyState icon={<UserPlus size={28} />} title={t('desk.noLeads')} />
              ) : (
                <ul className="item-list">
                  {leads.map((lead) => (
                    <li key={lead.id} className="card item-card lead-card">
                      <div className="item-main">
                        <div className="lead-head">
                          <p className="item-title">{lead.name}</p>
                          <Badge tone={STATUS_TONE[lead.status]}>{t(`lead.${lead.status}`)}</Badge>
                        </div>
                        {lead.origin || lead.destination ? (
                          <p className="lead-route">
                            {[lead.origin, lead.destination].filter(Boolean).join(' → ')}
                          </p>
                        ) : null}
                        <div className="item-meta">
                          {lead.phone ? (
                            <span>
                              <Phone size={13} aria-hidden="true" /> {lead.phone}
                            </span>
                          ) : null}
                          {lead.goods ? <span>{lead.goods}</span> : null}
                          {lead.tonnage ? <span>{lead.tonnage}</span> : null}
                        </div>
                        {lead.notes ? <p className="item-notes">{lead.notes}</p> : null}
                        <div className="lead-controls">
                          <select
                            value={lead.status}
                            aria-label={t('lead.status')}
                            onChange={(event) => changeLeadStatus(lead, event.target.value as LeadStatus)}
                          >
                            {LEAD_STATUSES.map((status) => (
                              <option key={status} value={status}>
                                {t(`lead.${status}`)}
                              </option>
                            ))}
                          </select>
                          {lead.nextFollowUp ? (
                            <span className="followup">
                              <CalendarDays size={13} aria-hidden="true" />{' '}
                              {relativeDay(lead.nextFollowUp, language, t('time.today'))}
                            </span>
                          ) : null}
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}
