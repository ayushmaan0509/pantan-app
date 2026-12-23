/**
 * Live in-app alerts (ADR-0014 §5). While the app is in the foreground and someone is signed in,
 * polls get_alerts_since every 15 s (the first call only fetches the server's clock), skips ids
 * already shown, and slides each new notification in as a banner at the top of any screen:
 * icon, title, body, tone colour; hides after 6 s; swipe up to dismiss; tap opens its deep link.
 * New alerts also refresh the user's data (requests, wallet, the open redemption…).
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Animated, AppState, PanResponder, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { api, ApiError, isGuestSession, type NotificationItem, type NotificationTone } from '@/api';
import { openLink } from '@/app/navigation/nav';
import { Icon, type IconName } from '@/components/icons';
import { ICONS } from '@/components/icons/glyphs';
import { Txt } from '@/components/ui';
import { endSession, queryClient, sessionEndedReason } from '@/hooks/api';
import { feedback, FEEDBACK_KEYS, preloadSounds } from '@/services/feedback';
import { useSession } from '@/store/session';
import { colors } from '@/theme';

export const ALERT_POLL_MS = 15_000;
const SHOW_MS = 6_000;

const TONES: Record<NotificationTone, { bg: string; fg: string; bar: string }> = {
  green: { bg: colors.greenTint, fg: colors.greenText, bar: colors.green },
  amber: { bg: colors.amberTint, fg: colors.amberTextStrong, bar: colors.amberStar },
  red: { bg: colors.errorTint, fg: colors.errorText, bar: colors.errorText },
  ink: { bg: colors.mute, fg: colors.ink, bar: colors.ink },
  blue: { bg: '#E6EEFC', fg: '#2563D9', bar: '#2563D9' },
};
const iconFor = (name: string): IconName => (name in ICONS ? (name as IconName) : 'bell');

/** Notification types that change the session (a guest approved): re-read it. */
const SESSION_TYPES = new Set(['ELECTRICIAN_APPROVED', 'DEALER_APPROVED']);

/**
 * The sound a banner makes as it slides in (src/services/feedback.ts). Only the receiver's
 * events: the redeemer's (Cash Given, Declined, Expired) come from RedemptionLockHost, which sees
 * them sooner, and approvals from the session watch in LiveAlertsHost.
 */
function alertFeedback(type: string) {
  if (type === 'REDEMPTION_STARTED') feedback.attention();
  else if (type === 'POINTS_RECEIVED') feedback.success({ key: FEEDBACK_KEYS.received });
}

/** The poll: returns the queue of alerts to show. */
function useAlertPoll(uid: string | null): [NotificationItem[], () => void] {
  // Kept per account: another sign-in starts with an empty queue.
  const [state, setState] = useState<{ uid: string | null; items: NotificationItem[] }>({ uid: null, items: [] });
  const next = useCallback(() => setState((q) => ({ ...q, items: q.items.slice(1) })), []);
  useEffect(() => {
    if (!uid) return undefined;
    let since: string | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    let active = AppState.currentState === 'active';
    const seen = new Set<string>();

    const schedule = (ms: number) => {
      if (timer) clearTimeout(timer);
      if (!stopped && active) timer = setTimeout(() => void tick(), ms);
    };
    const tick = async () => {
      let wait = ALERT_POLL_MS;
      try {
        const res = await api.getAlertsSince(since);
        if (stopped) return;
        since = res.serverTime;
        const fresh = res.items.filter((n) => !seen.has(n.id));
        fresh.forEach((n) => seen.add(n.id));
        if (fresh.length) {
          const add = [...fresh].reverse();
          setState((q) => ({ uid, items: q.uid === uid ? [...q.items, ...add] : add }));
          void queryClient.invalidateQueries({ queryKey: [uid] });
          if (fresh.some((n) => SESSION_TYPES.has(n.type))) {
            const s = await api.getSession().catch(() => null);
            if (s && !stopped) useSession.getState().setChecked(s);
          }
        }
      } catch (e) {
        if (sessionEndedReason(e)) {
          void endSession((e as ApiError).message);
          return;
        }
        if (e instanceof ApiError && e.code === 'RATE_LIMITED') {
          wait = Math.max(ALERT_POLL_MS, Number(e.meta?.retryAfterSec ?? 60) * 1000);
        }
      }
      schedule(wait);
    };

    const sub = AppState.addEventListener('change', (state) => {
      const was = active;
      active = state === 'active';
      if (active && !was) schedule(0);
      if (!active && timer) clearTimeout(timer);
    });
    schedule(0);
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      sub.remove();
    };
  }, [uid]);
  return [state.uid === uid ? state.items : [], next];
}

