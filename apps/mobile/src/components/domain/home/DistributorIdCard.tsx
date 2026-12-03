import * as Clipboard from 'expo-clipboard';
import { useTranslation } from 'react-i18next';
import { Share, StyleSheet, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import Svg, { Circle, Path } from 'react-native-svg';

import type { DistributorCard } from '@/api';
import { Icon } from '@/components/icons';
import { PantanSymbol } from '@/components/illustrations';
import { QrZoom, Skeleton, Txt } from '@/components/ui';
import { toast } from '@/store/ui';
import { colors, shadows } from '@/theme';
import { dayMonthYear, initials } from '@/utils/format';

import { DashedLine, OutlineButton } from './primitives';

/**
 * Distributor ID card (BS §9.5 #45). Used on DistHome (with actions) and DistApproved.
 * CONTRACT (other areas import it): `DistributorIdCard({ card, showActions })`.
 * With `showActions`: the hint line under the card, Copy ID (clipboard + toast) and Share.
 */
export function DistributorIdCard({ card, showActions }: { card: DistributorCard; showActions?: boolean }) {
  const { t } = useTranslation('home');
  const id = card.distributorId;

  const copy = async () => {
    try {
      await Clipboard.setStringAsync(id);
      toast(t('distCard.copied'));
    } catch {
      // Clipboard unavailable: nothing useful to tell the user.
    }
  };
  const share = () => {
    void Share.share({ message: t('distCard.shareMessage', { id }) }).catch(() => undefined);
  };

  const cardView = (
    <View style={styles.shadow}>
      <View style={styles.card}>
        <View style={styles.strip}>
          <View style={styles.stripLeft}>
            <View style={styles.logoTile}>
              <PantanSymbol height={13} />
            </View>
            <Txt s={11} w={800} ls={0.14} c={colors.white}>
              {t('distCard.title')}
            </Txt>
          </View>
          <View style={styles.lanyard} />
          <View style={styles.verified}>
            <Icon name="shieldCheck" size={14} color={colors.white} strokeWidth={2.4} />
            <Txt s={11} w={800} ls={0.06} c={colors.white}>
              {t('distCard.verified')}
            </Txt>
          </View>
        </View>

        <View style={styles.body}>
          <View style={styles.seal}>
            <HoloSeal size={34} />
          </View>
          <View style={styles.photo}>
            <Txt s={22} w={800} c={colors.red}>
              {initials(card.name)}
            </Txt>
          </View>
          <View style={styles.info}>
            <Txt s={17} w={800} lh={1.2}>
              {card.name}
            </Txt>
            <Txt s={12.5} w={600} c={colors.ink2}>
              {t('distCard.owner', { name: card.ownerName })}
            </Txt>
            <Txt s={12.5} w={600} c={colors.ink2}>
              {card.serviceAreas.join(', ')}
            </Txt>
            <Txt s={12} w={700} c={colors.greenText}>
              {t('distCard.issued', { date: dayMonthYear(new Date(card.issuedAt)) })}
            </Txt>
          </View>
        </View>

        <View style={styles.idStripBg}>
          <DashedLine />
        </View>
        <View style={styles.idStrip}>
          <View style={styles.idText}>
            <Txt s={10} w={800} ls={0.14} c={colors.ink2}>
              {t('distCard.idNumber')}
            </Txt>
            <Txt s={26} w={800} lh={1} ls={0.1} style={styles.tabular} selectable>
              {id}
            </Txt>
          </View>
          <QrZoom value={card.qrPayload} title={id}>
            <View style={styles.qr} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              <QRCode value={card.qrPayload} size={46} color={colors.ink} backgroundColor={colors.white} />
            </View>
          </QrZoom>
        </View>
      </View>
    </View>
  );

  if (!showActions) return cardView;
  return (
    <View style={styles.withActions}>
      {cardView}
      <Txt s={13} lh={1.45} c={colors.ink2} align="center">
        {t('distCard.shareHint')}
      </Txt>
      <View style={styles.actions}>
        <OutlineButton icon="copy" label={t('distCard.copy')} onPress={() => void copy()} height={46} />
        <OutlineButton icon="share" label={t('distCard.share')} onPress={share} height={46} />
      </View>
    </View>
  );
}

export function DistributorIdCardSkeleton({ showActions }: { showActions?: boolean }) {
  return (
    <View style={styles.withActions}>
      <Skeleton height={232} radius={18} />
      {showActions ? (
        <View style={styles.actions}>
          <Skeleton height={46} radius={16} style={styles.flex} />
          <Skeleton height={46} radius={16} style={styles.flex} />
        </View>
      ) : null}
    </View>
  );
}

// ------------------------------------------------------------------ holographic seal

// conic-gradient(from 30deg, #F7D271, #F4A9B6, #A9C8F4, #B9E8C9, #F7D271), drawn as thin wedges.
const SEAL_STOPS = ['#F7D271', '#F4A9B6', '#A9C8F4', '#B9E8C9', '#F7D271'];
const WEDGES = 60;

function lerpHex(a: string, b: string, f: number) {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
  const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  return '#' + pa.map((v, i) => Math.round(v + (pb[i] - v) * f).toString(16).padStart(2, '0')).join('');
}

function sealColor(t: number) {
  const seg = (SEAL_STOPS.length - 1) * t;
  const i = Math.min(SEAL_STOPS.length - 2, Math.floor(seg));
  return lerpHex(SEAL_STOPS[i], SEAL_STOPS[i + 1], seg - i);
}

const SEAL_PATHS = Array.from({ length: WEDGES }, (_, k) => {
  const from = 30 + (360 / WEDGES) * k;
  const to = from + 360 / WEDGES + 0.6; // slight overlap hides seams
  const pt = (deg: number) => {
    const r = ((deg - 90) * Math.PI) / 180; // CSS conic: 0deg points up, clockwise
    return `${(50 + 50 * Math.cos(r)).toFixed(2)} ${(50 + 50 * Math.sin(r)).toFixed(2)}`;
  };
  return { d: `M50 50 L${pt(from)} A50 50 0 0 1 ${pt(to)} Z`, color: sealColor((k + 0.5) / WEDGES) };
});

/** Small holographic seal with the Pantan symbol (approximates the HTML's conic gradient). */
function HoloSeal({ size }: { size: number }) {
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} viewBox="0 0 100 100" style={StyleSheet.absoluteFill} opacity={0.9}>
        {SEAL_PATHS.map((p, i) => (
          <Path key={i} d={p.d} fill={p.color} />
        ))}
        {/* inset 0 0 0 3px rgba(255,255,255,.55) */}
        <Circle cx={50} cy={50} r={50 - 4.4} stroke="rgba(255,255,255,0.55)" strokeWidth={8.8} fill="none" />
      </Svg>
      <PantanSymbol height={15} color="rgba(28,27,26,0.55)" />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  withActions: { gap: 10 },
  actions: { flexDirection: 'row', gap: 10 },
  shadow: { borderRadius: 18, backgroundColor: colors.idCard, ...shadows.idCard },
  card: {
    borderRadius: 18,
    overflow: 'hidden',
    backgroundColor: colors.idCard,
    borderWidth: 1,
    borderColor: colors.idBorder,
  },
  strip: {
    height: 42,
    paddingTop: 6,
    paddingHorizontal: 14,
    backgroundColor: colors.red,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  stripLeft: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  logoTile: {
    width: 22,
    height: 22,
    borderRadius: 6,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  lanyard: {
    position: 'absolute',
    left: '50%',
    top: 5,
    width: 34,
    height: 6,
    marginLeft: -17,
    borderRadius: 99,
    backgroundColor: 'rgba(0,0,0,0.22)',
  },
  verified: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  body: { flexDirection: 'row', gap: 14, paddingTop: 16, paddingHorizontal: 14, paddingBottom: 14 },
  seal: { position: 'absolute', right: 12, top: 12 },
  photo: {
    width: 64,
    height: 76,
    borderRadius: 10,
    backgroundColor: colors.redTint,
    borderWidth: 1,
    borderColor: '#F0C6CD',
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Right padding keeps long names clear of the seal.
  info: { flex: 1, minWidth: 0, gap: 3, paddingTop: 2, paddingRight: 34 },
  idStripBg: { backgroundColor: colors.idStrip },
  idStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingTop: 12,
    paddingHorizontal: 14,
    paddingBottom: 14,
    backgroundColor: colors.idStrip,
  },
  idText: { gap: 3, flexShrink: 1 },
  tabular: { fontVariant: ['tabular-nums'] },
  qr: {
    padding: 4,
    borderRadius: 8,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
  },
});
