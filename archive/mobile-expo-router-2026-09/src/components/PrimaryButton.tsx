import { ActivityIndicator, Pressable, StyleSheet, Text } from 'react-native';

import { color, font, radius, spacing } from '../theme/tokens';

type Props = {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
};

/**
 * The prototype's full-width red pill CTA (Login's "Get OTP", OTP's "Verify & Continue").
 *
 * Fires on PRESS-IN, not the default press-out/release. This screen sits right after a
 * TextInput loses focus (keyboard dismissing), which on Android resizes the window mid-gesture
 * — the button's on-screen position shifts between touch-down and touch-up, and Android/RN
 * cancels a normal onPress because the release didn't land on the same view it started on.
 * onPressIn fires immediately on touch-down, before any keyboard-dismiss reflow can happen, so
 * it isn't vulnerable to that cancellation. Confirmed via device testing (2026-09-27): the
 * button worked when triggered synthetically (adb input tap, no real IME involved) but not on
 * a real tap immediately after typing in the phone-number field. app.json now also sets
 * android.softwareKeyboardLayoutMode "pan", which removes the resize itself; onPressIn stays as
 * a second line of defence.
 */
export function PrimaryButton({ label, onPress, disabled, loading }: Props) {
  const isInactive = disabled || loading;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: isInactive }}
      onPressIn={onPress}
      disabled={isInactive}
      style={({ pressed }) => [
        styles.button,
        isInactive && styles.buttonDisabled,
        pressed && !isInactive && styles.buttonPressed,
      ]}
    >
      {loading ? (
        <ActivityIndicator color="#FFFFFF" />
      ) : (
        <Text style={styles.label}>{label}</Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    height: 56,
    borderRadius: radius.lg,
    backgroundColor: color.brand.primary,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
  },
  buttonPressed: {
    opacity: 0.85,
  },
  buttonDisabled: {
    backgroundColor: color.surface.fillMedium,
  },
  label: {
    color: '#FFFFFF',
    fontSize: font.size.bodyLarge,
    fontFamily: font.family.bold,
  },
});
