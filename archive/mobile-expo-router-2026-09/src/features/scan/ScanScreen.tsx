import type { BarcodeScanningResult } from 'expo-camera';
import { useFocusEffect, useIsFocused, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BackHeader, HeaderIconButton } from '../../components/BackHeader';
import { FlashlightIcon } from '../../components/icons';
import { ScreenContainer } from '../../components/ScreenContainer';
import { color, font, radius } from '../../theme/tokens';
import { setLastValidation } from './lastValidation';
import { validateQrCode, type QrValidationResult } from './mockQrApi';
import { ManualEntryForm, ManualEntryPrompt, ScanError, ScanSheet, type ScanErrorReason } from './ScanSheet';
import { useCameraAccess, type CameraAccess } from './useCameraAccess';
import { Viewfinder } from './Viewfinder';

type Phase =
  | { kind: 'idle' }
  | { kind: 'validating'; source: 'camera' | 'manual' }
  | { kind: 'error'; reason: ScanErrorReason };

/** Ignore the code still in front of the camera after coming back or retrying. */
const RESCAN_COOLDOWN_MS = 2500;

const PROMPT: Record<CameraAccess, string> = {
  checking: 'Point your camera at the QR code on the product.',
  live: 'Point your camera at the QR code on the product.',
  needsPermission: 'Allow camera access to scan the QR code on the product.',
  blocked:
    Platform.OS === 'web'
      ? 'Camera access is blocked. Allow it in your browser, or enter the code below.'
      : 'Camera access is off. Turn it on in Settings to scan the QR code.',
  unavailable: "Camera isn't available. Enter the code printed on the product below.",
};

/**
 * spec/ui/screens.yaml electrician.Scan. Sends the raw scanned string to
 * POST /qr-codes/validate (ADR-0006) and never interprets the payload itself.
 */
