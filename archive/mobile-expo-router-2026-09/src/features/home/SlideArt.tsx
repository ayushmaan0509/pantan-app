import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Ellipse, G, Rect } from 'react-native-svg';

import { PointsIcon } from '../../components/icons';
import { color, font, radius } from '../../theme/tokens';
import type { HomeSlideVariant } from './mockHomeData';

// Decorative QR from the prototype — artwork, not a scannable code.
const QR_ROWS = [
  '111111101010001111111',
  '100000101101101000001',
  '101110100000001011101',
  '101110101000001011101',
  '101110100100101011101',
  '100000101000001000001',
  '111111100010101111111',
  '000000000011100000000',
  '010101100000000100000',
  '100110010111001010100',
  '001101110110100110000',
  '000101100011010010101',
  '001100110111101101001',
  '000000001011101110101',
  '111111101001110100110',
  '100000100011101111101',
  '101110101000100100001',
  '101110101110101000000',
  '101110101011001001100',
  '100000100110010000100',
  '111111101110100111110',
];
const QR_SIZE = 74;
const QR_CELL = QR_SIZE / QR_ROWS.length;

function QrArt() {
  return (
    <View style={styles.qrWrap}>
      <View style={styles.qrCard}>
        <Svg width={QR_SIZE} height={QR_SIZE} viewBox={`0 0 ${QR_SIZE} ${QR_SIZE}`}>
          {QR_ROWS.flatMap((row, y) =>
            [...row].map((cell, x) =>
              cell === '1' ? (
                <Rect
                  key={`${x}-${y}`}
                  x={x * QR_CELL}
                  y={y * QR_CELL}
                  width={QR_CELL + 0.3}
                  height={QR_CELL + 0.3}
                  fill={color.ink.primary}
                />
              ) : null,
            ),
          )}
        </Svg>
      </View>
      <View style={styles.qrBadge}>
        <PointsIcon size={16} color={color.semantic.warning.textStrong} strokeWidth={2.2} />
        <Text style={styles.qrBadgeText}>+100</Text>
      </View>
    </View>
  );
}

const COIN_FILLS = ['#E0A93B', '#EDBB4F', '#F4C95E'];

function CoinsArt() {
  return (
    <View style={styles.coinsWrap}>
      {COIN_FILLS.map((fill, i) => (
        <Svg key={fill} width={82} height={26} style={i > 0 && styles.coinStacked}>
          <Ellipse
            cx={41}
            cy={13}
            rx={40}
            ry={12}
            fill={fill}
            stroke={color.semantic.warning.border}
            strokeWidth={2}
          />
        </Svg>
      ))}
      <View style={styles.coinFace}>
        <Svg width={92} height={92} style={StyleSheet.absoluteFill}>
          <Circle
            cx={46}
            cy={46}
            r={44.5}
            fill="#F7D271"
            stroke={color.semantic.warning.border}
            strokeWidth={3}
          />
        </Svg>
        <Text style={styles.coinSymbol}>₹</Text>
      </View>
    </View>
  );
}

function ProductsArt() {
  return (
    <View style={styles.productsWrap}>
      <View style={styles.fanBox}>
        <Svg width={76} height={76} viewBox="0 0 120 120">
          <G fill="#E6E1DB" stroke={color.surface.fillMuted} strokeWidth={2}>
            {[0, 120, 240].map((deg) => (
              <Ellipse key={deg} cx={60} cy={33} rx={11} ry={25} rotation={deg} origin="60, 60" />
            ))}
          </G>
          <Circle
            cx={60}
            cy={60}
            r={12}
            fill="#FFFFFF"
            stroke={color.surface.fillMuted}
            strokeWidth={2}
          />
          <Circle cx={60} cy={60} r={4} fill={color.brand.primary} />
        </Svg>
      </View>
      <View style={styles.switchBox}>
        <Svg width={56} height={56} viewBox="0 0 120 120">
          <Rect
            x={22}
            y={22}
            width={76}
            height={76}
            rx={10}
            fill="#FFFFFF"
            stroke={color.surface.fillMedium}
            strokeWidth={2}
          />
          <Rect
            x={44}
            y={34}
            width={32}
            height={52}
            rx={5}
            fill="#F3F1EE"
            stroke={color.surface.fillMuted}
            strokeWidth={2}
          />
          <Rect
            x={48}
            y={38}
            width={24}
            height={22}
            rx={3}
            fill="#FFFFFF"
            stroke={color.surface.fillMuted}
            strokeWidth={1.5}
          />
          <Circle cx={60} cy={76} r={3} fill={color.brand.primary} />
        </Svg>
      </View>
    </View>
  );
}

export function SlideArt({ variant }: { variant: HomeSlideVariant }) {
  return (
    <View style={styles.column} importantForAccessibility="no-hide-descendants" accessible={false}>
      {variant === 'scan' && <QrArt />}
      {variant === 'points' && <CoinsArt />}
      {variant === 'products' && <ProductsArt />}
    </View>
  );
}

const styles = StyleSheet.create({
  column: {
    width: 116,
    alignItems: 'center',
    justifyContent: 'center',
  },
  qrWrap: {
    alignItems: 'center',
  },
  qrCard: {
    width: 100,
    height: 100,
    borderRadius: radius.xl,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    transform: [{ rotate: '5deg' }],
    boxShadow: '0 10px 22px rgba(0,0,0,0.18)',
  },
  qrBadge: {
    marginTop: -14,
    height: 36,
    paddingHorizontal: 12,
    borderRadius: radius.pill,
    backgroundColor: color.semantic.warning.background,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    boxShadow: '0 6px 14px rgba(0,0,0,0.16)',
  },
  qrBadgeText: {
    color: color.semantic.warning.textStrong,
    fontSize: 15,
    fontFamily: font.family.extrabold,
  },
  coinsWrap: {
    alignItems: 'center',
  },
  coinStacked: {
    marginTop: -12,
  },
  coinFace: {
    width: 92,
    height: 92,
    marginTop: -6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  coinSymbol: {
    color: color.semantic.warning.text,
    fontSize: 36,
    fontFamily: font.family.extrabold,
    includeFontPadding: false,
  },
  productsWrap: {
    width: 116,
  },
  fanBox: {
    width: 88,
    height: 88,
    borderRadius: radius.xl,
    backgroundColor: '#34302D',
    alignSelf: 'flex-end',
    alignItems: 'center',
    justifyContent: 'center',
  },
  switchBox: {
    width: 66,
    height: 66,
    borderRadius: radius.lg,
    backgroundColor: '#3D3935',
    borderWidth: 3,
    borderColor: '#24211F',
    alignSelf: 'flex-start',
    marginTop: -22,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
