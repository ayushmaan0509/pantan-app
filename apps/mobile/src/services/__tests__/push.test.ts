/**
 * ADR-0016: what a push tap opens, and that registration never throws.
 */
const mockOpenLink = jest.fn();
const mockRegister = jest.fn();
const mockUnregister = jest.fn();

jest.mock('react-native', () => ({ Platform: { OS: 'android' } }));
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('expo-notifications', () => ({
  DEFAULT_ACTION_IDENTIFIER: 'expo.modules.notifications.actions.DEFAULT',
  AndroidImportance: { HIGH: 6 },
  setNotificationHandler: jest.fn(),
  setNotificationChannelAsync: jest.fn(async () => null),
  getPermissionsAsync: jest.fn(async () => ({ granted: true, canAskAgain: true })),
  requestPermissionsAsync: jest.fn(async () => ({ granted: true })),
  getDevicePushTokenAsync: jest.fn(async () => {
    throw new Error('no Google Play services');
  }),
  addPushTokenListener: jest.fn(() => ({ remove: jest.fn() })),
  addNotificationResponseReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
  addNotificationReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
  getLastNotificationResponse: jest.fn(() => null),
  clearLastNotificationResponse: jest.fn(),
}));
jest.mock('@/api', () => ({
  api: {
    registerPushToken: (...a: unknown[]) => mockRegister(...a),
    unregisterPushToken: (...a: unknown[]) => mockUnregister(...a),
  },
}));
jest.mock('@/app/navigation/nav', () => ({ openLink: (...a: unknown[]) => mockOpenLink(...a) }));
jest.mock('@/hooks/api', () => ({ queryClient: { invalidateQueries: jest.fn() } }));
jest.mock('@/i18n', () => ({ __esModule: true, default: { t: (k: string) => k } }));

import type { NotificationResponse } from 'expo-notifications';
import * as Notifications from 'expo-notifications';

import { useSession } from '@/store/session';

import { openPushResponse, pushLink, startPush } from '../push';
import { registeredPushToken, setRegisteredPushToken, unregisterPushToken } from '../pushToken';

let seq = 0;
/** A tap on a push, with `data` where expo-notifications puts it. */
const tap = (data: Record<string, unknown> | undefined, trigger: unknown = { type: 'push' }): NotificationResponse =>
  ({
    actionIdentifier: 'expo.modules.notifications.actions.DEFAULT',
    notification: { date: ++seq, request: { identifier: `m${seq}`, content: { data }, trigger } },
  }) as unknown as NotificationResponse;

const session = (role: 'ELECTRICIAN' | 'DEALER' | 'DISTRIBUTOR') =>
  ({ uid: 'u1', role, status: 'ACTIVE', publicId: 'X', displayName: 'X' }) as never;

describe('push taps (ADR-0016)', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockOpenLink.mockReset();
  });
  afterEach(() => jest.useRealTimers());

  it('reads the screen from content.data, the JSON body, or the raw FCM data', () => {
    expect(pushLink(tap({ kind: 'REDEMPTION_REQUEST', redemptionId: 'RD-12345', screen: 'DealerRequestDetail' }))).toEqual({
      screen: 'DealerRequestDetail',
      params: { id: 'RD-12345' },
    });
    expect(pushLink(tap({ body: JSON.stringify({ kind: 'CASH_GIVEN', redemptionId: 'ST-1234', screen: 'DealerSettleWaiting' }) }))).toEqual({
      screen: 'DealerSettleWaiting',
      params: { id: 'ST-1234' },
    });
    expect(
      pushLink(tap(undefined, { type: 'push', remoteMessage: { data: { kind: 'REDEMPTION_DECLINED', redemptionId: 'RD-1', screen: 'Home' } } })),
    ).toEqual({ screen: 'Home' });
    // Not ours, or a screen a push may not open.
    expect(pushLink(tap({ url: 'x' }))).toBeNull();
    expect(pushLink(tap({ screen: 'AdminPanel', redemptionId: 'RD-1' }))).toBeNull();
    expect(pushLink(tap({ screen: 'RedeemWaiting' }))).toBeNull();
  });

  it('opens it for the right role, once; waits for the session on a cold start', () => {
    useSession.setState({ session: session('DEALER') });
    const r = tap({ kind: 'REDEMPTION_REQUEST', redemptionId: 'RD-2', screen: 'DealerRequestDetail' });
    openPushResponse(r);
    openPushResponse(r);
    jest.runAllTimers();
    expect(mockOpenLink).toHaveBeenCalledTimes(1);
    expect(mockOpenLink).toHaveBeenCalledWith({ screen: 'DealerRequestDetail', params: { id: 'RD-2' } });

    // Another role's screen (someone else signed in since): ignored.
    openPushResponse(tap({ kind: 'CASH_GIVEN', redemptionId: 'RD-3', screen: 'RedeemWaiting' }));
    jest.runAllTimers();
    expect(mockOpenLink).toHaveBeenCalledTimes(1);

    // Cold start: the role's tabs open it once the stored session is back.
    useSession.setState({ session: undefined, afterSignIn: undefined });
    openPushResponse(tap({ kind: 'CASH_GIVEN', redemptionId: 'RD-4', screen: 'RedeemWaiting' }));
    expect(useSession.getState().afterSignIn).toEqual({ screen: 'RedeemWaiting', params: { id: 'RD-4' } });

    // Signed out: nothing.
    useSession.setState({ session: null, afterSignIn: undefined });
    openPushResponse(tap({ kind: 'REDEMPTION_DECLINED', redemptionId: 'RD-5', screen: 'Home' }));
    jest.runAllTimers();
    expect(mockOpenLink).toHaveBeenCalledTimes(1);
  });
});

