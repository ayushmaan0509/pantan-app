import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import type { Role } from '@/api';
import { Illustration } from '@/components/illustrations';
import { Txt } from '@/components/ui';
import { useMe } from '@/hooks/api';
import { useSession } from '@/store/session';
import { colors } from '@/theme';
import { firstName } from '@/utils/format';

/**
 * Home greeting row (BS §9.3 #15, §9.4 #31, §9.5 #44): "Hello, Nabil 👋" (electrician, first
 * name) or "Hello 👋 / ABC Electricals" (dealer/distributor, business name), the role's sub line,
 * and the role illustration bottom-right. The banner below overlaps it by 16 (margin −16).
 * The session's display name shows until `useMe()` arrives, so there is no skeleton flash.
 */
export function HomeGreeting({ role }: { role: Role }) {
  const { t } = useTranslation('home');
  const me = useMe().data;
  const sessionName = useSession((s) => s.session?.displayName) ?? '';

  if (role === 'ELECTRICIAN') {
    const name = firstName(me?.name ?? sessionName);
    return (
      <View style={styles.section}>
        <View style={styles.art} pointerEvents="none">
          <Illustration name="ElectricianHero" width={181} />
        </View>
        <View style={styles.text}>
          <Txt s={22} w={800} lh={1.15} ls={-0.01} numberOfLines={1} accessibilityRole="header">
            {t('greeting.helloName', { name })}
            <Txt s={22}>{'  👋'}</Txt>
          </Txt>
          <Txt s={14.5} w={500} lh={1.4} c={colors.ink2} style={styles.subElectrician}>
            {t('greeting.electricianSub')}
          </Txt>
        </View>
      </View>
    );
  }

  const business = me?.businessName ?? sessionName;
  const dealer = role === 'DEALER';
  return (
    <View style={styles.section}>
      <View style={styles.art} pointerEvents="none">
        {dealer ? (
          <Illustration name="ShopIllustration" width={158} />
        ) : (
          <Illustration name="TruckIllustration" width={160} />
        )}
      </View>
      <View style={styles.text}>
        <Txt s={22} w={800} lh={1.2} ls={-0.01} accessibilityRole="header">
          {t('greeting.hello')}
          <Txt s={22}>{'  👋'}</Txt>
        </Txt>
        <Txt s={22} w={800} lh={1.2} ls={-0.01} numberOfLines={1}>
          {business}
        </Txt>
        <Txt s={14.5} w={500} lh={1.4} c={colors.ink2} numberOfLines={1} style={styles.subPartner}>
          {t(dealer ? 'greeting.dealerSub' : 'greeting.distributorSub')}
        </Txt>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { paddingTop: 20, marginBottom: -16 },
  art: { position: 'absolute', right: -8, bottom: 0 },
  text: { paddingBottom: 26 },
  subElectrician: { marginTop: 8, maxWidth: 160 },
  subPartner: { marginTop: 6 },
});
