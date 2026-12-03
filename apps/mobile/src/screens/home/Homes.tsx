import { useState } from 'react';
import { StyleSheet } from 'react-native';

import { AppBar } from '@/components/layout/Bars';
import { Screen } from '@/components/layout/Screen';
import {
  DistributorIdCard,
  DistributorIdCardSkeleton,
  HomeGreeting,
  PointsCard,
  QrCta,
  QuickAccess,
  ScanProductCard,
  SchemeBannerCarousel,
  TodoCard,
} from '@/components/domain/home';
import { AwaitingApprovalCard, NewElectriciansCard, ScanBoxCard } from '@/components/domain/approval';
import { ErrorCard } from '@/components/ui';
import {
  useDistributorCard,
  useElectricianRequests,
  useFeature,
  useHomeBanners,
  useIncomingRedemptions,
  useIsGuest,
  useMe,
  useMyDealerRequest,
  useNotifications,
  useWallet,
} from '@/hooks/api';

/** Pull-to-refresh that refetches every query the home shows (components read the same cache). */
function useRefresh(refetchers: (() => Promise<unknown>)[]) {
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all(refetchers.map((r) => r()));
    } finally {
      setRefreshing(false);
    }
  };
  return { refreshing, onRefresh: () => void onRefresh() };
}

/**
 * The Home banners' refetch, or nothing with the `offers` switch off: then the carousel is hidden
 * and the server would only refuse the call (ADR-0012 §4, ADR-0009 §12).
 */
function useBannersRefetcher(): (() => Promise<unknown>)[] {
  const offersOn = useFeature('offers');
  const banners = useHomeBanners({ enabled: offersOn });
  return offersOn ? [banners.refetch] : [];
}

/** Queries every home shows: greeting, banners, points card, AppBar bell. */
function useCommonRefetchers() {
  const me = useMe();
  const banners = useBannersRefetcher();
  const wallet = useWallet();
  const notifications = useNotifications();
  return [me.refetch, ...banners, wallet.refetch, notifications.refetch];
}

/**
 * Electrician Home (BS §9.3 #15). A guest electrician (ADR-0013 §3) gets the "Awaiting dealer
 * approval" card where the points card would be; Scan Product then opens that card too.
 */
export function Main() {
  const guest = useIsGuest();
  return guest ? <GuestMain /> : <ActiveMain />;
}

function ActiveMain() {
  const refresh = useRefresh(useCommonRefetchers());
  return (
    <Screen header={<AppBar />} inTabs contentStyle={styles.content} {...refresh}>
      <HomeGreeting role="ELECTRICIAN" />
      <SchemeBannerCarousel />
      <PointsCard />
      <ScanProductCard />
      <QuickAccess />
    </Screen>
  );
}

/** No wallet reads for a guest (the server refuses them); pull-to-refresh re-reads his request. */
function GuestMain() {
  const me = useMe();
  const banners = useBannersRefetcher();
  const notifications = useNotifications();
  const request = useMyDealerRequest();
  const refresh = useRefresh([me.refetch, ...banners, notifications.refetch, request.refetch]);
  return (
    <Screen header={<AppBar />} inTabs contentStyle={styles.content} {...refresh}>
      <HomeGreeting role="ELECTRICIAN" />
      <SchemeBannerCarousel />
      <AwaitingApprovalCard />
      <ScanProductCard />
      <QuickAccess />
    </Screen>
  );
}

/** Dealer Home (BS §9.4 #31), with Scan Box and waiting electricians (ADR-0013). */
export function DealerHome() {
  const common = useCommonRefetchers();
  const incoming = useIncomingRedemptions();
  const requests = useElectricianRequests('PENDING');
  const boxScanning = useFeature('dealer_box_scanning');
  const refresh = useRefresh([...common, incoming.refetch, requests.refetch]);
  return (
    <Screen header={<AppBar />} inTabs contentStyle={styles.content} {...refresh}>
      <HomeGreeting role="DEALER" />
      <SchemeBannerCarousel />
      <PointsCard />
      <TodoCard />
      <NewElectriciansCard />
      {boxScanning ? <ScanBoxCard /> : null}
      <QrCta />
      <QuickAccess />
    </Screen>
  );
}

/** Distributor Home (BS §9.5 #44). */
export function DistHome() {
  const common = useCommonRefetchers();
  const incoming = useIncomingRedemptions();
  const card = useDistributorCard();
  const refresh = useRefresh([...common, incoming.refetch, card.refetch]);
  return (
    <Screen header={<AppBar />} inTabs contentStyle={styles.content} {...refresh}>
      <HomeGreeting role="DISTRIBUTOR" />
      <SchemeBannerCarousel />
      <PointsCard />
      <TodoCard />
      {card.isPending ? (
        <DistributorIdCardSkeleton showActions />
      ) : card.isError || !card.data ? (
        <ErrorCard error={card.error} onRetry={() => void card.refetch()} />
      ) : (
        <DistributorIdCard card={card.data} showActions />
      )}
      <QuickAccess />
    </Screen>
  );
}

const styles = StyleSheet.create({
  // HTML main: padding 0 20 24, gap 16 (the greeting brings its own 20 top padding).
  content: { paddingTop: 0 },
});
