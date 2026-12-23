import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { now, type Redemption } from '@/api';
import { go } from '@/app/navigation/nav';
import { Icon, type IconName } from '@/components/icons';
import { Txt } from '@/components/ui';
import { colors } from '@/theme';
import { futureDateTime, groupIN, inr } from '@/utils/format';

import { redeemerRoute } from './nav';

/**
 * Pinned card at the top of Rewards / DealerRewards for my own open redemption (BS §9.3 #21):
 * HELD "₹500 on hold at ABC Electricals · Collect your cash" → Waiting; CANCELLED_RETURNING →
 * Cancelled; DISPUTED → RedeemDisputed. Renders nothing for other states.
 */
export function ActiveRedemptionCard({ redemption: r }: { redemption: Redemption | null | undefined }) {
  const { t } = useTranslation('redeem');
  if (!r) return null;
  const name = r.receiver.name;
  let tone: { bg: string; border: string; fg: string; icon: IconName; iconColor: string };
  let title: string;
  let subtitle: string;
  if (r.state === 'HELD' || r.state === 'CASH_GIVEN') {
    tone = { bg: colors.amberTint, border: colors.amberBorder, fg: colors.amberText, icon: 'cash', iconColor: colors.amberStar };
    title = t('rewards.pinnedHeld', { amount: inr(r.points), name });
    subtitle = r.state === 'HELD' ? t('rewards.pinnedHeldSub', { name }) : t('rewards.pinnedGivenSub');
  } else if (r.state === 'CANCELLED_RETURNING') {
    tone = { bg: colors.white, border: colors.line, fg: colors.ink, icon: 'undo', iconColor: colors.ink };
    title = t('rewards.pinnedReturning', { points: groupIN(r.points) });
    subtitle = t('rewards.pinnedReturningSub', { when: r.returnAt ? futureDateTime(r.returnAt, now()) : '' });
  } else if (r.state === 'DISPUTED') {
    tone = { bg: colors.errorTint, border: colors.errorTint, fg: colors.errorText, icon: 'alert', iconColor: colors.errorText };
    title = t('rewards.pinnedDisputed', { points: groupIN(r.points) });
    subtitle = r.disputedBy === 'REDEEMER' ? t('rewards.pinnedDisputedSubNoCash') : t('rewards.pinnedDisputedSub', { name });
  } else {
    return null;
  }
  return (
    <Pressable
      onPress={() => go(redeemerRoute(r), { id: r.id })}
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${subtitle}`}
      style={({ pressed }) => [styles.card, { backgroundColor: tone.bg, borderColor: tone.border }, pressed && styles.pressed]}
    >
      <View style={styles.icon}>
        <Icon name={tone.icon} size={24} color={tone.iconColor} />
      </View>
      <View style={styles.text}>
        <Txt s={16} w={800} c={tone.fg}>
          {title}
        </Txt>
        <Txt s={14} w={600} c={tone.fg}>
          {subtitle}
        </Txt>
      </View>
      <Icon name="chevronRight" size={20} color={tone.fg} strokeWidth={2.4} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 18,
    borderWidth: 1,
  },
  pressed: { opacity: 0.9 },
  icon: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: { flex: 1, gap: 2 },
});
