import '@/i18n';

import { NavigationContainer } from '@react-navigation/native';
import { QueryClientProvider } from '@tanstack/react-query';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import { StyleSheet } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { useAppFonts } from '@/app/fonts';
import { navigationRef } from '@/app/navigation/nav';
import { RootNavigator } from '@/app/navigation/RootNavigator';
import { RedemptionLockHost } from '@/components/domain/redeem/Handshake';
import { LiveAlertsHost } from '@/components/layout/LiveAlerts';
import { SideMenuHost } from '@/components/layout/SideMenu';
import { ToastHost } from '@/components/ui';
import { queryClient } from '@/hooks/api';
import { setLanguage } from '@/i18n';
import { DemoPanelHost } from '@/screens/demo/DemoPanel';
import { PushHost } from '@/services/push';
import { usePrefs } from '@/store/prefs';
import { colors } from '@/theme';

void SplashScreen.preventAutoHideAsync();

const navTheme = {
  dark: false,
  colors: {
    primary: colors.red,
    background: colors.bg,
    card: colors.white,
    text: colors.ink,
    border: colors.line,
    notification: colors.red,
  },
  fonts: {
    regular: { fontFamily: 'PlusJakartaSans_400Regular', fontWeight: '400' as const },
    medium: { fontFamily: 'PlusJakartaSans_500Medium', fontWeight: '500' as const },
    bold: { fontFamily: 'PlusJakartaSans_700Bold', fontWeight: '700' as const },
    heavy: { fontFamily: 'PlusJakartaSans_800ExtraBold', fontWeight: '800' as const },
  },
};

export default function App() {
  const [fontsLoaded] = useAppFonts();
  const prefsHydrated = usePrefs((s) => s.hydrated);
  const language = usePrefs((s) => s.language);

  useEffect(() => {
    setLanguage(language);
  }, [language]);

  const ready = fontsLoaded && prefsHydrated;
  useEffect(() => {
    if (ready) void SplashScreen.hideAsync();
  }, [ready]);

  if (!ready) return null;

  return (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        <QueryClientProvider client={queryClient}>
          <NavigationContainer ref={navigationRef} theme={navTheme}>
            <RootNavigator />
            <SideMenuHost />
            {/* ADR-0014: the redeemer's lock (zIndex 950), then live alerts on top (980). */}
            <RedemptionLockHost />
            <LiveAlertsHost />
            {/* ADR-0016: push token registration and push taps. */}
            <PushHost />
            <DemoPanelHost />
            <ToastHost />
          </NavigationContainer>
        </QueryClientProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
});
