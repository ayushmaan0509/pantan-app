import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { ClockIcon, PointsIcon } from '../../components/icons';
import { ScreenContainer } from '../../components/ScreenContainer';
import { useMockStore } from '../../mocks/mockStore';
import { color, font, radius } from '../../theme/tokens';
import { ActionBar, ActionButton } from './ActionBar';
import { TimelineStep } from './ClaimTimeline';
import { formatNumber, MOCK_CLAIM_SUBMITTED_TIME } from './mockClaimDisplay';
import { ProductThumb } from './ProductThumb';
import { SuccessHero } from './SuccessHero';

/** spec/ui/screens.yaml electrician.ClaimSubmitted — pending-approval state, 3-step timeline. */
export function ClaimSubmittedScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const claims = useMockStore((s) => s.claims);
  const dealerName = useMockStore((s) => s.dealer.name);
  const claim = useMemo(() => claims.find((c) => c.id === id), [claims, id]);

  if (!claim) return <Redirect href="/home" />;

  return (
    <ScreenContainer edges={['top', 'left', 'right']}>
      <View style={styles.topSpacer} />
      <ScrollView style={styles.main} contentContainerStyle={styles.content}>
        <SuccessHero
          title="Claim Submitted"
          badge={
            <View style={styles.pointsPill}>
              <PointsIcon size={20} color={color.semantic.warning.border} strokeWidth={2} />
              <Text style={styles.pointsPillText}>+{formatNumber(claim.points)} Points</Text>
            </View>
          }
          message="Your claim has been submitted to the dealer for verification."
        />

        <View style={[styles.card, styles.statusCard]}>
          <View style={styles.statusRow}>
            <Text style={styles.statusLabel}>Status</Text>
            <View style={styles.statusBadge}>
              <ClockIcon size={15} color={color.semantic.warning.textStrong} strokeWidth={2.6} />
              <Text style={styles.statusBadgeText} numberOfLines={1}>
                Pending Dealer Approval
              </Text>
            </View>
          </View>
          <View style={styles.divider} />
          <TimelineStep
            state="done"
            title="Claim submitted"
            subtitle={`Today, ${MOCK_CLAIM_SUBMITTED_TIME}`}
            connector="done"
          />
          <TimelineStep
            state="current"
            title="Dealer verification"
            subtitle={`${dealerName} is checking your claim`}
            connector="pending"
          />
          <TimelineStep state="upcoming" title="Points credited" last />
        </View>

        <View style={[styles.card, styles.productCard]}>
          <ProductThumb boxSize={52} artSize={44} boxRadius={12} />
          <View style={styles.productCopy}>
            <Text style={styles.productName}>{claim.productName}</Text>
            <Text style={styles.claimId}>Claim ID {claim.id}</Text>
          </View>
        </View>
      </ScrollView>

      <ActionBar>
        <ActionButton label="View My Rewards" onPress={() => router.dismissTo('/rewards')} />
        <ActionButton label="Back to Home" variant="outline" onPress={() => router.dismissTo('/home')} />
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
  pointsPill: {
    height: 40,
    paddingHorizontal: 16,
    borderRadius: radius.pill,
    backgroundColor: color.semantic.warning.background,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  pointsPillText: {
    color: color.semantic.warning.text,
    fontSize: 20,
    fontFamily: font.family.extrabold,
  },
  card: {
    backgroundColor: color.surface.card,
    borderWidth: 1,
    borderColor: color.surface.border,
    borderRadius: radius.xl,
  },
  statusCard: {
    padding: 18,
    gap: 14,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  statusLabel: {
    color: color.ink.secondary,
    fontSize: 15,
    fontFamily: font.family.bold,
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 5,
    paddingRight: 10,
    paddingLeft: 8,
    borderRadius: radius.pill,
    backgroundColor: color.semantic.warning.background,
  },
  statusBadgeText: {
    color: color.semantic.warning.textStrong,
    fontSize: 13,
    fontFamily: font.family.bold,
  },
  divider: {
    height: 1,
    backgroundColor: color.surface.border,
  },
  productCard: {
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  productCopy: {
    flex: 1,
    gap: 2,
  },
  productName: {
    color: color.ink.primary,
    fontSize: 15,
    fontFamily: font.family.bold,
  },
  claimId: {
    color: color.ink.secondary,
    fontSize: 13,
    fontFamily: font.family.regular,
  },
});
