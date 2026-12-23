/**
 * Subtle sound + haptic feedback at the app's key moments (points earned, cash handshake,
 * incoming requests…). One place for all of it so every call follows the same rules:
 *
 * - Never throws: a phone without a vibrator, a sound that fails to load, anything — ignored.
 * - Nothing while the app is in the background.
 * - Off entirely when the user turns off Profile → "Sounds & vibration" (usePrefs.feedback).
 * - The same sound never plays twice within THROTTLE_MS, and a call with a `key` plays at most
 *   once per KEY_WINDOW_MS (two sources announcing the same event, e.g. a screen's poll and the
 *   live alert, only make one sound).
 *
 * Sounds are synthesised by scripts/build-sounds.mjs and played through expo-video players
 * (one per sound, created once and reused), at half volume and mixed with other apps' audio.
 */
import * as Haptics from 'expo-haptics';
import { createVideoPlayer, type VideoPlayer } from 'expo-video';
import { AppState, Vibration } from 'react-native';

import { usePrefs } from '@/store/prefs';

export type SoundName = 'success' | 'cash' | 'attention' | 'error' | 'tick';
export type HapticKind = 'success' | 'warning' | 'error' | 'light' | 'medium';

export const THROTTLE_MS = 700;
export const KEY_WINDOW_MS = 30_000;
const VOLUME = 0.5;

const SOURCES: Record<SoundName, number> = {
  success: require('../../assets/sounds/success.m4a'),
  cash: require('../../assets/sounds/cash.m4a'),
  attention: require('../../assets/sounds/attention.m4a'),
  error: require('../../assets/sounds/error.m4a'),
  tick: require('../../assets/sounds/tick.m4a'),
};

const players: Partial<Record<SoundName, VideoPlayer>> = {};
const lastPlayed = new Map<string, number>();
const lastKey = new Map<string, number>();

const enabled = (): boolean => {
  try {
    return usePrefs.getState().feedback !== false;
  } catch {
    return true;
  }
};
const foreground = (): boolean => AppState.currentState === 'active';

function player(name: SoundName): VideoPlayer | null {
  const existing = players[name];
  if (existing) return existing;
  try {
    const p = createVideoPlayer(SOURCES[name]);
    p.loop = false;
    p.muted = false;
    p.volume = VOLUME;
    // Never pause the user's music or ask for audio focus for a 0.3 s chime.
    p.audioMixingMode = 'mixWithOthers';
    players[name] = p;
    return p;
  } catch {
    return null;
  }
}

/** Loads every sound now so the first one plays without a delay. Safe to call repeatedly. */
export function preloadSounds(): void {
  (Object.keys(SOURCES) as SoundName[]).forEach((n) => player(n));
}

function playSound(name: SoundName): void {
  try {
    const p = player(name);
    if (!p) return;
    p.volume = VOLUME;
    p.replay();
    p.play();
  } catch {
    // ignore
  }
}