describe('push taps for every cash event (ADR-0018)', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockOpenLink.mockReset();
  });
  afterEach(() => jest.useRealTimers());

  it('opens each side\'s screen for the redemption, and the claim', () => {
    const cases: [Record<string, unknown>, unknown][] = [
      [{ kind: 'REDEMPTION_CANCELLED', redemptionId: 'RD-1', screen: 'DealerRequestDetail' }, { screen: 'DealerRequestDetail', params: { id: 'RD-1' } }],
      [{ kind: 'REDEMPTION_EXPIRED', redemptionId: 'RD-1', screen: 'RedeemCancelled' }, { screen: 'RedeemCancelled', params: { id: 'RD-1' } }],
      [{ kind: 'REDEMPTION_EXPIRED', redemptionId: 'ST-1', screen: 'DealerSettleCancelled' }, { screen: 'DealerSettleCancelled', params: { id: 'ST-1' } }],
      [{ kind: 'REDEMPTION_COMPLETED', redemptionId: 'RD-1', screen: 'RedeemDone' }, { screen: 'RedeemDone', params: { id: 'RD-1' } }],
      [{ kind: 'REDEMPTION_AUTO_COMPLETED', redemptionId: 'ST-1', screen: 'DealerSettleDone' }, { screen: 'DealerSettleDone', params: { id: 'ST-1' } }],
      [{ kind: 'REDEMPTION_DISPUTED', redemptionId: 'RD-1', screen: 'DealerReported' }, { screen: 'DealerReported', params: { id: 'RD-1' } }],
      [{ kind: 'DISPUTE_RESOLVED', redemptionId: 'ST-1', screen: 'DistReported' }, { screen: 'DistReported', params: { id: 'ST-1' } }],
      [{ kind: 'DISPUTE_RESOLVED', redemptionId: 'RD-1', screen: 'RedeemDisputed' }, { screen: 'RedeemDisputed', params: { id: 'RD-1' } }],
      [{ kind: 'CLAIM_PAID', claimId: 'CL-0937', screen: 'DistClaimDone' }, { screen: 'DistClaimDone', params: { id: 'CL-0937' } }],
      [{ kind: 'CLAIM_REJECTED', claimId: 'CL-0938', screen: 'DistClaimDone' }, { screen: 'DistClaimDone', params: { id: 'CL-0938' } }],
    ];
    for (const [data, link] of cases) expect(pushLink(tap(data))).toEqual(link);
  });

  it('falls back to Home for one of ours it can\'t open; ignores others', () => {
    expect(pushLink(tap({ kind: 'REDEMPTION_EXPIRED', redemptionId: 'RD-1', screen: 'SomeNewScreen' }))).toEqual({ screen: 'Home' });
    expect(pushLink(tap({ kind: 'CLAIM_PAID', screen: 'DistClaimDone' }))).toEqual({ screen: 'Home' });
    expect(pushLink(tap({ kind: 'SOMETHING_ELSE', redemptionId: 'RD-1', screen: 'SomeNewScreen' }))).toBeNull();
  });

  it('a dispute screen both redeemers share opens for either; a claim only for the distributor', () => {
    useSession.setState({ session: session('DEALER') });
    openPushResponse(tap({ kind: 'DISPUTE_RESOLVED', redemptionId: 'ST-9', screen: 'RedeemDisputed' }));
    openPushResponse(tap({ kind: 'CLAIM_PAID', claimId: 'CL-1', screen: 'DistClaimDone' }));
    jest.runAllTimers();
    expect(mockOpenLink.mock.calls).toEqual([[{ screen: 'RedeemDisputed', params: { id: 'ST-9' } }]]);

    useSession.setState({ session: session('DISTRIBUTOR') });
    openPushResponse(tap({ kind: 'CLAIM_REJECTED', claimId: 'CL-2', screen: 'DistClaimDone' }));
    jest.runAllTimers();
    expect(mockOpenLink).toHaveBeenLastCalledWith({ screen: 'DistClaimDone', params: { id: 'CL-2' } });
  });

  it('a gift push opens Gifts for an electrician or dealer, not a distributor (ADR-0022)', () => {
    const data = { kind: 'GIFT_DELIVERED', giftRequestId: 'GR-000001', screen: 'Gifts' };
    expect(pushLink(tap(data))).toEqual({ screen: 'Gifts' });
    expect(pushLink(tap({ ...data, kind: 'GIFT_REJECTED' }))).toEqual({ screen: 'Gifts' });
    expect(pushLink(tap({ kind: 'SOMETHING_ELSE', screen: 'Gifts' }))).toBeNull();

    useSession.setState({ session: session('DISTRIBUTOR') });
    openPushResponse(tap({ ...data, giftRequestId: 'GR-000002' }));
    jest.runAllTimers();
    expect(mockOpenLink).not.toHaveBeenCalled();

    useSession.setState({ session: session('DEALER') });
    openPushResponse(tap({ ...data, giftRequestId: 'GR-000003' }));
    jest.runAllTimers();
    expect(mockOpenLink).toHaveBeenLastCalledWith({ screen: 'Gifts' });
  });
});

