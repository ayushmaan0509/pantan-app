import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { GiftIcon, PointsIcon } from '../../components/icons';
import { ScreenContainer } from '../../components/ScreenContainer';
import { approveClaim, useMockStore } from '../../mocks/mockStore';
import { color, font, radius } from '../../theme/tokens';
import { ActionBar, ActionButton } from './ActionBar';
import { TimelineStep } from './ClaimTimeline';
import { formatNumber, MOCK_CLAIM_APPROVED_TIME, MOCK_CLAIM_SUBMITTED_TIME } from './mockClaimDisplay';
import { SuccessHero } from './SuccessHero';

/** spec/ui/screens.yaml electrician.ClaimApproved — reached from a "claim approved" notification. */
export function ClaimApprovedScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const claims = useMockStore((s) => s.claims);
  const dealerName = useMockStore((s) => s.dealer.name);
  const account = useMockStore((s) => s.account);
  const redeem = useMockStore((s) => s.redeem);
  const claim = useMemo(() => claims.find((c) => c.id === id), [claims, id]);
  const claimStatus = claim?.status;

  // Simulates the dealer's approval (no dealer app yet) — remove when the backend sends real status.
  useEffect(() => {
    if (id && claimStatus === 'pending_approval') approveClaim(id);
  }, [id, claimStatus]);

  if (!claim) return <Redirect href="/home" />;

  const canRedeem = account.balance >= redeem.thresholdPoints;
  const points = formatNumber(claim.points);

  return (
    <ScreenContainer edges={['top', 'left', 'right']}>
      <View style={styles.topSpacer} />
      <ScrollView style={styles.main} contentContainerStyle={styles.content}>
        <SuccessHero
          title="Claim Approved"
          message={
            <>
              {dealerName} approved your claim.{' '}
              <Text style={styles.messageStrong}>{points} points</Text> have been added to your account.
            </>
          }
        />

        <View style={[styles.card, styles.balanceCard]}>
          <View style={styles.balanceIcon}>
            <PointsIcon size={30} color={color.semantic.warning.border} strokeWidth={2} />
          </View>
          <View style={styles.balanceCopy}>
            <Text style={styles.balanceLabel}>NEW BALANCE</Text>
            <Text style={styles.balance}>
              {formatNumber(account.balance)} <Text style={styles.balanceUnit}>Points</Text>
            </Text>
            <Text style={styles.balanceValue}>₹{formatNumber(account.valueInr)} Value</Text>
          </View>
          <Text style={styles.credit}>+{points}</Text>
        </View>

        <View style={[styles.card, styles.timelineCard]}>
          <TimelineStep
            state="done"
            title="Claim submitted"
            subtitle={`${claim.dateLabel}, ${MOCK_CLAIM_SUBMITTED_TIME}`}
            connector="done"
          />
          <TimelineStep
            state="done"
            title="Dealer approved"
            subtitle={`${claim.dateLabel}, ${MOCK_CLAIM_APPROVED_TIME}`}
            connector="done"
          />
          <TimelineStep state="done" title={`${points} points credited`} subtitle={claim.productName} last />
        </View>

        {canRedeem && (
          <View style={styles.redeemBanner}>
            <GiftIcon size={22} color={color.semantic.success.text} strokeWidth={2} />
            <Text style={styles.redeemText}>
              You can now redeem ₹{formatNumber(redeem.rewardValueInr)}!
            </Text>
          </View>
        )}
      </ScrollView>

      <ActionBar>
        {canRedeem && <ActionButton label="Redeem Now" onPress={() => router.push('/rewards/redeem')} />}
        <ActionButton
          label="View Reward History"
          variant="outline"
          onPress={() => router.push('/rewards/history', { withAnchor: true })}
        />
      </ActionBar>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  topSpacer: {
    height: 12,
  },
  main: {
    flex: 1,
  },
  content: {
    paddingTop: 8,
    paddingHorizontal: 20,
    paddingBottom: 24,
    gap: 16,
  },
  messageStrong: {
    color: color.ink.primary,
    fontFamily: font.family.bold,
  },
  card: {
    backgroundColor: color.surface.card,
    borderWidth: 1,
    borderColor: color.surface.border,
    borderRadius: radius.xl,
    padding: 18,
  },
  balanceCard: {
    borderRadius: radius.xxl,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  balanceIcon: {
    width: 54,
    height: 54,
    borderRadius: radius.lg,
    backgroundColor: color.semantic.warning.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  balanceCopy: {
    flex: 1,
    gap: 2,
  },
  balanceLabel: {
    color: color.ink.secondary,
    fontSize: 12,
    letterSpacing: 1.2,
    fontFamily: font.family.extrabold,
  },
  balance: {
    color: color.ink.primary,
    fontSize: 30,
    lineHeight: 33,
    fontFamily: font.family.extrabold,
  },
  balanceUnit: {
    color: color.ink.secondary,
    fontSize: 17,
    fontFamily: font.family.extrabold,
  },
  balanceValue: {
    color: color.semantic.success.textStrong,
    fontSize: 15,
    fontFamily: font.family.bold,
  },
  credit: {
    alignSelf: 'flex-start',
    color: color.semantic.success.textStrong,
    fontSize: 16,
    fontFamily: font.family.extrabold,
  },
  timelineCard: {
    gap: 0,
  },
  redeemBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: radius.lg,
    backgroundColor: color.semantic.success.background,
  },
  redeemText: {
    flex: 1,
    color: color.semantic.success.text,
    fontSize: 15,
    fontFamily: font.family.bold,
  },
});
