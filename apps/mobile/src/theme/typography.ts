/**
 * Change the app's font family here and nowhere else (build spec §4 "Font token").
 * The client may switch to Manrope, DM Sans or Inter; swap the @expo-google-fonts import in
 * src/app/fonts.ts and these names together.
 *
 * Android ignores fontWeight for custom fonts, so every weight is its own family name.
 */
export const fontFamily = {
  400: 'PlusJakartaSans_400Regular',
  500: 'PlusJakartaSans_500Medium',
  600: 'PlusJakartaSans_600SemiBold',
  700: 'PlusJakartaSans_700Bold',
  800: 'PlusJakartaSans_800ExtraBold',
  hand: 'Kalam_400Regular',
} as const;

export type FontWeight = 400 | 500 | 600 | 700 | 800;

export const font = {
  family: fontFamily,
  /** Use instead of fontWeight: `...font.w(800)`. */
  w: (weight: FontWeight) => ({ fontFamily: fontFamily[weight] }),
} as const;

/** Letter-spacing in em, as the HTML writes it, converted for a given font size. */
export const em = (value: number, fontSize: number) => value * fontSize;
