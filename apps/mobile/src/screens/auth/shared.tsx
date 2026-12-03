import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { type ReactNode, useCallback, useEffect, useRef } from 'react';
import { BackHandler, StyleSheet, View } from 'react-native';

import { ApiError, type ApiErrorCode } from '@/api';
import type { AppParamList, RouteName } from '@/app/navigation/routes';
import { PantanSymbol } from '@/components/illustrations';
import { Txt } from '@/components/ui';
import { colors } from '@/theme';

/** Props for a screen in the auth / sign-up area. */
export type ScreenProps<R extends RouteName> = NativeStackScreenProps<AppParamList, R>;

/** The error code of an API failure, if it is one. */
export const apiCode = (e: unknown): ApiErrorCode | undefined => (e instanceof ApiError ? e.code : undefined);

/** "Welcome back" / "Who are you?" block: h1 28/800 (lh 1.2, −0.01em) + 16/1.5 ink2, gap 6, top 8. */
export function PageTitle({ title, subtitle }: { title: string; subtitle?: ReactNode }) {
  return (
    <View style={styles.title}>
      <Txt s={28} w={800} lh={1.2} ls={-0.01} accessibilityRole="header">
        {title}
      </Txt>
      {subtitle ? (
        <Txt s={16} lh={1.5} c={colors.ink2}>
          {subtitle}
        </Txt>
      ) : null}
    </View>
  );
}

/** White rounded tile with the red Pantan symbol (Welcome 38/22, Login 32/19). */
export function LogoTile({ size, symbol, radius }: { size: number; symbol: number; radius: number }) {
  return (
    <View style={[styles.tile, { width: size, height: size, borderRadius: radius }]}>
      <PantanSymbol height={symbol} />
    </View>
  );
}

/**
 * Success-screen Back (build spec §7, conventions §3): the Android back button and the iOS
 * swipe both do `onBack` instead of returning into the flow.
 */
export function useSuccessBack(onBack: () => void) {
  const navigation = useNavigation();
  const ref = useRef(onBack);
  useEffect(() => {
    ref.current = onBack;
  }, [onBack]);
  useEffect(() => {
    navigation.setOptions({ gestureEnabled: false });
  }, [navigation]);
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        ref.current();
        return true;
      });
      return () => sub.remove();
    }, []),
  );
}

const styles = StyleSheet.create({
  title: { gap: 6, marginTop: 8 },
  tile: { backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' },
});
