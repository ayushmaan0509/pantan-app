import { Pressable, StyleSheet, Text, View } from 'react-native';

import { SearchIcon } from '../../components/icons';
import { color, font } from '../../theme/tokens';

type Props = {
  title: string;
  message: string;
  actionLabel: string;
  onAction: () => void;
  variant?: 'light' | 'dark';
};

/** Empty/not-found message card, used for unknown ids and zero search results. */
export function NotFoundState({ title, message, actionLabel, onAction, variant = 'light' }: Props) {
  const dark = variant === 'dark';

  return (
    <View style={[styles.card, dark && styles.cardDark]}>
      <View style={[styles.iconBox, dark && styles.iconBoxDark]}>
        <SearchIcon size={24} color={dark ? '#FFFFFF' : color.ink.secondary} />
      </View>
      <Text style={[styles.title, dark && styles.textLight]} accessibilityRole="header">
        {title}
      </Text>
      <Text style={[styles.message, dark && styles.messageDark]}>{message}</Text>
      <Pressable
        accessibilityRole="button"
        onPress={onAction}
        style={({ pressed }) => [styles.action, pressed && styles.pressed]}
      >
        <Text style={[styles.actionText, dark && styles.textLight]}>{actionLabel}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    alignItems: 'center',
    gap: 8,
    paddingTop: 24,
    paddingHorizontal: 20,
    paddingBottom: 12,
    borderRadius: 18,
    backgroundColor: color.surface.card,
    borderWidth: 1,
    borderColor: color.surface.border,
  },
  cardDark: {
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderColor: 'rgba(255,255,255,0.12)',
  },
  iconBox: {
    width: 56,
    height: 56,
    marginBottom: 4,
    borderRadius: 14,
    backgroundColor: color.surface.fillLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBoxDark: {
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  title: {
    color: color.ink.primary,
    fontSize: 16,
    fontFamily: font.family.bold,
    textAlign: 'center',
  },
  message: {
    color: color.ink.secondary,
    fontSize: 14,
    lineHeight: 21,
    fontFamily: font.family.regular,
    textAlign: 'center',
  },
  messageDark: {
    color: color.surface.fillMuted,
  },
  textLight: {
    color: '#FFFFFF',
  },
  action: {
    minHeight: 44,
    paddingHorizontal: 12,
    justifyContent: 'center',
  },
  actionText: {
    color: color.brand.primary,
    fontSize: 15,
    fontFamily: font.family.extrabold,
  },
  pressed: {
    opacity: 0.7,
  },
});
