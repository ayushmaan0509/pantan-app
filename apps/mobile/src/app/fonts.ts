import { Kalam_400Regular } from '@expo-google-fonts/kalam';
import {
  PlusJakartaSans_400Regular,
  PlusJakartaSans_500Medium,
  PlusJakartaSans_600SemiBold,
  PlusJakartaSans_700Bold,
  PlusJakartaSans_800ExtraBold,
} from '@expo-google-fonts/plus-jakarta-sans';
import { useFonts } from 'expo-font';

/**
 * Font files. To switch family (Manrope / DM Sans / Inter, build spec §4), change these imports
 * and the names in src/theme/typography.ts together. Kalam is only for the handwritten
 * "Scan Earn Redeem" on the electrician hero.
 */
export function useAppFonts() {
  return useFonts({
    PlusJakartaSans_400Regular,
    PlusJakartaSans_500Medium,
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
    PlusJakartaSans_800ExtraBold,
    Kalam_400Regular,
  });
}
