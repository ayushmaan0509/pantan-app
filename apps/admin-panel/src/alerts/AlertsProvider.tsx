/**
 * The alarm for new requests (ADR-0014 §6).
 *
 * While an admin is signed in, this asks `admin_alerts_since` every 20 seconds what's new: distributor
 * claims, distributor applications, dealer and electrician approval requests, and disputes. Following
 * the contract (supabase/CONTRACT-0014.md §7):
 * - the first call has no `since`, so it only fetches the server's clock and today's counts;
 * - each later call passes the previous answer's `serverTime`;
 * - answers repeat the 10 seconds before `since`, so ids already shown are skipped.
 *
 * Anything new raises the pop-up (AlarmModal), which stays until it's dismissed or opened, plays a
 * chime, flashes the tab title, and shows a browser notification when the tab isn't in front and
 * the admin has allowed them. The lists the new items belong to are refreshed.
 *
 * `counts` also feeds the sidebar's red badges.
 *
 * Usage limits: the operation allows 6 calls a minute; this makes 3. After an admin action it polls
 * sooner, so the badges catch up, but never twice within 12 seconds. A RATE_LIMITED answer (several
 * panel tabs open, say) waits as long as the server asks.
 */
import { useQueryClient } from '@tanstack/react-query';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { ApiError } from '@/api/client';
import { adminApi } from '@/api/ops';
import type { AlertCounts, AlertItem, AlertsSince, AlertType } from '@/api/types';

import { AlarmModal } from './AlarmModal';
import { playChime, unlockAudio } from './sound';

const POLL_MS = 20_000;
/** The soonest a poll may follow the previous one. */
const MIN_GAP_MS = 12_000;
/** After an admin action, poll this soon (if the gap allows). */
const AFTER_ACTION_MS = 2_000;
/** Ids remembered to skip repeats; the overlap is only 10 seconds, so this is plenty. */
const SEEN_MAX = 500;
const SOUND_KEY = 'pantan-admin-alarm-sound';

export type Permission = NotificationPermission | 'unsupported';

type Alerts = {
  /** What's waiting now; null until the first answer. */
  counts: AlertCounts | null;
  /** New items not yet dismissed or opened, claims first. */
  pending: AlertItem[];
  /** Closes the pop-up and stops the tab title flashing. */
  acknowledge: () => void;
  permission: Permission;
  /** Asks the browser for permission to show notifications. Call it from a click. */
  askPermission: () => void;
  soundOn: boolean;
  setSoundOn: (on: boolean) => void;
};

const Ctx = createContext<Alerts | null>(null);

/** Where each kind of item is handled in the panel. */
export function alertPath(type: AlertType): string {
  switch (type) {
    case 'CLAIM':
      return '/claims';
    case 'APPLICATION':
      return '/applications';
    case 'DEALER_REQUEST':
      return '/approval-requests?who=dealers';
    case 'ELECTRICIAN_REQUEST':
      return '/approval-requests?who=electricians';
    case 'DISPUTE':
      return '/disputes';
  }
}

/** The list queries each kind of item appears in (keys start with the operation name). */
const LISTS: Record<AlertType, string> = {
  CLAIM: 'admin_list_claims',
  APPLICATION: 'admin_list_applications',
  DEALER_REQUEST: 'admin_list_dealer_requests',
  ELECTRICIAN_REQUEST: 'admin_list_electrician_requests',
  DISPUTE: 'admin_list_disputes',
};

/** Claims first (Pantan pays them), then newest first. */
function byUrgency(a: AlertItem, b: AlertItem): number {
  const ca = a.type === 'CLAIM' ? 0 : 1;
  const cb = b.type === 'CLAIM' ? 0 : 1;
  return ca - cb || b.createdAt.localeCompare(a.createdAt);
}

function sameCounts(a: AlertCounts | null, b: AlertCounts): boolean {
  return (
    !!a &&
    a.claims === b.claims &&
    a.applications === b.applications &&
    a.dealerRequests === b.dealerRequests &&
    a.electricianRequests === b.electricianRequests &&
    a.disputes === b.disputes
  );
}

function readSoundPref(): boolean {
  try {
    return localStorage.getItem(SOUND_KEY) !== 'off';
  } catch {
    return true;
  }
}

function initialPermission(): Permission {
  return typeof Notification === 'undefined' ? 'unsupported' : Notification.permission;
}

