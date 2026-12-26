import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Animated, Easing, Image, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { isGuestSession, type Role, type Session, type UserProfile } from '@/api';
import { go, roleRoute } from '@/app/navigation/nav';
import type { RouteName } from '@/app/navigation/routes';
import { DashedLine } from '@/components/domain/home';
import { Icon, type IconName } from '@/components/icons';
import { PantanLockup } from '@/components/illustrations';
import { ErrorCard, QrZoom, Skeleton, Txt } from '@/components/ui';
import { APP_VERSION } from '@/config/app';
import { useFeature, useMe } from '@/hooks/api';
import { useLogout } from '@/hooks/useLogout';
import { usePrefs } from '@/store/prefs';
import { useSession } from '@/store/session';
import { useUi } from '@/store/ui';
import { colors, shadows } from '@/theme';
import { formatMobile, initials } from '@/utils/format';
import { buildQr } from '@/utils/qr';

const WIDTH = 304;
const CHEVRON = '#A8A098';

/**
 * Side menu (BS §8): animated drawer from the left over the overlay scrim, mounted once at the
 * app root, open state in `useUi`. Closes on X, scrim tap and Android back (RootNavigator).
 * Every row closes the menu and then navigates. Rendered only while a session exists.
 */
export function SideMenuHost() {
  const session = useSession((s) => s.session);
  const open = useUi((s) => s.menuOpen);
  const progress = useState(() => new Animated.Value(0))[0];
  // True once the open animation has finished; keeps the drawer mounted while it slides out.
  const [settled, setSettled] = useState(false);

  useEffect(() => {
    const anim = Animated.timing(progress, {
      toValue: open ? 1 : 0,
      duration: open ? 240 : 200,
      easing: open ? Easing.out(Easing.cubic) : Easing.in(Easing.cubic),
      useNativeDriver: true,
    });
    anim.start(({ finished }) => {
      if (finished) setSettled(open);
    });
    return () => anim.stop();
  }, [open, progress]);

  if (!session || (!open && !settled)) return null;
  return <Drawer session={session} progress={progress} open={open} />;
}

function Drawer({ session, progress, open }: { session: Session; progress: Animated.Value; open: boolean }) {
  const { t } = useTranslation('common');
  const insets = useSafeAreaInsets();
  const close = useUi((s) => s.closeMenu);
  const logout = useLogout();
  const language = usePrefs((s) => s.language);
  const role = session.role;
  const guest = isGuestSession(session);
  const boxScanning = useFeature('dealer_box_scanning');
  const offers = useFeature('offers');

  const nav = (route: RouteName) => {
    close();
    go(route);
  };

  const translateX = progress.interpolate({ inputRange: [0, 1], outputRange: [-WIDTH - 24, 0] });

  return (
    <View style={styles.root} pointerEvents={open ? 'auto' : 'none'}>
      <Animated.View style={[styles.scrim, { opacity: progress }]}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={close}
          accessibilityRole="button"
          accessibilityLabel={t('menu.close')}
        />
      </Animated.View>
      <Animated.View
        style={[styles.drawerShadow, { transform: [{ translateX }] }]}
        accessibilityViewIsModal
        accessibilityLabel="Side menu"
      >
        <View style={styles.drawer}>
          <View style={[styles.head, { paddingTop: 18 + insets.top }]}>
            <View style={styles.headRow}>
              <View style={styles.flex}>
                <PantanLockup height={36} color={colors.red} />
              </View>
              <Pressable
                onPress={close}
                style={styles.closeBtn}
                accessibilityRole="button"
                accessibilityLabel={t('menu.close')}
              >
                <Icon name="close" size={22} color={colors.ink2} strokeWidth={2.2} />
              </Pressable>
            </View>
            <IdCard session={session} />
          </View>

          <ScrollView style={styles.flex} contentContainerStyle={styles.list} showsVerticalScrollIndicator={false}>
            <MenuRow icon="user" label={t('menu.myProfile')} onPress={() => nav(roleRoute('profile'))} />
            <MenuRow
              icon="globe"
              label={t('menu.language')}
              value={t(`languageNames.${language}`)}
              onPress={() => nav('Language')}
            />
            {role === 'ELECTRICIAN' ? (
              <MenuRow icon="scan" label={t('menu.scanAddPoints')} accent onPress={() => nav('Scan')} />
            ) : null}
            {role === 'DEALER' ? (
              <>
                <MenuRow icon="scan" label={t('menu.scanDistributorQr')} accent onPress={() => nav('DealerScan')} />
                {/* ADR-0013: box scanning and the electricians waiting for his approval. */}
                {boxScanning ? (
                  <MenuRow icon="scanFrame" label={t('approval:box.cardTitle')} accent onPress={() => nav('DealerBoxScan')} />
                ) : null}
                {/* ADR-0014: a guest dealer has no electricians or QR yet, only his distributor request. */}
                {guest ? (
                  <MenuRow
                    icon="truck"
                    label={t('approval:changeDistributor.title')}
                    onPress={() => nav('ChangeDistributor')}
                  />
                ) : (
                  <>
                    <MenuRow icon="users" label={t('approval:requests.menu')} onPress={() => nav('DealerElectricians')} />
                    <MenuRow icon="scan" label={t('menu.myQrCode')} onPress={() => nav('DealerQR')} />
                  </>
                )}
              </>
            ) : null}
            {role === 'DISTRIBUTOR' ? (
              <>
                <MenuRow icon="scan" label={t('menu.myQrCode')} accent onPress={() => nav('DistQR')} />
                {/* ADR-0025: his linked dealers, read only (Pantan approves new dealers). */}
                <MenuRow icon="users" label={t('approval:myDealers.menu')} onPress={() => nav('DistDealers')} />
              </>
            ) : null}
            {offers ? <MenuRow icon="tag" label={t('menu.schemesOffers')} onPress={() => nav('Offers')} /> : null}
            <View style={styles.divider} />
            <MenuRow icon="users" label={t('menu.socialMedia')} onPress={() => nav('SocialMedia')} />
            <MenuRow icon="info" label={t('menu.aboutUs')} onPress={() => nav('About')} />
            <MenuRow icon="shieldCheck" label={t('menu.privacy')} onPress={() => nav('Privacy')} />
            <MenuRow icon="document" label={t('menu.terms')} onPress={() => nav('Terms')} />
            <MenuRow icon="download" label={t('menu.downloads')} onPress={() => nav('Downloads')} />
          </ScrollView>

          <View style={[styles.foot, { paddingBottom: 20 + insets.bottom }]}>
            <Pressable
              onPress={() => void logout()}
              accessibilityRole="button"
              style={({ pressed }) => [styles.logout, pressed && styles.pressed]}
            >
              <View style={[styles.bubble, { backgroundColor: colors.redTint }]}>
                <Icon name="logout" size={21} color={colors.redDark} strokeWidth={2} />
              </View>
              <Txt s={16} w={800} c={colors.redDark}>
                {t('menu.logout')}
              </Txt>
            </Pressable>
            <Txt s={12} c={colors.ink2}>
              {t('menu.version', { version: APP_VERSION })}
            </Txt>
          </View>
        </View>
      </Animated.View>
    </View>
  );
}

