import { useIsFocused, useNavigation } from '@react-navigation/native';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet } from 'react-native';

import { ApiError, type Redemption, type StatusKey } from '@/api';
import { go } from '@/app/navigation/nav';
import type { IconName } from '@/components/icons';
import { useCountdown } from '@/components/domain/redeem/Handshake';
import { TopBar } from '@/components/layout/Bars';
import { ActionBar, Screen } from '@/components/layout/Screen';
import { BigAmountCard, Button, ConfirmSheet, InfoBox, QueryView, Row, Rows, StatusChip } from '@/components/ui';
import { AUTO_COMPLETE_HOURS } from '@/config/app';
import { useAnswerRedemption, useRedemption } from '@/hooks/api';
import { feedback, FEEDBACK_KEYS } from '@/services/feedback';
import { toast } from '@/store/ui';
import { firstName, formatMobile, groupIN, inr, relativeDateTime } from '@/utils/format';

import { useNow, useStateRedirect } from './hooks';
import { CounterpartyCard, DetailSkeleton, partyLine, shortLocation, StateStrip } from './parts';
import { isPerson, RECEIVERS, type ReceiverRole } from './roles';

/**
 * DealerRequestDetail / DistRequestDetail ("Redemption", ADR-0014 §1). HELD: big Give cash /
 * Decline with the time left to answer. CASH_GIVEN: "Waiting for ⟨name⟩ to confirm…" (polls
 * every 4 s) → "+X points received". Declined / expired / cancelled / disputed say how it ended.
 * The receiver's answer never moves points by itself.
 */
export function RequestDetail({ role, id }: { role: ReceiverRole; id: string }) {
  const { t } = useTranslation('receiver');
  const { t: tc } = useTranslation('common');
  const nav = useNavigation();
  const cfg = RECEIVERS[role];
  const focused = useIsFocused();
  const q = useRedemption(id, { poll: focused ? 'receiver' : false });
  const current = useNow(60_000);
  useStateRedirect(role, id, q.data?.state, 'detail');
  const [sheet, setSheet] = useState<'GIVE_CASH' | 'DECLINE' | null>(null);
  const answer = useAnswerRedemption({
    onSettled: () => setSheet(null),
    onError: (e) => {
      toast(e instanceof ApiError && e.code !== 'NETWORK' ? e.message : tc('errors.network'));
      void q.refetch();
    },
  });

  const done = () => (nav.canGoBack() ? nav.goBack() : go(cfg.routes.list));
  const r = q.data;
  const held = r?.state === 'HELD';

  // Watched it complete (the redeemer slid "I received the cash"): +points received. The live
  // alert says the same a little later; the shared key keeps it to one sound.
  const state = r?.state;
  const before = useRef(state);
  useEffect(() => {
    if (before.current === 'CASH_GIVEN' && state === 'COMPLETED') feedback.success({ key: FEEDBACK_KEYS.received });
    before.current = state;
  }, [state]);

  return (
    <Screen
      header={<TopBar title={t('detail.title')} />}
      contentStyle={styles.content}
      footer={
        <ActionBar>
          {held && r ? (
            <>
              <Button label={t('detail.giveCashBtn')} icon="cash" disabled={answer.isPending} onPress={() => setSheet('GIVE_CASH')} />
              <Button label={t('detail.declineBtn')} icon="close" variant="secondary" disabled={answer.isPending} onPress={() => setSheet('DECLINE')} />
            </>
          ) : (
            <>
              <Button label={tc('actions.done')} onPress={done} />
              <Button
                variant="link"
                label={t('detail.reportProblem')}
                onPress={() => go('ReportIssue', { category: 'Redemption', refId: id })}
              />
            </>
          )}
        </ActionBar>
      }
    >
      <QueryView q={q} skeleton={<DetailSkeleton />}>
        {(r) => <Body r={r} now={current} />}
      </QueryView>
      {r ? (
        <ConfirmSheet
          visible={sheet !== null}
          onClose={() => setSheet(null)}
          title={sheet === 'DECLINE' ? t('detail.declineSheetTitle') : t('detail.giveSheetTitle', { amount: inr(r.points) })}
          subtitle={
            sheet === 'DECLINE'
              ? t('detail.declineSheetBody', { name: r.redeemer.name, points: groupIN(r.points) })
              : t('detail.giveSheetBody', { name: r.redeemer.name, amount: inr(r.points), points: groupIN(r.points) })
          }
          confirmLabel={sheet === 'DECLINE' ? t('detail.declineSheetConfirm') : t('detail.giveSheetConfirm')}
          cancelLabel={t('detail.keep')}
          destructive={sheet === 'DECLINE'}
          loading={answer.isPending}
          onConfirm={() => {
            if (!sheet) return;
            if (sheet === 'GIVE_CASH') feedback.tick('medium');
            else feedback.haptic('light');
            answer.mutate({ id: r.id, answer: sheet });
          }}
        />
      ) : null}
    </Screen>
  );
}

