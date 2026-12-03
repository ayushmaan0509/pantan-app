import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { type ComponentType, useEffect } from 'react';

import type { Role } from '@/api';
import { TabBar } from '@/components/layout/TabBar';
import { SCREENS } from '@/screens/registry';
import { useSession } from '@/store/session';
import { colors } from '@/theme';

import { openLink } from './nav';
import { ROLE_ROUTES, type RouteName, TAB_ROUTES } from './routes';

const Tab = createBottomTabNavigator();

const stackOptions = {
  headerShown: false,
  animation: 'slide_from_right' as const,
  contentStyle: { backgroundColor: colors.bg },
};

/** Routes of one tab's stack that make sense for this role (others aren't registered). */
const ROLE_ONLY: Partial<Record<RouteName, Role>> = {
  Main: 'ELECTRICIAN',
  Rewards: 'ELECTRICIAN',
  History: 'ELECTRICIAN',
  Profile: 'ELECTRICIAN',
  DealerHome: 'DEALER',
  DealerQR: 'DEALER',
  DealerRequests: 'DEALER',
  DealerRewards: 'DEALER',
  DealerHistory: 'DEALER',
  DealerProfile: 'DEALER',
  DistHome: 'DISTRIBUTOR',
  DistQR: 'DISTRIBUTOR',
  DistRequests: 'DISTRIBUTOR',
  DistRewards: 'DISTRIBUTOR',
  DistHistory: 'DISTRIBUTOR',
  DistProfile: 'DISTRIBUTOR',
};

function makeTabStack(tab: string, role: Role, initial: RouteName) {
  const Stack = createNativeStackNavigator();
  const routes = (Object.keys(TAB_ROUTES) as RouteName[]).filter(
    (r) => TAB_ROUTES[r] === tab && (!ROLE_ONLY[r] || ROLE_ONLY[r] === role),
  );
  function TabStack() {
    return (
      <Stack.Navigator initialRouteName={initial} screenOptions={stackOptions}>
        {routes.map((r) => (
          <Stack.Screen
            key={r}
            name={r}
            component={(SCREENS as Record<string, ComponentType<object>>)[r]}
          />
        ))}
      </Stack.Navigator>
    );
  }
  TabStack.displayName = `${role}.${tab}`;
  return TabStack;
}

const Empty = () => null;

function buildRoleTabs(role: Role) {
  const r = ROLE_ROUTES[role];
  const HomeStack = makeTabStack('HomeTab', role, r.home);
  const ProductsStack = makeTabStack('ProductsTab', role, 'Catalogue');
  const RewardsStack = makeTabStack('RewardsTab', role, r.rewards);
  const ProfileStack = makeTabStack('ProfileTab', role, r.profile);

  function RoleTabs() {
    // SignupDone "Start Scanning", notification taps after login, etc.
    useEffect(() => {
      const link = useSession.getState().consumeAfterSignIn();
      if (link) setTimeout(() => openLink(link), 50);
    }, []);

    return (
      <Tab.Navigator
        tabBar={(props) => <TabBar {...props} />}
        backBehavior="firstRoute"
        screenOptions={{ headerShown: false, lazy: true }}
      >
        <Tab.Screen name="HomeTab" component={HomeStack} />
        <Tab.Screen name="ProductsTab" component={ProductsStack} />
        <Tab.Screen name="CenterTab" component={Empty} />
        <Tab.Screen name="RewardsTab" component={RewardsStack} />
        <Tab.Screen name="ProfileTab" component={ProfileStack} />
      </Tab.Navigator>
    );
  }
  RoleTabs.displayName = `RoleTabs(${role})`;
  return RoleTabs;
}

/** Built once per role so navigator identity is stable across renders. */
export const ROLE_TABS: Record<Role, ComponentType> = {
  ELECTRICIAN: buildRoleTabs('ELECTRICIAN'),
  DEALER: buildRoleTabs('DEALER'),
  DISTRIBUTOR: buildRoleTabs('DISTRIBUTOR'),
};
