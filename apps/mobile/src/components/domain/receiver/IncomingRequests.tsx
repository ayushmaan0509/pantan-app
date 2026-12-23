import { Fragment, useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet } from 'react-native';

import type { Redemption, StatusKey } from '@/api';
import { go } from '@/app/navigation/nav';
import { TopBar } from '@/components/layout/Bars';
import { Screen } from '@/components/layout/Screen';
import { EmptyState, QueryView, Skeleton, Txt } from '@/components/ui';
import { useIncomingRedemptions } from '@/hooks/api';
import { colors, radii } from '@/theme';
import { inr, isToday, relativeDateTime, relativeDay, time12 } from '@/utils/format';

import { useNow, useRefetchOnFocus } from './hooks';
import { RequestRow, SectionLabel } from './parts';
import { RECEIVERS, type ReceiverRole } from './roles';

type Section = 'inProgress' | 'today' | 'earlier';

/** Chip per state (DealerRequests.html: HELD "Collecting cash", COMPLETED "Completed", cancelled "Cancelled"). */
const STATUS: Record<Redemption['state'], StatusKey> = {
  HELD: 'pending',
  CASH_GIVEN: 'collecting',
  COMPLETED: 'done',
  RESOLVED_RECEIVER: 'received',
  CANCELLED_RETURNING: 'cancelled',
  RETURNED: 'cancelled',
  RESOLVED_REDEEMER: 'cancelled',
  DISPUTED: 'review',
};

/**
 * DealerRequests / DistRequests ("Redemptions", build spec §9.4 #36, §9.5 #47). Incoming
 * redemptions grouped IN PROGRESS / TODAY / EARLIER by the API. Rows open the screen for the
 * redemption's state, where a HELD one is answered Give cash / Decline (ADR-0014 §1).
 */
export function IncomingRequests({ role }: { role: ReceiverRole }) {
  const { t } = useTranslation('receiver');
  const cfg = RECEIVERS[role];
  const q = useIncomingRedemptions();
  const current = useNow(60_000);
  const [refreshing, setRefreshing] = useState(false);
  const { refetch } = q;
  useRefetchOnFocus(refetch);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await refetch();
    } finally {
      setRefreshing(false);
    }
  }, [refetch]);

  const timeFor = (r: Redemption, section: Section) => {
    if (section === 'earlier') return relativeDay(r.createdAt, current);
    if (section === 'inProgress' && (cfg.inProgressDateTime || !isToday(r.createdAt, current))) {
      return relativeDateTime(r.createdAt, current);
    }
    return time12(new Date(r.createdAt));
  };

  const open = (r: Redemption) => {
    switch (r.state) {
      case 'HELD':
      case 'CASH_GIVEN':
        return go(cfg.routes.detail, { id: r.id });
      case 'CANCELLED_RETURNING':
        return go(cfg.routes.cancel, { id: r.id });
      case 'DISPUTED':
        return go(cfg.routes.reported, { id: r.id, fromList: true });
      default:
        return go(cfg.routes.history);
    }
  };

  return (
    <Screen
      header={<TopBar title={t('requests.title')} />}
      inTabs
      refreshing={refreshing}
      onRefresh={onRefresh}
      contentStyle={styles.content}
    >
      <Txt s={15} lh={1.5} c={colors.ink2}>
        {t(cfg.copy.intro)}
      </Txt>
      <QueryView q={q} skeleton={<ListSkeleton />}>
        {(g) => {
          const sections = (
            [
              ['inProgress', g.inProgress],
              ['today', g.today],
              ['earlier', g.earlier],
            ] as const
          ).filter(([, items]) => items.length > 0);
          if (sections.length === 0) {
            return <EmptyState icon="inbox" title={t('requests.emptyTitle')} body={t(cfg.copy.empty)} />;
          }
          return sections.map(([key, items], i) => (
            <Fragment key={key}>
              <SectionLabel label={t(`requests.${key}`)} first={i === 0} />
              {items.map((r) => (
                <RequestRow
                  key={r.id}
                  name={r.redeemer.name}
                  meta={t(r.state === 'CANCELLED_RETURNING' ? 'requests.metaCancelled' : 'requests.meta', {
                    id: r.redeemer.publicId,
                    time: timeFor(r, key),
                  })}
                  amount={inr(r.points)}
                  status={STATUS[r.state]}
                  highlight={r.state === 'HELD' || r.state === 'CASH_GIVEN'}
                  onPress={() => open(r)}
                />
              ))}
            </Fragment>
          ));
        }}
      </QueryView>
    </Screen>
  );
}

function ListSkeleton() {
  return (
    <>
      <Skeleton width={110} height={16} radius={6} style={styles.skelLabel} />
      <Skeleton height={76} radius={radii.xl} />
      <Skeleton width={70} height={16} radius={6} style={styles.skelLabel} />
      <Skeleton height={76} radius={radii.xl} />
      <Skeleton height={76} radius={radii.xl} />
    </>
  );
}

const styles = StyleSheet.create({
  // DealerRequests.html <main>: padding 16 20 20, gap 10.
  content: { paddingTop: 16, gap: 10 },
  skelLabel: { marginTop: 6 },
});
