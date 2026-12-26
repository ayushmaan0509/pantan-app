import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import type { Redemption } from '@/api';
import { go, goHome } from '@/app/navigation/nav';
import { ActionBar, Screen } from '@/components/layout/Screen';
import { DisputeMessages } from '@/components/domain/redeem/DisputeMessages';
import { Button, Hero, InfoBox, QueryView, Timeline, type TimelineStep } from '@/components/ui';
import { REVIEW_TIME_TEXT } from '@/config/app';
import { useRedemption } from '@/hooks/api';
import { colors } from '@/theme';
import { groupIN } from '@/utils/format';

import { useBackToHome, useStateRedirect } from './hooks';
import { ResultSkeleton } from './parts';
import { RECEIVERS, type ReceiverRole } from './roles';

/**
 * DealerReported / DistReported ("Reported to Pantan", build spec §9.4 #39, §9.5 #47). The
 * redemption is DISPUTED: points frozen until the admin decides (RESOLVED_RECEIVER /
 * RESOLVED_REDEEMER, reflected in the timeline). A success screen: Back goes Home, unless it
 * was opened from the Redemptions list to view a dispute (`fromList`). ADR-0023: the dispute's
 * messages under the timeline.
 */
export function Reported({ role, id, fromList }: { role: ReceiverRole; id: string; fromList?: boolean }) {
  const { t } = useTranslation('receiver');
  const { t: tc } = useTranslation('common');
  const cfg = RECEIVERS[role];
  const q = useRedemption(id, { poll: true });
  useBackToHome(!fromList);
  useStateRedirect(role, id, q.data?.state, 'reported');

  return (
    <Screen
      header={<View style={styles.spacer} />}
      topColor={colors.bg}
      contentStyle={styles.content}
      footer={
        <ActionBar>
          <Button label={t('reported.backToRedemptions')} onPress={() => go(cfg.routes.list)} />
          <Button variant="secondary" label={tc('actions.goHome')} onPress={() => goHome()} />
        </ActionBar>
      }
    >
      <QueryView q={q} skeleton={<ResultSkeleton />}>
        {(r) => <Body r={r} />}
      </QueryView>
    </Screen>
  );
}

function Body({ r }: { r: Redemption }) {
  const { t } = useTranslation('receiver');
  const name = r.redeemer.name;
  const points = groupIN(r.points);
  // ADR-0014: the redeemer said "I didn't get the cash" (else, old rows: you reported a cancel).
  const noCash = r.disputedBy === 'REDEEMER';
  const decided = r.state === 'RESOLVED_RECEIVER' || r.state === 'RESOLVED_REDEEMER';

  const body =
    r.state === 'RESOLVED_RECEIVER'
      ? t('reported.bodyReceiver', { points })
      : r.state === 'RESOLVED_REDEEMER'
        ? t('reported.bodyRedeemer', { points, name })
        : noCash
          ? t('reported.noCashBody', { points, name })
          : t('reported.body', { points, name });

  const steps: TimelineStep[] = [
    noCash
      ? { state: 'done', title: t('reported.stepGave'), subtitle: t('reported.stepGaveSub') }
      : { state: 'done', title: t('reported.stepCancelled'), subtitle: t('reported.stepCancelledBy', { name }) },
    noCash
      ? { state: 'done', title: t('reported.stepNoCash', { name }), subtitle: t('reported.stepFrozen') }
      : { state: 'done', title: t('reported.stepReported'), subtitle: t('reported.stepFrozen') },
    {
      state: decided ? 'done' : 'now',
      title: t('reported.stepChecking'),
      subtitle: decided ? undefined : t('reported.stepCheckingTime', { time: REVIEW_TIME_TEXT }),
    },
    {
      state: decided ? 'done' : 'todo',
      title: t('reported.stepDecision'),
      subtitle:
        r.state === 'RESOLVED_RECEIVER'
          ? t('reported.stepDecisionReceiver')
          : r.state === 'RESOLVED_REDEEMER'
            ? t('reported.stepDecisionRedeemer', { name })
            : t('reported.stepDecisionBody'),
    },
  ];

  return (
    <>
      <Hero
        tone={noCash && !decided ? 'red' : 'green'}
        icon={noCash && !decided ? 'alert' : 'check'}
        title={noCash && !decided ? t('reported.noCashTitle') : t('reported.title')}
        subtitle={body}
      />
      <Timeline steps={steps} />
      <InfoBox>{t('reported.proof')}</InfoBox>
      {/* ADR-0023: the thread with the redeemer and Pantan. */}
      <DisputeMessages id={r.id} counterparty={name} />
    </>
  );
}

const styles = StyleSheet.create({
  // DealerReported.html: a 12 px spacer instead of a top bar, <main> padding 8 20 24, gap 16.
  spacer: { height: 12 },
  content: { paddingTop: 8, gap: 16 },
});
