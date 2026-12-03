import { useRouter } from 'expo-router';
import { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ChevronRightIcon } from '../../components/icons';
import { ScreenContainer } from '../../components/ScreenContainer';
import { TabScreenHeader } from '../../components/TabScreenHeader';
import { useMockStore } from '../../mocks/mockStore';
import { color, font } from '../../theme/tokens';
import { BalanceCard } from './BalanceCard';
import { pointsNeededToRedeem } from './derived';
import { HowItWorks } from './HowItWorks';
import { buildLedger } from './ledger';
import { RecentActivity } from './RecentActivity';

const RECENT_COUNT = 3;

export function RewardsScreen() {
  const router = useRouter();
  const account = useMockStore((s) => s.account);
  const redeem = useMockStore((s) => s.redeem);
  const claims = useMockStore((s) => s.claims);
  const redemptions = useMockStore((s) => s.redemptions);

  const recent = useMemo(
    () => buildLedger(claims, redemptions, 'all').slice(0, RECENT_COUNT),
    [claims, redemptions],
  );
  const pointsNeeded = pointsNeededToRedeem(account.balance, redeem.thresholdPoints);

  return (
    <ScreenContainer edges={['top']}>
      <TabScreenHeader title="My Rewards" />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <BalanceCard
          balance={account.balance}
          valueInr={account.valueInr}
          rewardValueInr={redeem.rewardValueInr}
          thresholdPoints={redeem.thresholdPoints}
          pointsNeeded={pointsNeeded}
          onRedeem={() => router.push('/rewards/redeem')}
        />
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle} accessibilityRole="header">
            How it works
          </Text>
        </View>
        <HowItWorks />
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle} accessibilityRole="header">
            Recent Activity
          </Text>
          <Pressable
            accessibilityRole="link"
            accessibilityLabel="See all reward history"
            onPress={() => router.push('/rewards/history')}
            style={({ pressed }) => [styles.seeAll, pressed && styles.pressed]}
          >
            <Text style={styles.seeAllText}>See all</Text>
            <ChevronRightIcon size={18} color={color.brand.primary} strokeWidth={2.4} />
          </Pressable>
        </View>
        <RecentActivity entries={recent} />
      </ScrollView>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingTop: 4,
    paddingHorizontal: 20,
    paddingBottom: 20,
    gap: 14,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 32,
  },
  sectionTitle: {
    color: color.ink.primary,
    fontSize: 18,
    fontFamily: font.family.extrabold,
  },
  seeAll: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    minHeight: 44,
  },
  seeAllText: {
    color: color.brand.primary,
    fontSize: 15,
    fontFamily: font.family.bold,
  },
  pressed: {
    opacity: 0.7,
  },
});
