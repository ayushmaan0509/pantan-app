import { CameraView, useCameraPermissions } from 'expo-camera';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking, Platform } from 'react-native';

export type CameraAccess = 'checking' | 'live' | 'needsPermission' | 'blocked' | 'unavailable';

/** Camera permission / availability for the scanner, including the web (QA) fallback. */
export function useCameraAccess() {
  const [permission, requestPermission, getPermission] = useCameraPermissions();
  const [webAvailable, setWebAvailable] = useState<boolean | null>(Platform.OS === 'web' ? null : true);
  const [mountFailed, setMountFailed] = useState(false);
  const askedRef = useRef(false);

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    let cancelled = false;
    CameraView.isAvailableAsync().then(
      (available) => !cancelled && setWebAvailable(available),
      () => !cancelled && setWebAvailable(false),
    );
    return () => {
      cancelled = true;
    };
  }, []);

  let access: CameraAccess;
  if (mountFailed || webAvailable === false) access = 'unavailable';
  else if (!permission || webAvailable === null) access = 'checking';
  else if (permission.granted) access = 'live';
  else if (permission.canAskAgain) access = 'needsPermission';
  else access = 'blocked';

  // The user just opened the scanner, so asking straight away is expected — but only once.
  const undetermined = access === 'needsPermission' && permission?.status === 'undetermined';
  useEffect(() => {
    if (!undetermined || askedRef.current) return;
    askedRef.current = true;
    requestPermission();
  }, [undetermined, requestPermission]);

  // Picks up a permission the user granted in system Settings while the app was backgrounded.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') getPermission();
    });
    return () => sub.remove();
  }, [getPermission]);

  /** Browsers have no "open settings" deep link, so a blocked camera on web can't be resolved here. */
  const canResolve = access === 'needsPermission' || (access === 'blocked' && Platform.OS !== 'web');

  const resolve = useCallback(() => {
    if (permission?.canAskAgain) requestPermission();
    else Linking.openSettings();
  }, [permission, requestPermission]);

  const onMountError = useCallback(() => setMountFailed(true), []);

  return { access, canResolve, resolve, onMountError };
}
