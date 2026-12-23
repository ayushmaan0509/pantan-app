import { useFocusEffect, useIsFocused } from '@react-navigation/native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ActivityIndicator,
  Animated,
  AppState,
  Easing,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { demo } from '@/api';
import { Icon } from '@/components/icons';
import { TopBar } from '@/components/layout/Bars';
import { Screen } from '@/components/layout/Screen';
import { Button, Txt } from '@/components/ui';
import { feedback } from '@/services/feedback';
import { toast } from '@/store/ui';
import { colors, shadows } from '@/theme';
import { parseQr } from '@/utils/qr';

/** Ignore the same QR for this long after handling it (keeps one bad QR from spamming toasts). */
const SAME_CODE_COOLDOWN_MS = 2500;
const RADIUS = 28;

/**
 * A code that already got a definite answer is ignored for this long, even after leaving the
 * scanner and coming back. That covers a claimed code and a used, not-eligible or invalid
 * screen. Otherwise the label still in front of the camera is read again on return, and every
 * re-read counts towards the server's failed-scan cap (ADR-0009 §12).
 *
 * Keys are `<scanner>:<code>`. A claimed code is one-time, so `ignoreScannedCode` blocks it in
 * every scanner (`*`). A code one scanner refused is blocked only in that kind of scanner: the
 * dealer's QR that the points scanner calls invalid is exactly what RedeemScan wants, and must
 * not read "already scanned" there.
 */
const SETTLED_IGNORE_MS = 60_000;
const settled = new Map<string, number>();
const ANY_SCANNER = '*';

const scanKey = (payload: string) => {
  const q = parseQr(payload);
  return q.kind === 'INVALID' ? payload.trim() : q.id;
};
const settledKey = (scanner: string, payload: string) => `${scanner}:${scanKey(payload)}`;

/** Makes every scanner ignore this code for a minute, e.g. once its points are claimed. */
export function ignoreScannedCode(payload: string) {
  settled.set(settledKey(ANY_SCANNER, payload), Date.now());
}

function isSettled(scanner: string, payload: string, at: number) {
  for (const [key, t] of settled) if (at - t >= SETTLED_IGNORE_MS) settled.delete(key);
  return settled.has(settledKey(ANY_SCANNER, payload)) || settled.has(settledKey(scanner, payload));
}

/**
 * Codes one kind of scanner skips silently for a minute, keyed by `simulate` + code: a code it
 * already explained but that wasn't used (a box code in the electrician's scanner, a product
 * code in the dealer's, ADR-0013 §1). Other scanners still take it, and it isn't "already scanned".
 */
const quiet = new Map<string, number>();
const quietKey = (scanner: string, payload: string) => `${scanner}:${scanKey(payload)}`;

function isQuiet(key: string, at: number) {
  for (const [k, t] of quiet) if (at - t >= SETTLED_IGNORE_MS) quiet.delete(k);
  return quiet.has(key);
}

type Props = {
  title: string;
  /** 'product' = Scan (290 viewfinder, status pill); 'partner' = RedeemScan / DealerScan (280, top pill). */
  variant: 'product' | 'partner';
  /** Partner variant: "★ Redeeming 500 points · ₹500" above the viewfinder. */
  pill?: string;
  hint: string;
  sheetText: string;
  manualLabel: string;
  onManual: () => void;
  /** What the demo viewfinder tap should "scan" (BS §12). 'BOX': the dealer's box code (ADR-0013). */
  simulate: 'PRODUCT' | 'BOX' | 'DEALER' | 'DISTRIBUTOR';
  /**
   * Handle one decoded payload. Further scans are ignored until it settles. Resolve `true` when
   * the code got a definite answer, and this kind of scanner then ignores it for a minute,
   * saying "already scanned". Resolve `'quiet'` when the screen already told him why and the code
   * isn't used: this kind of scanner then skips it silently for a minute.
   */
  onScan: (payload: string) => Promise<boolean | 'quiet' | void>;
  /** Stop decoding (e.g. while a sheet is open). */
  paused?: boolean;
  /** Sheets owned by the screen. */
  children?: ReactNode;
};

/**
 * The dark camera scanner shared by Scan, RedeemScan and DealerScan (BS §9.3 #16, #23, §9.4 #32):
 * live expo-camera preview clipped to a rounded viewfinder with red corner brackets and a
 * sweeping scan line, torch toggle, permission states, haptic on decode, and the white
 * manual-entry sheet. In demo builds, tapping the viewfinder simulates a scan.
 */
