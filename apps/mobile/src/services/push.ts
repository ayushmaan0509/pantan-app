/**
 * Push notifications for every cash event (ADR-0016, ADR-0018), Android only.
 *
 * - After sign-in: creates the `redemptions` channel, asks for permission once (Android 13's
 *   system prompt), gets this device's native FCM token (not an Expo push token: the backend
 *   calls FCM directly) and registers it with `register_push_token`. Again on every app start and
 *   whenever FCM rotates the token. Logout unregisters it (./pushToken.ts).
 * - In the foreground the notification still shows; the in-app alert (LiveAlerts) shows too.
 * - A tap opens what the push's `data.screen` names (supabase/CONTRACT-0016.md §2,
 *   CONTRACT-0018.md §1) for its `redemptionId` or `claimId`, the same routes the in-app alerts
 *   use, warm or from a cold start; Home if this version doesn't know the screen.
 *
 * Nothing here may crash or block the app: no permission, no Google Play services, the mock API
 * or a failed call all just mean no push.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { useEffect } from 'react';
import { Platform } from 'react-native';

import { api, type DeepLink, type Role } from '@/api';
import { openLink } from '@/app/navigation/nav';
import { queryClient } from '@/hooks/api';
import i18n from '@/i18n';
import { useSession } from '@/store/session';

import { setRegisteredPushToken } from './pushToken';

/** The Android channel the backend sends to (supabase/functions/push). */
export const PUSH_CHANNEL_ID = 'redemptions';
const ASKED_KEY = 'pantan.push.permissionAsked';
const TOKEN_TIMEOUT_MS = 15_000;

const isAndroid = Platform.OS === 'android';

// ------------------------------------------------------------------ set-up

let handlerSet = false;

/** Foreground: show it as the system would (banner, list, sound). */
function setForegroundHandler(): void {
  if (handlerSet) return;
  handlerSet = true;
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

async function ensureChannel(): Promise<void> {
  await Notifications.setNotificationChannelAsync(PUSH_CHANNEL_ID, {
    name: i18n.t('common:push.channelName'),
    description: i18n.t('common:push.channelDescription'),
    importance: AndroidImportance.HIGH,
    sound: 'default',
    vibrationPattern: [0, 250, 250, 250],
    enableVibrate: true,
  });
}

/** Granted already, or ask once (ever) with the system prompt. */
async function permitted(): Promise<boolean> {
  const now = await Notifications.getPermissionsAsync();
  if (now.granted) return true;
  if (!now.canAskAgain) return false;
  const asked = await AsyncStorage.getItem(ASKED_KEY).catch(() => null);
  if (asked) return false;
  await AsyncStorage.setItem(ASKED_KEY, '1').catch(() => undefined);
  return (await Notifications.requestPermissionsAsync()).granted;
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    p,
    new Promise<T>((_, reject) => {
      timer = setTimeout(() => reject(new Error('timeout')), ms);
    }),
  ]).finally(() => timer && clearTimeout(timer));
}

async function register(token: string): Promise<void> {
  setRegisteredPushToken(token);
  await api.registerPushToken(token).catch(() => undefined);
}

/**
 * Registers this device for the signed-in user. Returns a cleanup that stops listening for token
 * changes (it doesn't unregister: logout does that).
 */
export async function startPush(): Promise<() => void> {
  if (!isAndroid) return () => undefined;
  let sub: { remove(): void } | undefined;
  try {
    setForegroundHandler();
    await ensureChannel();
    if (!(await permitted())) return () => undefined;
    const { data } = await withTimeout(Notifications.getDevicePushTokenAsync(), TOKEN_TIMEOUT_MS);
    if (typeof data === 'string' && data) await register(data);
    sub = Notifications.addPushTokenListener((t) => {
      if (typeof t.data === 'string' && t.data) void register(t.data);
    });
  } catch {
    // No Google Play services, Firebase not set up, or a timeout: no pushes on this device.
  }
  return () => sub?.remove();
}

// ------------------------------------------------------------------ taps

/**
 * The screens a push may open, and whose they are (CONTRACT-0016 §2, CONTRACT-0018 §1): each
 * side's screen for the redemption's state, or the distributor's claim. Null: anyone's (Home).
 */
const SCREEN_ROLES: Record<string, readonly Role[] | null> = {
  // The receiver's request, open or ended, and his dispute view.
  DealerRequestDetail: ['DEALER'],
  DistRequestDetail: ['DISTRIBUTOR'],
  DealerReported: ['DEALER'],
  DistReported: ['DISTRIBUTOR'],
  // The redeemer's lock screen, and how it ended.
  RedeemWaiting: ['ELECTRICIAN'],
  RedeemDone: ['ELECTRICIAN'],
  RedeemCancelled: ['ELECTRICIAN'],
  DealerSettleWaiting: ['DEALER'],
  DealerSettleDone: ['DEALER'],
  DealerSettleCancelled: ['DEALER'],
  RedeemDisputed: ['ELECTRICIAN', 'DEALER'],
  // A claim Pantan paid or rejected.
  DistClaimDone: ['DISTRIBUTOR'],
  // A gift Pantan delivered or rejected (ADR-0022): the Gifts screen, no id.
  Gifts: ['ELECTRICIAN', 'DEALER'],
  Home: null,
};

