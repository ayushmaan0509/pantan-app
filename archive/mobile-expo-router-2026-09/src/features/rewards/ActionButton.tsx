import { Pressable, StyleSheet, Text } from 'react-native';

import { color, font, radius } from '../../theme/tokens';

type Props = {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary';
  disabled?: boolean;
  accessibilityHint?: string;
};

/** The prototype's 56px CTA: red filled (primary) or white with a 1.5px outline (secondary). */
export function ActionButton({ label, onPress, variant = 'primary', disabled, accessibilityHint }: Props) {
  const secondary = variant === 'secondary';

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      accessibilityHint={accessibilityHint}
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.button,
        secondary && styles.secondary,
        disabled && styles.disabled,
        pressed && !disabled && styles.pressed,
      ]}
    >
      <Text style={[styles.label, secondary && styles.labelSecondary]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    height: 56,
    borderRadius: radius.lg,
    backgroundColor: color.brand.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  secondary: {
    backgroundColor: color.surface.card,
    borderWidth: 1.5,
    borderColor: color.surface.fillMedium,
  },
  // Same disabled treatment as components/PrimaryButton.
  disabled: {
    backgroundColor: color.surface.fillMedium,
  },
  pressed: {
    opacity: 0.85,
  },
  label: {
    color: '#FFFFFF',
    fontSize: 17,
    fontFamily: font.family.bold,
  },
  labelSecondary: {
    color: color.ink.primary,
  },
});
