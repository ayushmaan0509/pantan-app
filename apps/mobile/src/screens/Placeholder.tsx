import { StyleSheet, View } from 'react-native';

import { Screen } from '@/components/layout/Screen';
import { TopBar } from '@/components/layout/Bars';
import { Txt } from '@/components/ui';
import { colors } from '@/theme';

/** Stand-in for a route that hasn't been built yet. Replaced area by area. */
export function placeholder(route: string) {
  function PlaceholderScreen() {
    return (
      <Screen header={<TopBar title={route} />}>
        <View style={styles.box}>
          <Txt s={18} w={800}>
            {route}
          </Txt>
          <Txt s={14} c={colors.ink2}>
            Not built yet.
          </Txt>
        </View>
      </Screen>
    );
  }
  PlaceholderScreen.displayName = `Placeholder(${route})`;
  return PlaceholderScreen;
}

const styles = StyleSheet.create({
  box: { padding: 20, gap: 6, alignItems: 'center' },
});
