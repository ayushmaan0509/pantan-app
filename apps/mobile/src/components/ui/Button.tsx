import * as Haptics from 'expo-haptics';
import { ActivityIndicator, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { Icon, type IconName } from '@/components/icons';
import { colors, radii } from '@/theme';

import { Txt } from './Txt';

type Variant = 'primary' | 'secondary' | 'dark' | 'white' | 'link';

type Props = {
  label: string;
  onPress?: () => void;
  icon?: IconName;
  variant?: Variant;
  /** Shows a spinner and blocks presses (mutations, build spec §8). */
  loading?: boolean;
  disabled?: boolean;
  haptic?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
};

const VARIANTS: Record<Variant, { bg: string; fg: string; border?: string }> = {
  primary: { bg: colors.red, fg: colors.white },
  secondary: { bg: colors.white, fg: colors.ink, border: colors.fieldBorder },
  dark: { bg: colors.ink, fg: colors.white },
  white: { bg: colors.white, fg: colors.red },
  link: { bg: 'transparent', fg: colors.ink },
};

/**
 * Primary: 56 tall, radius 16, red, white 17/700, optional 22 dp left icon.
 * Secondary: white with a 1.5 fieldBorder border. Link: the 44-tall text button under them.
 */
export function Button({
  label,
  onPress,
  icon,
  variant = 'primary',
  loading,
  disabled,
  haptic,
  style,
  accessibilityLabel,
}: Props) {
  const v = VARIANTS[variant];
  const inactive = disabled || loading;
  const isLink = variant === 'link';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: Boolean(inactive), busy: Boolean(loading) }}
      disabled={inactive}
      onPress={() => {
        if (haptic) void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        onPress?.();
      }}
      style={({ pressed }) => [
        isLink ? styles.link : styles.button,
        !isLink && { backgroundColor: v.bg },
        v.border && { borderWidth: 1.5, borderColor: v.border },
        disabled && !isLink && styles.disabled,
        pressed && styles.pressed,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={v.fg} />
      ) : (
        <View style={styles.inner}>
          {icon ? <Icon name={icon} size={22} color={v.fg} /> : null}
          <Txt s={isLink ? 15 : 17} w={700} c={v.fg}>
            {label}
          </Txt>
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    height: 56,
    borderRadius: radii.lg,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  link: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  inner: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  disabled: { opacity: 0.45 },
  pressed: { opacity: 0.85 },
});
