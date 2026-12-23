import { useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet } from 'react-native';

import type { FeatureFlag, Role } from '@/api';
import { go, roleRoute } from '@/app/navigation/nav';
import { GuestDealerGate, GuestLockedScreen } from '@/components/domain/approval';
import { ActiveRedemptionCard } from '@/components/domain/redeem/ActiveRedemptionCard';
import { BalanceCard, BalanceCardSkeleton } from '@/components/domain/redeem/BalanceCard';
import { RecentActivity, RecentActivitySkeleton } from '@/components/domain/redeem/Ledger';
import { HowItWorksSteps } from '@/components/domain/redeem/Steps';
import { MilestoneCard } from '@/components/domain/rewards/MilestoneCard';
import type { IconName } from '@/components/icons';
import { AppBar, TabTitle } from '@/components/layout/Bars';
import { Screen } from '@/components/layout/Screen';
import { Button, ErrorCard, SectionHeader } from '@/components/ui';
import { MIN_REDEEM_ELECTRICIAN } from '@/config/app';
import { useActiveRedemption, useAppConfig, useFeature, useIsGuest, useMe, useRecentLedger, useWallet } from '@/hooks/api';
import { groupIN } from '@/utils/format';

const STEP_ICONS: Record<Role, IconName[]> = {
  ELECTRICIAN: ['scan', 'star', 'store'],
  DEALER: ['scan', 'star', 'scanFrame'],
  DISTRIBUTOR: ['scan', 'star', 'send'],
};
/** The flag that pauses each role's action under the balance (ADR-0012 §4). */
const ACTION_FLAG: Record<Role, FeatureFlag> = {
  ELECTRICIAN: 'redeem_electrician',
  DEALER: 'redeem_dealer',
  DISTRIBUTOR: 'distributor_claims',
};
const STEP_KEYS: Record<Role, string> = {
  ELECTRICIAN: 'rewards.stepsElectrician',
  DEALER: 'rewards.stepsDealer',
  DISTRIBUTOR: 'rewards.stepsDistributor',
};

/**
 * "My Rewards" tab root for every role (BS §9.3 #21, §9.4 #40, §9.5 #48). Only the action under
 * the balance, the note and the steps differ. Redeemers (electrician, dealer) also get a pinned
 * card for their own open redemption.
 */
function RewardsView({ role }: { role: Role }) {
  const { t } = useTranslation('redeem');
  const qc = useQueryClient();
  const wallet = useWallet();
  const recent = useRecentLedger(3);
  const me = useMe();
  const redeemer = role !== 'DISTRIBUTOR';
  const active = useActiveRedemption();
  const actionOn = useFeature(ACTION_FLAG[role]);
  const config = useAppConfig();
  const [refreshing, setRefreshing] = useState(false);

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await qc.refetchQueries({ type: 'active' });
    } finally {
      setRefreshing(false);
    }
  };

  const balance = wallet.data?.available ?? 0;
  let action: ReactNode;
  let note: string;
  // ADR-0012 §4: a paused redemption / claim keeps the balance but disables the action.
  const paused = !actionOn;
  if (role === 'ELECTRICIAN') {
    const short = MIN_REDEEM_ELECTRICIAN - balance;
    action = (
      <Button label={t('rewards.redeemPoints')} icon="gift" disabled={short > 0 || paused} onPress={() => go('Redeem')} />
    );
    note = paused
      ? t('approval:paused.redeemNote')
      : short > 0
        ? t('rewards.earnMore', { points: groupIN(short) })
        : t('rewards.minNote', { min: groupIN(MIN_REDEEM_ELECTRICIAN) });
  } else if (role === 'DEALER') {
    action = (
      <Button label={t('rewards.scanDistributor')} icon="send" disabled={paused} onPress={() => go('DealerScan')} />
    );
    note = paused
      ? t('approval:paused.redeemNote')
      : t('rewards.dealerNote', { name: me.data?.linkedDistributor?.name ?? '' });
  } else {
    action = (
      <Button label={t('rewards.claimFromPantan')} icon="send" disabled={paused} onPress={() => go('DistClaim')} />
    );
    note = paused ? t('approval:paused.claimNote') : t('rewards.distNote');
  }

  const labels = t(STEP_KEYS[role], { returnObjects: true }) as unknown as string[];
  const steps = STEP_ICONS[role].map((icon, i) => ({ icon, label: labels[i] ?? '' }));
  const milestoneLevels = role === 'DISTRIBUTOR' ? [] : (config.data?.milestones?.[role] ?? []);
  const balanceLoading = wallet.isPending || (role === 'DEALER' && me.isPending);

  return (
    <Screen
      header={
        <>
          <AppBar />
          <TabTitle title={t('rewards.title')} />
        </>
      }
      inTabs
      refreshing={refreshing}
      onRefresh={() => void onRefresh()}
      contentStyle={styles.content}
    >
      {redeemer ? <ActiveRedemptionCard redemption={active.data} /> : null}
      {balanceLoading ? (
        <BalanceCardSkeleton />
      ) : wallet.isError ? (
        <ErrorCard error={wallet.error} onRetry={() => void wallet.refetch()} />
      ) : (
        <BalanceCard points={balance} action={action} note={note} />
      )}
      {/* ADR-0015 §2: electricians and dealers only; hidden while loading and when the list is empty. */}
      {milestoneLevels.length > 0 && !balanceLoading && wallet.data ? (
        <MilestoneCard levels={milestoneLevels} lifetimeEarned={wallet.data.lifetimeEarned} />
      ) : null}
      <SectionHeader title={t('rewards.howItWorks')} />
      <HowItWorksSteps steps={steps} />
      <SectionHeader
        title={t('rewards.recentActivity')}
        action={t('rewards.seeAll')}
        onAction={() => go(roleRoute('history', role))}
      />
      {recent.isPending ? (
        <RecentActivitySkeleton />
      ) : recent.isError ? (
        <ErrorCard error={recent.error} onRetry={() => void recent.refetch()} />
      ) : (
        <RecentActivity items={recent.data} />
      )}
    </Screen>
  );
}

/** The electrician's Rewards; a guest (ADR-0013 §3) sees the "Awaiting dealer approval" card. */
export function Rewards() {
  const { t } = useTranslation('redeem');
  const guest = useIsGuest();
  if (guest) return <GuestLockedScreen title={t('rewards.title')} message={t('approval:guest.lockedRewards')} tabRoot />;
  return <RewardsView role="ELECTRICIAN" />;
}

export function DealerRewards() {
  const { t } = useTranslation('redeem');
  return (
    <GuestDealerGate title={t('rewards.title')} message={t('approval:guestDealer.lockedRewards')} tabRoot>
      <RewardsView role="DEALER" />
    </GuestDealerGate>
  );
}

export function DistRewards() {
  return <RewardsView role="DISTRIBUTOR" />;
}

const styles = StyleSheet.create({
  content: { paddingTop: 4, paddingBottom: 20, gap: 14 },
});
