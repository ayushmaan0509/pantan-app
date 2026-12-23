jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

const mockPlayers: { play: jest.Mock; replay: jest.Mock; volume: number }[] = [];
jest.mock('expo-video', () => ({
  createVideoPlayer: jest.fn(() => {
    const p = { play: jest.fn(), replay: jest.fn(), volume: 1, loop: true, muted: true, audioMixingMode: 'auto' };
    mockPlayers.push(p);
    return p;
  }),
}));
jest.mock('expo-haptics', () => ({
  notificationAsync: jest.fn(() => Promise.resolve()),
  impactAsync: jest.fn(() => Promise.resolve()),
  NotificationFeedbackType: { Success: 'success', Warning: 'warning', Error: 'error' },
  ImpactFeedbackStyle: { Light: 'light', Medium: 'medium' },
}));

import * as Haptics from 'expo-haptics';
import { createVideoPlayer } from 'expo-video';
import { AppState, Vibration } from 'react-native';

import {
  __resetFeedbackForTests,
  feedback,
  KEY_WINDOW_MS,
  NUDGE_FOR_MS,
  NUDGE_PATTERN,
  nudgeRunning,
  startNudge,
  stopNudge,
  THROTTLE_MS,
} from '../feedback';
import { usePrefs } from '@/store/prefs';

const created = createVideoPlayer as jest.Mock;
const notify = Haptics.notificationAsync as jest.Mock;
const impact = Haptics.impactAsync as jest.Mock;
let appState = 'active';

beforeAll(() => {
  Object.defineProperty(AppState, 'currentState', { get: () => appState, configurable: true });
});

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(new Date('2026-12-21T10:00:00Z'));
  appState = 'active';
  usePrefs.setState({ feedback: true });
  __resetFeedbackForTests();
  mockPlayers.length = 0;
  created.mockClear();
  notify.mockClear();
  impact.mockClear();
  jest.spyOn(Vibration, 'vibrate').mockImplementation(() => undefined);
  jest.spyOn(Vibration, 'cancel').mockImplementation(() => undefined);
  // jest-expo's Vibration may already be a mock, which spyOn reuses: start from zero calls.
  (Vibration.vibrate as unknown as jest.Mock).mockClear();
  (Vibration.cancel as unknown as jest.Mock).mockClear();
});

afterEach(() => {
  stopNudge();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const plays = () => mockPlayers.reduce((n, p) => n + p.play.mock.calls.length, 0);

describe('feedback', () => {
  it('plays the sound at half volume with the matching haptic', () => {
    feedback.success();
    expect(created).toHaveBeenCalledTimes(1);
    expect(mockPlayers[0].volume).toBe(0.5);
    expect(mockPlayers[0].replay).toHaveBeenCalled();
    expect(plays()).toBe(1);
    expect(notify).toHaveBeenCalledWith('success');
  });

  it('reuses one player per sound', () => {
    feedback.tick();
    jest.advanceTimersByTime(THROTTLE_MS + 1);
    feedback.tick('medium');
    expect(created).toHaveBeenCalledTimes(1);
    expect(plays()).toBe(2);
    expect(impact).toHaveBeenLastCalledWith('medium');
  });

  it('throttles the same sound within 700 ms, not different ones', () => {
    feedback.success();
    feedback.success();
    feedback.attention();
    expect(plays()).toBe(2);
    jest.advanceTimersByTime(THROTTLE_MS + 1);
    feedback.success();
    expect(plays()).toBe(3);
  });

  it('plays a keyed event once per window', () => {
    feedback.success({ key: 'received' });
    jest.advanceTimersByTime(THROTTLE_MS + 1);
    feedback.success({ key: 'received' });
    expect(plays()).toBe(1);
    jest.advanceTimersByTime(KEY_WINDOW_MS);
    feedback.success({ key: 'received' });
    expect(plays()).toBe(2);
  });

  it('is silent and still when the setting is off', () => {
    usePrefs.getState().setFeedback(false);
    feedback.success();
    feedback.haptic('light');
    expect(plays()).toBe(0);
    expect(notify).not.toHaveBeenCalled();
    expect(impact).not.toHaveBeenCalled();
  });

  it('does nothing in the background', () => {
    appState = 'background';
    feedback.cash();
    expect(plays()).toBe(0);
    expect(notify).not.toHaveBeenCalled();
  });

  it('haptic() buzzes without a sound', () => {
    feedback.haptic('success');
    expect(created).not.toHaveBeenCalled();
    expect(notify).toHaveBeenCalledWith('success');
  });

  it('never throws when the native modules fail', () => {
    created.mockImplementationOnce(() => {
      throw new Error('no player');
    });
    notify.mockImplementationOnce(() => {
      throw new Error('no vibrator');
    });
    expect(() => feedback.success()).not.toThrow();
  });
});

describe('nudge', () => {
  const vibrate = () => Vibration.vibrate as unknown as jest.Mock;

  it('vibrates continuously at once, then stops after 30 s', () => {
    startNudge('RD-1');
    expect(vibrate()).toHaveBeenCalledTimes(1);
    expect(vibrate()).toHaveBeenLastCalledWith(NUDGE_PATTERN, true);
    expect(nudgeRunning()).toBe(true);
    (Vibration.cancel as unknown as jest.Mock).mockClear();
    jest.advanceTimersByTime(NUDGE_FOR_MS);
    expect(Vibration.cancel).toHaveBeenCalled();
    expect(nudgeRunning()).toBe(false);
    jest.advanceTimersByTime(NUDGE_FOR_MS * 3);
    expect(vibrate()).toHaveBeenCalledTimes(1);
  });

  it('stops at once and cancels the vibration', () => {
    startNudge('RD-1');
    jest.advanceTimersByTime(5_000);
    stopNudge();
    expect(Vibration.cancel).toHaveBeenCalled();
    expect(nudgeRunning()).toBe(false);
  });

  it('a restart for the same redemption only finishes the 30 s window', () => {
    startNudge('RD-1');
    jest.advanceTimersByTime(20_000);
    stopNudge();
    vibrate().mockClear();
    startNudge('RD-1');
    expect(vibrate()).toHaveBeenCalledTimes(1);
    (Vibration.cancel as unknown as jest.Mock).mockClear();
    jest.advanceTimersByTime(10_000);
    expect(Vibration.cancel).toHaveBeenCalled();
    // Past the window: the same redemption stays quiet, a new one starts afresh.
    vibrate().mockClear();
    startNudge('RD-1');
    expect(vibrate()).not.toHaveBeenCalled();
    startNudge('RD-2');
    expect(vibrate()).toHaveBeenCalledTimes(1);
  });

  it('does not vibrate when the setting is off or the app is in the background', () => {
    usePrefs.getState().setFeedback(false);
    startNudge('RD-1');
    usePrefs.getState().setFeedback(true);
    appState = 'background';
    startNudge('RD-1');
    expect(vibrate()).not.toHaveBeenCalled();
    appState = 'active';
    startNudge('RD-1');
    expect(vibrate()).toHaveBeenCalledTimes(1);
  });
});

describe('milestone level-up memory', () => {
  beforeEach(() => usePrefs.setState({ milestoneSeen: {} }));

  it('remembers the first level silently, then reports only a higher one', () => {
    const see = usePrefs.getState().seeMilestone;
    expect(see('u1', 1)).toBe(false);
    expect(see('u1', 1)).toBe(false);
    expect(see('u1', 2)).toBe(true);
    expect(see('u1', 2)).toBe(false);
    expect(see('u1', 1)).toBe(false);
    expect(see('u2', 3)).toBe(false);
  });
});
