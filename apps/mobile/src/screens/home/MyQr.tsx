import { useFocusEffect } from '@react-navigation/native';
import * as Brightness from 'expo-brightness';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { Asset, requestPermissionsAsync } from 'expo-media-library';
import * as Sharing from 'expo-sharing';
import { type ComponentRef, useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Animated, Platform, Pressable, Share, StyleSheet, View } from 'react-native';
import { captureRef } from 'react-native-view-shot';

import { api, type MyQr, type PartnerRole } from '@/api';
import { go } from '@/app/navigation/nav';
import { GuestDealerGate } from '@/components/domain/approval';
import { OutlineButton, QrCodeCard } from '@/components/domain/home';
import { Icon } from '@/components/icons';
import { PantanSymbol } from '@/components/illustrations';
import { TopBar } from '@/components/layout/Bars';
import { Screen } from '@/components/layout/Screen';
import { ErrorCard, Skeleton, Txt } from '@/components/ui';
import { useApiMutation, useMyQr } from '@/hooks/api';
import { useSession } from '@/store/session';
import { toast } from '@/store/ui';
import { colors } from '@/theme';
import { inr } from '@/utils/format';

const KEEP_AWAKE_TAG = 'pantan-my-qr';

/**
 * While the QR screen is focused: keep the display on and raise brightness so the counter
 * scanner reads it (BS §9.4 #35). Both are undone on blur; failures are ignored.
 */
function useCounterDisplay() {
  useFocusEffect(
    useCallback(() => {
      let previous: number | null = null;
      let active = true;
      void activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => undefined);
      void (async () => {
        try {
          previous = await Brightness.getBrightnessAsync();
          if (active) await Brightness.setBrightnessAsync(1);
        } catch {
          // Brightness isn't available everywhere; the QR still works.
        }
      })();
      return () => {
        active = false;
        void deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => undefined);
        const restore =
          Platform.OS === 'android'
            ? Brightness.restoreSystemBrightnessAsync()
            : previous !== null
              ? Brightness.setBrightnessAsync(previous)
              : Promise.resolve();
        void restore.catch(() => undefined);
      };
    }, []),
  );
}

/** DealerQR (BS §9.4 #35). */
export function DealerQR() {
  const { t } = useTranslation('home');
  return (
    <GuestDealerGate title={t('qr.title')} message={t('approval:guestDealer.lockedQr')} inTabs>
      <MyQrScreen role="DEALER" />
    </GuestDealerGate>
  );
}

/** DistQR (BS §9.5 #46): same screen with distributor copy. */
export function DistQR() {
  return <MyQrScreen role="DISTRIBUTOR" />;
}

function MyQrScreen({ role }: { role: PartnerRole }) {
  const { t } = useTranslation('home');
  const q = useMyQr();
  useCounterDisplay();
  return (
    <Screen header={<TopBar title={t('qr.title')} />} inTabs contentStyle={styles.content}>
      {q.isPending ? (
        <MyQrSkeleton />
      ) : q.isError || !q.data ? (
        <ErrorCard error={q.error} onRetry={() => void q.refetch()} />
      ) : (
        <MyQrBody role={role} qr={q.data} />
      )}
    </Screen>
  );
}

