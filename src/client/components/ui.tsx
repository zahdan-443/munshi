import type { ReactNode } from 'react';
import { X } from 'lucide-react';

export function Modal(props: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  closeLabel: string;
}) {
  return (
    <div className="modal-backdrop" role="presentation" onClick={props.onClose}>
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={props.title}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="modal-head">
          <h2>{props.title}</h2>
          <button
            type="button"
            className="icon-btn"
            aria-label={props.closeLabel}
            onClick={props.onClose}
          >
            <X size={20} />
          </button>
        </div>
        <div className="modal-body">{props.children}</div>
      </div>
    </div>
  );
}

export function Field(props: {
  label: string;
  hint?: string;
  children: ReactNode;
  htmlFor?: string;
}) {
  return (
    <label className="field" htmlFor={props.htmlFor}>
      <span className="field-label">{props.label}</span>
      {props.children}
      {props.hint ? <span className="field-hint">{props.hint}</span> : null}
    </label>
  );
}

export function EmptyState(props: { title: string; body?: string; icon?: ReactNode }) {
  return (
    <div className="empty">
      {props.icon ? <div className="empty-icon">{props.icon}</div> : null}
      <p className="empty-title">{props.title}</p>
      {props.body ? <p className="empty-body">{props.body}</p> : null}
    </div>
  );
}

export function Spinner(props: { label?: string }) {
  return (
    <div className="spinner-row" role="status" aria-live="polite">
      <span className="spinner" aria-hidden="true" />
      {props.label ? <span>{props.label}</span> : null}
    </div>
  );
}

export function ErrorBanner(props: { message: string; onDismiss?: () => void }) {
  return (
    <div className="error-banner" role="alert">
      <span>{props.message}</span>
      {props.onDismiss ? (
        <button type="button" className="link-btn" onClick={props.onDismiss}>
          ✕
        </button>
      ) : null}
    </div>
  );
}

export function Badge(props: { children: ReactNode; tone?: 'amber' | 'green' | 'blue' | 'gray' | 'red' }) {
  return <span className={`badge badge-${props.tone ?? 'gray'}`}>{props.children}</span>;
}
