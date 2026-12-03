import { CommonActions, createNavigationContainerRef, StackActions } from '@react-navigation/native';

import type { DeepLink, Role } from '@/api';
import { useSession } from '@/store/session';

import { type AppParamList, ROLE_ROUTES, ROUTE_ALIASES, type RouteName, TAB_ROUTES } from './routes';

/**
 * Navigation from anywhere, including non-component code (notifications, demo panel).
 * Screens may still use `useNavigation()` for back/pop; use these for going *to* a route,
 * because they know which tab stack a route lives in.
 */
export const navigationRef = createNavigationContainerRef<any>();

type ParamsArg<R extends RouteName> = undefined extends AppParamList[R]
  ? [params?: AppParamList[R]]
  : [params: AppParamList[R]];

function target(route: RouteName, params: unknown): { name: string; params?: object } {
  const tab = TAB_ROUTES[route];
  return tab
    ? { name: 'App', params: { screen: tab, params: { screen: route, params, initial: false } } }
    : { name: route, params: params as object | undefined };
}

/** Open a route (push for root screens; switch tab and push for tab-stack screens). */
export function go<R extends RouteName>(route: R, ...args: ParamsArg<R>) {
  if (!navigationRef.isReady()) return;
  const t = target(route, args[0]);
  // pop: true returns to an existing route of that name (e.g. the one tab app) instead of
  // pushing a duplicate on top of a full-screen route (React Navigation 7).
  navigationRef.dispatch(CommonActions.navigate(t.name, t.params, { pop: true }));
}

/** Replace the current screen (flow steps that Back shouldn't return to). */
export function replace<R extends RouteName>(route: R, ...args: ParamsArg<R>) {
  if (!navigationRef.isReady()) return;
  if (TAB_ROUTES[route]) return go(route, ...args);
  navigationRef.dispatch(StackActions.replace(route, args[0] as object | undefined));
}

/**
 * Reset to the role's Home (success screens' Back, "Go to Home", build spec §7), optionally
 * then opening one more screen on top.
 */
export function goHome<R extends RouteName>(then?: R, ...args: ParamsArg<R>) {
  if (!navigationRef.isReady()) return;
  const routes: { name: string; params?: object }[] = [{ name: 'App' }];
  if (then) {
    const t = target(then, args[0]);
    // A tab-stack target lives inside the one App route; a full-screen target goes on top.
    if (t.name === 'App') routes[0] = t;
    else routes.push(t);
  }
  navigationRef.dispatch(CommonActions.reset({ index: routes.length - 1, routes }));
}

export function goBack() {
  if (navigationRef.isReady() && navigationRef.canGoBack()) navigationRef.goBack();
}

/** The current user's route for a role-specific slot: roleRoute('rewards') → 'DealerRewards'. */
export function roleRoute(slot: keyof (typeof ROLE_ROUTES)['ELECTRICIAN'], role?: Role): RouteName {
  const r = role ?? useSession.getState().session?.role ?? 'ELECTRICIAN';
  return ROLE_ROUTES[r][slot];
}

/** Follow a DeepLink from the API (notifications, banners, offers). Resolves HTML aliases. */
export function openLink(link: DeepLink) {
  const alias = ROUTE_ALIASES[link.screen];
  const route = (alias?.route ?? link.screen) as RouteName;
  const params = { ...(alias?.params ?? {}), ...(link.params ?? {}) };
  // Role-generic names used by content: Home/Rewards/History/Profile go to the role's own.
  // Scan (a picture banner's SCAN link, ADR-0012) is the role's centre button: the electrician's
  // Scan, the dealer's DealerScan (CONTRACT-0012-0013), the distributor's QR.
  const roleSlots: Record<string, keyof (typeof ROLE_ROUTES)['ELECTRICIAN']> = {
    Home: 'home',
    Main: 'home',
    Rewards: 'rewards',
    History: 'history',
    Profile: 'profile',
    Scan: 'center',
  };
  const slot = roleSlots[route];
  const resolved = slot ? roleRoute(slot) : route;
  (go as any)(resolved, Object.keys(params).length ? params : undefined);
}
