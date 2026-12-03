import type { PropsWithChildren, ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { color, font, radius } from '../../theme/tokens';

/** The prototype's fixed white bottom action area (ScanResult, ClaimSubmitted, ClaimApproved). */
export function ActionBar({ children }: PropsWithChildren) {
  const insets = useSafeAreaInsets();
  return <View style={[styles.bar, { paddingBottom: 22 + insets.bottom }]}>{children}</View>;
}

type ButtonProps = {
  label: string;
  onPress: () => void;
  /** primary = red CTA, outline = white bordered, text = bare 44px link. */
  variant?: 'primary' | 'outline' | 'text';
  disabled?: boolean;
  loading?: boolean;
  /** Leading icon (primary/outline only). */
  icon?: ReactNode;
};

export function ActionButton({ label, onPress, variant = 'primary', disabled, loading, icon }: ButtonProps) {
  const inactive = disabled || loading;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!inactive, busy: !!loading }}
      onPress={onPress}
      disabled={inactive}
      style={({ pressed }) => [
        variant === 'text' ? styles.textButton : styles.button,
        variant === 'primary' && styles.primary,
        variant === 'outline' && styles.outline,
        variant === 'primary' && disabled && styles.primaryDisabled,
        pressed && !inactive && (variant === 'text' ? styles.pressedText : styles.pressed),
      ]}
    >
      {loading ? (
        <ActivityIndicator color={variant === 'primary' ? '#FFFFFF' : color.ink.primary} />
      ) : (
        <>
          {icon}
          <Text
            style={[
              variant === 'text' ? styles.textLabel : styles.label,
              variant === 'primary' && styles.primaryLabel,
            ]}
          >
            {label}
          </Text>
        </>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: {
    paddingTop: 14,
    paddingHorizontal: 20,
    backgroundColor: color.surface.card,
    borderTopWidth: 1,
    borderTopColor: color.surface.border,
    gap: 10,
  },
  button: {
    height: 56,
    borderRadius: radius.lg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  primary: {
    backgroundColor: color.brand.primary,
  },
  primaryDisabled: {
    backgroundColor: color.surface.fillMedium,
  },
  outline: {
    backgroundColor: color.surface.card,
    borderWidth: 1.5,
    borderColor: color.surface.fillMedium,
  },
  textButton: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    color: color.ink.primary,
    fontSize: 17,
    fontFamily: font.family.bold,
  },
  primaryLabel: {
    color: '#FFFFFF',
  },
  textLabel: {
    color: color.ink.primary,
    fontSize: 15,
    fontFamily: font.family.bold,
  },
  pressed: {
    opacity: 0.85,
  },
  pressedText: {
    opacity: 0.6,
  },
});
