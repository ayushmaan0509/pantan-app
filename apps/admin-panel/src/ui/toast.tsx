/**
 * Toasts: short messages in the top-right corner after an action (ADR-0014 §6, "a success message
 * after every admin action"). One provider at the root; any component calls `useToast()`.
 *
 * - success and info go away after 5 s, errors after 8 s, warnings after 10 s.
 * - Hovering a toast pauses its countdown; the × closes it at once.
 * - At most four are shown; a fifth pushes out the oldest.
 *
 * The countdown is the thin bar's CSS animation: it ends, the toast closes. Pausing is
 * `animation-play-state`, so there are no timers to keep in step.
 */
import { createContext, type ReactNode, useCallback, useContext, useMemo, useRef, useState } from 'react';

import { errorText } from '@/api/client';

import { Icon, type IconName } from './icons';

export type ToastTone = 'success' | 'error' | 'warning' | 'info';

type ToastItem = { id: number; tone: ToastTone; title: string; text?: ReactNode; ms: number };

export type ToastApi = {
  /** A finished action. `detail` is an optional second line. */
  success: (title: string, detail?: ReactNode) => void;
  /** An ApiError, an Error or a plain message. */
  error: (e: unknown, title?: string) => void;
  /** Done, but with something to know (e.g. an old file couldn't be deleted). */
  warning: (title: string, detail?: ReactNode) => void;
  info: (title: string, detail?: ReactNode) => void;
};

const DURATION: Record<ToastTone, number> = { success: 5000, info: 5000, error: 8000, warning: 10000 };
const ICON: Record<ToastTone, IconName> = { success: 'check', info: 'info', error: 'alert', warning: 'dispute' };
const MAX = 4;

const Ctx = createContext<ToastApi | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const next = useRef(1);

  const close = useCallback((id: number) => setItems((all) => all.filter((t) => t.id !== id)), []);
  const push = useCallback((tone: ToastTone, title: string, text?: ReactNode) => {
    const id = next.current++;
    setItems((all) => [...all, { id, tone, title, text, ms: DURATION[tone] }].slice(-MAX));
  }, []);

  const api = useMemo<ToastApi>(
    () => ({
      success: (title, detail) => push('success', title, detail),
      info: (title, detail) => push('info', title, detail),
      warning: (title, detail) => push('warning', title, detail),
      error: (e, title) =>
        typeof e === 'string' ? push('error', title ?? e, title ? e : undefined) : push('error', title ?? "That didn't work", errorText(e)),
    }),
    [push],
  );

  return (
    <Ctx.Provider value={api}>
      {children}
      <div className="toasts" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={`toast toast-${t.tone}`} role={t.tone === 'error' ? 'alert' : 'status'}>
            <span className="toast-icon">
              <Icon name={ICON[t.tone]} />
            </span>
            <div className="toast-body">
              <div className="toast-title">{t.title}</div>
              {t.text ? <div className="toast-text">{t.text}</div> : null}
            </div>
            <button type="button" className="toast-close" onClick={() => close(t.id)} aria-label="Close">
              <Icon name="close" />
            </button>
            <span className="toast-bar" style={{ animationDuration: `${t.ms}ms` }} onAnimationEnd={() => close(t.id)} />
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}

export function useToast(): ToastApi {
  const v = useContext(Ctx);
  if (!v) throw new Error('useToast outside ToastProvider');
  return v;
}
