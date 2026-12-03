import { useTranslation } from 'react-i18next';

import { GuestLockedScreen } from '@/components/domain/approval';
import { LedgerList } from '@/components/domain/redeem/Ledger';
import { TopBar } from '@/components/layout/Bars';
import { Screen } from '@/components/layout/Screen';
import { useIsGuest } from '@/hooks/api';

/** "Reward History" for every role (BS §9.3 #30, §9.4 #41, §9.5 #51), in the Rewards tab stack. */
function HistoryView() {
  const { t } = useTranslation('redeem');
  return (
    <Screen header={<TopBar title={t('history.title')} />} inTabs scroll={false}>
      <LedgerList />
    </Screen>
  );
}

/** The electrician's history; a guest (ADR-0013 §3) sees the "Awaiting dealer approval" card. */
export function History() {
  const { t } = useTranslation('redeem');
  const guest = useIsGuest();
  if (guest) return <GuestLockedScreen title={t('history.title')} message={t('approval:guest.lockedHistory')} inTabs />;
  return <HistoryView />;
}

export function DealerHistory() {
  return <HistoryView />;
}

export function DistHistory() {
  return <HistoryView />;
}
