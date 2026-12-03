import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ArrowRightIcon, ClockIcon } from '../../components/icons';
import { color, font, radius } from '../../theme/tokens';
import { countdownLabel, ctaHref, type Promotion } from './types';

type Props = {
  promotion: Promotion;
  now: number;
};

/**
 * The dark 216px campaign card (prototype #Offers top card and #HomeCampaign banner) for a
 * promotion with a reward multiplier.
 */
export function PromotionHeroCard({ promotion, now }: Props) {
  const router = useRouter();
  const countdown = countdownLabel(promotion.endsAt, now);
  const href = ctaHref(promotion.ctaTarget);

  return (
    <View style={styles.card}>
      <View style={styles.copy}>
        {countdown != null && (
          <View style={styles.countdown}>
            <ClockIcon size={13} color={color.semantic.warning.text} strokeWidth={2.6} />
            <Text style={styles.countdownText}>{countdown}</Text>
          </View>
        )}
        {/* Line caps keep the CTA inside the fixed-height card whatever promotion copy is entered. */}
        <Text style={styles.title} numberOfLines={2} accessibilityRole="header">
          {promotion.title}
        </Text>
        <Text style={styles.body} numberOfLines={2}>
          {promotion.body}
        </Text>
        {href != null && promotion.ctaLabel != null && (
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push(href)}
            style={({ pressed }) => [styles.cta, pressed && styles.pressed]}
          >
            <Text style={styles.ctaText}>{promotion.ctaLabel}</Text>
            <ArrowRightIcon size={18} color={color.ink.primary} strokeWidth={2.4} />
          </Pressable>
        )}
      </View>
      {promotion.rewardMultiplier != null && (
        <View style={styles.art} importantForAccessibility="no-hide-descendants" accessible={false}>
          <View style={styles.badge}>
            <Text style={styles.multiplier}>{promotion.rewardMultiplier}×</Text>
            <Text style={styles.badgeLabel}>POINTS</Text>
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    height: 216,
    borderRadius: radius.xxl,
    padding: 22,
    overflow: 'hidden',
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 14,
    backgroundColor: '#24211F',
  },
  copy: {
    flex: 1,
    minWidth: 0,
    gap: 8,
  },
  countdown: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: 6,
    backgroundColor: color.semantic.warning.background,
  },
  countdownText: {
    color: color.semantic.warning.text,
    fontSize: 11,
    fontFamily: font.family.extrabold,
    letterSpacing: 1.1,
  },
  title: {
    color: '#FFFFFF',
    fontSize: 23,
    lineHeight: 26,
    letterSpacing: -0.23,
    fontFamily: font.family.extrabold,
  },
  body: {
    color: '#D8D2CB',
    fontSize: 14,
    lineHeight: 19.6,
    fontFamily: font.family.regular,
  },
  cta: {
    marginTop: 'auto',
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 44,
    paddingHorizontal: 18,
    borderRadius: radius.pill,
    backgroundColor: '#FFFFFF',
  },
  ctaText: {
    color: color.ink.primary,
    fontSize: 15,
    fontFamily: font.family.extrabold,
  },
  pressed: {
    opacity: 0.85,
  },
  art: {
    width: 116,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: {
    width: 112,
    height: 112,
    borderRadius: 56,
    backgroundColor: color.brand.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  multiplier: {
    color: '#FFFFFF',
    fontSize: 48,
    lineHeight: 48,
    letterSpacing: -1.44,
    fontFamily: font.family.extrabold,
    includeFontPadding: false,
  },
  badgeLabel: {
    color: '#FFFFFF',
    fontSize: 12,
    letterSpacing: 1.44,
    fontFamily: font.family.extrabold,
  },
});