function MenuRow({
  icon,
  label,
  value,
  accent,
  onPress,
}: {
  icon: IconName;
  label: string;
  value?: string;
  accent?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={value ? `${label}, ${value}` : label}
      style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
    >
      <View style={[styles.bubble, { backgroundColor: accent ? colors.redTint : colors.mute }]}>
        <Icon name={icon} size={21} color={accent ? colors.red : colors.ink} strokeWidth={2} />
      </View>
      <Txt s={16} w={700} style={styles.flex} numberOfLines={1}>
        {label}
      </Txt>
      {value ? (
        <Txt s={14} w={600} c={colors.ink2}>
          {value}
        </Txt>
      ) : null}
      <Icon name="chevronRight" size={18} color={CHEVRON} strokeWidth={2.2} />
    </Pressable>
  );
}

// ------------------------------------------------------------------ ID card

const ID_LABEL: Record<Role, string> = {
  ELECTRICIAN: 'menu.idElectrician',
  DEALER: 'menu.idDealer',
  DISTRIBUTOR: 'menu.idDistributor',
};
const ROLE_LABEL: Record<Role, string> = {
  ELECTRICIAN: 'menu.roleElectrician',
  DEALER: 'menu.roleDealer',
  DISTRIBUTOR: 'menu.roleDistributor',
};

function qrFor(session: Session) {
  if (session.role === 'DEALER') return buildQr('DEALER', session.publicId);
  if (session.role === 'DISTRIBUTOR') return buildQr('DISTRIBUTOR', session.publicId);
  return session.publicId;
}

