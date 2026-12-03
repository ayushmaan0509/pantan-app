import { Tabs } from 'expo-router/js-tabs';

import { TabBar } from '../../components/TabBar';
import { color } from '../../theme/tokens';

/**
 * Each tab is its own stack so pushed screens keep the tab bar and highlight their parent tab,
 * as in the prototype: Catalogue/Brochures/Offers under Home, History under Rewards, Help under
 * Profile. Full-screen flows (scanner, claim, product/brochure detail, notifications) live in
 * the root stack instead and cover the tab bar.
 */
export default function TabsLayout() {
  return (
    <Tabs
      tabBar={(props) => <TabBar {...props} />}
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: color.surface.background },
      }}
    >
      <Tabs.Screen name="(home)" />
      <Tabs.Screen name="(rewards)" />
      <Tabs.Screen name="(profile)" />
    </Tabs>
  );
}
