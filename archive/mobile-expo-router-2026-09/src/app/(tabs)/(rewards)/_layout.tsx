import { Stack } from 'expo-router';

import { color } from '../../../theme/tokens';

export const unstable_settings = { initialRouteName: 'rewards/index' };

export default function Layout() {
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: color.surface.background },
      }}
    />
  );
}
