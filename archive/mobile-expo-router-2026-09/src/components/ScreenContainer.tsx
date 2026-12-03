import type { PropsWithChildren } from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';
import { SafeAreaView, type Edge } from 'react-native-safe-area-context';

import { color } from '../theme/tokens';

type Props = PropsWithChildren<{
  backgroundColor?: string;
  style?: ViewStyle;
  /** Screens inside the tab navigator pass ['top'] — the tab bar already handles the bottom inset. */
  edges?: Edge[];
}>;

/** Common full-screen wrapper: safe-area aware, themed background. */
export function ScreenContainer({ children, backgroundColor, style, edges }: Props) {
  return (
    <SafeAreaView
      edges={edges}
      style={[
        styles.flex,
        { backgroundColor: backgroundColor ?? color.surface.background },
      ]}
    >
      <View style={[styles.flex, style]}>{children}</View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
});
