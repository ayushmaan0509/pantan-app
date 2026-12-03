import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { CheckIcon } from '../../components/icons';
import { color, font } from '../../theme/tokens';

type Props = {
  title: string;
  /** Rendered between the title and the message (ClaimSubmitted's points pill). */
  badge?: ReactNode;
  message: ReactNode;
};

/** Green check badge + title + message block at the top of ClaimSubmitted / ClaimApproved. */
export function SuccessHero({ title, badge, message }: Props) {
  return (
    <View style={styles.hero}>
      <View style={styles.outer} accessible={false} importantForAccessibility="no-hide-descendants">
        <View style={styles.inner}>
          <CheckIcon size={40} color="#FFFFFF" strokeWidth={3.2} />
        </View>
      </View>
      <Text style={styles.title} accessibilityRole="header">
        {title}
      </Text>
      {badge}
      <Text style={styles.message}>{message}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: {
    alignItems: 'center',
    gap: 12,
    paddingTop: 12,
  },
  outer: {
    width: 104,
    height: 104,
    borderRadius: 52,
    backgroundColor: color.semantic.success.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inner: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: color.semantic.success.textStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    marginTop: 4,
    color: color.ink.primary,
    fontSize: 28,
    letterSpacing: -0.28,
    fontFamily: font.family.extrabold,
    textAlign: 'center',
  },
  message: {
    maxWidth: 300,
    color: color.ink.secondary,
    fontSize: 16,
    lineHeight: 24,
    fontFamily: font.family.regular,
    textAlign: 'center',
  },
});
