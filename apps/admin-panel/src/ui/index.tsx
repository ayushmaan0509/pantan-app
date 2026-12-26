/**
 * The panel's small UI kit. Pages build from these and the classes in styles.css; add a new
 * shared piece here rather than restyling inside a page.
 */
import { type ReactNode, useEffect, useRef, useState } from 'react';

import { errorText } from '@/api/client';
import { signed } from '@/lib/format';

import { Icon } from './icons';

export { Icon, type IconName } from './icons';
export { ToastProvider, useToast, type ToastApi } from './toast';

// ------------------------------------------------------------------ layout

export function PageHeader({ title, subtitle, actions, eyebrow }: { title: string; subtitle?: ReactNode; actions?: ReactNode; eyebrow?: string }) {
  return (
    <header className="page-header">
      <div>
        {eyebrow ? <p className="page-eyebrow">{eyebrow}</p> : null}
        <h1>{title}</h1>
        {subtitle ? <p className="muted page-subtitle">{subtitle}</p> : null}
      </div>
      {actions ? <div className="row gap">{actions}</div> : null}
    </header>
  );
}

export function Card({ title, actions, children }: { title?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return (
    <section className="card">
      {title || actions ? (
        <div className="card-head">
          {title ? <h2>{title}</h2> : <span />}
          {actions}
        </div>
      ) : null}
      {children}
    </section>
  );
}

/** A dashboard number tile. */
export function Stat({ label, value, hint, tone }: { label: string; value: ReactNode; hint?: ReactNode; tone?: Tone }) {
  return (
    <div className={`stat ${tone ? `tone-${tone}` : ''}`}>
      <div className="stat-label">{label}</div>
      <div className="stat-value">{value}</div>
      {hint ? <div className="stat-hint">{hint}</div> : null}
    </div>
  );
}

/** Label/value pairs, e.g. an applicant's details. */
export function Details({ rows }: { rows: [label: string, value: ReactNode][] }) {
  return (
    <dl className="details">
      {rows.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v ?? '—'}</dd>
        </div>
      ))}
    </dl>
  );
}

// ------------------------------------------------------------------ controls

type ButtonProps = {
  children: ReactNode;
  onClick?: () => void;
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
  type?: 'button' | 'submit';
  disabled?: boolean;
  loading?: boolean;
  small?: boolean;
  title?: string;
};

export function Button({ children, onClick, variant = 'secondary', type = 'button', disabled, loading, small, title }: ButtonProps) {
  return (
    <button
      type={type}
      className={`btn btn-${variant}${small ? ' btn-small' : ''}`}
      onClick={onClick}
      disabled={disabled || loading}
      title={title}
    >
      {loading ? <Spinner small /> : null}
      {children}
    </button>
  );
}

type FieldProps = {
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: 'text' | 'number' | 'email' | 'password' | 'search' | 'date';
  placeholder?: string;
  hint?: ReactNode;
  error?: string;
  maxLength?: number;
  required?: boolean;
  autoFocus?: boolean;
  multiline?: boolean;
  /** Visible lines of a multiline box (default 3). */
  rows?: number;
  /** e.g. "off" for a type-to-confirm box. Also turns spell-checking off. */
  autoComplete?: string;
};

export function Field({ label, value, onChange, type = 'text', placeholder, hint, error, maxLength, required, autoFocus, multiline, rows = 3, autoComplete }: FieldProps) {
  return (
    <label className="field">
      <span className="field-label">
        {label}
        {required ? <span className="req"> *</span> : null}
      </span>
      {multiline ? (
        <textarea value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} maxLength={maxLength} rows={rows} autoFocus={autoFocus} />
      ) : (
        <input
          type={type}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          maxLength={maxLength}
          autoFocus={autoFocus}
          autoComplete={autoComplete}
          spellCheck={autoComplete ? false : undefined}
        />
      )}
      {error ? <span className="field-error">{error}</span> : hint ? <span className="field-hint">{hint}</span> : null}
    </label>
  );
}

