import { CommonActions, StackActions, useFocusEffect } from '@react-navigation/native';
import { useCallback, useRef } from 'react';
import { BackHandler } from 'react-native';

import type { Redemption, Role } from '@/api';
import { go, goHome, navigationRef, replace } from '@/app/navigation/nav';
import { type AppParamList, type RouteName, TAB_ROUTES } from '@/app/navigation/routes';

type ParamsArg<R extends RouteName> = undefined extends AppParamList[R]
  ? [params?: AppParamList[R]]
  : [params: AppParamList[R]];

/**
 * From a full-screen flow back into the tabs (Done → History, Paused → Rewards, ScanError →
 * Help). Pops the root stack back to the existing tab app instead of pushing a second one:
 * in React Navigation 7 a plain `navigate('App')` from a root screen pushes a duplicate.
 */
export function toTab<R extends RouteName>(route: R, ...args: ParamsArg<R>) {
  if (!navigationRef.isReady()) return;
  const tab = TAB_ROUTES[route];
  if (!tab) {
    go(route, ...args);
    return;
  }
  navigationRef.dispatch(
    CommonActions.navigate('App', { screen: tab, params: { screen: route, params: args[0], initial: false } }, { pop: true }),
  );
}

/** Back to a root screen already in the stack (Scan, RedeemScan, DealerScan), or open it in place. */
export function popTo<R extends RouteName>(route: R, ...args: ParamsArg<R>) {
  if (!navigationRef.isReady()) return;
  navigationRef.dispatch(StackActions.popTo(route, args[0] as object | undefined));
}

/** Success / status screens: Android Back goes to the role's Home (build spec §7). */
export function useBackGoesHome() {
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        goHome();
        return true;
      });
      return () => sub.remove();
    }, []),
  );
}

// ------------------------------------------------------------------ redemption state → screen

type RedeemerRoute =
  | 'RedeemWaiting'
  | 'RedeemDone'
  | 'RedeemCancelled'
  | 'RedeemDisputed'
  | 'DealerSettleWaiting'
  | 'DealerSettleDone'
  | 'DealerSettleCancelled';

/** The redeemer's screen for a redemption's current state (one engine, BS §10.2). */
export function redeemerRoute(r: Pick<Redemption, 'kind' | 'state'>): RedeemerRoute {
  const dealer = r.kind === 'D2S';
  switch (r.state) {
    case 'HELD':
    case 'CASH_GIVEN':
      return dealer ? 'DealerSettleWaiting' : 'RedeemWaiting';
    case 'COMPLETED':
      return dealer ? 'DealerSettleDone' : 'RedeemDone';
    case 'CANCELLED_RETURNING':
    case 'RETURNED':
      return dealer ? 'DealerSettleCancelled' : 'RedeemCancelled';
    default:
      return 'RedeemDisputed';
  }
}

type ReceiverRoute =
  | 'DealerRequestDetail'
  | 'DealerCancelNotice'
  | 'DealerReported'
  | 'DistRequestDetail'
  | 'DistCancelNotice'
  | 'DistReported';

/** The receiver's screen (receiver area) for an incoming redemption; completed ones have none. */
export function receiverRoute(r: Pick<Redemption, 'state'>, role: Role): ReceiverRoute | null {
  const dist = role === 'DISTRIBUTOR';
  switch (r.state) {
    case 'HELD':
    case 'CASH_GIVEN':
    case 'RETURNED':
      // ADR-0014: the detail screen shows the handshake and how it ended.
      return dist ? 'DistRequestDetail' : 'DealerRequestDetail';
    case 'CANCELLED_RETURNING':
      return dist ? 'DistCancelNotice' : 'DealerCancelNotice';
    case 'DISPUTED':
    case 'RESOLVED_RECEIVER':
    case 'RESOLVED_REDEEMER':
      return dist ? 'DistReported' : 'DealerReported';
    default:
      return null;
  }
}

/**
 * Navigate once to the redeemer screen for `r` (replace). Waiting screens call it both from the
 * poll (state changed elsewhere) and from their own mutations; the ref stops a double replace.
 */
export function useLeaveTo() {
  const left = useRef(false);
  return useCallback((r: Redemption) => {
    if (left.current) return;
    left.current = true;
    replace(redeemerRoute(r), { id: r.id });
  }, []);
}
