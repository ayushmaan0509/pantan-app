import { useRoute } from '@react-navigation/native';
import { type PropsWithChildren, type ReactNode, useEffect, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { api, ApiError, now, type Redemption } from '@/api';
import { goHome } from '@/app/navigation/nav';
import { ActionBar, Screen } from '@/components/layout/Screen';
import {
  B,
  BigAmountCard,
  Button,
  ConfirmSheet,
  ErrorCard,
  Hero,
  InfoBox,
  Row,
  Rows,
  Skeleton,
  StatusChip,
  Timeline,
} from '@/components/ui';
import { AUTO_COMPLETE_HOURS, CANCEL_RETURN_HOURS } from '@/config/app';
import { useApiMutation, useRedemption, useWallet } from '@/hooks/api';
import { toast } from '@/store/ui';
import { colors } from '@/theme';
import { dayMonthTime, futureDateTime, groupIN, inr } from '@/utils/format';

import { redeemerRoute, toTab, useBackGoesHome, useLeaveTo } from './nav';

// ------------------------------------------------------------------ scaffolding

/** Toast for a failed mutation (network, or a state that changed meanwhile). */
export function useMutationErrorToast() {
  const { t } = useTranslation('common');
  return (e: unknown) =>
    toast(e instanceof ApiError && e.code === 'NETWORK' ? t('errors.network') : t('errors.generic'));
}

/** Result screens have no top bar: a 12 dp spacer, then the hero (BS §8 Hero). */
export function ResultScreen({ footer, children }: PropsWithChildren<{ footer?: ReactNode }>) {
  return (
    <Screen
      header={<View style={styles.spacer} />}
      topColor={colors.bg}
      contentStyle={styles.content}
      footer={footer ? <ActionBar>{footer}</ActionBar> : undefined}
    >
      {children}
    </Screen>
  );
}

export function ResultSkeleton({ cards = 2 }: { cards?: number }) {
  return (
    <View style={styles.skeleton}>
      <Skeleton width={104} height={104} radius={52} />
      <Skeleton width={240} height={32} radius={8} />
      <Skeleton width={290} height={44} radius={8} />
      {Array.from({ length: cards }, (_, i) => (
        <Skeleton key={i} height={i === 0 ? 150 : 200} radius={22} />
      ))}
    </View>
  );
}

/**
 * Loads one of my redemptions and keeps the screen honest: if its state belongs to another
 * screen (changed elsewhere, or opened from an old notification/history row), replace this
 * screen with the right one.
 */
export function useRedemptionScreen(id: string, opts?: { poll?: boolean }) {
  const q = useRedemption(id, opts);
  const route = useRoute();
  const leave = useLeaveTo();
  const data = q.data;
  useEffect(() => {
    if (data && redeemerRoute(data) !== route.name) leave(data);
  }, [data, route.name, leave]);
  return { q, leave, onRightScreen: Boolean(data && redeemerRoute(data) === route.name) };
}

function RedemptionLoad({
  q,
  ok,
  cards,
  children,
}: {
  q: ReturnType<typeof useRedemption>;
  ok: boolean;
  cards?: number;
  children: (r: Redemption) => ReactNode;
}) {
  if (q.data && ok) return <>{children(q.data)}</>;
  if (q.isError && !q.data) return <ErrorCard error={q.error} onRetry={() => void q.refetch()} />;
  return <ResultSkeleton cards={cards} />;
}

// ------------------------------------------------------------------ Waiting

/**
 * RedeemWaiting / DealerSettleWaiting (BS §9.3 #25): "Collect your cash", timeline, confirm or
 * cancel. Polls every 10 s; a state change made elsewhere (auto-complete, demo panel) moves on
 * to the matching result screen.
 */
export function RedemptionWaiting({ id }: { id: string }) {
  const { t } = useTranslation('redeem');
  const { q, leave, onRightScreen } = useRedemptionScreen(id, { poll: true });
  const [sheet, setSheet] = useState(false);
  useBackGoesHome();

  const onError = useMutationErrorToast();
  const confirm = useApiMutation((rid: string) => api.confirmCashReceived(rid), { onSuccess: (r) => leave(r), onError });
  const cancel = useApiMutation((rid: string) => api.cancelRedemption(rid), {
    onSuccess: (r) => {
      setSheet(false);
      leave(r);
    },
    onError: (e) => {
      setSheet(false);
      onError(e);
    },
  });
  const r = q.data;
  const busy = confirm.isPending || cancel.isPending;

  return (
    <ResultScreen
      footer={
        r && onRightScreen ? (
          <>
            <Button
              label={t('waiting.gotCash')}
              icon="check"
              haptic
              loading={confirm.isPending}
              disabled={busy}
              onPress={() => confirm.mutate(r.id)}
            />
            <Button
              label={t('waiting.cancel')}
              icon="close"
              variant="secondary"
              disabled={busy}
              onPress={() => setSheet(true)}
            />
          </>
        ) : undefined
      }
    >
      <RedemptionLoad q={q} ok={onRightScreen} cards={3}>
        {(r) => {
          const name = r.receiver.name;
          const amount = inr(r.points);
          return (
            <>
              <Hero
                tone="amber"
                icon="cash"
                title={t('waiting.title')}
                subtitle={
                  <Trans t={t} i18nKey="waiting.subtitle" values={{ amount, name }} components={{ b: <B /> }} />
                }
              />
              <BigAmountCard
                eyebrow={t('waiting.from', { name: name.toUpperCase() })}
                amount={amount}
                caption={t('waiting.onHold', { points: groupIN(r.points) })}
              />
              <Timeline
                steps={[
                  { state: 'done', title: t('waiting.step1'), subtitle: t('waiting.step1Sub', { name }) },
                  { state: 'now', title: t('waiting.step2', { amount }), subtitle: t('waiting.step2Sub') },
                  { state: 'todo', title: t('waiting.step3'), subtitle: t('waiting.step3Sub', { name }) },
                ]}
              />
              <InfoBox icon="info">
                {t('waiting.info', { hours: AUTO_COMPLETE_HOURS, returnHours: CANCEL_RETURN_HOURS })}
              </InfoBox>
              <ConfirmSheet
                visible={sheet}
                onClose={() => setSheet(false)}
                title={t('waiting.sheetTitle')}
                subtitle={t('waiting.sheetBody', { name, points: groupIN(r.points), hours: CANCEL_RETURN_HOURS })}
                confirmLabel={t('waiting.sheetConfirm')}
                cancelLabel={t('waiting.sheetKeep')}
                destructive
                loading={cancel.isPending}
                onConfirm={() => cancel.mutate(r.id)}
              />
            </>
          );
        }}
      </RedemptionLoad>
    </ResultScreen>
  );
}

// ------------------------------------------------------------------ Done

/** RedeemDone / DealerSettleDone (BS §9.3 #26, §9.4 #34). */
export function RedemptionDone({ id }: { id: string }) {
  const { t } = useTranslation('redeem');
  const tc = useTranslation('common').t;
  const { q, onRightScreen } = useRedemptionScreen(id);
  const wallet = useWallet();
  useBackGoesHome();
  const dealer = q.data?.kind === 'D2S';

  return (
    <ResultScreen
      footer={
        dealer ? (
          <>
            <Button label={t('done.viewHistory')} onPress={() => toTab('DealerHistory')} />
            <Button label={tc('actions.goHome')} variant="secondary" onPress={() => goHome()} />
          </>
        ) : (
          <>
            <Button label={t('done.done')} onPress={() => goHome()} />
            <Button label={t('done.viewRewardHistory')} variant="secondary" onPress={() => toTab('History')} />
          </>
        )
      }
    >
      <RedemptionLoad q={q} ok={onRightScreen}>
        {(r) => {
          const amount = inr(r.points);
          const name = r.receiver.name;
          const auto = r.completedBy === 'AUTO';
          const subtitle =
            r.kind === 'D2S' ? (
              t(auto ? 'done.subtitleDealerAuto' : 'done.subtitleDealer', { amount, name, hours: AUTO_COMPLETE_HOURS })
            ) : (
              <Trans
                t={t}
                i18nKey={auto ? 'done.subtitleAuto' : 'done.subtitle'}
                values={{ amount, hours: AUTO_COMPLETE_HOURS }}
                components={{ b: <B /> }}
              />
            );
          return (
            <>
              <Hero tone="green" icon="check" title={t('done.title', { amount })} subtitle={subtitle} />
              <Rows>
                <Row label={t('done.status')} right={<StatusChip status="done" withIcon />} />
                <Row label={t('done.paidBy')} value={name} />
                <Row label={t('done.transactionId')} value={r.id} />
                {r.kind === 'E2D' ? (
                  <Row label={t('done.date')} value={dayMonthTime(new Date(r.completedAt ?? r.createdAt))} />
                ) : null}
                <Row
                  label={t('done.pointsLeft')}
                  value={wallet.data ? t('common.pointsValue', { points: groupIN(wallet.data.available) }) : '…'}
                  last
                />
              </Rows>
            </>
          );
        }}
      </RedemptionLoad>
    </ResultScreen>
  );
}

// ------------------------------------------------------------------ Cancelled

/**
 * RedeemCancelled / DealerSettleCancelled (BS §9.3 #27): points returning in 24 h unless the
 * receiver reports cash given. Also shows the RETURNED end state. If the receiver reports while
 * this is open, the state guard moves on to RedeemDisputed.
 */
export function RedemptionCancelled({ id }: { id: string }) {
  const { t } = useTranslation('redeem');
  const tc = useTranslation('common').t;
  const { q, onRightScreen } = useRedemptionScreen(id);
  const wallet = useWallet();
  useBackGoesHome();
  const r = q.data;
  const dealer = r?.kind === 'D2S';

  const tryAgain = () => {
    if (!r) return;
    if (dealer) {
      goHome('DealerScan');
      return;
    }
    const affordable = (wallet.data?.available ?? 0) >= r.points;
    if (affordable) goHome('RedeemScan', { points: r.points });
    else goHome('Redeem');
  };

  return (
    <ResultScreen
      footer={
        <>
          <Button
            label={dealer ? t('cancelled.scanAgain') : t('cancelled.tryAnotherDealer')}
            icon="scan"
            disabled={!r}
            onPress={tryAgain}
          />
          <Button label={tc('actions.backToHome')} variant="secondary" onPress={() => goHome()} />
        </>
      }
    >
      <RedemptionLoad q={q} ok={onRightScreen}>
        {(r) => {
          const returned = r.state === 'RETURNED';
          const points = groupIN(r.points);
          const available = wallet.data?.available;
          const pts = (n: number | undefined) => (n === undefined ? '…' : t('common.pointsValue', { points: groupIN(n) }));
          return (
            <>
              <Hero
                tone="ink"
                icon="undo"
                title={t('cancelled.title')}
                subtitle={
                  <Trans
                    t={t}
                    i18nKey={returned ? 'cancelled.subtitleReturned' : 'cancelled.subtitle'}
                    values={{ points, hours: CANCEL_RETURN_HOURS, name: r.receiver.name }}
                    components={{ b: <B /> }}
                  />
                }
              />
              <Rows>
                <Row
                  label={t('cancelled.status')}
                  right={
                    returned ? (
                      <StatusChip status="credited" label={t('cancelled.returnedChip')} withIcon />
                    ) : (
                      <StatusChip status="returning" withIcon />
                    )
                  }
                />
                <Row
                  icon="undo"
                  label={returned ? t('cancelled.pointsReturned') : t('cancelled.pointsReturning')}
                  value={`+${points}`}
                />
                {!returned && r.returnAt ? (
                  <Row icon="clock" label={t('cancelled.backBy')} value={futureDateTime(r.returnAt, now())} />
                ) : null}
                <Row icon="card" label={t('cancelled.balanceNow')} value={pts(available)} last={returned} />
                {!returned ? (
                  <Row
                    icon="star"
                    label={t('cancelled.balanceAfter')}
                    value={pts(available === undefined ? undefined : available + r.points)}
                    last
                  />
                ) : null}
              </Rows>
              <InfoBox icon="shieldCheck">{t('cancelled.fraudInfo')}</InfoBox>
            </>
          );
        }}
      </RedemptionLoad>
    </ResultScreen>
  );
}

const styles = StyleSheet.create({
  spacer: { height: 12, backgroundColor: colors.bg },
  content: { paddingTop: 8, gap: 16 },
  skeleton: { alignItems: 'center', gap: 14, paddingTop: 12 },
});
