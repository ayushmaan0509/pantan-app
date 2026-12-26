import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useTranslation } from 'react-i18next';

import { go, goHome } from '@/app/navigation/nav';
import type { AppParamList } from '@/app/navigation/routes';
import { popTo, toTab, useBackGoesHome } from '@/components/domain/redeem/nav';
import { DisputeMessages } from '@/components/domain/redeem/DisputeMessages';
import { PartnerCardSkeleton, PartnerCard } from '@/components/domain/redeem/Partner';
import {
  RedemptionCancelled,
  RedemptionDone,
  RedemptionWaiting,
  ResultScreen,
  ResultSkeleton,
  useRedemptionScreen,
} from '@/components/domain/redeem/Results';
import { Button, ErrorCard, Hero, InfoBox, Row, Rows, StatusChip, Timeline, type TimelineStep } from '@/components/ui';
import { REVIEW_TIME_TEXT } from '@/config/app';
import { usePartner } from '@/hooks/api';
import { groupIN, inr } from '@/utils/format';

type P<R extends keyof AppParamList> = NativeStackScreenProps<AppParamList, R>;

export function RedeemWaiting({ route }: P<'RedeemWaiting'>) {
  return <RedemptionWaiting id={route.params.id} />;
}

export function RedeemDone({ route }: P<'RedeemDone'>) {
  return <RedemptionDone id={route.params.id} />;
}

export function RedeemCancelled({ route }: P<'RedeemCancelled'>) {
  return <RedemptionCancelled id={route.params.id} />;
}

export function DealerSettleWaiting({ route }: P<'DealerSettleWaiting'>) {
  return <RedemptionWaiting id={route.params.id} />;
}

export function DealerSettleDone({ route }: P<'DealerSettleDone'>) {
  return <RedemptionDone id={route.params.id} />;
}

export function DealerSettleCancelled({ route }: P<'DealerSettleCancelled'>) {
  return <RedemptionCancelled id={route.params.id} />;
}

// ------------------------------------------------------------------ RedeemDisputed

/**
 * "Under review" (BS §9.3 #28): the receiver reported cash given, points frozen while Pantan
 * checks. Also shows the decision once resolved (RESOLVED_RECEIVER / RESOLVED_REDEEMER). Used by
 * both redeemers (electrician and dealer). ADR-0023: the dispute's messages under the details.
 */
export function RedeemDisputed({ route }: P<'RedeemDisputed'>) {
  const { t } = useTranslation('redeem');
  const tc = useTranslation('common').t;
  const { id } = route.params;
  const { q, onRightScreen } = useRedemptionScreen(id);
  useBackGoesHome();
  const r = q.data;
  const open = r?.state === 'DISPUTED';

  return (
    <ResultScreen
      footer={
        <>
          {open ? (
            <Button
              label={t('disputed.tellUs')}
              icon="chat"
              onPress={() => go('ReportIssue', { category: t('disputed.reportCategory'), refId: id })}
            />
          ) : null}
          <Button label={tc('actions.backToHome')} variant={open ? 'secondary' : 'primary'} onPress={() => goHome()} />
        </>
      }
    >
      {r && onRightScreen ? (
        (() => {
          const name = r.receiver.name;
          const points = groupIN(r.points);
          const amount = inr(r.points);
          const toReceiver = r.state === 'RESOLVED_RECEIVER';
          // ADR-0014: he said "I didn't get the cash", or (old rows) the receiver reported a cancel.
          const noCash = r.disputedBy === 'REDEEMER';
          const steps: TimelineStep[] = [
            noCash
              ? { state: 'done', title: t('disputed.noCashStep1', { name }), subtitle: t('disputed.noCashStep1Sub') }
              : { state: 'done', title: t('disputed.step1'), subtitle: t('disputed.step1Sub') },
            noCash
              ? { state: 'done', title: t('disputed.noCashStep2'), subtitle: t('disputed.noCashStep2Sub') }
              : { state: 'done', title: t('disputed.step2', { name }), subtitle: t('disputed.step2Sub') },
            open
              ? { state: 'now', title: t('disputed.step3'), subtitle: t('disputed.step3Sub', { time: REVIEW_TIME_TEXT }) }
              : { state: 'done', title: t('disputed.step3Done') },
            open
              ? { state: 'todo', title: t('disputed.step4'), subtitle: t('disputed.step4Sub') }
              : {
                  state: 'done',
                  title: t('disputed.step4'),
                  subtitle: toReceiver ? t('disputed.step4Receiver', { name }) : t('disputed.step4Redeemer'),
                },
          ];
          return (
            <>
              {open ? (
                <Hero
                  tone="red"
                  icon="alert"
                  title={t('disputed.title')}
                  subtitle={t(noCash ? 'disputed.noCashSubtitle' : 'disputed.subtitle', { name, amount, points })}
                />
              ) : (
                <Hero
                  tone={toReceiver ? 'ink' : 'green'}
                  icon="check"
                  title={t('disputed.resolvedTitle')}
                  subtitle={
                    toReceiver
                      ? t('disputed.resolvedReceiver', { name, amount, points })
                      : t('disputed.resolvedRedeemer', { points })
                  }
                />
              )}
              <Timeline steps={steps} />
              <Rows>
                <Row
                  label={t('disputed.status')}
                  right={
                    open ? (
                      <StatusChip status="review" withIcon />
                    ) : toReceiver ? (
                      <StatusChip status="done" label={t('disputed.decidedChip')} withIcon />
                    ) : (
                      <StatusChip status="credited" label={t('disputed.returnedChip')} withIcon />
                    )
                  }
                />
                <Row label={t('disputed.requestId')} value={r.id} />
                <Row
                  label={open ? t('disputed.pointsFrozen') : t('disputed.points')}
                  value={t('common.pointsValue', { points })}
                  last
                />
              </Rows>
              {/* ADR-0023: the thread with the receiver and Pantan. */}
              <DisputeMessages id={r.id} counterparty={name} />
            </>
          );
        })()
      ) : q.isError && !q.data ? (
        <ErrorCard error={q.error} onRetry={() => void q.refetch()} />
      ) : (
        <ResultSkeleton cards={2} />
      )}
    </ResultScreen>
  );
}

// ------------------------------------------------------------------ RedeemPaused

/** "Not taking redemptions" (BS §9.3 #29): the dealer paused; nothing moved. */
export function RedeemPaused({ route }: P<'RedeemPaused'>) {
  const { t } = useTranslation('redeem');
  const { partnerId, points } = route.params;
  const partner = usePartner(partnerId, 'DEALER');
  const p = partner.data;
  return (
    <ResultScreen
      footer={
        <>
          <Button label={t('paused.scanAnother')} icon="scan" onPress={() => popTo('RedeemScan', { points })} />
          <Button label={t('paused.backToRewards')} variant="secondary" onPress={() => toTab('Rewards')} />
        </>
      }
    >
      <Hero
        tone="ink"
        icon="pause"
        title={t('paused.title')}
        subtitle={t('paused.subtitle', { name: p?.name ?? partnerId })}
      />
      {p ? (
        <PartnerCard partner={p} />
      ) : partner.isError ? (
        <ErrorCard error={partner.error} onRetry={() => void partner.refetch()} />
      ) : (
        <PartnerCardSkeleton />
      )}
      <InfoBox icon="info">{t('paused.info')}</InfoBox>
    </ResultScreen>
  );
}
