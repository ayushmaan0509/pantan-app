import { Redirect, useRouter } from 'expo-router';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CheckIcon, InfoIcon } from '../../components/icons';
import { ScreenContainer } from '../../components/ScreenContainer';
import { useMockStore } from '../../mocks/mockStore';
import { color, font } from '../../theme/tokens';
import { ActionButton } from './ActionButton';
import { DetailRow } from './DetailRow';
import { formatNumber, fullDateLabel } from './ledger';
import { StatusPill } from './StatusPill';

export function RedeemDoneScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const redemption = useMockStore((s) => s.redemptions[0]);
  const balance = useMockStore((s) => s.account.balance);

  if (!redemption) return <Redirect href="/rewards" />;

  const requested = redemption.status === 'requested';

  return (
    <ScreenContainer edges={['top']}>
      <View style={styles.topSpacer} />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.hero}>
          <View style={styles.badgeOuter}>
            <View style={styles.badgeInner}>
              <CheckIcon size={40} color="#FFFFFF" strokeWidth={3.2} />
            </View>
          </View>
          <Text style={styles.title} accessibilityRole="header">
            Redemption Requested
          </Text>
          <Text style={styles.subtitle}>Your reward request has been submitted.</Text>
        </View>

        <View style={styles.amountCard}>
          <Text style={styles.amountLabel}>REWARD AMOUNT</Text>
          <Text style={styles.amount}>₹{formatNumber(redemption.valueInr)}</Text>
          <Text style={styles.amountMeta}>
            {formatNumber(redemption.points)} points used · {formatNumber(balance)} points left
          </Text>
        </View>

        <View style={styles.detailsCard}>
          <DetailRow
            label="Status"
            value={
              requested ? (
                <StatusPill label="Waiting for dealer" tone="warning" />
              ) : (
                <StatusPill label="Paid" tone="success" />
              )
            }
          />
          <DetailRow label="Request ID" value={redemption.id} />
          <DetailRow label="Date" value={fullDateLabel(redemption.dateLabel, redemption.monthLabel)} />
          <DetailRow label="Dealer" value={redemption.dealerName} last />
        </View>

        <View style={styles.note}>
          <InfoIcon size={20} color={color.ink.secondary} />
          <Text style={styles.noteText}>
            {redemption.dealerName} will contact you to give your reward. You will get a notification
            when it is paid.
          </Text>
        </View>
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: Math.max(22, insets.bottom) }]}>
        <ActionButton label="Done" onPress={() => router.dismissTo('/rewards')} />
        <ActionButton
          label="View Reward History"
          variant="secondary"
          onPress={() => router.dismissTo('/rewards/history', { withAnchor: true })}
        />
      </View>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  topSpacer: {
    height: 12,
  },
  content: {
    paddingTop: 8,
    paddingHorizontal: 20,
    paddingBottom: 24,
    gap: 16,
  },
  hero: {
    alignItems: 'center',
    gap: 12,
    paddingTop: 12,
  },
  badgeOuter: {
    width: 104,
    height: 104,
    borderRadius: 52,
    backgroundColor: color.semantic.success.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeInner: {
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
  subtitle: {
    maxWidth: 300,
    color: color.ink.secondary,
    fontSize: 16,
    lineHeight: 24,
    fontFamily: font.family.regular,
    textAlign: 'center',
  },
  amountCard: {
    borderRadius: 22,
    backgroundColor: color.surface.card,
    borderWidth: 1,
    borderColor: color.surface.border,
    padding: 20,
    alignItems: 'center',
    gap: 4,
  },
  amountLabel: {
    color: color.ink.secondary,
    fontSize: 12,
    letterSpacing: 1.2,
    fontFamily: font.family.extrabold,
  },
  amount: {
    color: color.ink.primary,
    fontSize: 44,
    lineHeight: 48.4,
    fontFamily: font.family.extrabold,
  },
  amountMeta: {
    color: color.ink.secondary,
    fontSize: 15,
    fontFamily: font.family.regular,
    textAlign: 'center',
  },
  detailsCard: {
    backgroundColor: color.surface.card,
    borderWidth: 1,
    borderColor: color.surface.border,
    borderRadius: 20,
    paddingVertical: 4,
    paddingHorizontal: 18,
  },
  note: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  noteText: {
    flex: 1,
    color: color.ink.secondary,
    fontSize: 14,
    lineHeight: 21,
    fontFamily: font.family.regular,
  },
  footer: {
    paddingTop: 14,
    paddingHorizontal: 20,
    backgroundColor: color.surface.card,
    borderTopWidth: 1,
    borderTopColor: color.surface.border,
    gap: 10,
  },
});