describe('push taps for a message from Pantan in a dispute (ADR-0023)', () => {
  it('opens that side\'s dispute screen for the redemption; a new screen name falls back to Home', () => {
    const msg = { kind: 'DISPUTE_MESSAGE', messageId: '42' };
    expect(pushLink(tap({ ...msg, redemptionId: 'RD-1', screen: 'RedeemDisputed' }))).toEqual({ screen: 'RedeemDisputed', params: { id: 'RD-1' } });
    expect(pushLink(tap({ ...msg, redemptionId: 'RD-1', screen: 'DealerReported' }))).toEqual({ screen: 'DealerReported', params: { id: 'RD-1' } });
    expect(pushLink(tap({ ...msg, redemptionId: 'ST-1', screen: 'DistReported' }))).toEqual({ screen: 'DistReported', params: { id: 'ST-1' } });
    expect(pushLink(tap({ ...msg, redemptionId: 'RD-1', screen: 'SomeNewScreen' }))).toEqual({ screen: 'Home' });
  });
});

describe('push registration (ADR-0016)', () => {
  beforeEach(() => {
    mockRegister.mockReset();
    mockUnregister.mockReset();
    setRegisteredPushToken(null);
  });

  it('never throws without Google Play services, and registers nothing', async () => {
    const stop = await startPush();
    expect(typeof stop).toBe('function');
    expect(mockRegister).not.toHaveBeenCalled();
  });

  it('registers the native FCM token and unregisters it on logout', async () => {
    (Notifications.getDevicePushTokenAsync as jest.Mock).mockResolvedValueOnce({ type: 'android', data: 'fcm-token-abc' });
    mockRegister.mockResolvedValue(undefined);
    await startPush();
    expect(mockRegister).toHaveBeenCalledWith('fcm-token-abc');
    expect(registeredPushToken()).toBe('fcm-token-abc');
    mockUnregister.mockRejectedValueOnce(new Error('offline'));
    await expect(unregisterPushToken()).resolves.toBeUndefined();
    expect(mockUnregister).toHaveBeenCalledWith('fcm-token-abc');
    expect(registeredPushToken()).toBeNull();
  });

  it('does not ask again once refused', async () => {
    (Notifications.getPermissionsAsync as jest.Mock).mockResolvedValue({ granted: false, canAskAgain: true });
    (Notifications.requestPermissionsAsync as jest.Mock).mockResolvedValue({ granted: false });
    await startPush();
    await startPush();
    expect(Notifications.requestPermissionsAsync).toHaveBeenCalledTimes(1);
    expect(mockRegister).not.toHaveBeenCalled();
  });
});
