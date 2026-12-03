import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { color, font } from '../theme/tokens';
import { ArrowLeftIcon } from './icons';

type Props = {
  title: ReactNode;
  /** 'dark' is the scanner / brochure-viewer header (#141312 background, white text). */
  variant?: 'light' | 'dark';
  /** Right-side slot, e.g. a HeaderIconButton. */
  right?: ReactNode;
  onBack?: () => void;
};

/** The prototype's 64px back-header: 48px back button, 20px extrabold title, optional action. */
export function BackHeader({ title, variant = 'light', right, onBack }: Props) {
  const router = useRouter();
  const dark = variant === 'dark';
  const ink = dark ? '#FFFFFF' : color.ink.primary;

  return (
    <View style={[styles.header, { backgroundColor: dark ? color.surface.scannerDark : color.surface.background }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Back"
        onPress={onBack ?? (() => router.back())}
        style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}
      >
        <ArrowLeftIcon size={26} color={ink} />
      </Pressable>
      <View style={styles.titleWrap}>
        {typeof title === 'string' ? (
          <Text style={[styles.title, { color: ink }]} numberOfLines={1} accessibilityRole="header">
            {title}
          </Text>
        ) : (
          title
        )}
      </View>
      {right}
    </View>
  );
}

type IconButtonProps = {
  accessibilityLabel: string;
  onPress: () => void;
  children: ReactNode;
  variant?: 'light' | 'dark';
};

/** 48px rounded action button for a BackHeader's right slot. */
export function HeaderIconButton({ accessibilityLabel, onPress, children, variant = 'dark' }: IconButtonProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      style={({ pressed }) => [
        styles.iconButton,
        { backgroundColor: variant === 'dark' ? 'rgba(255,255,255,0.12)' : color.surface.card },
        variant === 'light' && styles.lightButton,
        pressed && styles.pressed,
      ]}
    >
      {children}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  header: {
    height: 64,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
  },
  iconButton: {
    width: 48,
    height: 48,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  lightButton: {
    borderWidth: 1,
    borderColor: color.surface.border,
  },
  titleWrap: {
    flex: 1,
  },
  title: {
    fontSize: font.size.h3,
    fontFamily: font.family.extrabold,
  },
  pressed: {
    opacity: 0.7,
  },
});
