import { LinearGradient } from 'expo-linear-gradient';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';

import type { Redemption } from '@/api';
import { go, roleRoute } from '@/app/navigation/nav';
import { Icon, type IconName } from '@/components/icons';
import { ErrorCard, SectionHeader, Txt } from '@/components/ui';
import { useFeature, useIncomingRedemptions } from '@/hooks/api';
import { useRole, useSession } from '@/store/session';
import { colors, shadows } from '@/theme';
import { inr } from '@/utils/format';
import { buildQr } from '@/utils/qr';

/* The smaller home cards (BS §8): ScanProductCard, TodoCard, QrCta, QuickAccess. */

// ------------------------------------------------------------------ ScanProductCard

/** Electrician home: red card → Scan. */
export function ScanProductCard() {
  const { t } = useTranslation('home');
  return (
    <Pressable
      onPress={() => go('Scan')}
      accessibilityRole="button"
      accessibilityLabel={t('scanCard.title')}
      style={({ pressed }) => [styles.scan, pressed && styles.pressed]}
    >
      <View style={styles.scanTile}>
        <Icon name="camera" size={34} color={colors.white} strokeWidth={2} />
      </View>
      <View style={styles.scanText}>
        <Txt s={22} w={800} c={colors.white}>
          {t('scanCard.title')}
        </Txt>
        <Txt s={14} lh={1.35} c={colors.white} style={styles.o94}>
          {t('scanCard.subtitle')}
        </Txt>
      </View>
      <View style={styles.scanArrow}>
        <Icon name="arrowRight" size={22} color={colors.red} strokeWidth={2.6} />
      </View>
    </Pressable>
  );
}

// ------------------------------------------------------------------ TodoCard

const newest = (list: Redemption[]) =>
  [...list].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())[0];

/**
 * Dealer/distributor home: shown only while at least one incoming cash request waits for his
 * Give cash / Decline (HELD, ADR-0014)
 * (`useIncomingRedemptions().inProgress`). Opens the newest one's request detail.
 */
export function TodoCard() {
  const { t } = useTranslation('home');
  const role = useRole();
  const q = useIncomingRedemptions();
  if (q.isError) return <ErrorCard error={q.error} onRetry={() => void q.refetch()} />;
  const held = q.data?.inProgress.filter((r) => r.state === 'HELD') ?? [];
  if (held.length === 0 || role === 'ELECTRICIAN') return null;
  const top = newest(held);
  const dealer = role === 'DEALER';
  const open = () =>
    dealer ? go('DealerRequestDetail', { id: top.id }) : go('DistRequestDetail', { id: top.id });
  const title = held.length === 1 ? t('todo.titleOne') : t('todo.titleMany', { count: held.length });
  return (
    <Pressable
      onPress={open}
      accessibilityRole="button"
      style={({ pressed }) => [styles.todo, pressed && styles.pressed]}
    >
      <View style={styles.todoTile}>
        <Icon name="inbox" size={24} color={colors.amberStar} strokeWidth={2} />
      </View>
      <View style={styles.todoText}>
        <Txt s={17} w={800} c={colors.amberText}>
          {title}
        </Txt>
        <Txt s={13} c={colors.amberText}>
          {t(dealer ? 'todo.subtitleDealer' : 'todo.subtitleDistributor', {
            name: top.redeemer.name,
            amount: inr(top.points),
          })}
        </Txt>
      </View>
      <View style={styles.todoBtn}>
        <Txt s={15} w={800} c={colors.white}>
          {t('todo.view')}
        </Txt>
      </View>
    </Pressable>
  );
}

// ------------------------------------------------------------------ QrCta

/** Dealer home: dark card with a mini (real) QR of the dealer's payload → DealerQR. */
export function QrCta() {
  const { t } = useTranslation('home');
  const publicId = useSession((s) => s.session?.publicId) ?? '';
  return (
    <Pressable
      onPress={() => go('DealerQR')}
      accessibilityRole="button"
      accessibilityLabel={t('qrCta.title')}
      style={({ pressed }) => [styles.qrCta, pressed && styles.pressed]}
    >
      <View style={styles.qrTile}>
        {publicId ? <QRCode value={buildQr('DEALER', publicId)} size={42} color={colors.ink} backgroundColor={colors.white} /> : null}
      </View>
      <View style={styles.todoText}>
        <Txt s={17} w={800} c={colors.white}>
          {t('qrCta.title')}
        </Txt>
        <Txt s={13} lh={1.4} c={colors.white} style={styles.o80}>
          {t('qrCta.subtitle')}
        </Txt>
      </View>
      <Icon name="chevronRight" size={22} color={colors.white} strokeWidth={2.4} />
    </Pressable>
  );
}

// ------------------------------------------------------------------ QuickAccess

// CSS linear-gradient(145deg, …) on a square tile, as start/end points.
const G_START = { x: 0.1, y: -0.07 };
const G_END = { x: 0.9, y: 1.07 };

function Tile({
  icon,
  label,
  gradient,
  shadow,
  onPress,
}: {
  icon: IconName;
  label: string;
  gradient: readonly [string, string];
  shadow: object;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.tile, pressed && styles.pressed]}
    >
      <View style={[styles.tileIconShadow, shadow]}>
        <LinearGradient colors={gradient} start={G_START} end={G_END} style={styles.tileIcon}>
          <Icon name={icon} size={24} color={colors.white} strokeWidth={2.2} />
        </LinearGradient>
      </View>
      <Txt s={14} w={700} lh={1.25}>
        {label}
      </Txt>
    </Pressable>
  );
}

/** "Quick Access" heading + 3 gradient tiles: Catalogue, the role's History, Offers. */
export function QuickAccess() {
  const { t } = useTranslation('home');
  // ADR-0012 §4: a paused catalogue or offers loses its tile.
  const catalogue = useFeature('catalogue');
  const offers = useFeature('offers');
  return (
    <>
      <SectionHeader title={t('quick.title')} />
      <View style={styles.grid}>
        {catalogue ? (
          <Tile
            icon="grid"
            label={t('quick.catalogue')}
            gradient={colors.quickBlue}
            shadow={shadows.quickBlue}
            onPress={() => go('Catalogue')}
          />
        ) : null}
        <Tile
          icon="history"
          label={t('quick.history')}
          gradient={colors.quickGreen}
          shadow={shadows.quickGreen}
          onPress={() => go(roleRoute('history'))}
        />
        {offers ? (
          <Tile
            icon="tag"
            label={t('quick.offers')}
            gradient={colors.quickOrange}
            shadow={shadows.quickOrange}
            onPress={() => go('Offers')}
          />
        ) : null}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.9 },
  o94: { opacity: 0.94 },
  o80: { opacity: 0.8 },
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
  scanText: { flex: 1, gap: 4 },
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
  todoText: { flex: 1, gap: 2 },
  todoBtn: {
    height: 40,
    paddingHorizontal: 18,
    borderRadius: 999,
    justifyContent: 'center',
    backgroundColor: colors.red,
    ...shadows.redButton,
  },
  qrCta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 20,
    backgroundColor: colors.ink,
  },
  qrTile: {
    width: 56,
    height: 56,
    borderRadius: 14,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  grid: { flexDirection: 'row', gap: 10 },
  tile: {
    flex: 1,
    minWidth: 0,
    minHeight: 104,
    padding: 14,
    gap: 10,
    alignItems: 'flex-start',
    borderRadius: 18,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
  },
  tileIconShadow: { width: 46, height: 46, borderRadius: 14, backgroundColor: colors.white },
  tileIcon: { width: 46, height: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
});
