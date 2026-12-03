import { CameraView, type BarcodeScanningResult } from 'expo-camera';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { CameraIcon } from '../../components/icons';
import { brandAlpha, color } from '../../theme/tokens';

type Props = {
  /** Mount the live camera (permission granted and screen focused). */
  showCamera: boolean;
  /** Show a spinner in the frame while there's nothing to preview yet. */
  checking: boolean;
  /** A scan is being validated — dims the preview. */
  busy: boolean;
  torchOn: boolean;
  /** Undefined pauses barcode detection. */
  onScanned?: (result: BarcodeScanningResult) => void;
  onMountError: () => void;
};

const QR_ONLY = { barcodeTypes: ['qr' as const] };

/** The prototype's 290px scan frame: red corner brackets and scan line over the camera preview. */
export function Viewfinder({ showCamera, checking, busy, torchOn, onScanned, onMountError }: Props) {
  return (
    <View style={styles.frame} accessibilityLabel="Camera viewfinder" accessible>
      {showCamera ? (
        <CameraView
          style={StyleSheet.absoluteFill}
          facing="back"
          barcodeScannerSettings={QR_ONLY}
          onBarcodeScanned={onScanned}
          enableTorch={torchOn}
          onMountError={onMountError}
        />
      ) : (
        <>
          <View style={styles.placeholderOverlay} />
          {checking ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <CameraIcon size={44} color="#8A847D" strokeWidth={2} />
          )}
        </>
      )}

      {busy && (
        <View style={styles.busyOverlay}>
          <ActivityIndicator size="large" color="#FFFFFF" />
        </View>
      )}

      <View style={[styles.corner, styles.topLeft]} />
      <View style={[styles.corner, styles.topRight]} />
      <View style={[styles.corner, styles.bottomLeft]} />
      <View style={[styles.corner, styles.bottomRight]} />
      {showCamera && !busy && <View style={styles.scanLine} />}
    </View>
  );
}

const CORNER_INSET = 18;

const styles = StyleSheet.create({
  frame: {
    width: 290,
    height: 290,
    borderRadius: 28,
    backgroundColor: '#2A2724',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  placeholderOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: '#34302C',
    opacity: 0.6,
  },
  busyOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(20,19,18,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  corner: {
    position: 'absolute',
    width: 48,
    height: 48,
    borderColor: color.brand.primary,
  },
  topLeft: {
    left: CORNER_INSET,
    top: CORNER_INSET,
    borderLeftWidth: 5,
    borderTopWidth: 5,
    borderTopLeftRadius: 18,
  },
  topRight: {
    right: CORNER_INSET,
    top: CORNER_INSET,
    borderRightWidth: 5,
    borderTopWidth: 5,
    borderTopRightRadius: 18,
  },
  bottomLeft: {
    left: CORNER_INSET,
    bottom: CORNER_INSET,
    borderLeftWidth: 5,
    borderBottomWidth: 5,
    borderBottomLeftRadius: 18,
  },
  bottomRight: {
    right: CORNER_INSET,
    bottom: CORNER_INSET,
    borderRightWidth: 5,
    borderBottomWidth: 5,
    borderBottomRightRadius: 18,
  },
  scanLine: {
    position: 'absolute',
    left: 34,
    right: 34,
    top: 150,
    height: 3,
    borderRadius: 3,
    backgroundColor: color.brand.primary,
    boxShadow: `0 0 16px 3px ${brandAlpha(0.7)}`,
  },
});
