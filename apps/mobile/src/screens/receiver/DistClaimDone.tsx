import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import type { Claim } from '@/api';
import type { AppParamList } from '@/app/navigation/routes';
import { go, goHome } from '@/app/navigation/nav';
import { ResultSkeleton, useBackToHome, useNow } from '@/components/domain/receiver';
import { ActionBar, Screen } from '@/components/layout/Screen';
import { Button, Hero, QueryView, Row, Rows, Timeline, type TimelineStep, Txt } from '@/components/ui';
import { REVIEW_TIME_TEXT } from '@/config/app';
import { useClaim } from '@/hooks/api';
import { colors } from '@/theme';
import { groupIN, inr, relativeDateTime } from '@/utils/format';

/**
 * DistClaimDone ("Claim submitted", build spec §9.5 #50). Success screen: Back goes Home.
 * Everything comes from the claim; the timeline follows its status (§10.3:
 * SUBMITTED → UNDER_REVIEW → APPROVED → PAID, or REJECTED with points returned).
 */
export function DistClaimDone({ route }: NativeStackScreenProps<AppParamList, 'DistClaimDone'>) {
  const { t } = useTranslation('receiver');
  const { t: tc } = useTranslation('common');
  const q = useClaim(route.params.id);
  const current = useNow(60_000);
  useBackToHome();

  return (
    <Screen
      header={<View style={styles.spacer} />}
      topColor={colors.bg}
      contentStyle={styles.content}
      // Pull down to see whether Pantan has reviewed or paid the claim yet.
      refreshing={q.isRefetching}
      onRefresh={() => void q.refetch()}
      footer={
        <ActionBar>
          <Button label={t('claimDone.viewClaims')} onPress={() => go('DistHistory')} />
          <Button variant="secondary" label={tc('actions.goHome')} onPress={() => goHome()} />
        </ActionBar>
      }
    >
      <QueryView q={q} skeleton={<ResultSkeleton cardHeight={170} />}>
        {(c) => <Body c={c} now={current} />}
      </QueryView>
    </Screen>
  );
}

function Body({ c, now }: { c: Claim; now: Date }) {
  const { t } = useTranslation('receiver');
  const amount = inr(c.amount);
  const body =
    c.status === 'PAID'
      ? t('claimDone.bodyPaid', { amount })
      : c.status === 'REJECTED'
        ? t('claimDone.bodyRejected')
        : t('claimDone.body', { amount });

  const submitted: TimelineStep = {
    state: 'done',
    title: t('claimDone.stepSubmitted'),
    subtitle: relativeDateTime(c.createdAt, now),
  };
  let steps: TimelineStep[];
  if (c.status === 'REJECTED') {
    steps = [
      submitted,
      {
        state: 'done',
        title: t('claimDone.stepRejected'),
        subtitle: c.rejectReason ?? (c.reviewedAt ? relativeDateTime(c.reviewedAt, now) : undefined),
      },
      { state: 'done', title: t('claimDone.stepReturned') },
    ];
  } else {
    const reviewed = c.status === 'APPROVED' || c.status === 'PAID';
    const paid = c.status === 'PAID';
    steps = [
      submitted,
      {
        state: reviewed ? 'done' : 'now',
        title: t('claimDone.stepReview'),
        subtitle: reviewed
          ? c.reviewedAt
            ? relativeDateTime(c.reviewedAt, now)
            : undefined
          : t('claimDone.stepReviewTime', { time: REVIEW_TIME_TEXT }),
      },
      {
        state: paid ? 'done' : reviewed ? 'now' : 'todo',
        title: t('claimDone.stepPayment'),
        subtitle: paid && c.paidAt ? relativeDateTime(c.paidAt, now) : undefined,
      },
      { state: paid ? 'done' : 'todo', title: t('claimDone.stepDeducted') },
    ];
  }

  return (
    <>
      <Hero tone="green" icon="check" title={t('claimDone.title')}>
        <Txt s={16} lh={1.5} c={colors.ink2} align="center" style={styles.heroSub}>
          {body}
        </Txt>
      </Hero>
      <Rows>
        <Row icon="star" label={t('claimDone.points')} value={groupIN(c.points)} />
        <Row icon="card" label={t('claimDone.amount')} value={amount} />
        <Row icon="document" label={t('claimDone.claimId')} value={c.id} last />
      </Rows>
      <Timeline steps={steps} />
    </>
  );
}

const styles = StyleSheet.create({
  // DistClaimDone.html: 12 px spacer, <main> padding 8 20 24, gap 16; hero text max-width 300.
  spacer: { height: 12 },
  content: { paddingTop: 8, gap: 16 },
  heroSub: { maxWidth: 300 },
});
