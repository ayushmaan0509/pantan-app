import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useTranslation } from 'react-i18next';

import type { AppParamList } from '@/app/navigation/routes';
import { GuestDealerGate } from '@/components/domain/approval';
import { CancelNotice, IncomingRequests, Reported, RequestDetail } from '@/components/domain/receiver';

type P<R extends keyof AppParamList> = NativeStackScreenProps<AppParamList, R>;

/*
 * Receiver side of redemption (build spec §9.4 #36–39, §9.5 #47). Each dealer/distributor pair
 * is one component in components/domain/receiver, parameterised by the receiving role.
 */

export function DealerRequests() {
  const { t } = useTranslation('receiver');
  return (
    <GuestDealerGate title={t('requests.title')} message={t('approval:guestDealer.lockedRequests')} inTabs>
      <IncomingRequests role="DEALER" />
    </GuestDealerGate>
  );
}

export function DistRequests() {
  return <IncomingRequests role="DISTRIBUTOR" />;
}

export function DealerRequestDetail({ route }: P<'DealerRequestDetail'>) {
  return <RequestDetail role="DEALER" id={route.params.id} />;
}

export function DistRequestDetail({ route }: P<'DistRequestDetail'>) {
  return <RequestDetail role="DISTRIBUTOR" id={route.params.id} />;
}

export function DealerCancelNotice({ route }: P<'DealerCancelNotice'>) {
  return <CancelNotice role="DEALER" id={route.params.id} />;
}

export function DistCancelNotice({ route }: P<'DistCancelNotice'>) {
  return <CancelNotice role="DISTRIBUTOR" id={route.params.id} />;
}

export function DealerReported({ route }: P<'DealerReported'>) {
  return <Reported role="DEALER" id={route.params.id} fromList={route.params.fromList} />;
}

export function DistReported({ route }: P<'DistReported'>) {
  return <Reported role="DISTRIBUTOR" id={route.params.id} fromList={route.params.fromList} />;
}