function buzz(kind: HapticKind): void {
  try {
    let r: Promise<void>;
    switch (kind) {
      case 'success':
        r = Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        break;
      case 'warning':
        r = Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
        break;
      case 'error':
        r = Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        break;
      case 'medium':
        r = Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        break;
      default:
        r = Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
    void Promise.resolve(r).catch(() => undefined);
  } catch {
    // ignore
  }
}

/** Whether `id` may fire now (and if so, marks it). */
function pass(map: Map<string, number>, id: string, windowMs: number): boolean {
  const t = Date.now();
  const last = map.get(id);
  if (last !== undefined && t - last < windowMs) return false;
  map.set(id, t);
  return true;
}

type Opts = {
  /** Same event from several places: only the first call within KEY_WINDOW_MS plays. */
  key?: string;
};

/** The one gate every call goes through. */
function emit(sound: SoundName | null, haptic: HapticKind | null, opts?: Opts): void {
  try {
    if (!enabled() || !foreground()) return;
    if (opts?.key && !pass(lastKey, opts.key, KEY_WINDOW_MS)) return;
    const id = sound ?? `haptic:${haptic}`;
    if (!pass(lastPlayed, id, THROTTLE_MS)) return;
    if (sound) playSound(sound);
    if (haptic) buzz(haptic);
  } catch {
    // ignore
  }
}

// ------------------------------------------------------------------ the call-again nudge

/**
 * While the "I received the cash" slider waits, the phone vibrates continuously (owner,
 * 2026-12-21) for the first NUDGE_FOR_MS, then stops for good for that redemption.
 */
export const NUDGE_FOR_MS = 30_000;
/** 1 s on, 0.3 s off, repeated until cancelled. */
export const NUDGE_PATTERN = [0, 1000, 300];

let nudgeTimer: ReturnType<typeof setTimeout> | null = null;
/** Survives stop/start for the same key, so a touch doesn't restart the 30 s window. */
let nudgeRun: { key: string | undefined; startedAt: number } | null = null;

function endNudge(): void {
  nudgeTimer = null;
  try {
    Vibration.cancel();
  } catch {
    // ignore
  }
}

/**
 * Starts the continuous vibration for what is left of the 30 s window. Calling it again with the
 * same `key` (e.g. the redemption id) keeps the original start time, so the vibration never runs
 * past 30 s from the first start; once that's over it stays quiet.
 */
export function startNudge(key?: string): void {
  try {
    const keep = nudgeRun && key !== undefined && nudgeRun.key === key ? nudgeRun.startedAt : Date.now();
    if (nudgeTimer) clearTimeout(nudgeTimer);
    nudgeTimer = null;
    nudgeRun = { key, startedAt: keep };
    const left = NUDGE_FOR_MS - (Date.now() - keep);
    if (left <= 0) return;
    if (!enabled() || !foreground()) return;
    Vibration.vibrate(NUDGE_PATTERN, true);
    nudgeTimer = setTimeout(endNudge, left);
  } catch {
    // ignore
  }
}

/** Stops the repeating vibration at once (and any buzz in progress). Never throws. */
export function stopNudge(): void {
  try {
    if (nudgeTimer) clearTimeout(nudgeTimer);
    nudgeTimer = null;
    if (nudgeRun) Vibration.cancel();
    // Keep the key and start time so a restart for the same redemption only finishes the 30 s
    // window; the timer and the vibration are what stop.
  } catch {
    // ignore
  }
}

/** Forgets the nudge entirely (a new redemption gets a fresh 30 s window). */
export function resetNudge(): void {
  stopNudge();
  nudgeRun = null;
}

/** Whether the nudge timer is running (tests). */
export const nudgeRunning = (): boolean => nudgeTimer !== null;

// ------------------------------------------------------------------ public API

/** Keys for events announced from more than one place (see `Opts.key`). */
export const FEEDBACK_KEYS = {
  /** Receiver: a redemption completed (RequestDetail's poll, LiveAlerts' "Points Received"). */
  received: 'redemption-received',
} as const;

export const feedback = {
  /** Points credited, a redemption completed, an approval: two-note rising chime. */
  success: (opts?: Opts) => emit('success', 'success', opts),
  /** Cash confirmed: a gentle coin. */
  cash: (opts?: Opts) => emit('cash', 'success', opts),
  /** Something needs the user: an incoming request, the dealer's Give cash. */
  attention: (opts?: Opts) => emit('attention', 'warning', opts),
  /** Refused (a scan that didn't count): one low tone. */
  error: (opts?: Opts) => emit('error', 'error', opts),
  /** Points came back (declined / expired): warning haptic with the low tone. */
  warning: (opts?: Opts) => emit('error', 'warning', opts),
  /** A step done (request sent, Give cash): a short click; `medium` for a firmer tap. */
  tick: (strength: 'light' | 'medium' = 'light', opts?: Opts) => emit('tick', strength, opts),
  /** Vibration only, no sound (still follows the setting and the background rule). */
  haptic: (kind: HapticKind, opts?: Opts) => emit(null, kind, opts),
};

/** Clears the throttles and the nudge (tests). */
export function __resetFeedbackForTests(): void {
  lastPlayed.clear();
  lastKey.clear();
  resetNudge();
  (Object.keys(players) as SoundName[]).forEach((n) => delete players[n]);
}
