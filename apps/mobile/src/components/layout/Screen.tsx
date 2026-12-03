import { StatusBar } from 'expo-status-bar';
import type { PropsWithChildren, ReactNode } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors } from '@/theme';

type Props = PropsWithChildren<{
  /** <AppBar/>, <TopBar/> or a custom header. Its colour also fills the status-bar area. */
  header?: ReactNode;
  /** Colour behind the status bar; match the header (red, cameraDark, bg…). */
  topColor?: string;
  /** Sticky bottom area, usually <ActionBar/>. */
  footer?: ReactNode;
  /** Scrollable body (default) or a plain flex body (scanner, PDF viewer, custom lists). */
  scroll?: boolean;
  /** Body padding/gap. Default: 20 horizontal, 16 top, 24 bottom, gap 16 (build spec §6.3). */
  contentStyle?: StyleProp<ViewStyle>;
  background?: string;
  /** Pull-to-refresh (Home screens). */
  refreshing?: boolean;
  onRefresh?: () => void;
  /** True on screens inside a tab stack: the tab bar already handles the bottom inset. */
  inTabs?: boolean;
  statusBar?: 'light' | 'dark';
}>;

export function Screen({
  header,
  topColor = colors.red,
  footer,
  scroll = true,
  contentStyle,
  background = colors.bg,
  refreshing,
  onRefresh,
  inTabs,
  statusBar,
  children,
}: Props) {
  const insets = useSafeAreaInsets();
  const bottomPad = !footer && !inTabs ? insets.bottom : 0;
  const light = statusBar ? statusBar === 'light' : topColor !== colors.bg && topColor !== colors.white;

  return (
    <View style={[styles.root, { backgroundColor: background }]}>
      <StatusBar style={light ? 'light' : 'dark'} />
      <View style={{ height: insets.top, backgroundColor: topColor }} />
      {header}
      {/* Android draws edge-to-edge, so the window no longer shrinks for the keyboard
          (adjustResize). Pad on both platforms, or the keyboard covers the inputs. */}
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        {scroll ? (
          <ScrollView
            style={styles.flex}
            contentContainerStyle={[styles.content, { paddingBottom: 24 + bottomPad }, contentStyle]}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            refreshControl={
              onRefresh ? (
                <RefreshControl refreshing={Boolean(refreshing)} onRefresh={onRefresh} colors={[colors.red]} />
              ) : undefined
            }
          >
            {children}
          </ScrollView>
        ) : (
          <View style={[styles.flex, { paddingBottom: bottomPad }, contentStyle]}>{children}</View>
        )}
        {footer}
      </KeyboardAvoidingView>
    </View>
  );
}

/** Sticky bottom actions: white, top border, padding 14/20/22 (+ safe area), gap 10. */
export function ActionBar({ children, style }: PropsWithChildren<{ style?: StyleProp<ViewStyle> }>) {
  const insets = useSafeAreaInsets();
  return <View style={[styles.actionBar, { paddingBottom: 22 + insets.bottom }, style]}>{children}</View>;
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  content: { paddingHorizontal: 20, paddingTop: 16, gap: 16 },
  actionBar: {
    paddingTop: 14,
    paddingHorizontal: 20,
    backgroundColor: colors.white,
    borderTopWidth: 1,
    borderTopColor: colors.line,
    gap: 10,
  },
});
