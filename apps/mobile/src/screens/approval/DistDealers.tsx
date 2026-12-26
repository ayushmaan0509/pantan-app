import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Linking, Pressable, StyleSheet, View } from 'react-native';

import type { MyDealer } from '@/api';
import type { AppParamList } from '@/app/navigation/routes';
import { Icon } from '@/components/icons';
import { TopBar } from '@/components/layout/Bars';
import { Screen } from '@/components/layout/Screen';
import { EmptyState, ErrorCard, SkeletonList, StatusChip, Txt } from '@/components/ui';
import { useMyDealers } from '@/hooks/api';
import { colors } from '@/theme';
import { dayMonthYear, formatMobile, initials } from '@/utils/format';

/**
 * "My Dealers" (ADR-0025): the dealers linked to this distributor, who redeem their points with
 * him. Read only: Pantan approves new dealers, and the distributor gets a "New Dealer Linked"
 * notification, which opens this screen. Active and paused dealers, by shop name; tap a mobile
 * number to call.
 */
export function DistDealers(_: NativeStackScreenProps<AppParamList, 'DistDealers'>) {
  const { t } = useTranslation('approval');
  const q = useMyDealers();
  const [refreshing, setRefreshing] = useState(false);

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await q.refetch();
    } finally {
      setRefreshing(false);
    }
  };

  const list = q.data ?? [];
  return (
    <Screen
      header={<TopBar title={t('myDealers.title')} />}
      contentStyle={styles.content}
      refreshing={refreshing}
      onRefresh={() => void onRefresh()}
    >
      <Txt s={14} lh={1.5} c={colors.ink2}>
        {t('myDealers.intro')}
      </Txt>
      {q.isPending ? (
        <SkeletonList count={3} height={130} />
      ) : q.isError ? (
        <ErrorCard error={q.error} onRetry={() => void q.refetch()} />
      ) : list.length === 0 ? (
        <EmptyState icon="users" title={t('myDealers.emptyTitle')} body={t('myDealers.emptyBody')} />
      ) : (
        <>
          <Txt s={13} w={700} c={colors.ink2}>
            {t('myDealers.count', { count: list.length })}
          </Txt>
          {list.map((d) => (
            <DealerCard key={d.uid} dealer={d} />
          ))}
        </>
      )}
    </Screen>
  );
}

function DealerCard({ dealer: d }: { dealer: MyDealer }) {
  const { t } = useTranslation('approval');
  const place = [d.city, d.state].filter(Boolean).join(', ');
  return (
    <View style={styles.card}>
      <View style={styles.top}>
        <View style={styles.avatar}>
          <Txt s={18} w={800} c={colors.red}>
            {initials(d.shopName)}
          </Txt>
        </View>
        <View style={styles.flex}>
          <Txt s={17} w={800}>
            {d.shopName}
          </Txt>
          {d.name !== d.shopName ? (
            <Txt s={14} w={600}>
              {d.name}
            </Txt>
          ) : null}
          <Txt s={13} c={colors.ink2}>
            {[d.publicId, place].filter(Boolean).join(' · ')}
          </Txt>
        </View>
        {d.status === 'BLOCKED' ? <StatusChip status="cancelled" label={t('myDealers.paused')} /> : null}
      </View>
      <Pressable
        onPress={() => void Linking.openURL(`tel:${d.mobile}`)}
        accessibilityRole="link"
        accessibilityLabel={t('myDealers.call', { name: d.shopName })}
        style={({ pressed }) => [styles.line, pressed && styles.pressed]}
      >
        <Icon name="phone" size={16} color={colors.ink2} />
        <Txt s={14} w={700}>
          {formatMobile(d.mobile)}
        </Txt>
      </Pressable>
      <View style={styles.line}>
        <Icon name="clock" size={16} color={colors.ink2} />
        <Txt s={13} w={600} c={colors.ink2}>
          {t('myDealers.since', { date: dayMonthYear(new Date(d.linkedAt)) })}
        </Txt>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pressed: { opacity: 0.85 },
  content: { paddingTop: 16, gap: 14, paddingBottom: 24 },
  card: {
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 20,
    padding: 16,
    gap: 10,
  },
  top: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.redTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  line: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', minHeight: 28 },
});
