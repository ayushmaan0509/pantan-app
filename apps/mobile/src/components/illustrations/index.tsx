import { memo } from 'react';
import { SvgXml } from 'react-native-svg';

import { colors } from '@/theme';

import { ILLUSTRATIONS, type IllustrationName } from './xml';

export type { IllustrationName };

type Props = {
  name: IllustrationName;
  width: number;
  height?: number;
  /** Only for single-colour marks (PantanLockup, PantanSymbol). */
  color?: string;
};

function ratio(name: IllustrationName) {
  const [, , w, h] = ILLUSTRATIONS[name].viewBox.split(/\s+/).map(Number);
  return h / w;
}

/** Any illustration from the HTML, at the HTML's size. Height defaults to the viewBox ratio. */
export const Illustration = memo(function Illustration({ name, width, height, color }: Props) {
  return (
    <SvgXml
      xml={ILLUSTRATIONS[name].xml}
      width={width}
      height={height ?? width * ratio(name)}
      color={color}
    />
  );
});

// TODO: Replace with the official vector logo from the client (build spec §6.4).
// The current artwork is the HTML prototype's traced vector.

/** Symbol + PANTAN wordmark. White on the red app bar and splash, red in the side menu. */
export function PantanLockup({ height, color = colors.white }: { height: number; color?: string }) {
  return <Illustration name="PantanLockup" width={height / ratio('PantanLockup')} height={height} color={color} />;
}

/** The Pantan symbol on its own, for small logo tiles. */
export function PantanSymbol({ height, color = colors.red }: { height: number; color?: string }) {
  return <Illustration name="PantanSymbol" width={height / ratio('PantanSymbol')} height={height} color={color} />;
}

export { ProductArt, type ArtInput } from './ProductArt';
export { categorySample, seriesSwatch } from './productArtSpec';

export type ProductKind = 'switch' | 'socket' | 'mcb' | 'wire' | 'fan' | 'acc';

/** Product category artwork used in tiles, PDF covers and offers. */
export function ProductIcon({ kind, size }: { kind: ProductKind; size: number }) {
  return <Illustration name={`product_${kind}`} width={size} height={size} />;
}
