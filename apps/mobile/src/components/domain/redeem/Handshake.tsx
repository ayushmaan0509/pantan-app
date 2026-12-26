/**
 * The redeemer's side of the cash handshake (ADR-0014 §1).
 *
 * While he has a HELD or CASH_GIVEN redemption, `RedemptionLockHost` covers the whole app (every
 * tab, every open; Android Back can't leave it). HELD: "Waiting for ⟨shop⟩", a live countdown to
 * `answerBy` and Cancel request. CASH_GIVEN: slide "I received ₹X" (or press and hold, or the
 * accessibility action) and "I didn't get the cash". When it ends (completed, declined, expired,
 * cancelled, disputed) the lock lifts and the result screen opens.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import {
  ActivityIndicator,
  Animated,
  AppState,
  BackHandler,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { api, ApiError, isGuestSession, now, type Redemption } from '@/api';
import { goHome, navigationRef, replace } from '@/app/navigation/nav';
import { Icon } from '@/components/icons';
import { B, BigAmountCard, Button, ConfirmSheet, Hero, InfoBox, Sheet, Timeline, Txt } from '@/components/ui';
import { AUTO_COMPLETE_HOURS, RECEIVER_ANSWER_MINUTES } from '@/config/app';
import {
  isOpenRedemption,
  queryClient,
  useActiveRedemption,
  useCancelRedemption,
  useConfirmCash,
  useReportCashNotReceived,
} from '@/hooks/api';
import { useLogout } from '@/hooks/useLogout';
import { feedback, resetNudge, startNudge, stopNudge } from '@/services/feedback';
import { useSession } from '@/store/session';
import { toast } from '@/store/ui';
import { colors, radii } from '@/theme';
import { groupIN, inr } from '@/utils/format';

import { MessageInput } from './DisputeMessages';
import { redeemerRoute } from './nav';

// ------------------------------------------------------------------ countdown

/** "12:04" until `iso` on the backend's clock, ticking every second; null once it's passed. */
export function useCountdown(iso: string | undefined): string | null {
  const [t, setT] = useState(() => now().getTime());
  useEffect(() => {
    if (!iso) return undefined;
    const h = setInterval(() => setT(now().getTime()), 1000);
    return () => clearInterval(h);
  }, [iso]);
  if (!iso) return null;
  const ms = new Date(iso).getTime() - t;
  if (ms <= 0) return null;
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// ------------------------------------------------------------------ slide to confirm

const THUMB = 56;
const PAD = 4;

/**
 * Slide-to-confirm bar. Sliding past 85% confirms (with a success haptic); anything less springs
 * back. Press-and-hold the bar, or the screen reader's activate action, confirms too.
 */
/** What the slider's pan handlers read at gesture time; `sync` updates it after every render. */
type SlideLive = { max: number; busy: boolean; fire: () => void; onTouch: (touching: boolean) => void };

function createSlideResponder(x: Animated.Value) {
  const live: SlideLive = { max: 0, busy: false, fire: () => {}, onTouch: () => {} };
  // A light tick once the thumb passes halfway (once per drag).
  let half = false;
  const end = () => {
    half = false;
    live.onTouch(false);
  };
  const responder = PanResponder.create({
    onStartShouldSetPanResponder: () => !live.busy,
    onMoveShouldSetPanResponder: (_e, g) => !live.busy && Math.abs(g.dx) > 4,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: () => {
      half = false;
      live.onTouch(true);
    },
    onPanResponderMove: (_e, g) => {
      x.setValue(Math.min(Math.max(0, g.dx), live.max));
      if (!half && live.max > 0 && g.dx >= live.max * 0.5) {
        half = true;
        feedback.haptic('light');
      }
    },
    onPanResponderRelease: (_e, g) => {
      const m = live.max;
      if (m > 0 && g.dx >= m * 0.85) {
        Animated.timing(x, { toValue: m, duration: 120, useNativeDriver: false }).start();
        live.fire();
      } else {
        Animated.spring(x, { toValue: 0, useNativeDriver: false, bounciness: 8 }).start();
      }
      end();
    },
    onPanResponderTerminate: () => {
      Animated.spring(x, { toValue: 0, useNativeDriver: false }).start();
      end();
    },
  });
  return { panHandlers: responder.panHandlers, sync: (next: SlideLive) => Object.assign(live, next) };
}

export function SlideToConfirm({
  label,
  a11yLabel,
  loading,
  onConfirm,
  onTouch,
}: {
  label: string;
  a11yLabel: string;
  loading?: boolean;
  onConfirm: () => void;
  /** The thumb is being dragged (true) or let go (false). */
  onTouch?: (touching: boolean) => void;
}) {
  const [x] = useState(() => new Animated.Value(0));
  const [width, setWidth] = useState(0);
  const max = Math.max(0, width - THUMB - PAD * 2);

  const fire = useCallback(() => {
    if (loading) return;
    stopNudge();
    feedback.cash();
    onConfirm();
  }, [loading, onConfirm]);

  const [pan] = useState(() => createSlideResponder(x));
  useEffect(() => {
    pan.sync({ max, busy: Boolean(loading), fire, onTouch: onTouch ?? (() => {}) });
  });

  useEffect(() => {
    if (!loading) Animated.spring(x, { toValue: 0, useNativeDriver: false, bounciness: 6 }).start();
  }, [loading, x]);

  const fill = Animated.add(x, THUMB + PAD);
  const textOpacity = max > 0 ? x.interpolate({ inputRange: [0, max * 0.6], outputRange: [1, 0], extrapolate: 'clamp' }) : 1;

  return (
    <Pressable
      onLongPress={fire}
      delayLongPress={900}
      disabled={loading}
      accessibilityRole="button"
      accessibilityLabel={a11yLabel}
      accessibilityState={{ busy: Boolean(loading) }}
      accessibilityActions={[{ name: 'activate', label: a11yLabel }]}
      onAccessibilityAction={(e) => e.nativeEvent.actionName === 'activate' && fire()}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={styles.track}
    >
      <Animated.View style={[styles.fill, { width: fill }]} />
      <Animated.View style={[styles.trackText, { opacity: textOpacity }]} pointerEvents="none">
        <Txt s={16} w={800} c={colors.white} align="center">
          {label}
        </Txt>
      </Animated.View>
      <Animated.View style={[styles.thumb, { transform: [{ translateX: x }] }]} {...pan.panHandlers}>
        {loading ? (
          <ActivityIndicator color={colors.green} />
        ) : (
          <Icon name="arrowRightBold" size={26} color={colors.green} strokeWidth={2.6} />
        )}
      </Animated.View>
    </Pressable>
  );
}

// ------------------------------------------------------------------ the handshake body

/** Toast for a failed handshake action: the server's own words when it said why. */
function useActionErrorToast() {
  const { t } = useTranslation('common');
  return (e: unknown) => {
    if (e instanceof ApiError && e.code === 'NETWORK') toast(t('errors.network'));
    else if (e instanceof ApiError && e.code !== 'UNAUTHENTICATED') toast(e.message);
    else toast(t('errors.generic'));
    void queryClient.invalidateQueries();
  };
}

/**
 * While `on`, vibrates the phone every few seconds (src/services/feedback.ts startNudge) so the
 * redeemer notices the slider; stops when `on` turns false, on unmount and in the background.
 */
function useCashNudge(on: boolean, key: string) {
  useEffect(() => {
    if (!on) return undefined;
    const sync = (state: string | null | undefined) => (state === 'active' ? startNudge(key) : stopNudge());
    sync(AppState.currentState);
    const sub = AppState.addEventListener('change', sync);
    return () => {
      sub.remove();
      stopNudge();
    };
  }, [on, key]);
}

/**
 * HELD: waiting for the receiver. CASH_GIVEN: the slide. Used by the lock and RedeemWaiting;
 * `nudge` (the lock only, so it never runs twice) vibrates while the slide waits.
 */
export function HandshakeBody({ r, nudge }: { r: Redemption; nudge?: boolean }) {
  const { t } = useTranslation('redeem');
  const onError = useActionErrorToast();
  const [cancelSheet, setCancelSheet] = useState(false);
  const [noCashSheet, setNoCashSheet] = useState(false);
  // ADR-0023 §4: "What happened? (optional)", the dispute's first message.
  const [noCashNote, setNoCashNote] = useState('');
  const [touching, setTouching] = useState(false);
  const confirm = useConfirmCash({ onError });
  useCashNudge(Boolean(nudge) && r.state === 'CASH_GIVEN' && !touching && !confirm.isPending && !noCashSheet, r.id);
  const cancel = useCancelRedemption({ onSettled: () => setCancelSheet(false), onError });
  const noCash = useReportCashNotReceived({ onSettled: () => setNoCashSheet(false), onError });
  const left = useCountdown(r.state === 'HELD' ? r.answerBy : undefined);
  const name = r.receiver.name;
  const amount = inr(r.points);
  const points = groupIN(r.points);
  const busy = confirm.isPending || cancel.isPending || noCash.isPending;

  if (r.state === 'CASH_GIVEN') {
    return (
      <View style={styles.body}>
        <Hero
          tone="green"
          icon="cash"
          title={t('waiting.givenTitle')}
          subtitle={<Trans t={t} i18nKey="waiting.givenSubtitle" values={{ amount, name }} components={{ b: <B /> }} />}
        />
        <BigAmountCard eyebrow={t('waiting.from', { name: name.toUpperCase() })} amount={amount} caption={t('waiting.onHold', { points })} />
        <SlideToConfirm
          label={t('waiting.slide', { amount })}
          a11yLabel={t('waiting.slideA11y', { amount })}
          loading={confirm.isPending}
          onConfirm={() => confirm.mutate(r.id)}
          onTouch={setTouching}
        />
        <Txt s={13} c={colors.ink2} align="center">
          {confirm.isPending ? t('waiting.confirming') : t('waiting.slideHint')}
        </Txt>
        <Button label={t('waiting.notReceived')} icon="alert" variant="secondary" disabled={busy} onPress={() => setNoCashSheet(true)} />
        <InfoBox icon="info">{t('waiting.givenInfo', { hours: AUTO_COMPLETE_HOURS })}</InfoBox>
        <ConfirmSheet
          visible={noCashSheet}
          onClose={() => setNoCashSheet(false)}
          title={t('waiting.noCashTitle')}
          subtitle={t('waiting.noCashBody', { name, points })}
          confirmLabel={t('waiting.noCashConfirm')}
          cancelLabel={t('waiting.noCashKeep')}
          destructive
          loading={noCash.isPending}
          onConfirm={() => noCash.mutate({ id: r.id, message: noCashNote })}
        >
          <View style={styles.note}>
            <Txt s={15} w={700}>
              {t('waiting.noCashWhat')}
            </Txt>
            <MessageInput
              value={noCashNote}
              onChangeText={setNoCashNote}
              placeholder={t('waiting.noCashWhatPlaceholder')}
              label={t('waiting.noCashWhat')}
            />
            <Txt s={13} lh={1.4} c={colors.ink2}>
              {t('waiting.noCashWhatHint', { name })}
            </Txt>
          </View>
        </ConfirmSheet>
      </View>
    );
  }

  return (
    <View style={styles.body}>
      <Hero
        tone="amber"
        icon="clock"
        title={t('waiting.heldTitle', { name })}
        subtitle={<Trans t={t} i18nKey="waiting.heldSubtitle" values={{ amount, name }} components={{ b: <B /> }} />}
      />
      <BigAmountCard
        eyebrow={t('waiting.from', { name: name.toUpperCase() })}
        amount={amount}
        caption={left ? t('waiting.timeLeft', { time: left, name }) : t('waiting.expiring')}
      />
      <Timeline
        steps={[
          { state: 'done', title: t('waiting.heldStep1'), subtitle: t('waiting.heldStep1Sub', { name }) },
          { state: 'now', title: t('waiting.heldStep2', { name }), subtitle: t('waiting.heldStep2Sub') },
          { state: 'todo', title: t('waiting.heldStep3'), subtitle: t('waiting.heldStep3Sub', { name }) },
        ]}
      />
      <InfoBox icon="info">{t('waiting.heldInfo', { minutes: RECEIVER_ANSWER_MINUTES })}</InfoBox>
      <Button label={t('waiting.cancel')} icon="close" variant="secondary" disabled={busy} onPress={() => setCancelSheet(true)} />
      <ConfirmSheet
        visible={cancelSheet}
        onClose={() => setCancelSheet(false)}
        title={t('waiting.sheetTitle')}
        subtitle={t('waiting.sheetBody', { name, points })}
        confirmLabel={t('waiting.sheetConfirm')}
        cancelLabel={t('waiting.sheetKeep')}
        destructive
        loading={cancel.isPending}
        onConfirm={() => cancel.mutate(r.id)}
      />
    </View>
  );
}

// ------------------------------------------------------------------ the lock

/** Opens the result screen for a redemption that just left HELD / CASH_GIVEN. */
function showResult(r: Redemption) {
  if (!navigationRef.isReady()) return;
  const route = redeemerRoute(r);
  const cur = navigationRef.getCurrentRoute();
  const curId = (cur?.params as { id?: string } | undefined)?.id;
  if (cur?.name === route && curId === r.id) return;
  if ((cur?.name === 'RedeemWaiting' || cur?.name === 'DealerSettleWaiting') && curId === r.id) replace(route, { id: r.id });
  else goHome(route, { id: r.id });
}

/**
 * Full-screen lock over the whole app while the redeemer (electrician, or active dealer) has a
 * HELD / CASH_GIVEN redemption. Polls it (4 s while HELD) and swallows Android Back.
 */
export function RedemptionLockHost() {
  const { t } = useTranslation('redeem');
  const session = useSession((s) => s.session);
  const canRedeem = !!session && (session.role === 'ELECTRICIAN' || session.role === 'DEALER') && !isGuestSession(session) && session.status === 'ACTIVE';
  const q = useActiveRedemption({ enabled: canRedeem, poll: true });
  const open = canRedeem && isOpenRedemption(q.data) ? q.data : null;
  const shown = useRef<string | null>(null);
  const [menu, setMenu] = useState(false);
  const logout = useLogout();
  const insets = useSafeAreaInsets();

  // When the one we showed ends, open its result screen.
  useEffect(() => {
    if (open) {
      shown.current = open.id;
      return;
    }
    const id = shown.current;
    shown.current = null;
    if (!id || !canRedeem) return;
    api.getRedemption(id).then((r) => {
      // Declined or expired: the points came back.
      if (r.state === 'RETURNED' && (r.returnReason === 'DECLINED' || r.returnReason === 'EXPIRED')) feedback.warning();
      showResult(r);
    }, () => undefined);
  }, [open, canRedeem]);

  // The receiver tapped Give cash while we watched: the slider appears.
  const openId = open?.id;
  const openState = open?.state;
  const seen = useRef<{ id: string; state: string } | null>(null);
  useEffect(() => {
    const before = seen.current;
    seen.current = openId && openState ? { id: openId, state: openState } : null;
    if (before && before.id === openId && before.state === 'HELD' && openState === 'CASH_GIVEN') feedback.attention();
    if (!openId) resetNudge();
  }, [openId, openState]);

  // Android Back can't leave the lock: re-register on every navigation change so this handler
  // stays the newest (React Native runs the newest first).
  useEffect(() => {
    if (!open) return undefined;
    let sub = BackHandler.addEventListener('hardwareBackPress', () => true);
    const off = navigationRef.addListener('state', () => {
      sub.remove();
      sub = BackHandler.addEventListener('hardwareBackPress', () => true);
    });
    return () => {
      sub.remove();
      off();
    };
  }, [open]);

  if (!open) return null;
  return (
    <View style={[StyleSheet.absoluteFill, styles.lock]} accessibilityViewIsModal>
      <View style={[styles.lockBar, { paddingTop: insets.top + 6 }]}>
        <Pressable onPress={() => setMenu(true)} hitSlop={10} style={styles.menuBtn} accessibilityRole="button" accessibilityLabel={t('lock.menu')}>
          <Icon name="menu" size={24} color={colors.ink} />
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={[styles.lockContent, { paddingBottom: insets.bottom + 24 }]}>
        <HandshakeBody r={open} nudge />
      </ScrollView>
      <Sheet visible={menu} onClose={() => setMenu(false)} title={t('lock.menuTitle')} subtitle={t('lock.menuBody')}>
        <Button
          label={t('lock.signOut')}
          icon="logout"
          variant="secondary"
          onPress={() => {
            setMenu(false);
            void logout();
          }}
        />
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  body: { gap: 16 },
  note: { gap: 6, marginBottom: 4 },
  lock: { zIndex: 950, elevation: 950, backgroundColor: colors.bg },
  lockBar: { flexDirection: 'row', justifyContent: 'flex-end', paddingHorizontal: 16 },
  menuBtn: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  lockContent: { paddingHorizontal: 20, paddingTop: 4 },
  track: {
    height: THUMB + PAD * 2,
    borderRadius: radii.pill,
    backgroundColor: colors.green,
    justifyContent: 'center',
    overflow: 'hidden',
  },
  fill: { position: 'absolute', left: 0, top: 0, bottom: 0, backgroundColor: colors.greenText },
  trackText: { position: 'absolute', left: THUMB + PAD * 2, right: 16 },
  thumb: {
    position: 'absolute',
    left: PAD,
    width: THUMB,
    height: THUMB,
    borderRadius: THUMB / 2,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
