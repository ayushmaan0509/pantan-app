import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';

import { demo } from '@/api';
import { Screen } from '@/components/layout/Screen';
import { TopBar } from '@/components/layout/Bars';
import { QueryView, Skeleton, Txt } from '@/components/ui';
import { colors, radii } from '@/theme';

/**
 * Large rendered QR codes for scanning from a second phone during a pitch (build spec §12
 * "Show demo QR codes"). Demo builds only.
 */
export function DemoQrCodes() {
  const { t } = useTranslation('demo');
  const q = useQuery({
    queryKey: ['demoQrCodes'],
    queryFn: () => (demo ? demo.demoQrCodes() : Promise.resolve([])),
  });
  return (
    <Screen header={<TopBar title={t('qrTitle')} />}>
      <Txt s={15} lh={1.5} c={colors.ink2}>
        {t('qrIntro')}
      </Txt>
      <QueryView q={q} skeleton={<Skeleton height={300} radius={22} />}>
        {(codes) => (
          <View style={styles.list}>
            {codes.map((c) => (
              <View key={c.payload} style={styles.card}>
                <Txt s={18} w={800} align="center">
                  {c.label}
                </Txt>
                <Txt s={13} c={colors.ink2} align="center">
                  {c.sublabel}
                </Txt>
                <View style={styles.qr}>
                  <QRCode value={c.payload} size={240} />
                </View>
                <Txt s={13} w={700} c={colors.ink2} align="center" selectable>
                  {c.payload}
                </Txt>
              </View>
            ))}
          </View>
        )}
      </QueryView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  list: { gap: 16 },
  card: {
    alignItems: 'center',
    gap: 6,
    padding: 20,
    borderRadius: radii.cardBig,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
  },
  qr: { padding: 12, marginVertical: 8, borderRadius: 16, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.white },
});
