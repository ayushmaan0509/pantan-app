import type { ComponentType } from 'react';
import Svg, { Circle, Ellipse, G, Path, Rect } from 'react-native-svg';

import { color } from '../../theme/tokens';
import type { ProductCategory } from './mockCatalogue';

// Prototype placeholder illustrations (120×120 viewBox), one per category — real product
// photography is a content task (product.schema.json images).
const LINE = color.surface.fillMedium; // #D6D0C9
const LINE_MUTED = color.surface.fillMuted; // #CFC8C0
const PANEL = '#F3F1EE';
const DARK = '#57534E';

function SwitchArt() {
  return (
    <>
      <Rect x={22} y={22} width={76} height={76} rx={10} fill="#FFFFFF" stroke={LINE} strokeWidth={2} />
      <Rect x={44} y={34} width={32} height={52} rx={5} fill={PANEL} stroke={LINE_MUTED} strokeWidth={2} />
      <Rect x={48} y={38} width={24} height={22} rx={3} fill="#FFFFFF" stroke={LINE_MUTED} strokeWidth={1.5} />
      <Circle cx={60} cy={76} r={3} fill={color.brand.primary} />
    </>
  );
}

function SocketArt() {
  return (
    <>
      <Rect x={22} y={22} width={76} height={76} rx={10} fill="#FFFFFF" stroke={LINE} strokeWidth={2} />
      <Circle cx={60} cy={60} r={25} fill={PANEL} stroke={LINE_MUTED} strokeWidth={2} />
      <Rect x={57} y={43} width={6} height={11} rx={2} fill={DARK} />
      <Rect x={46} y={62} width={5} height={10} rx={2} fill={DARK} />
      <Rect x={69} y={62} width={5} height={10} rx={2} fill={DARK} />
    </>
  );
}

function McbArt() {
  return (
    <>
      <Rect x={40} y={16} width={40} height={88} rx={4} fill="#FFFFFF" stroke={LINE} strokeWidth={2} />
      <Rect x={41} y={17} width={38} height={13} fill="#EDEAE6" />
      <Rect x={41} y={90} width={38} height={13} fill="#EDEAE6" />
      <Rect x={50} y={42} width={20} height={32} rx={3} fill={PANEL} stroke={LINE_MUTED} strokeWidth={2} />
      <Rect x={53} y={45} width={14} height={13} rx={2} fill={color.brand.primary} />
      <Rect x={47} y={79} width={26} height={5} rx={1} fill={LINE} />
    </>
  );
}

function WireArt() {
  return (
    <>
      <Circle cx={60} cy={60} r={38} fill="#33302D" />
      <Circle cx={60} cy={60} r={31} fill="none" stroke="#FFFFFF" strokeOpacity={0.22} strokeWidth={2} />
      <Circle cx={60} cy={60} r={24} fill="none" stroke="#FFFFFF" strokeOpacity={0.22} strokeWidth={2} />
      <Circle cx={60} cy={60} r={13} fill={color.surface.background} stroke={LINE_MUTED} strokeWidth={2} />
      <Path d="M92 76c10 6 12 16 6 24" fill="none" stroke="#33302D" strokeWidth={6} strokeLinecap="round" />
      <Circle cx={98} cy={100} r={3} fill={color.brand.primary} />
    </>
  );
}

function FanArt() {
  return (
    <>
      <G fill="#E6E1DB" stroke={LINE_MUTED} strokeWidth={2}>
        {[0, 120, 240].map((deg) => (
          <Ellipse key={deg} cx={60} cy={33} rx={11} ry={25} rotation={deg} origin="60, 60" />
        ))}
      </G>
      <Circle cx={60} cy={60} r={12} fill="#FFFFFF" stroke={LINE_MUTED} strokeWidth={2} />
      <Circle cx={60} cy={60} r={4} fill={color.brand.primary} />
    </>
  );
}

function AccessoryArt() {
  return (
    <>
      <Path d="M18 60h12M90 60h12M60 18v14M60 88v14" stroke={LINE_MUTED} strokeWidth={5} strokeLinecap="round" />
      <Rect x={30} y={32} width={60} height={56} rx={10} fill="#FFFFFF" stroke={LINE} strokeWidth={2} />
      <Circle cx={60} cy={60} r={13} fill={PANEL} stroke={LINE_MUTED} strokeWidth={2} />
      <Circle cx={60} cy={60} r={4} fill={DARK} />
    </>
  );
}

const ART: Record<ProductCategory, ComponentType> = {
  switches: SwitchArt,
  sockets: SocketArt,
  mcbs: McbArt,
  wires: WireArt,
  fans: FanArt,
  accessories: AccessoryArt,
};

export function ProductArt({ category, size }: { category: ProductCategory; size: number }) {
  const Art = ART[category];
  return (
    <Svg width={size} height={size} viewBox="0 0 120 120" accessible={false}>
      <Art />
    </Svg>
  );
}
