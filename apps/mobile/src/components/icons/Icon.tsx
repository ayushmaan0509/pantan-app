import { memo } from 'react';
import { SvgXml } from 'react-native-svg';

import { colors } from '@/theme';

import { ICONS, type IconName } from './glyphs';

export type { IconName };

type Props = {
  name: IconName;
  /** Width and height in dp. The HTML's icon size, e.g. 24 for tab icons. */
  size?: number;
  color?: string;
  /** Defaults to the stroke width the HTML uses for this icon. */
  strokeWidth?: number;
};

const cache = new Map<string, string>();

function xmlFor(name: IconName, strokeWidth?: number) {
  const sw = strokeWidth ?? ICONS[name].sw;
  const key = `${name}:${sw}`;
  let xml = cache.get(key);
  if (!xml) {
    xml = ICONS[name].xml.replace('__SW__', String(sw));
    cache.set(key, xml);
  }
  return xml;
}

/** A 24×24 stroke icon ported from the HTML prototype. */
export const Icon = memo(function Icon({ name, size = 24, color = colors.ink, strokeWidth }: Props) {
  return <SvgXml xml={xmlFor(name, strokeWidth)} width={size} height={size} color={color} />;
});