export function ScanScreen() {
  const router = useRouter();
  const isFocused = useIsFocused();
  const insets = useSafeAreaInsets();
  const camera = useCameraAccess();
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' });
  const [manualOpen, setManualOpen] = useState(false);
  const [manualCode, setManualCode] = useState('');
  const [torchOn, setTorchOn] = useState(false);

  // Refs, not state: camera frames arrive faster than a re-render, so the guard must be synchronous.
  const busyRef = useRef(false);
  const requestIdRef = useRef(0);
  const lastScanRef = useRef<{ data: string; ignoreUntil: number } | null>(null);

  const startRescanCooldown = () => {
    if (lastScanRef.current) lastScanRef.current.ignoreUntil = Date.now() + RESCAN_COOLDOWN_MS;
  };

  useFocusEffect(
    useCallback(() => {
      busyRef.current = false;
      if (lastScanRef.current) lastScanRef.current.ignoreUntil = Date.now() + RESCAN_COOLDOWN_MS;
      return () => {
        // Drop any in-flight validation so it can't navigate after the user has left.
        requestIdRef.current += 1;
        setPhase((p) => (p.kind === 'validating' ? { kind: 'idle' } : p));
      };
    }, []),
  );

  const validate = async (raw: string, source: 'camera' | 'manual') => {
    if (busyRef.current) return;
    busyRef.current = true;
    const requestId = ++requestIdRef.current;
    setPhase({ kind: 'validating', source });

    let result: QrValidationResult;
    try {
      result = await validateQrCode(raw);
    } catch {
      if (requestId === requestIdRef.current) setPhase({ kind: 'error', reason: 'request_failed' });
      return;
    }
    if (requestId !== requestIdRef.current) return;

    if (result.valid) {
      setLastValidation({ ...result, raw });
      setPhase({ kind: 'idle' });
      setManualOpen(false);
      setManualCode('');
      // busyRef stays set until this screen regains focus, so a late frame can't push twice.
      router.push('/scan/result');
    } else {
      setPhase({ kind: 'error', reason: result.reason });
    }
  };

  const onScanned = ({ data }: BarcodeScanningResult) => {
    if (busyRef.current) return;
    const last = lastScanRef.current;
    if (last && last.data === data && Date.now() < last.ignoreUntil) return;
    lastScanRef.current = { data, ignoreUntil: 0 };
    validate(data, 'camera');
  };

  const onManualSubmit = () => {
    Keyboard.dismiss();
    validate(manualCode, 'manual');
  };

  const onRetry = () => {
    busyRef.current = false;
    startRescanCooldown();
    setPhase({ kind: 'idle' });
  };

  const live = camera.access === 'live';
  const scanning = isFocused && live && phase.kind === 'idle' && !manualOpen;
  const validating = phase.kind === 'validating';

  return (
    <ScreenContainer backgroundColor={color.surface.scannerDark} edges={['top', 'left', 'right']}>
      {isFocused && <StatusBar style="light" />}
      <BackHeader
        title="Scan Product"
        variant="dark"
        right={
          live && Platform.OS !== 'web' ? (
            <HeaderIconButton
              accessibilityLabel={torchOn ? 'Turn off flashlight' : 'Turn on flashlight'}
              onPress={() => setTorchOn((on) => !on)}
            >
              <FlashlightIcon size={24} color={torchOn ? '#F4C95E' : '#FFFFFF'} strokeWidth={2} />
            </HeaderIconButton>
          ) : null
        }
      />

      {/* KAV measures its frame relative to the safe-area container, so offset by the top inset. */}
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={insets.top}
      >
        <View style={styles.main}>
          <Viewfinder
            showCamera={live && isFocused}
            checking={camera.access === 'checking'}
            busy={validating && phase.source === 'camera'}
            torchOn={torchOn}
            onScanned={scanning ? onScanned : undefined}
            onMountError={camera.onMountError}
          />
          <Text style={styles.prompt}>{PROMPT[camera.access]}</Text>

          {validating ? (
            <View style={styles.statusPill}>
              <ActivityIndicator size="small" color="#E8E4DF" />
              <Text style={styles.statusText}>Checking code…</Text>
            </View>
          ) : live ? (
            <View style={styles.statusPill}>
              <View style={[styles.statusDot, !scanning && styles.statusDotPaused]} />
              <Text style={styles.statusText}>
                {scanning ? 'Camera is on · Looking for QR…' : 'Camera is on · Scanning paused'}
              </Text>
            </View>
          ) : camera.canResolve ? (
            <Pressable
              accessibilityRole="button"
              onPress={camera.resolve}
              style={({ pressed }) => [styles.permissionButton, pressed && styles.pressed]}
            >
              <Text style={styles.permissionText}>
                {camera.access === 'blocked' ? 'Open Settings' : 'Allow Camera'}
              </Text>
            </Pressable>
          ) : null}
        </View>

        <ScanSheet>
          {phase.kind === 'error' ? (
            <ScanError reason={phase.reason} onRetry={onRetry} />
          ) : manualOpen ? (
            <ManualEntryForm
              value={manualCode}
              onChangeText={setManualCode}
              onSubmit={onManualSubmit}
              onCancel={() => {
                Keyboard.dismiss();
                setManualOpen(false);
                startRescanCooldown();
              }}
              loading={validating && phase.source === 'manual'}
            />
          ) : (
            <ManualEntryPrompt onPress={() => setManualOpen(true)} />
          )}
        </ScanSheet>
      </KeyboardAvoidingView>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  main: {
    flex: 1,
    minHeight: 0,
    overflow: 'hidden',
    alignItems: 'center',
    gap: 24,
    paddingTop: 28,
    paddingHorizontal: 24,
  },
  prompt: {
    maxWidth: 300,
    color: '#FFFFFF',
    fontSize: 19,
    lineHeight: 27.55,
    fontFamily: font.family.semibold,
    textAlign: 'center',
  },
  statusPill: {
    height: 36,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(255,255,255,0.1)',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#4ADE80',
  },
  statusDotPaused: {
    backgroundColor: '#8A847D',
  },
  statusText: {
    color: '#E8E4DF',
    fontSize: 14,
    fontFamily: font.family.semibold,
  },
  permissionButton: {
    minHeight: 44,
    paddingHorizontal: 20,
    borderRadius: radius.pill,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  permissionText: {
    color: color.ink.primary,
    fontSize: 15,
    fontFamily: font.family.bold,
  },
  pressed: {
    opacity: 0.85,
  },
});
