import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';

import { colors, shadows } from '@/theme';

import { Txt } from './Txt';

type Props = {
  /** What the QR encodes. */
  value: string;
  /** The small QR (or any preview) shown in place; tapping it opens the large view. */
  children: ReactNode;
  /** Shown big under the enlarged QR, e.g. "DL-3029". */
  title?: string;
  /** Shown under the title, e.g. the shop name. */
  subtitle?: string;
};

/**
 * Tap a QR to see it large: a white card with the QR at up to 300 dp, centred on a dark
 * backdrop, so it scans easily from across a counter. Tap anywhere to close.
 */
export function QrZoom({ value, children, title, subtitle }: Props) {
  const { t } = useTranslation('common');
  const { width } = useWindowDimensions();
  const [open, setOpen] = useState(false);
  const size = Math.min(width - 96, 300);

  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={t('qrZoom.open')}
        hitSlop={8}
        style={({ pressed }) => pressed && styles.pressed}
      >
        {children}
      </Pressable>
      <Modal visible={open} transparent animationType="fade" statusBarTranslucent onRequestClose={() => setOpen(false)}>
        <Pressable style={styles.backdrop} onPress={() => setOpen(false)} accessibilityLabel={t('qrZoom.close')}>
          <View style={styles.card}>
            <View style={styles.qr}>
              <QRCode value={value} size={size} color={colors.ink} backgroundColor={colors.white} ecl="M" />
            </View>
            {title ? (
              <Txt s={24} w={800} ls={0.08} align="center">
                {title}
              </Txt>
            ) : null}
            {subtitle ? (
              <Txt s={14} w={600} c={colors.ink2} align="center" numberOfLines={2}>
                {subtitle}
              </Txt>
            ) : null}
          </View>
          <Txt s={13} w={600} c={colors.white} align="center" style={styles.hint}>
            {t('qrZoom.hint')}
          </Txt>
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.7 },
  backdrop: { flex: 1, backgroundColor: 'rgba(20,18,17,0.82)', alignItems: 'center', justifyContent: 'center', padding: 24 },
  card: { backgroundColor: colors.white, borderRadius: 24, padding: 24, alignItems: 'center', gap: 10, ...shadows.sheet },
  qr: { padding: 8, backgroundColor: colors.white },
  hint: { marginTop: 18, opacity: 0.85 },
});