export function Scanner({
  title,
  variant,
  pill,
  hint,
  sheetText,
  manualLabel,
  onManual,
  simulate,
  onScan,
  paused,
  children,
}: Props) {
  const { t } = useTranslation('redeem');
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();
  const [perm, requestPerm, getPerm] = useCameraPermissions();
  const [torch, setTorch] = useState(false);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const last = useRef<{ data: string; at: number } | null>(null);
  const onScanRef = useRef(onScan);
  useEffect(() => {
    onScanRef.current = onScan;
  }, [onScan]);

  const size = variant === 'product' ? 290 : 280;
  const granted = Boolean(perm?.granted);
  const denied = perm !== null && !perm.granted && perm.status !== 'undetermined';

  // Not asked yet → ask. Coming back from Settings → re-check.
  useEffect(() => {
    if (perm && !perm.granted && perm.status === 'undetermined' && perm.canAskAgain) void requestPerm();
  }, [perm, requestPerm]);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void getPerm();
    });
    return () => sub.remove();
  }, [getPerm]);

  // Fresh state each time the screen is focused; torch off when leaving.
  useFocusEffect(
    useCallback(() => {
      busyRef.current = false;
      setBusy(false);
      return () => setTorch(false);
    }, []),
  );

  const handle = useCallback(async (data: string, force = false) => {
    if (busyRef.current) return;
    const at = Date.now();
    const repeat = last.current && last.current.data === data && at - last.current.at < SAME_CODE_COOLDOWN_MS;
    if (!force && isQuiet(quietKey(simulate, data), at)) return;
    if (!force && isSettled(simulate, data, at)) {
      // Say so (without asking the server, so it isn't a failed scan), once per cooldown
      // while the camera keeps seeing the same label.
      if (!repeat) {
        last.current = { data, at };
        feedback.haptic('warning');
        toast(t('scanner.alreadyScanned'));
      }
      return;
    }
    if (!force && repeat) return;
    last.current = { data, at };
    busyRef.current = true;
    setBusy(true);
    // A light tap: "got it". The outcome (credited / refused) has its own sound later.
    feedback.haptic('light');
    try {
      const result = await onScanRef.current(data);
      if (result === true) settled.set(settledKey(simulate, data), Date.now());
      else if (result === 'quiet') quiet.set(quietKey(simulate, data), Date.now());
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [simulate, t]);

  const simulateScan = useCallback(async () => {
    if (!demo || busyRef.current || paused) return;
    const payload = await demo.nextSimulatedScan(simulate);
    await handle(payload, true);
  }, [handle, paused, simulate]);

  const active = focused && granted;
  const status = denied ? t('scanner.cameraOff') : busy ? t('scanner.checking') : t('scanner.cameraOn');
  const dot = denied ? colors.placeholder : busy ? '#FBBF24' : '#4ADE80';

  const viewfinder = (
    <View style={[styles.viewfinder, { width: size, height: size }]}>
      <View style={styles.feedTint} />
      {active ? (
        <CameraView
          style={StyleSheet.absoluteFill}
          facing="back"
          enableTorch={torch}
          barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
          onBarcodeScanned={busy || paused ? undefined : (r) => void handle(r.data)}
        />
      ) : null}
      {denied ? (
        <PermissionCard
          canAsk={Boolean(perm?.canAskAgain)}
          onAllow={() => (perm?.canAskAgain ? void requestPerm() : void Linking.openSettings())}
        />
      ) : (
        <>
          <Corners />
          <ScanLine size={size} running={active && !busy} />
        </>
      )}
      {busy ? (
        <View style={styles.busy}>
          <ActivityIndicator color={colors.white} size="large" />
        </View>
      ) : null}
      <RoundedMask />
    </View>
  );

  return (
    <Screen
      header={
        <TopBar
          title={title}
          variant="dark"
          right={
            granted ? (
              <Pressable
                onPress={() => setTorch((v) => !v)}
                style={[styles.torch, torch && styles.torchOn]}
                accessibilityRole="button"
                accessibilityState={{ selected: torch }}
                accessibilityLabel={torch ? t('scanner.torchOff') : t('scanner.torchOn')}
              >
                <Icon name="torch" size={24} color={torch ? colors.ink : colors.white} />
              </Pressable>
            ) : undefined
          }
        />
      }
      topColor={colors.cameraDark}
      background={colors.cameraDark}
      statusBar="light"
      scroll={false}
      footer={
        <View style={[styles.sheet, { paddingBottom: 26 + insets.bottom }]}>
          <Txt s={15} c={colors.ink2} align="center">
            {sheetText}
          </Txt>
          <Button label={manualLabel} icon="keyboard" variant="secondary" onPress={onManual} />
        </View>
      }
    >
      <ScrollView
        bounces={false}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.main, variant === 'partner' ? styles.mainPartner : styles.mainProduct]}
      >
        {pill ? (
          <View style={styles.amountPill}>
            <Icon name="star" size={17} color="#F7D271" strokeWidth={2.2} />
            <Txt s={14} w={700} c={colors.white}>
              {pill}
            </Txt>
          </View>
        ) : null}
        {demo ? (
          <Pressable
            onPress={() => void simulateScan()}
            accessibilityRole="button"
            accessibilityLabel={t('scanner.simulate')}
          >
            {viewfinder}
          </Pressable>
        ) : (
          <View accessible accessibilityLabel={t('scanner.scanning')}>
            {viewfinder}
          </View>
        )}
        <Txt s={variant === 'product' ? 19 : 18} w={600} lh={1.45} c={colors.white} align="center" style={styles.hint}>
          {hint}
        </Txt>
        {variant === 'product' ? (
          <View style={styles.statusPill} accessibilityLiveRegion="polite">
            <View style={[styles.statusDot, { backgroundColor: dot }]} />
            <Txt s={14} w={600} c={colors.line}>
              {status}
            </Txt>
          </View>
        ) : null}
      </ScrollView>
      {children}
    </Screen>
  );
}