export function AlertsProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [counts, setCounts] = useState<AlertCounts | null>(null);
  const [pending, setPending] = useState<AlertItem[]>([]);
  const [permission, setPermission] = useState<Permission>(initialPermission);
  const [soundOn, setSoundState] = useState(readSoundPref);

  const since = useRef<string | undefined>(undefined);
  const seen = useRef(new Set<string>());
  const countsRef = useRef<AlertCounts | null>(null);
  const soundRef = useRef(soundOn);
  const navigateRef = useRef(navigate);
  useEffect(() => {
    soundRef.current = soundOn;
    navigateRef.current = navigate;
  }, [soundOn, navigate]);
  // The poll loop's controls, so an admin action can bring the next poll forward.
  const pollSoon = useRef<() => void>(() => {});

  const setSoundOn = useCallback((on: boolean) => {
    setSoundState(on);
    try {
      localStorage.setItem(SOUND_KEY, on ? 'on' : 'off');
    } catch {
      // Private mode: the choice lasts until the tab closes.
    }
    if (on) {
      unlockAudio();
      playChime();
    }
  }, []);

  const askPermission = useCallback(() => {
    if (typeof Notification === 'undefined') return;
    void Notification.requestPermission().then(setPermission);
  }, []);

  const acknowledge = useCallback(() => setPending([]), []);

  // Sound needs a click or key press on the page first.
  useEffect(() => {
    const unlock = () => unlockAudio();
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  // The poll loop.
  useEffect(() => {
    let stopped = false;
    let timer: number | undefined;
    let busy = false;
    let lastAt = 0;

    const handle = (r: AlertsSince) => {
      if (!sameCounts(countsRef.current, r.counts)) {
        if (countsRef.current) void qc.invalidateQueries({ queryKey: ['admin_dashboard'] });
        countsRef.current = r.counts;
        setCounts(r.counts);
      }
      const fresh = r.items.filter((i) => !seen.current.has(i.id));
      if (fresh.length === 0) return;
      for (const i of fresh) seen.current.add(i.id);
      if (seen.current.size > SEEN_MAX) seen.current = new Set([...seen.current].slice(-SEEN_MAX / 2));

      setPending((old) => [...fresh, ...old.filter((o) => !fresh.some((f) => f.id === o.id))].sort(byUrgency).slice(0, 50));
      for (const type of new Set(fresh.map((i) => i.type))) void qc.invalidateQueries({ queryKey: [LISTS[type]] });
      void qc.invalidateQueries({ queryKey: ['admin_dashboard'] });

      const urgent = fresh.some((i) => i.type === 'CLAIM');
      if (soundRef.current) playChime(urgent);
      notifyBrowser(fresh, (item) => {
        navigateRef.current(alertPath(item.type));
        setPending([]);
      });
    };

    const schedule = (ms: number) => {
      window.clearTimeout(timer);
      if (!stopped) timer = window.setTimeout(() => void tick(), ms);
    };

    const tick = async () => {
      if (busy || stopped) return;
      busy = true;
      lastAt = Date.now();
      let wait = POLL_MS;
      try {
        const r = await adminApi.alertsSince(since.current ? { since: since.current } : {});
        if (stopped) return;
        since.current = r.serverTime;
        handle(r);
      } catch (e) {
        if (e instanceof ApiError && e.code === 'RATE_LIMITED') {
          wait = Math.max(POLL_MS, (e.retryAfterSec ?? 60) * 1000);
        } else if (e instanceof ApiError && e.code === 'VALIDATION') {
          // A `since` the server can't read: start again from its clock.
          since.current = undefined;
        }
        // Anything else (offline, say): try again at the next poll.
      } finally {
        busy = false;
      }
      schedule(wait);
    };

    pollSoon.current = () => {
      if (stopped || busy) return;
      schedule(Math.max(AFTER_ACTION_MS, lastAt + MIN_GAP_MS - Date.now()));
    };

    void tick();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      pollSoon.current = () => {};
    };
  }, [qc]);

  // After any admin action succeeds, poll sooner so the badges catch up.
  useEffect(
    () =>
      qc.getMutationCache().subscribe((event) => {
        if (event.type === 'updated' && event.action.type === 'success') pollSoon.current();
      }),
    [qc],
  );

  // Flash the tab title while something new is waiting to be seen.
  const waiting = pending.length;
  useEffect(() => {
    if (waiting === 0) return;
    const base = document.title;
    const flash = `(${waiting}) New ${waiting === 1 ? 'request' : 'requests'}! · Pantan Admin`;
    let on = true;
    document.title = flash;
    const id = window.setInterval(() => {
      on = !on;
      document.title = on ? flash : base;
    }, 1000);
    return () => {
      window.clearInterval(id);
      document.title = base;
    };
  }, [waiting]);

  const value = useMemo<Alerts>(
    () => ({ counts, pending, acknowledge, permission, askPermission, soundOn, setSoundOn }),
    [counts, pending, acknowledge, permission, askPermission, soundOn, setSoundOn],
  );

  return (
    <Ctx.Provider value={value}>
      {children}
      <AlarmModal
        items={pending}
        permission={permission}
        onOpen={(item) => {
          acknowledge();
          navigate(alertPath(item.type));
        }}
        onOpenUser={(item) => {
          acknowledge();
          navigate(`/users/${item.uid}`);
        }}
        onDismiss={acknowledge}
        onAskPermission={askPermission}
      />
    </Ctx.Provider>
  );
}

/** A browser notification for new items, only when the panel isn't the tab in front. */
function notifyBrowser(items: AlertItem[], open: (item: AlertItem) => void) {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  if (document.visibilityState === 'visible' && document.hasFocus()) return;
  const sorted = [...items].sort(byUrgency);
  const first = sorted[0];
  const title = sorted.length === 1 ? `${first.title}: Pantan Admin` : `${sorted.length} new requests: Pantan Admin`;
  const body =
    sorted.length === 1
      ? [first.who, first.detail].filter(Boolean).join(' · ')
      : sorted
          .slice(0, 4)
          .map((i) => `${i.title}: ${i.who}`)
          .join('\n');
  try {
    const n = new Notification(title, { body, tag: 'pantan-admin-alarm', requireInteraction: sorted.some((i) => i.type === 'CLAIM') });
    n.onclick = () => {
      window.focus();
      open(first);
      n.close();
    };
  } catch {
    // Some browsers only allow notifications from a service worker; the pop-up still shows.
  }
}

export function useAlerts(): Alerts {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAlerts outside AlertsProvider');
  return v;
}
