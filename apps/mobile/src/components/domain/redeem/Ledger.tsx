import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, StyleSheet, View } from 'react-native';

import { ApiError, type LedgerFilter, type LedgerItem, now } from '@/api';
import { go } from '@/app/navigation/nav';
import {
  EmptyState,
  ErrorCard,
  FilterPills,
  HistoryRow,
  MonthHeader,
  Skeleton,
  SkeletonList,
  StatusChip,
  Txt,
} from '@/components/ui';
import { useLedger, useRedemptionFetcher } from '@/hooks/api';
import { useSession } from '@/store/session';
import { toast } from '@/store/ui';
import { colors } from '@/theme';
import { monthYear, relativeDay, signedPoints, groupIN } from '@/utils/format';

import { receiverRoute, redeemerRoute } from './nav';

// ------------------------------------------------------------------ tap routing

/**
 * Opening a ledger item (History, Recent Activity): a redemption goes to the status/result screen
 * for its *current* state — the redeemer's (Redeem… / DealerSettle…) or, for an incoming one, the
 * receiver's (Dealer… / Dist…); claims go to DistClaimDone, gifts to Gifts (ADR-0022). Others
 * aren't tappable.
 */
export function useOpenLedgerItem() {
  const { t } = useTranslation('common');
  const fetchRedemption = useRedemptionFetcher();
  const session = useSession((s) => s.session);
  const open = useCallback(
    async (item: LedgerItem) => {
      if (!item.refId) return;
      if (item.refType === 'CLAIM') {
        go('DistClaimDone', { id: item.refId });
        return;
      }
      if (item.refType === 'GIFT') {
        go('Gifts');
        return;
      }
      if (item.refType !== 'REDEMPTION' || !session) return;
      try {
        const r = await fetchRedemption(item.refId);
        if (r.redeemer.uid === session.uid) {
          go(redeemerRoute(r), { id: r.id });
        } else {
          const route = receiverRoute(r, session.role);
          if (route) go(route, { id: r.id });
        }
      } catch (e) {
        toast(e instanceof ApiError && e.code === 'NETWORK' ? t('errors.network') : t('errors.generic'));
      }
    },
    [fetchRedemption, session, t],
  );
  const canOpen = useCallback(
    (item: LedgerItem) =>
      Boolean(item.refId) && (item.refType === 'CLAIM' || item.refType === 'REDEMPTION' || item.refType === 'GIFT'),
    [],
  );
  return { open, canOpen };
}

// ------------------------------------------------------------------ Recent Activity

/**
 * Rewards "Recent Activity": one card of compact rows — title, relative day, signed points and
 * an icon status chip (BS §9.3 #21).
 */
export function RecentActivity({ items }: { items: LedgerItem[] }) {
  const { t } = useTranslation('redeem');
  const { open, canOpen } = useOpenLedgerItem();
  if (items.length === 0) {
    return (
      <View style={styles.card}>
        <EmptyState icon="history" title={t('rewards.emptyTitle')} body={t('rewards.emptyBody')} />
      </View>
    );
  }
  const today = now();
  return (
    <View style={styles.card}>
      {items.map((it, i) => {
        const color = it.struck ? colors.placeholder : it.points > 0 ? colors.green : colors.ink;
        const pts = it.struck || it.points === 0 ? groupIN(Math.abs(it.points)) : signedPoints(it.points);
        const tappable = canOpen(it);
        return (
          <Pressable
            key={it.id}
            disabled={!tappable}
            onPress={() => void open(it)}
            accessibilityRole={tappable ? 'button' : undefined}
            style={({ pressed }) => [styles.row, i < items.length - 1 && styles.divider, pressed && styles.pressed]}
          >
            <View style={styles.left}>
              <Txt s={16} w={700} numberOfLines={1}>
                {it.title}
              </Txt>
              <Txt s={14} c={colors.ink2}>
                {relativeDay(it.createdAt, today)}
              </Txt>
            </View>
            <View style={styles.right}>
              <Txt s={18} w={800} c={color} strike={it.struck}>
                {pts}
              </Txt>
              <StatusChip status={it.status} withIcon />
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

export function RecentActivitySkeleton() {
  return <Skeleton height={250} radius={20} />;
}

// ------------------------------------------------------------------ History list

type Row = { kind: 'month'; key: string; label: string } | { kind: 'item'; key: string; item: LedgerItem };

/**
 * History / DealerHistory / DistHistory body (BS §9.3 #30): All / Earned / Redeemed pills, month
 * headers, HistoryRow items, infinite scroll from api.getLedger, pull to refresh.
 */
export function LedgerList() {
  const { t } = useTranslation('redeem');
  const [filter, setFilter] = useState<LedgerFilter>('ALL');
  const q = useLedger(filter);
  const { open, canOpen } = useOpenLedgerItem();
  const [refreshing, setRefreshing] = useState(false);

  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [];
    let last = '';
    for (const page of q.data?.pages ?? []) {
      for (const item of page.items) {
        const m = monthYear(new Date(item.createdAt));
        if (m !== last) {
          out.push({ kind: 'month', key: `m-${m}`, label: m });
          last = m;
        }
        out.push({ kind: 'item', key: item.id, item });
      }
    }
    return out;
  }, [q.data]);

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await q.refetch();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <View style={styles.flex}>
      <View style={styles.filters}>
        <FilterPills
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'ALL', label: t('history.all') },
            { value: 'EARNED', label: t('history.earned') },
            { value: 'REDEEMED', label: t('history.redeemed') },
          ]}
        />
      </View>
      {q.isPending ? (
        <View style={styles.pad}>
          <Skeleton width={150} height={18} radius={6} style={styles.monthSkeleton} />
          <SkeletonList count={5} height={96} />
        </View>
      ) : q.isError && !q.data ? (
        <View style={styles.pad}>
          <ErrorCard error={q.error} onRetry={() => void q.refetch()} />
        </View>
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(r) => r.key}
          contentContainerStyle={styles.list}
          showsVerticalScrollIndicator={false}
          onEndReachedThreshold={0.4}
          onEndReached={() => {
            if (q.hasNextPage && !q.isFetchingNextPage) void q.fetchNextPage();
          }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[colors.red]} />}
          ListEmptyComponent={<EmptyState icon="history" title={t('history.emptyTitle')} body={t('history.emptyBody')} />}
          ListFooterComponent={
            q.isFetchingNextPage ? <ActivityIndicator color={colors.red} style={styles.more} /> : undefined
          }
          renderItem={({ item: r }) =>
            r.kind === 'month' ? (
              <MonthHeader label={r.label} />
            ) : (
              <View style={styles.itemGap}>
                <HistoryRow item={r.item} onPress={canOpen(r.item) ? () => void open(r.item) : undefined} />
              </View>
            )
          }
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  card: {
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 20,
    paddingHorizontal: 18,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14 },
  divider: { borderBottomWidth: 1, borderBottomColor: colors.line },
  pressed: { opacity: 0.7 },
  left: { flex: 1, minWidth: 0, gap: 3 },
  right: { alignItems: 'flex-end', gap: 6 },
  filters: { paddingTop: 14, paddingHorizontal: 20, paddingBottom: 12 },
  pad: { paddingHorizontal: 20, gap: 8 },
  monthSkeleton: { marginTop: 12, marginBottom: 8 },
  list: { paddingHorizontal: 20, paddingBottom: 20 },
  itemGap: { marginBottom: 8 },
  more: { marginVertical: 12 },
});
