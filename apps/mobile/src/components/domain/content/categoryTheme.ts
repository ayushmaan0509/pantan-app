import type { ProductKind } from '@/api';
import { colors } from '@/theme';

/**
 * Each product group's accent on the Products tab and inside the group. One warm family around
 * the brand red (crimson, coral, amber, terracotta, wine), with two muted cool tones (steel,
 * slate) for the metal-ish groups; no rainbow. `tint` is the soft tile background, `tint2` its
 * gradient end, `ink` a readable dark of the accent for text on the tint.
 */
export interface CategoryTheme {
  accent: string;
  tint: string;
  tint2: string;
  ink: string;
}

function mix(hex: string, toward: string, t: number) {
  const a = parseInt(hex.slice(1), 16);
  const b = parseInt(toward.slice(1), 16);
  const ch = (s: number) => {
    const x = (a >> s) & 255;
    const y = (b >> s) & 255;
    return Math.round(x + (y - x) * t);
  };
  return `#${((1 << 24) | (ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).slice(1).toUpperCase()}`;
}

function theme(accent: string): CategoryTheme {
  return {
    accent,
    tint: mix(accent, '#FFFFFF', 0.92),
    tint2: mix(accent, '#FFFFFF', 0.8),
    ink: mix(accent, '#1C1B1A', 0.35),
  };
}

const BY_ID: Record<string, string> = {
  switches: colors.red,
  sockets: '#E0562B',
  'support-modules': '#C77700',
  'dimmers-regulators': '#C92C64',
  plates: '#8C2F5B',
  'non-modular': '#9C5A2E',
  'silver-series': '#66717E',
  boxes: '#B5761A',
  mcbs: '#3F5F86',
  accessories: '#B4483A',
};

const BY_KIND: Record<ProductKind, string> = {
  switch: colors.red,
  socket: '#E0562B',
  mcb: '#3F5F86',
  fan: '#C92C64',
  wire: '#B5761A',
  acc: '#B4483A',
};

const cache = new Map<string, CategoryTheme>();

/** The theme for a group id; groups Pantan adds later get their kind's colour. */
export function categoryTheme(id: string, kind: ProductKind = 'acc'): CategoryTheme {
  const accent = BY_ID[id] ?? BY_KIND[kind] ?? colors.red;
  let t = cache.get(accent);
  if (!t) {
    t = theme(accent);
    cache.set(accent, t);
  }
  return t;
}