// ------------------------------------------------------------------ pieces

/** Red 48 dp corner brackets, 5 px, rounded outer corner (18), inset 18. */
function Corners() {
  return (
    <>
      <View style={[styles.corner, styles.tl]} />
      <View style={[styles.corner, styles.tr]} />
      <View style={[styles.corner, styles.bl]} />
      <View style={[styles.corner, styles.br]} />
    </>
  );
}

/** Red 3 px line with glow sweeping up and down inside the brackets. */
function ScanLine({ size, running }: { size: number; running: boolean }) {
  const [y] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (!running) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(y, { toValue: 1, duration: 1700, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(y, { toValue: 0, duration: 1700, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [running, y]);
  const translateY = y.interpolate({ inputRange: [0, 1], outputRange: [40, size - 43] });
  return <Animated.View pointerEvents="none" style={[styles.line, { transform: [{ translateY }] }]} />;
}

/**
 * Masks the four corners in the screen colour. Android's camera preview surface doesn't always
 * honour `overflow: hidden` + borderRadius, so this guarantees the 28 dp rounded viewfinder.
 */
function RoundedMask() {
  const d = `M0 0 H${RADIUS} A${RADIUS} ${RADIUS} 0 0 0 0 ${RADIUS} Z`;
  const corner = (rotate: string, pos: object) => (
    <Svg
      width={RADIUS}
      height={RADIUS}
      pointerEvents="none"
      style={[styles.mask, pos, { transform: [{ rotate }] }]}
    >
      <Path d={d} fill={colors.cameraDark} />
    </Svg>
  );
  return (
    <>
      {corner('0deg', { left: 0, top: 0 })}
      {corner('90deg', { right: 0, top: 0 })}
      {corner('180deg', { right: 0, bottom: 0 })}
      {corner('270deg', { left: 0, bottom: 0 })}
    </>
  );
}

function PermissionCard({ canAsk, onAllow }: { canAsk: boolean; onAllow: () => void }) {
  const { t } = useTranslation('redeem');
  return (
    <View style={styles.permission} accessibilityRole="alert">
      <View style={styles.permIcon}>
        <Icon name="camera" size={28} color={colors.white} />
      </View>
      <Txt s={17} w={800} c={colors.white} align="center">
        {t('scanner.permissionTitle')}
      </Txt>
      <Txt s={14} lh={1.45} c={colors.line} align="center">
        {t('scanner.permissionBody')}
      </Txt>
      <Button
        label={t('scanner.allowCamera')}
        variant="white"
        onPress={onAllow}
        style={styles.permButton}
        accessibilityLabel={canAsk ? t('scanner.allowCamera') : `${t('scanner.allowCamera')} (Settings)`}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  main: { alignItems: 'center', paddingHorizontal: 24, paddingBottom: 24 },
  mainProduct: { paddingTop: 28, gap: 24 },
  mainPartner: { paddingTop: 18, gap: 22 },
  viewfinder: {
    borderRadius: RADIUS,
    backgroundColor: '#2A2724',
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  feedTint: { ...StyleSheet.absoluteFill, backgroundColor: '#34302C', opacity: 0.6 },
  corner: { position: 'absolute', width: 48, height: 48, borderColor: colors.red },
  tl: { left: 18, top: 18, borderLeftWidth: 5, borderTopWidth: 5, borderTopLeftRadius: 18 },
  tr: { right: 18, top: 18, borderRightWidth: 5, borderTopWidth: 5, borderTopRightRadius: 18 },
  bl: { left: 18, bottom: 18, borderLeftWidth: 5, borderBottomWidth: 5, borderBottomLeftRadius: 18 },
  br: { right: 18, bottom: 18, borderRightWidth: 5, borderBottomWidth: 5, borderBottomRightRadius: 18 },
  line: {
    position: 'absolute',
    left: 34,
    right: 34,
    top: 0,
    height: 3,
    borderRadius: 3,
    backgroundColor: colors.red,
    ...shadows.scanLine,
  },
  mask: { position: 'absolute' },
  busy: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(20,19,18,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  permission: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', gap: 10, padding: 22 },
  permIcon: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: 'rgba(255,255,255,0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  permButton: { alignSelf: 'stretch', marginTop: 4, height: 50 },
  hint: { maxWidth: 300 },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 36,
    paddingHorizontal: 14,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.1)',
  },
  statusDot: { width: 8, height: 8, borderRadius: 4 },
  amountPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 38,
    paddingHorizontal: 16,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.1)',
  },
  torch: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  torchOn: { backgroundColor: colors.livePill },
  sheet: {
    paddingTop: 20,
    paddingHorizontal: 20,
    backgroundColor: colors.white,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    gap: 12,
  },
});