function MyQrBody({ role, qr }: { role: PartnerRole; qr: MyQr }) {
  const { t } = useTranslation('home');
  const session = useSession((s) => s.session);
  const name = session?.displayName ?? '';
  const publicId = session?.publicId ?? '';
  const dealer = role === 'DEALER';
  const captureView = useRef<ComponentRef<typeof View>>(null);
  const [busy, setBusy] = useState<'share' | 'download' | null>(null);

  const toggle = useApiMutation((on: boolean) => api.setTakingRedemptions(on), {
    onError: () => toast(t('qr.toggleFailed')),
  });
  const taking = toggle.isPending && toggle.variables !== undefined ? toggle.variables : qr.takingRedemptions;

  const capture = () => captureRef(captureView, { format: 'png', quality: 1, result: 'tmpfile' });
  const shareText = t('qr.shareText', { name, id: publicId });

  const share = async () => {
    setBusy('share');
    try {
      const uri = await capture();
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, { mimeType: 'image/png', UTI: 'public.png', dialogTitle: shareText });
      } else {
        await Share.share({ message: shareText });
      }
    } catch {
      toast(t('qr.failed'));
    } finally {
      setBusy(null);
    }
  };

  const download = async () => {
    setBusy('download');
    try {
      const perm = await requestPermissionsAsync(true, ['photo']);
      if (!perm.granted) {
        toast(t('qr.noPermission'));
        return;
      }
      const uri = await capture();
      await Asset.create(uri);
      toast(t('qr.saved'));
    } catch {
      toast(t('qr.failed'));
    } finally {
      setBusy(null);
    }
  };

  const alert = taking ? qr.inProgress : undefined;
  const openAlert = () => {
    if (!alert) return;
    if (dealer) go('DealerRequestDetail', { id: alert.id });
    else go('DistRequestDetail', { id: alert.id });
  };
  const count = dealer ? qr.todayCount : qr.weekCount;
  const amount = inr(dealer ? qr.todayAmount : qr.weekAmount);
  const summary = dealer
    ? count === 1
      ? t('qr.todayOne', { amount })
      : t('qr.todayMany', { count, amount })
    : count === 1
      ? t('qr.weekOne', { amount })
      : t('qr.weekMany', { count, amount });

  return (
    <>
      <View style={styles.switchCard}>
        <View style={styles.switchText}>
          <Txt s={16} w={800}>
            {t('qr.taking')}
          </Txt>
          <Txt s={13} c={colors.ink2}>
            {taking ? t('qr.takingOn') : t('qr.takingOff')}
          </Txt>
        </View>
        <PillSwitch
          value={taking}
          disabled={toggle.isPending}
          label={t('qr.taking')}
          onChange={(v) => toggle.mutate(v)}
        />
      </View>

      <View style={styles.qrSection}>
        <View ref={captureView} collapsable={false} style={styles.capture}>
          <View style={styles.brandRow}>
            <View style={styles.brandTile}>
              <PantanSymbol height={17} color={colors.white} />
            </View>
            <Txt s={13} w={800} ls={0.1} c={colors.ink2}>
              {t('qr.brand')}
            </Txt>
          </View>
          <QrCodeCard payload={qr.payload} paused={!taking} />
          <View style={styles.who}>
            <Txt s={21} w={800} align="center">
              {name}
            </Txt>
            <Txt s={14} w={700} c={colors.ink2} align="center">
              {t(dealer ? 'qr.dealerCode' : 'qr.distributorCode', { id: publicId })}
            </Txt>
          </View>
        </View>
        <View style={styles.actions}>
          <OutlineButton icon="share" label={t('qr.share')} onPress={() => void share()} disabled={busy !== null} />
          <OutlineButton
            icon="download"
            label={t('qr.download')}
            onPress={() => void download()}
            disabled={busy !== null}
          />
        </View>
      </View>

      <Txt s={14} lh={1.5} c={colors.ink2} align="center" style={styles.hint}>
        {t(dealer ? 'qr.hintDealer' : 'qr.hintDistributor')}
      </Txt>

      {alert ? (
        <Pressable
          onPress={openAlert}
          accessibilityRole="button"
          style={({ pressed }) => [styles.alert, pressed && styles.pressed]}
        >
          <View style={styles.alertTile}>
            <Icon name="clock" size={22} color={colors.amberStar} strokeWidth={2} />
          </View>
          <View style={styles.flex}>
            <Txt s={15} w={800} c={colors.amberText}>
              {t('qr.alertTitle', { name: alert.redeemer.name, amount: inr(alert.points) })}
            </Txt>
            <Txt s={13} c={colors.amberText}>
              {alert.state === 'CASH_GIVEN' ? t('qr.alertGiven') : t(dealer ? 'qr.alertDealer' : 'qr.alertDistributor', { amount: inr(alert.points) })}
            </Txt>
          </View>
          <View style={styles.alertView}>
            <Txt s={14} w={800} c={colors.amberText}>
              {t('qr.view')}
            </Txt>
            <Icon name="chevronRight" size={16} color={colors.amberText} strokeWidth={2.4} />
          </View>
        </Pressable>
      ) : null}

      <Pressable
        onPress={() => go(dealer ? 'DealerRequests' : 'DistRequests')}
        accessibilityRole="button"
        style={({ pressed }) => [styles.row, pressed && styles.pressed]}
      >
        <Icon name="history" size={22} color={colors.ink} strokeWidth={2} />
        <Txt s={15} w={700} style={styles.flex}>
          {summary}
        </Txt>
        <Icon name="chevronRight" size={20} color={colors.ink2} strokeWidth={2} />
      </Pressable>
    </>
  );
}

/** The HTML's switch: 56×32 track (#15803D on / #CFC8C0 off), padding 3, 26 dp white thumb. */
function PillSwitch({
  value,
  onChange,
  disabled,
  label,
}: {
  value: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  label: string;
}) {
  const x = useState(() => new Animated.Value(value ? 1 : 0))[0];
  useEffect(() => {
    Animated.timing(x, { toValue: value ? 1 : 0, duration: 180, useNativeDriver: true }).start();
  }, [value, x]);
  return (
    <Pressable
      onPress={() => onChange(!value)}
      disabled={disabled}
      hitSlop={8}
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked: value, disabled: Boolean(disabled) }}
      style={[styles.track, { backgroundColor: value ? colors.green : colors.dotInactive }]}
    >
      <Animated.View
        style={[styles.thumb, { transform: [{ translateX: x.interpolate({ inputRange: [0, 1], outputRange: [0, 24] }) }] }]}
      />
    </Pressable>
  );
}

function MyQrSkeleton() {
  return (
    <>
      <Skeleton height={70} radius={18} />
      <Skeleton height={392} radius={26} />
      <Skeleton height={42} radius={10} />
      <Skeleton height={56} radius={18} />
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { gap: 14, paddingBottom: 20 },
  pressed: { opacity: 0.88 },
  switchCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 18,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
  },
  switchText: { flex: 1, gap: 2 },
  track: { width: 56, height: 32, borderRadius: 999, padding: 3 },
  thumb: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: colors.white,
    boxShadow: '0 1px 3px rgba(0,0,0,0.25)',
  },
  qrSection: {
    borderRadius: 26,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
    paddingTop: 22,
    paddingHorizontal: 20,
    paddingBottom: 20,
    gap: 14,
  },
  capture: { alignItems: 'center', gap: 14, backgroundColor: colors.white },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  brandTile: {
    width: 30,
    height: 30,
    borderRadius: 8,
    backgroundColor: colors.red,
    alignItems: 'center',
    justifyContent: 'center',
  },
  who: { gap: 3, alignItems: 'center' },
  actions: { flexDirection: 'row', gap: 10 },
  hint: { marginTop: -2 },
  alert: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 18,
    backgroundColor: colors.amberTint,
    borderWidth: 1,
    borderColor: colors.amberBorder,
  },
  alertTile: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  alertView: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 52,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 18,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
  },
});
