import { type PropsWithChildren, type ReactNode, useEffect, useState } from 'react';
import {
  Animated,
  BackHandler,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, radii, shadows } from '@/theme';

import { Button } from './Button';
import { Txt } from './Txt';

type Props = PropsWithChildren<{
  visible: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
}>;

/**
 * Bottom sheet over the `overlay` scrim (build spec §6.1). Used for confirm sheets
 * ("Cancel this redemption?"), input sheets (Enter Dealer Code, Add district) and selects.
 * Android Back closes it first (build spec §7).
 */
export function Sheet({ visible, onClose, title, subtitle, children }: Props) {
  const insets = useSafeAreaInsets();
  const y = useState(() => new Animated.Value(400))[0];

  useEffect(() => {
    if (visible) {
      y.setValue(400);
      Animated.spring(y, { toValue: 0, useNativeDriver: true, bounciness: 0, speed: 18 }).start();
    }
  }, [visible, y]);

  useEffect(() => {
    if (!visible) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => sub.remove();
  }, [visible, onClose]);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <Pressable style={styles.scrim} onPress={onClose} accessibilityLabel="Close" />
        <Animated.View
          style={[styles.sheet, { paddingBottom: Math.max(22, insets.bottom + 12), transform: [{ translateY: y }] }]}
        >
          <View style={styles.grabber} />
          {title ? (
            <Txt s={20} w={800} accessibilityRole="header">
              {title}
            </Txt>
          ) : null}
          {subtitle ? (
            <Txt s={15} lh={1.5} c={colors.ink2}>
              {subtitle}
            </Txt>
          ) : null}
          {children}
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** Two-button confirm sheet: destructive/primary action on top, "Keep it" style below. */
export function ConfirmSheet({
  visible,
  onClose,
  title,
  subtitle,
  confirmLabel,
  cancelLabel,
  onConfirm,
  loading,
  destructive,
  children,
}: {
  visible: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  confirmLabel: string;
  cancelLabel: string;
  onConfirm: () => void;
  loading?: boolean;
  destructive?: boolean;
  /** Extra content between the text and the buttons (e.g. an optional note field). */
  children?: ReactNode;
}) {
  return (
    <Sheet visible={visible} onClose={onClose} title={title} subtitle={subtitle}>
      {children}
      <View style={styles.actions}>
        <Button label={confirmLabel} onPress={onConfirm} loading={loading} variant={destructive ? 'dark' : 'primary'} />
        <Button label={cancelLabel} onPress={onClose} variant="secondary" />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, justifyContent: 'flex-end' },
  scrim: { ...StyleSheet.absoluteFill, backgroundColor: colors.overlay },
  sheet: {
    backgroundColor: colors.white,
    borderTopLeftRadius: radii.sheet,
    borderTopRightRadius: radii.sheet,
    paddingHorizontal: 20,
    paddingTop: 10,
    gap: 12,
    ...shadows.sheet,
  },
  grabber: {
    alignSelf: 'center',
    width: 40,
    height: 5,
    borderRadius: 3,
    backgroundColor: colors.fieldBorder,
    marginBottom: 6,
  },
  actions: { gap: 10, marginTop: 6 },
});
