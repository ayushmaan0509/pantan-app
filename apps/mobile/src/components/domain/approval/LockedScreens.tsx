import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet } from 'react-native';

import { goHome } from '@/app/navigation/nav';
import { AppBar, TabTitle, TopBar } from '@/components/layout/Bars';
import { ActionBar, Screen } from '@/components/layout/Screen';
import { Button, Hero, InfoBox } from '@/components/ui';
import { useIsGuest, useMyDealerRequest, useMyDistributorRequest } from '@/hooks/api';
import { useSession } from '@/store/session';

import { AwaitingApprovalCard } from './AwaitingApprovalCard';

/**
 * A locked place for a guest electrician (ADR-0013 §3) or guest dealer (ADR-0014 §2): the screen's own title, one line on
 * what unlocks it, and the "Awaiting dealer approval" card ("Awaiting Pantan approval" for a dealer, ADR-0025). Pull-to-refresh re-reads his
 * request; once approved the session refreshes and the real screen takes over.
 *
 * `tabRoot`: a tab's root screen (Rewards), with the AppBar and a page title instead of a back bar.
 */
export function GuestLockedScreen({ title, message, tabRoot, inTabs }: { title: string; message: string; tabRoot?: boolean; inTabs?: boolean }) {
  const isDealer = useSession((s) => s.session?.role === 'DEALER');
  const eq = useMyDealerRequest();
  const dq = useMyDistributorRequest();
  const q = isDealer ? dq : eq;
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await q.refetch();
    } finally {
      setRefreshing(false);
    }
  };
  return (
    <Screen
      header={
        tabRoot ? (
          <>
            <AppBar />
            <TabTitle title={title} />
          </>
        ) : (
          <TopBar title={title} />
        )
      }
      inTabs={inTabs || tabRoot}
      refreshing={refreshing}
      onRefresh={() => void onRefresh()}
      contentStyle={styles.content}
    >
      <InfoBox icon="lock" tone="amber">
        {message}
      </InfoBox>
      <AwaitingApprovalCard />
    </Screen>
  );
}

/**
 * ADR-0014 §2: a guest dealer's dealer-only screens (scanning, redeeming, rewards, QR, requests)
 * show the locked screen instead; the real screen mounts only once he is approved. The server
 * refuses those operations for a guest anyway.
 */
export function GuestDealerGate(props: {
  title: string;
  message: string;
  tabRoot?: boolean;
  inTabs?: boolean;
  children: ReactNode;
}) {
  const guest = useIsGuest();
  const { children, ...rest } = props;
  if (guest) return <GuestLockedScreen {...rest} />;
  return <>{children}</>;
}

/**
 * A feature Pantan's admin has paused (ADR-0012 §4, FEATURE_OFF): the screen's title, a calm
 * "Paused for now" and the way home. The server refuses the feature anyway.
 */
export function PausedScreen({ title, message, inTabs }: { title: string; message?: string; inTabs?: boolean }) {
  const { t } = useTranslation('approval');
  return (
    <Screen
      header={<TopBar title={title} />}
      inTabs={inTabs}
      contentStyle={styles.content}
      footer={
        inTabs ? undefined : (
          <ActionBar>
            <Button label={t('paused.goHome')} variant="secondary" onPress={() => goHome()} />
          </ActionBar>
        )
      }
    >
      <Hero tone="ink" icon="pause" title={t('paused.title')} subtitle={message ?? t('paused.body')} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingTop: 12, gap: 14, paddingBottom: 20 },
});
