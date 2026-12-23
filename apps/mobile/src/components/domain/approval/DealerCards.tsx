import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { go } from '@/app/navigation/nav';
import { Icon } from '@/components/icons';
import { Txt } from '@/components/ui';
import { useDealerRequests, useElectricianRequests } from '@/hooks/api';
import { colors, shadows } from '@/theme';

/* Dealer Home cards for ADR-0013: Scan Box, and the electricians waiting for his approval. */

/** Red card → the dealer's box scanner (same look as the electrician's Scan Product card). */
export function ScanBoxCard() {
  const { t } = useTranslation('approval');
  return (
    <Pressable
      onPress={() => go('DealerBoxScan')}
      accessibilityRole="button"
      accessibilityLabel={t('box.cardTitle')}
      style={({ pressed }) => [styles.scan, pressed && styles.pressed]}
    >
      <View style={styles.scanTile}>
        <Icon name="scanFrame" size={34} color={colors.white} strokeWidth={2} />
      </View>
      <View style={styles.text}>
        <Txt s={22} w={800} c={colors.white}>
          {t('box.cardTitle')}
        </Txt>
        <Txt s={14} lh={1.35} c={colors.white} style={styles.o94}>
          {t('box.cardBody')}
        </Txt>
      </View>
      <View style={styles.scanArrow}>
        <Icon name="arrowRight" size={22} color={colors.red} strokeWidth={2.6} />
      </View>
    </Pressable>
  );
}

/** Amber card while electricians are waiting for him (hidden when none) → DealerElectricians. */
export function NewElectriciansCard() {
  const q = useElectricianRequests('PENDING');
  return <WaitingCard count={q.data?.length ?? 0} ns="requests" route="DealerElectricians" />;
}

/** The distributor's version (ADR-0014 §2): dealers waiting for him → DistDealers. */
export function NewDealersCard() {
  const q = useDealerRequests('PENDING');
  return <WaitingCard count={q.data?.length ?? 0} ns="dealerRequests" route="DistDealers" />;
}

function WaitingCard({
  count,
  ns,
  route,
}: {
  count: number;
  ns: 'requests' | 'dealerRequests';
  route: 'DealerElectricians' | 'DistDealers';
}) {
  const { t } = useTranslation('approval');
  if (count === 0) return null;
  const title = count === 1 ? t(`${ns}.cardOne`) : t(`${ns}.cardMany`, { count });
  return (
    <Pressable
      onPress={() => go(route)}
      accessibilityRole="button"
      accessibilityLabel={title}
      style={({ pressed }) => [styles.todo, pressed && styles.pressed]}
    >
      <View style={styles.todoTile}>
        <Icon name="users" size={24} color={colors.amberStar} strokeWidth={2} />
      </View>
      <View style={styles.text}>
        <Txt s={17} w={800} c={colors.amberText}>
          {title}
        </Txt>
        <Txt s={13} c={colors.amberText}>
          {t(`${ns}.cardBody`)}
        </Txt>
      </View>
      <View style={styles.todoBtn}>
        <Txt s={15} w={800} c={colors.white}>
          {t(`${ns}.view`)}
        </Txt>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.9 },
  o94: { opacity: 0.94 },
  text: { flex: 1, gap: 2 },
  scan: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    paddingVertical: 20,
    paddingHorizontal: 18,
    borderRadius: 22,
    backgroundColor: colors.red,
    ...shadows.scanCard,
  },
  scanTile: {
    width: 64,
    height: 64,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  scanArrow: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  todo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 16,
    borderRadius: 20,
    backgroundColor: colors.amberTint,
    borderWidth: 1,
    borderColor: colors.amberBorder,
  },
  todoTile: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  todoBtn: {
    height: 40,
    paddingHorizontal: 18,
    borderRadius: 999,
    justifyContent: 'center',
    backgroundColor: colors.red,
    ...shadows.redButton,
  },
});