function Body({ r, now }: { r: Redemption; now: Date }) {
  const { t } = useTranslation('receiver');
  const party = r.redeemer;
  const first = firstName(party.name);
  const left = useCountdown(r.state === 'HELD' ? r.answerBy : undefined);
  const amount = inr(r.points);
  const points = groupIN(r.points);
  const extra = isPerson(party) ? (party.mobile ? formatMobile(party.mobile) : undefined) : shortLocation(party.location);
  const ended = r.state === 'RETURNED';
  const reason = r.returnReason;
  let strip: { tone: 'amber' | 'grey' | 'green'; icon: IconName; label: string };
  let status: StatusKey;
  let info: string | null = null;
  switch (r.state) {
    case 'HELD':
      strip = { tone: 'amber', icon: 'clock', label: left ? t('detail.answerIn', { time: left }) : t('detail.expiring') };
      status = 'pending';
      info = t('detail.askInfo', { amount, name: first });
      break;
    case 'CASH_GIVEN':
      strip = { tone: 'amber', icon: 'clock', label: t('detail.waitingConfirm', { name: first }) };
      status = 'collecting';
      info = t('detail.handOver', { amount, name: first, hours: AUTO_COMPLETE_HOURS });
      break;
    case 'RETURNED':
      strip = {
        tone: 'grey',
        icon: reason === 'DECLINED' ? 'close' : reason === 'EXPIRED' ? 'clock' : 'undo',
        label:
          reason === 'DECLINED'
            ? t('detail.declined')
            : reason === 'EXPIRED'
              ? t('detail.expired')
              : t('detail.cancelledByRedeemer', { name: first }),
      };
      status = 'cancelled';
      info = t('detail.endedInfo', { name: first });
      break;
    case 'DISPUTED':
      strip = { tone: 'grey', icon: 'alert', label: t('detail.disputed', { name: first }) };
      status = 'review';
      info = t('detail.disputedInfo');
      break;
    default:
      strip = { tone: 'green', icon: 'check', label: t('detail.receivedPoints', { points }) };
      status = 'done';
  }
  const asking = r.state === 'HELD';
  return (
    <>
      <CounterpartyCard party={party} subtitle={partyLine(t, party, extra)} />
      <StateStrip tone={strip.tone} icon={strip.icon} label={strip.label} />
      <BigAmountCard
        eyebrow={asking || ended ? t('detail.giveCash') : t('detail.cashGiven')}
        amount={amount}
        caption={t(asking || ended ? 'detail.redeeming' : 'detail.redeemed', { name: party.name, points })}
      />
      <Rows>
        <Row icon="document" label={t('detail.requestId')} value={r.id} />
        <Row icon="clock" label={t('detail.time')} value={relativeDateTime(r.createdAt, now)} />
        <Row label={t('detail.status')} right={<StatusChip status={status} withIcon />} last />
      </Rows>
      {info ? <InfoBox tone={asking ? 'amber' : 'neutral'}>{info}</InfoBox> : null}
    </>
  );
}

const styles = StyleSheet.create({
  // DealerRequestDetail.html <main>: padding 16 20 20, gap 14.
  content: { paddingTop: 16, gap: 14 },
});