export function Select<T extends string>({
  label,
  value,
  onChange,
  options,
}: {
  label?: string;
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string }[];
}) {
  const select = (
    <select value={value} onChange={(e) => onChange(e.target.value as T)}>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
  return label ? (
    <label className="field">
      <span className="field-label">{label}</span>
      {select}
    </label>
  ) : (
    select
  );
}

/** An on/off switch. `label` names it for screen readers when no visible text does. */
export function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (next: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      title={label}
      className={checked ? 'toggle toggle-on' : 'toggle'}
      disabled={disabled}
      onClick={() => onChange(!checked)}
    >
      <span className="toggle-knob" />
    </button>
  );
}

/** A labelled on/off row for forms: the switch, then what on and off mean. */
export function ToggleField({ label, checked, onChange, on, off }: { label: string; checked: boolean; onChange: (next: boolean) => void; on: string; off: string }) {
  return (
    <div className="field toggle-field">
      <span className="field-label">{label}</span>
      <span className="row gap">
        <Toggle checked={checked} onChange={onChange} label={label} />
        <span className={checked ? 'toggle-text' : 'toggle-text toggle-text-off'}>{checked ? on : off}</span>
      </span>
    </div>
  );
}

/**
 * Choose a file by clicking or dropping it. `onPick` gets the file; checking it is the caller's job.
 * Picking the same file again still fires.
 */