export function LiveAlertsHost() {
  const uid = useSession((s) => s.session?.uid ?? null);
  const [queue, next] = useAlertPoll(uid);
  const item = queue[0];

  // Load the feedback sounds once someone is signed in, after startup has settled.
  useEffect(() => {
    if (!uid) return undefined;
    const h = setTimeout(preloadSounds, 3000);
    return () => clearTimeout(h);
  }, [uid]);

  // A guest approved while the app is open (dealer approved the electrician, distributor the
  // dealer): the app unlocks, with a success chime. Whatever re-read the session.
  useEffect(
    () =>
      useSession.subscribe(({ session: b }, { session: a }) => {
        if (a && b && a.uid === b.uid && isGuestSession(a) && !isGuestSession(b) && b.status === 'ACTIVE') feedback.success();
      }),
    [],
  );
  return item ? <AlertBanner key={item.id} item={item} onDone={next} /> : null;
}

function AlertBanner({ item, onDone }: { item: NotificationItem; onDone: () => void }) {
  const insets = useSafeAreaInsets();
  const [y] = useState(() => new Animated.Value(-200));
  const tone = TONES[item.tone] ?? TONES.ink;

  const hide = useCallback(
    () => Animated.timing(y, { toValue: -200, duration: 180, useNativeDriver: true }).start(() => onDone()),
    [y, onDone],
  );

  useEffect(() => alertFeedback(item.type), [item.type]);

  useEffect(() => {
    Animated.spring(y, { toValue: 0, useNativeDriver: true, bounciness: 4, speed: 14 }).start();
    const h = setTimeout(hide, SHOW_MS);
    return () => clearTimeout(h);
  }, [y, hide]);

  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dy) > 6,
        onPanResponderMove: (_e, g) => y.setValue(Math.min(0, g.dy)),
        onPanResponderRelease: (_e, g) => {
          if (g.dy < -24 || g.vy < -0.5) hide();
          else Animated.spring(y, { toValue: 0, useNativeDriver: true }).start();
        },
      }),
    [y, hide],
  );

  const open = () => {
    void api.markNotificationRead(item.id).then(() => queryClient.invalidateQueries({ queryKey: [useSession.getState().session?.uid] }), () => undefined);
    if (item.deepLink) openLink(item.deepLink);
    hide();
  };

  return (
    <Animated.View
      style={[styles.wrap, { top: insets.top + 8, transform: [{ translateY: y }] }]}
      accessibilityLiveRegion="polite"
      {...pan.panHandlers}
    >
      <Pressable
        onPress={open}
        accessibilityRole="button"
        accessibilityLabel={`${item.title}. ${item.body}`}
        style={({ pressed }) => [styles.card, { borderLeftColor: tone.bar }, pressed && styles.pressed]}
      >
        <View style={[styles.icon, { backgroundColor: tone.bg }]}>
          <Icon name={iconFor(item.icon)} size={22} color={tone.fg} strokeWidth={2.4} />
        </View>
        <View style={styles.text}>
          <Txt s={15} w={800} numberOfLines={1}>
            {item.title}
          </Txt>
          <Txt s={13} lh={1.4} c={colors.ink2} numberOfLines={2}>
            {item.body}
          </Txt>
        </View>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 12, right: 12, zIndex: 980, elevation: 980 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 18,
    borderLeftWidth: 5,
    backgroundColor: colors.white,
    boxShadow: '0 10px 28px rgba(28,27,26,0.18)',
  },
  pressed: { opacity: 0.9 },
  icon: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, gap: 2 },
});
