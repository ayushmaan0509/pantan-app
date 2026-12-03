import { useNavigation } from '@react-navigation/native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet } from 'react-native';

import { api, ApiError, type Redemption } from '@/api';
import { go, replace } from '@/app/navigation/nav';
import { TopBar } from '@/components/layout/Bars';
import { ActionBar, Screen } from '@/components/layout/Screen';
import { BigAmountCard, Button, ConfirmSheet, InfoBox, QueryView, Row, Rows, StatusChip } from '@/components/ui';
import { useApiMutation, useRedemption } from '@/hooks/api';
import { toast } from '@/store/ui';
import { firstName, groupIN, hoursMinutesLeft, inr, isToday, relativeDay, time12 } from '@/utils/format';

import { useNow, useStateRedirect } from './hooks';
import { CounterpartyCard, DetailSkeleton, partyLine, StateStrip } from './parts';
import { RECEIVERS, type ReceiverRole } from './roles';

/**
 * DealerCancelNotice / DistCancelNotice ("Redemption Cancelled", build spec §9.4 #38, §9.5 #47).
 * The redeemer cancelled saying no cash was given. The receiver's only action anywhere in the
 * flow: "I Gave Cash · Report" within REPORT_WINDOW_HOURS (§10.2) → DISPUTED → Reported.
 * Live countdown to the points returning; disabled once the window closes.
 */
export function CancelNotice({ role, id }: { role: ReceiverRole; id: string }) {
  const { t } = useTranslation('receiver');
  const { t: tc } = useTranslation('common');
  const nav = useNavigation();
  const cfg = RECEIVERS[role];
  const q = useRedemption(id, { poll: true });
  const current = useNow(30_000);
  const [confirming, setConfirming] = useState(false);
  const [closedByApi, setClosedByApi] = useState(false);

  const report = useApiMutation(() => api.reportCashGiven(id), {
    onSuccess: () => {
      setConfirming(false);
      replace(cfg.routes.reported, { id });
    },
    onError: (e) => {
      setConfirming(false);
      if (e instanceof ApiError && (e.code === 'WINDOW_CLOSED' || e.code === 'INVALID_STATE')) {
        setClosedByApi(true);
        toast(t('cancel.windowClosed'));
        void q.refetch();
      } else {
        toast(tc(e instanceof ApiError && e.code === 'NETWORK' ? 'errors.network' : 'errors.generic'));
      }
    },
  });
  // Our own report moves the redemption to DISPUTED; let onSuccess navigate, not the redirect.
  useStateRedirect(role, id, q.data?.state, 'cancel', report.isPending || report.isSuccess);

  const r = q.data;
  const deadline = r?.reportDeadline ?? r?.returnAt;
  const windowOpen =
    !!r && r.state === 'CANCELLED_RETURNING' && !closedByApi && (!deadline || current < new Date(deadline));

  return (
    <Screen
      header={<TopBar title={t('cancel.title')} />}
      contentStyle={styles.content}
      footer={
        <ActionBar>
          <Button
            icon="alert"
            label={!r || windowOpen ? t('cancel.report') : t('cancel.windowClosed')}
            disabled={!windowOpen}
            onPress={() => setConfirming(true)}
          />
          <Button
            variant="link"
            label={tc('actions.close')}
            onPress={() => (nav.canGoBack() ? nav.goBack() : go(cfg.routes.list))}
          />
        </ActionBar>
      }
    >
      <QueryView q={q} skeleton={<DetailSkeleton rows={2} />}>
        {(data) => <Body r={data} role={role} now={current} />}
      </QueryView>
      {r ? (
        <ConfirmSheet
          visible={confirming}
          onClose={() => setConfirming(false)}
          title={t('cancel.confirmTitle')}
          subtitle={t('cancel.confirmBody', {
            name: r.redeemer.name,
            amount: inr(r.points),
            points: groupIN(r.points),
          })}
          confirmLabel={t('cancel.confirmYes')}
          cancelLabel={t('cancel.confirmNo')}
          onConfirm={() => report.mutate()}
          loading={report.isPending}
        />
      ) : null}
    </Screen>
  );
}

function Body({ r, role, now }: { r: Redemption; role: ReceiverRole; now: Date }) {
  const { t } = useTranslation('receiver');
  const party = r.redeemer;
  const first = firstName(party.name);
  const returned = r.state !== 'CANCELLED_RETURNING';
  const when = isToday(r.createdAt, now) ? time12(new Date(r.createdAt)) : relativeDay(r.createdAt, now);
  const points = groupIN(r.points);
  return (
    <>
      <CounterpartyCard party={party} subtitle={partyLine(t, party, when)} />
      <StateStrip tone="grey" icon="undo" label={t('cancel.strip', { name: first })} />
      <BigAmountCard
        eyebrow={t('cancel.eyebrow')}
        amount={inr(r.points)}
        caption={
          returned || !r.returnAt
            ? t('cancel.returned', { points, name: first })
            : t('cancel.returnsIn', { points, name: first, time: hoursMinutesLeft(r.returnAt, now) })
        }
      />
      <Rows>
        <Row icon="document" label={t('detail.requestId')} value={r.id} />
        <Row
          label={t('detail.status')}
          right={<StatusChip status={returned ? 'cancelled' : 'returning'} withIcon />}
          last
        />
      </Rows>
      <InfoBox>{t(RECEIVERS[role].copy.cancelInfo)}</InfoBox>
    </>
  );
}

const styles = StyleSheet.create({
  // DealerCancelNotice.html <main>: padding 16 20 20, gap 14.
  content: { paddingTop: 16, gap: 14 },
});