/** Screens a push opens without an id. */
const NO_ID_SCREENS = new Set(['Gifts']);

/** The pushes the backend sends (ADR-0016, ADR-0018, ADR-0022, ADR-0023). */
const KINDS = new Set([
  'REDEMPTION_REQUEST',
  'CASH_GIVEN',
  'REDEMPTION_DECLINED',
  'REDEMPTION_CANCELLED',
  'REDEMPTION_EXPIRED',
  'REDEMPTION_COMPLETED',
  'REDEMPTION_AUTO_COMPLETED',
  'REDEMPTION_DISPUTED',
  'DISPUTE_RESOLVED',
  'CLAIM_PAID',
  'CLAIM_REJECTED',
  'GIFT_DELIVERED',
  'GIFT_REJECTED',
  // ADR-0023: a message from Pantan in a dispute; opens RedeemDisputed / DealerReported / DistReported.
  'DISPUTE_MESSAGE',
]);

type PushData = { kind?: unknown; redemptionId?: unknown; claimId?: unknown; screen?: unknown };

/** content.data (expo-notifications parses the JSON `body` field), else the raw FCM data. */
function pushData(response: Notifications.NotificationResponse): PushData | null {
  const request = response.notification.request;
  const trigger = request.trigger as { remoteMessage?: { data?: Record<string, string> } } | null;
  const candidates: unknown[] = [request.content.data, trigger?.remoteMessage?.data];
  for (const c of candidates) {
    if (!c || typeof c !== 'object') continue;
    const d = c as PushData & { body?: unknown };
    if (typeof d.screen === 'string') return d;
    if (typeof d.body === 'string') {
      try {
        const parsed = JSON.parse(d.body) as PushData;
        if (parsed && typeof parsed.screen === 'string') return parsed;
      } catch {
        // not ours
      }
    }
  }
  return null;
}

/**
 * The deep link a push opens: its redemption's or claim's screen, or Home when one of ours names
 * a screen this version can't open (ADR-0018 "Rules"). Null if it isn't one of ours.
 */
export function pushLink(response: Notifications.NotificationResponse): DeepLink | null {
  const d = pushData(response);
  if (!d || typeof d.screen !== 'string') return null;
  const ours = typeof d.kind === 'string' && KINDS.has(d.kind);
  const id = [d.redemptionId, d.claimId].find((x): x is string => typeof x === 'string' && x.length > 0);
  if (d.screen !== 'Home' && d.screen in SCREEN_ROLES && id) return { screen: d.screen, params: { id } };
  if (ours && NO_ID_SCREENS.has(d.screen)) return { screen: d.screen };
  return d.screen === 'Home' || ours ? { screen: 'Home' } : null;
}

const handled = new Set<string>();

/** Opens the push's screen now, or once the stored session is restored (cold start). */
export function openPushResponse(response: Notifications.NotificationResponse | null | undefined): void {
  if (!response || response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
  const key = `${response.notification.request.identifier}:${response.notification.date}`;
  if (handled.has(key)) return;
  handled.add(key);
  const link = pushLink(response);
  if (!link) return;
  const { session } = useSession.getState();
  if (session === undefined) {
    // Still on Splash: the role's tabs open it when they mount (RoleTabs).
    useSession.setState({ afterSignIn: link });
    return;
  }
  if (!session) return;
  const owners = SCREEN_ROLES[link.screen];
  if (owners && !owners.includes(session.role)) return;
  // Fresh data first, so the lock screen and the request show the new state.
  void queryClient.invalidateQueries({ queryKey: [session.uid] });
  setTimeout(() => openLink(link), 50);
}

/**
 * Listens for taps (warm) and handles the tap that launched the app (cold). Returns a cleanup.
 */
export function listenForPushTaps(): () => void {
  if (!isAndroid) return () => undefined;
  const subs: { remove(): void }[] = [];
  try {
    setForegroundHandler();
    subs.push(Notifications.addNotificationResponseReceivedListener((r) => openPushResponse(r)));
    // A push arriving in the foreground: refresh, as a new in-app alert does.
    subs.push(
      Notifications.addNotificationReceivedListener(() => {
        const uid = useSession.getState().session?.uid;
        if (uid) void queryClient.invalidateQueries({ queryKey: [uid] });
      }),
    );
    const last = Notifications.getLastNotificationResponse();
    if (last) {
      openPushResponse(last);
      Notifications.clearLastNotificationResponse();
    }
  } catch {
    // The native module isn't there (e.g. an old dev build): no push taps.
  }
  return () => subs.forEach((s) => s.remove());
}

// ------------------------------------------------------------------ the host

/**
 * Mounted once in App.tsx: listens for taps from the start (so a cold-start tap isn't lost), and
 * registers the device whenever someone is signed in.
 */
export function PushHost(): null {
  const uid = useSession((s) => s.session?.uid ?? null);
  useEffect(() => listenForPushTaps(), []);
  useEffect(() => {
    if (!uid) return undefined;
    let stop: (() => void) | undefined;
    let cancelled = false;
    void startPush().then((s) => {
      if (cancelled) s();
      else stop = s;
    });
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [uid]);
  return null;
}