export function FilePick({ label, accept, title, hint, onPick, disabled }: { label: string; accept: string; title: string; hint: ReactNode; onPick: (file: File) => void; disabled?: boolean }) {
  const [over, setOver] = useState(false);
  return (
    <div className="field">
      <span className="field-label">{label}</span>
      <label
        className={`filepick${over ? ' filepick-over' : ''}${disabled ? ' filepick-disabled' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          const f = e.dataTransfer.files[0];
          if (f && !disabled) onPick(f);
        }}
      >
        <input
          type="file"
          accept={accept}
          disabled={disabled}
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) onPick(f);
          }}
        />
        <span className="filepick-icon">
          <Icon name="upload" />
        </span>
        <span className="filepick-text">
          <strong>{title}</strong>
          <small>{hint}</small>
        </span>
      </label>
    </div>
  );
}

/** `ids` with the one at `index` moved up (-1) or down (+1). */
export function reordered(ids: string[], index: number, by: -1 | 1): string[] {
  const next = [...ids];
  [next[index], next[index + by]] = [next[index + by], next[index]];
  return next;
}

/** Up and down buttons for putting a list in order. */
export function OrderButtons({ name, first, last, busy, onMove }: { name: string; first: boolean; last: boolean; busy?: boolean; onMove: (by: -1 | 1) => void }) {
  return (
    <span className="order-btns">
      <button type="button" className="icon-btn order-btn" disabled={first || busy} onClick={() => onMove(-1)} aria-label={`Move ${name} up`} title="Move up">
        <Icon name="up" />
      </button>
      <button type="button" className="icon-btn order-btn" disabled={last || busy} onClick={() => onMove(1)} aria-label={`Move ${name} down`} title="Move down">
        <Icon name="down" />
      </button>
    </span>
  );
}

/** Status filter tabs above a list. `count` shows a red number beside the label when above 0. */
export function Tabs<T extends string>({
  value,
  onChange,
  tabs,
}: {
  value: T;
  onChange: (v: T) => void;
  tabs: { value: T; label: ReactNode; count?: number }[];
}) {
  return (
    <div className="tabs" role="tablist">
      {tabs.map((t) => (
        <button key={t.value} type="button" role="tab" aria-selected={t.value === value} className={t.value === value ? 'tab active' : 'tab'} onClick={() => onChange(t.value)}>
          {t.label}
          {t.count ? <CountBadge count={t.count} /> : null}
        </button>
      ))}
    </div>
  );
}

/** A small red count, e.g. waiting items beside a nav link or a tab. Hidden at 0. */
export function CountBadge({ count, title }: { count: number; title?: string }) {
  if (count <= 0) return null;
  return (
    <span className="count-badge" title={title}>
      {count > 99 ? '99+' : count}
    </span>
  );
}

// ------------------------------------------------------------------ data display

/** `ink` is a dark badge, for closed accounts. */
export type Tone = 'neutral' | 'green' | 'amber' | 'red' | 'blue' | 'ink';

export function Badge({ children, tone = 'neutral', title }: { children: ReactNode; tone?: Tone; title?: string }) {
  return (
    <span className={`badge tone-${tone}`} title={title}>
      {children}
    </span>
  );
}

/** Points moved: "+120" in green, "−50" in red. */
export function Delta({ points }: { points: number }) {
  return <span className={points > 0 ? 'pts-plus' : points < 0 ? 'pts-minus' : 'pts-zero'}>{signed(points)}</span>;
}

export type Column<T> = {
  header: string;
  cell: (row: T) => ReactNode;
  align?: 'left' | 'right';
  width?: string;
};

export function Table<T>({ rows, columns, rowKey, onRowClick, empty }: { rows: T[]; columns: Column<T>[]; rowKey: (row: T) => string; onRowClick?: (row: T) => void; empty?: ReactNode }) {
  if (rows.length === 0) return <Empty>{empty ?? 'Nothing here.'}</Empty>;
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.header} style={{ textAlign: c.align ?? 'left', width: c.width }}>
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={rowKey(r)} onClick={onRowClick ? () => onRowClick(r) : undefined} className={onRowClick ? 'clickable' : undefined}>
              {columns.map((c) => (
                <td key={c.header} style={{ textAlign: c.align ?? 'left' }}>
                  {c.cell(r)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** "Load more" under a paged list. */
export function LoadMore({ hasMore, loading, onClick }: { hasMore: boolean; loading: boolean; onClick: () => void }) {
  if (!hasMore) return null;
  return (
    <div className="load-more">
      <Button onClick={onClick} loading={loading}>
        Load more
      </Button>
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}

export function Spinner({ small }: { small?: boolean }) {
  return <span className={small ? 'spinner spinner-small' : 'spinner'} aria-label="Loading" />;
}

export function Loading() {
  return (
    <div className="loading">
      <Spinner /> Loading…
    </div>
  );
}

/** Shows an ApiError (or any error) as a red banner, with an optional retry. */
export function ErrorBanner({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  if (!error) return null;
  return (
    <div className="banner banner-error" role="alert">
      <span>{errorText(error)}</span>
      {onRetry ? (
        <Button small variant="ghost" onClick={onRetry}>
          Retry
        </Button>
      ) : null}
    </div>
  );
}

export function Notice({ children, tone = 'blue' }: { children: ReactNode; tone?: Tone }) {
  return <div className={`banner tone-${tone}`}>{children}</div>;
}

// ------------------------------------------------------------------ dialog

/**
 * A modal for confirming an action or collecting its inputs. Put the form fields in
 * `children`; `footer` holds the buttons. Escape and the backdrop close it. `danger` gives it a red
 * heading band, for actions that can't be undone.
 */
export function Dialog({
  open,
  title,
  onClose,
  children,
  footer,
  wide,
  danger,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
  danger?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  const cls = ['dialog', wide ? 'dialog-wide' : '', danger ? 'dialog-danger' : ''].filter(Boolean).join(' ');
  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={cls} role="dialog" aria-modal="true" aria-label={title} ref={ref}>
        <div className="dialog-head">
          <h2>
            {danger ? <Icon name="alert" /> : null}
            {title}
          </h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>
        <div className="dialog-body">{children}</div>
        {footer ? <div className="dialog-foot">{footer}</div> : null}
      </div>
    </div>
  );
}
