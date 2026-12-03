import { useFocusEffect, useIsFocused } from '@react-navigation/native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler } from 'react-native';

import { now, type RedemptionState } from '@/api';
import { goHome, replace } from '@/app/navigation/nav';

import { RECEIVERS, type ReceiverRole, type ReceiverScreen, screenFor } from './roles';

/** The demo clock (`now()` from @/api), refreshed every `intervalMs` for live countdowns. */
export function useNow(intervalMs = 30_000): Date {
  const [t, setT] = useState<Date>(() => now());
  useEffect(() => {
    const h = setInterval(() => setT(now()), intervalMs);
    return () => clearInterval(h);
  }, [intervalMs]);
  return t;
}

/** Success screens (BUILD_CONVENTIONS §3): Android Back goes to the role's Home. */
export function useBackToHome(enabled = true) {
  useFocusEffect(
    useCallback(() => {
      if (!enabled) return undefined;
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        goHome();
        return true;
      });
      return () => sub.remove();
    }, [enabled]),
  );
}

/** Refetch when the screen comes back into focus (not on the first focus, which fetches anyway). */
export function useRefetchOnFocus(refetch: () => unknown) {
  const first = useRef(true);
  useFocusEffect(
    useCallback(() => {
      if (first.current) {
        first.current = false;
        return;
      }
      void refetch();
    }, [refetch]),
  );
}

/**
 * When a polled redemption moves to a state another receiver screen shows (e.g. the redeemer
 * cancels while the dealer is on RequestDetail), replace this screen with that one. Only while
 * focused, so a screen pushed on top (ReportIssue) is never replaced.
 */
export function useStateRedirect(
  role: ReceiverRole,
  id: string,
  state: RedemptionState | undefined,
  here: ReceiverScreen,
  paused = false,
) {
  const focused = useIsFocused();
  useEffect(() => {
    if (!state || !focused || paused) return;
    const target = screenFor(state);
    if (target === here) return;
    const r = RECEIVERS[role].routes;
    if (target === 'detail') replace(r.detail, { id });
    else if (target === 'cancel') replace(r.cancel, { id });
    else replace(r.reported, { id, fromList: true });
  }, [role, id, state, here, focused, paused]);
}
