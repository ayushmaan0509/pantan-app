import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';

import { Icon } from '@/components/icons';
import { QrZoom, Txt } from '@/components/ui';
import { colors } from '@/theme';

/**
 * The scannable QR on My QR (BS §9.4 #35): a real QR (`react-native-qrcode-svg`, 200 dp) in a
 * 12 dp white padded, 1.5 bordered, radius 20 box. Paused: the QR fades to 25% and a dark
 * "⏸ Paused" pill sits over it.
 */
export function QrCodeCard({ payload, paused, size = 200 }: { payload: string; paused?: boolean; size?: number }) {
  const { t } = useTranslation('home');
  return (
    <View style={styles.wrap}>
      <QrZoom value={payload}>
        <View style={[styles.box, paused && styles.faded]}>
          <QRCode value={payload} size={size} color={colors.ink} backgroundColor={colors.white} ecl="M" />
        </View>
      </QrZoom>
      {paused ? (
        <View style={styles.overlay} pointerEvents="none">
          <View style={styles.pill}>
            <Icon name="pause" size={16} color={colors.white} strokeWidth={2} />
            <Txt s={15} w={800} c={colors.white}>
              {t('qr.paused')}
            </Txt>
          </View>
        </View>
      ) : null}
    </View>
  );
}

const FILL = { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 } as const;

const styles = StyleSheet.create({
  wrap: { position: 'relative' },
  box: {
    padding: 12,
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: colors.line,
    backgroundColor: colors.white,
  },
  faded: { opacity: 0.25 },
  overlay: { ...FILL, alignItems: 'center', justifyContent: 'center' },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 40,
    paddingHorizontal: 16,
    borderRadius: 999,
    backgroundColor: colors.ink,
  },
});
