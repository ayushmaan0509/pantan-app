import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { type ComponentType, useEffect, useRef } from 'react';
import { BackHandler } from 'react-native';
import { useTranslation } from 'react-i18next';

import { useAppConfig } from '@/hooks/api';
import { SCREENS } from '@/screens/registry';
import { useSession } from '@/store/session';
import { toast, useUi } from '@/store/ui';
import { colors } from '@/theme';

import { navigationRef } from './nav';
import { ROLE_TABS } from './RoleTabs';
import { type RouteName, TAB_ROUTES } from './routes';

const Stack = createNativeStackNavigator();
const S = SCREENS as Record<string, ComponentType<object>>;

const AUTH_ROUTES: RouteName[] = [
  'Welcome',
  'Login',
  'ForgotPassword',
  'Language',
  'SignupRole',
  'SignupDetails',
  'OTP',
  'SignupElectrician',
  'SignupDone',
  'SignupDealer',
  'SignupReview',
  'SignupDistributor',
  'SignupReviewDistributor',
  'DistApproved',
  'ScanDealerQr',
];

/**
 * Routes registered in both trees (Language opens from Welcome and from Profile / the side menu;
 * ScanDealerQr from sign-up and from a guest's Change Dealer).
 */
const SHARED_ROUTES: RouteName[] = ['Language', 'ScanDealerQr'];

/** Everything that isn't auth-only, Splash or inside a tab stack is a full-screen root route. */
const FULL_SCREEN_ROUTES = (Object.keys(S) as RouteName[]).filter(
  (r) => r !== 'Splash' && (!AUTH_ROUTES.includes(r) || SHARED_ROUTES.includes(r)) && !TAB_ROUTES[r],
);

const options = {
  headerShown: false,
  animation: 'slide_from_right' as const,
  contentStyle: { backgroundColor: colors.bg },
};

/**
 * The session decides the tree (build spec §7):
 *   undefined → Splash (checks the stored session, 1.6 s)
 *   null      → auth & sign-up screens
 *   Session   → the role's tabs + full-screen routes
 * Switching between them replaces the whole stack, so Back can never return to auth after
 * login, or into the app after logout.
 */
export function RootNavigator() {
  const session = useSession((s) => s.session);
  const authStart = useSession((s) => s.authStart);
  useBackHandling();
  // Feature flags (ADR-0012 §4): read at start-up, then at most every 5 minutes in the foreground.
  useAppConfig();

  if (session === undefined) {
    return (
      <Stack.Navigator screenOptions={options}>
        <Stack.Screen name="Splash" component={S.Splash} />
      </Stack.Navigator>
    );
  }

  if (session === null) {
    return (
      // The key remounts the navigator so initialRouteName applies after logout (Login, not Welcome).
      <Stack.Navigator key="auth" screenOptions={options} initialRouteName={authStart}>
        {AUTH_ROUTES.map((r) => (
          <Stack.Screen key={r} name={r} component={S[r]} />
        ))}
      </Stack.Navigator>
    );
  }

  const Tabs = ROLE_TABS[session.role];
  return (
    <Stack.Navigator key="app" screenOptions={options}>
      <Stack.Screen name="App" component={Tabs} />
      {FULL_SCREEN_ROUTES.map((r) => (
        <Stack.Screen key={r} name={r} component={S[r]} />
      ))}
    </Stack.Navigator>
  );
}

/**
 * Android hardware back (build spec §7): close the side menu first; screens close their own
 * sheets/search (they register their own BackHandler, which runs before this one); at the very
 * root, "Press back again to exit".
 */
function useBackHandling() {
  const { t } = useTranslation('common');
  const lastPress = useRef(0);
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      const ui = useUi.getState();
      if (ui.demoOpen) {
        ui.closeDemo();
        return true;
      }
      if (ui.menuOpen) {
        ui.closeMenu();
        return true;
      }
      if (navigationRef.isReady() && navigationRef.canGoBack()) return false;
      const now = Date.now();
      if (now - lastPress.current < 2000) return false;
      lastPress.current = now;
      toast(t('errors.pressBackAgain'));
      return true;
    });
    return () => sub.remove();
  }, [t]);
}
