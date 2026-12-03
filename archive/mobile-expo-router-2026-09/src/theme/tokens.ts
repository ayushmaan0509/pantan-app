/**
 * Manually mirrored from /spec/ui/tokens.json — that file is the source of truth (ADR-0003).
 *
 * This is a deliberate, temporary shortcut: ADR-0003 specifies tokens.json compiles via
 * style-dictionary into a shared @pantan/ui-kit package consumed by this app. That pipeline
 * doesn't exist yet, and Metro's monorepo auto-resolution (SDK 52+) needs workspace config
 * (root package.json with "workspaces") that doesn't exist yet either — both are follow-up
 * work, not needed to get a screen on-device. Until then: if you change a value here, change
 * it in /spec/ui/tokens.json first and copy it down, not the other way round.
 *
 * Brand colors are PLACEHOLDERS (XYZ red from xyz-rewards-prototype.html) — swap on rebrand,
 * see tokens.json's own comment.
 */

export const color = {
  brand: {
    primary: '#C8102E',
    tint: '#FDECEE',
  },
  ink: {
    primary: '#1C1B1A',
    secondary: '#5E5A55',
  },
  surface: {
    background: '#F6F4F1',
    card: '#FFFFFF',
    border: '#E8E4DF',
    fillLight: '#F0EDE9',
    fillMedium: '#D6D0C9',
    fillMuted: '#CFC8C0',
    scannerDark: '#141312',
  },
  semantic: {
    success: { text: '#166534', textStrong: '#15803D', background: '#E4F4E9' },
    warning: {
      text: '#7A4E0B',
      textStrong: '#8A5A0E',
      border: '#B7791F',
      background: '#FFF4DF',
    },
    danger: {
      text: '#9B1C1C',
      textStrong: '#A00D25',
      background: '#FBE9E9',
      backgroundStrong: '#FDECEE',
    },
  },
} as const;

/**
 * One family per weight, not family + fontWeight: on Android a custom font ignores fontWeight
 * and falls back to a system face (this is why the auth screens rendered in a serif on the
 * Moto test device). Names must match the keys loaded by useFonts in src/app/_layout.tsx.
 */
export const font = {
  family: {
    regular: 'PlusJakartaSans_400Regular',
    medium: 'PlusJakartaSans_500Medium',
    semibold: 'PlusJakartaSans_600SemiBold',
    bold: 'PlusJakartaSans_700Bold',
    extrabold: 'PlusJakartaSans_800ExtraBold',
  },
  size: {
    caption: 11,
    small: 13,
    body: 15,
    bodyLarge: 17,
    h3: 20,
    h2: 23,
    h1: 26,
    display: 30,
  },
} as const;

export const radius = {
  sm: 10,
  md: 14,
  lg: 16,
  xl: 20,
  xxl: 22,
  pill: 999,
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 28,
} as const;

/** brand.primary at the given alpha, so brand-coloured shadows follow the brand on rebrand. */
export function brandAlpha(alpha: number): string {
  const hex = color.brand.primary.slice(1);
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}