/** ELECTRICIAN / DEALER / DISTRIBUTOR ID card at the top of the drawer. */
function IdCard({ session }: { session: Session }) {
  const { t } = useTranslation('common');
  const me = useMe();
  if (me.isError) return <ErrorCard error={me.error} onRetry={() => void me.refetch()} />;
  const p: UserProfile | undefined = me.data;
  const name = p ? (session.role === 'ELECTRICIAN' ? p.name : (p.businessName ?? p.name)) : session.displayName;
  const place = p ? (session.role === 'DEALER' ? (p.locality ?? p.city) : p.city) : '';

  return (
    <View style={styles.idShadow}>
      <View style={styles.idCard}>
        <View style={styles.idTop}>
          <Txt s={10.5} w={800} ls={0.14} c={colors.white}>
            {t(ID_LABEL[session.role])}
          </Txt>
          <View style={styles.lanyard} />
          <View style={styles.verified}>
            <Icon name="shieldCheck" size={13} color={colors.white} strokeWidth={2.4} />
            <Txt s={10.5} w={800} ls={0.06} c={colors.white}>
              {t('menu.verified')}
            </Txt>
          </View>
        </View>
        <View style={styles.idBody}>
          <View style={styles.photo}>
            {p?.photoUri ? (
              <Image source={{ uri: p.photoUri }} style={styles.photoImg} accessibilityIgnoresInvertColors />
            ) : (
              <Txt s={22} w={800} c={colors.red}>
                {initials(name)}
              </Txt>
            )}
          </View>
          <View style={styles.idInfo}>
            <Txt s={17} w={800} lh={1.2} numberOfLines={2}>
              {name}
            </Txt>
            {p ? (
              <>
                <Txt s={12.5} w={600} c={colors.ink2} numberOfLines={1}>
                  {place ? `${t(ROLE_LABEL[session.role])} · ${place}` : t(ROLE_LABEL[session.role])}
                </Txt>
                <Txt s={13.5} w={600}>
                  {formatMobile(p.mobile)}
                </Txt>
              </>
            ) : (
              <>
                <Skeleton width={130} height={13} radius={5} />
                <Skeleton width={110} height={14} radius={5} />
              </>
            )}
          </View>
        </View>
        <View style={styles.idStripBg}>
          <DashedLine />
        </View>
        <View style={styles.idStrip}>
          <View style={styles.idText}>
            <Txt s={10} w={800} ls={0.12} c={colors.ink2}>
              {t('menu.userId')}
            </Txt>
            <Txt s={16} w={800} ls={0.06} style={styles.tabular}>
              {session.publicId}
            </Txt>
          </View>
          <QrZoom value={qrFor(session)} title={session.publicId} subtitle={name}>
            <View style={styles.qr} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              <QRCode value={qrFor(session)} size={34} color={colors.ink} backgroundColor={colors.white} />
            </View>
          </QrZoom>
        </View>
      </View>
    </View>
  );
}

const FILL = { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 } as const;

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pressed: { opacity: 0.85 },
  root: { ...FILL, zIndex: 900, elevation: 16 },
  scrim: { ...FILL, backgroundColor: colors.overlay },
  drawerShadow: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: WIDTH,
    backgroundColor: colors.white,
    borderTopRightRadius: 26,
    borderBottomRightRadius: 26,
    ...shadows.drawer,
  },
  drawer: {
    flex: 1,
    borderTopRightRadius: 26,
    borderBottomRightRadius: 26,
    overflow: 'hidden',
    backgroundColor: colors.white,
  },
  head: {
    paddingRight: 12,
    paddingBottom: 18,
    paddingLeft: 20,
    gap: 22,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  headRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  closeBtn: { width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  list: { paddingTop: 10, paddingHorizontal: 10, paddingBottom: 6 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    minHeight: 52,
    paddingHorizontal: 10,
    borderRadius: 14,
  },
  rowPressed: { backgroundColor: colors.mute },
  bubble: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  divider: { height: 1, backgroundColor: colors.line, marginVertical: 6, marginHorizontal: 10 },
  foot: { paddingTop: 8, paddingHorizontal: 20, borderTopWidth: 1, borderTopColor: colors.line, gap: 6 },
  logout: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 52 },
  idShadow: {
    borderRadius: 16,
    backgroundColor: colors.idCard,
    boxShadow: '0 6px 16px rgba(28,27,26,0.08)',
  },
  idCard: {
    borderRadius: 16,
    overflow: 'hidden',
    backgroundColor: colors.idCard,
    borderWidth: 1,
    borderColor: colors.idBorder,
  },
  idTop: {
    height: 38,
    paddingTop: 6,
    paddingHorizontal: 12,
    backgroundColor: colors.red,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  lanyard: {
    position: 'absolute',
    left: '50%',
    top: 4,
    width: 30,
    height: 5,
    marginLeft: -15,
    borderRadius: 99,
    backgroundColor: 'rgba(0,0,0,0.22)',
  },
  verified: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  idBody: { flexDirection: 'row', gap: 12, paddingTop: 14, paddingHorizontal: 12, paddingBottom: 12 },
  photo: {
    width: 62,
    height: 74,
    borderRadius: 10,
    backgroundColor: colors.redTint,
    borderWidth: 1,
    borderColor: '#F0C6CD',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  photoImg: { width: '100%', height: '100%' },
  idInfo: { flex: 1, minWidth: 0, gap: 3, paddingTop: 2 },
  idStripBg: { backgroundColor: colors.idStrip },
  idStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingTop: 10,
    paddingHorizontal: 12,
    paddingBottom: 12,
    backgroundColor: colors.idStrip,
  },
  idText: { gap: 2, flexShrink: 1 },
  tabular: { fontVariant: ['tabular-nums'] },
  qr: { padding: 3, borderRadius: 6, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line },
});
