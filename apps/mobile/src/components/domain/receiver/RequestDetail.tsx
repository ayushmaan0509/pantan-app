import { useNavigation } from '@react-navigation/native';
import { useTranslation } from 'react-i18next';
import { StyleSheet } from 'react-native';

import type { Redemption } from '@/api';
import { go } from '@/app/navigation/nav';
import { TopBar } from '@/components/layout/Bars';
import { ActionBar, Screen } from '@/components/layout/Screen';
import { BigAmountCard, Button, InfoBox, QueryView, Row, Rows, StatusChip } from '@/components/ui';
import { useRedemption } from '@/hooks/api';
import { firstName, formatMobile, groupIN, inr, relativeDateTime } from '@/utils/format';

import { useNow, useStateRedirect } from './hooks';
import { CounterpartyCard, DetailSkeleton, partyLine, shortLocation, StateStrip } from './parts';
import { isPerson, RECEIVERS, type ReceiverRole } from './roles';

/**
 * DealerRequestDetail / DistRequestDetail ("Redemption", build spec §9.4 #37, §9.5 #47).
 * Informational only: **there is no approve or reject button** (§2.1, §10.2). Polls so the
 * receiver sees the redeemer confirm (green "Points received") or cancel (→ CancelNotice).
 */
export function RequestDetail({ role, id }: { role: ReceiverRole; id: string }) {
  const { t } = useTranslation('receiver');
  const { t: tc } = useTranslation('common');
  const nav = useNavigation();
  const cfg = RECEIVERS[role];
  const q = useRedemption(id, { poll: true });
  const current = useNow(60_000);
  useStateRedirect(role, id, q.data?.state, 'detail');

  const done = () => (nav.canGoBack() ? nav.goBack() : go(cfg.routes.list));

  return (
    <Screen
      header={<TopBar title={t('detail.title')} />}
      contentStyle={styles.content}
      footer={
        <ActionBar>
          <Button label={tc('actions.done')} onPress={done} />
          <Button
            variant="link"
            label={t('detail.reportProblem')}
            onPress={() => go('ReportIssue', { category: 'Redemption', refId: id })}
          />
        </ActionBar>
      }
    >
      <QueryView q={q} skeleton={<DetailSkeleton />}>
        {(r) => <Body r={r} now={current} />}
      </QueryView>
    </Screen>
  );
}

function Body({ r, now }: { r: Redemption; now: Date }) {
  const { t } = useTranslation('receiver');
  const party = r.redeemer;
  const first = firstName(party.name);
  const held = r.state === 'HELD';
  const extra = isPerson(party) ? (party.mobile ? formatMobile(party.mobile) : undefined) : shortLocation(party.location);
  return (
    <>
      <CounterpartyCard party={party} subtitle={partyLine(t, party, extra)} />
      {held ? (
        <StateStrip tone="amber" icon="clock" label={t('detail.waiting', { name: first })} />
      ) : (
        <StateStrip tone="green" icon="check" label={t('detail.received')} />
      )}
      <BigAmountCard
        eyebrow={held ? t('detail.giveCash') : t('detail.cashGiven')}
        amount={inr(r.points)}
        caption={t(held ? 'detail.redeeming' : 'detail.redeemed', { name: party.name, points: groupIN(r.points) })}
      />
      <Rows>
        <Row icon="document" label={t('detail.requestId')} value={r.id} />
        <Row icon="clock" label={t('detail.time')} value={relativeDateTime(r.createdAt, now)} />
        <Row label={t('detail.status')} right={<StatusChip status={held ? 'collecting' : 'done'} withIcon />} last />
      </Rows>
      {held ? <InfoBox>{t('detail.nothingToApprove', { amount: inr(r.points), name: first })}</InfoBox> : null}
    </>
  );
}

const styles = StyleSheet.create({
  // DealerRequestDetail.html <main>: padding 16 20 20, gap 14.
  content: { paddingTop: 16, gap: 14 },
});
