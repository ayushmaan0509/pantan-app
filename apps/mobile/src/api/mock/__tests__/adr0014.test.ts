jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

import AsyncStorage from '@react-native-async-storage/async-storage';

import { ApiError, isGuestSession, type NotificationItem, type PantanApi } from '../../types';
import type { DemoControls } from '../../demo';
import { createMockApi } from '../MockApi';
import { alertsSince } from '../rules';
import { GUEST_DEALER_USERNAME, SEEDED_DEALER_REQUEST_ID } from '../seed';

/* ADR-0014 in the mock: distributor approves dealers, paused/closed accounts, live alerts, and
 * the sign-up details check. The cash handshake is covered in rules.test.ts and mockApi.test.ts. */

let api: PantanApi;
let demo: DemoControls;

beforeEach(async () => {
  await AsyncStorage.clear();
  ({ api, demo } = createMockApi());
});

async function err(p: Promise<unknown>): Promise<ApiError> {
  try {
    await p;
  } catch (e) {
    if (e instanceof ApiError) return e;
    throw e;
  }
  throw new Error('expected an ApiError');
}

const loginNabil = () => api.login({ role: 'ELECTRICIAN', identifier: 'nabil', password: 'demo1234' });
const loginGuestDealer = () => api.login({ role: 'DEALER', identifier: GUEST_DEALER_USERNAME, password: 'x' });
const loginPqr = () => api.login({ role: 'DISTRIBUTOR', identifier: 'pqr.distributors', password: 'x' });
const DEALER_LOCK = { code: 'NOT_ACTIVE', meta: { reason: 'AWAITING_DISTRIBUTOR_APPROVAL' } };

describe('distributor approves dealers (ADR-0014 §2)', () => {
  it('a guest dealer is locked until his distributor approves', async () => {
    const s = await loginGuestDealer();
    expect(isGuestSession(s)).toBe(true);
    expect(await err(api.getWallet())).toMatchObject(DEALER_LOCK);
    expect(await err(api.getMyQr())).toMatchObject(DEALER_LOCK);
    const mine = await api.getMyDistributorRequest();
    expect(mine).toMatchObject({ requestId: SEEDED_DEALER_REQUEST_ID, status: 'PENDING', distributor: { publicId: 'DS-0417' } });
    // Electrician-only: a dealer has no dealer request.
    expect((await err(api.getMyDealerRequest())).code).toBe('WRONG_ROLE');

    await api.logout();
    await loginPqr();
    const waiting = await api.listDealerRequests('PENDING');
    expect(waiting.map((r) => r.requestId)).toContain(SEEDED_DEALER_REQUEST_ID);
    expect(waiting[0].dealer).toMatchObject({ shopName: 'Maa Tara Electricals' });
    const ok = await api.approveDealer(SEEDED_DEALER_REQUEST_ID);
    expect(ok.status).toBe('APPROVED');
    expect((await err(api.approveDealer(SEEDED_DEALER_REQUEST_ID))).code).toBe('INVALID_STATE');
    expect((await api.listDealerRequests('DECIDED'))[0].requestId).toBe(SEEDED_DEALER_REQUEST_ID);

    await api.logout();
    const active = await loginGuestDealer();
    expect(isGuestSession(active)).toBe(false);
    expect((await api.getWallet()).available).toBe(0);
    expect((await api.getNotifications())[0].type).toBe('DEALER_APPROVED');
  });

  it('a rejected dealer sees the reason and can change distributor', async () => {
    await loginPqr();
    expect((await err(api.rejectDealer(SEEDED_DEALER_REQUEST_ID, 'x'.repeat(301)))).meta).toMatchObject({ field: 'reason' });
    await api.rejectDealer(SEEDED_DEALER_REQUEST_ID, "I don't supply this shop");
    await api.logout();
    await loginGuestDealer();
    expect(await api.getMyDistributorRequest()).toMatchObject({ status: 'REJECTED', rejectReason: "I don't supply this shop" });
    const again = await api.changeDistributor('DS-0999');
    expect(again).toMatchObject({ status: 'PENDING', distributor: { publicId: 'DS-0999' } });
    expect((await err(api.changeDistributor('DS-0999'))).code).toBe('INVALID_STATE');
    expect((await err(api.changeDistributor('DS-9999'))).code).toBe('NOT_FOUND');
  });

  it('the demo controls decide the newest request', async () => {
    await demo.switchToGuestDealer();
    await demo.simulateDistributorApproves();
    expect(isGuestSession(await api.getSession())).toBe(false);
  });
});

describe('paused and closed accounts (ADR-0014 §3)', () => {
  it('a paused session ends with the reason; sign-in says why; resume undoes it', async () => {
    await loginNabil();
    await demo.setMyAccountStatus('PAUSE');
    expect(await err(api.getWallet())).toMatchObject({ code: 'UNAUTHENTICATED', meta: { reason: 'PAUSED' } });
    await api.logout();
    expect(await err(loginNabil())).toMatchObject({ code: 'NOT_ACTIVE', meta: { reason: 'PAUSED' } });
    await demo.resumeAllAccounts();
    await loginNabil();
    expect((await api.getWallet()).available).toBe(420);
  });

  it('a closed account is refused for good', async () => {
    await loginNabil();
    await demo.setMyAccountStatus('TERMINATE');
    expect(await err(api.getWallet())).toMatchObject({ code: 'UNAUTHENTICATED', meta: { reason: 'TERMINATED' } });
    await api.logout();
    const e = await err(loginNabil());
    expect(e).toMatchObject({ code: 'NOT_ACTIVE', meta: { reason: 'TERMINATED' } });
    expect(e.message).toBe('This account has been closed.');
  });

  it('a paused dealer turns redemptions away with NOT_ACTIVE', async () => {
    await demo.switchPersona('DEALER');
    await demo.setMyAccountStatus('PAUSE');
    await demo.switchPersona('ELECTRICIAN');
    const e = await err(api.createRedemption({ partnerId: 'DL-2231', points: 100 }));
    expect(e.code).toBe('NOT_ACTIVE');
    expect(e.message).toBeTruthy();
  });
});

describe('live alerts (ADR-0014 §5)', () => {
  const item = (id: string, at: Date): NotificationItem => ({
    id,
    type: 'POINTS_ADDED',
    title: id,
    body: '',
    createdAt: at.toISOString(),
    read: false,
    tone: 'green',
    icon: 'check',
  });
  const NOW = new Date('2026-12-17T10:00:00.000Z');
  const ago = (s: number) => new Date(NOW.getTime() - s * 1000);

  it('returns nothing on the first poll, then what is newer (10 s overlap), newest first, max 20', () => {
    const items = [item('old', ago(120)), item('a', ago(30)), item('b', ago(5))];
    expect(alertsSince(items, undefined, NOW)).toEqual([]);
    expect(alertsSince(items, ago(25).toISOString(), NOW).map((n) => n.id)).toEqual(['b', 'a']); // 'a' by the overlap
    expect(alertsSince(items, ago(10).toISOString(), NOW).map((n) => n.id)).toEqual(['b']);
    const many = Array.from({ length: 30 }, (_, i) => item(`n${i}`, ago(i)));
    expect(alertsSince(many, ago(100).toISOString(), NOW)).toHaveLength(20);
    // At most a day back, however old `since` is.
    expect(alertsSince([item('2d', ago(2 * 86_400))], ago(3 * 86_400).toISOString(), NOW)).toEqual([]);
    expect(() => alertsSince(items, 'not a date', NOW)).toThrow(ApiError);
  });

  it('the op returns the server time to poll from next, and new notices', async () => {
    await demo.switchPersona('DEALER');
    const first = await api.getAlertsSince();
    expect(first.items).toEqual([]);
    await demo.simulateIncomingRequest();
    const next = await api.getAlertsSince(first.serverTime);
    expect(next.items[0]).toMatchObject({ title: 'Cash Request' });
    expect(next.unreadCount).toBeGreaterThan(0);
  });
});

describe('sign-up details check (ADR-0014 §6)', () => {
  it('marks each taken or invalid field, before any code is sent', async () => {
    const taken = await api.checkSignupDetails({ role: 'ELECTRICIAN', mobile: '9876543210', username: 'nabil' });
    expect(taken.ok).toBe(false);
    expect(taken.fields.mobile).toMatchObject({ ok: false, reason: 'TAKEN' });
    expect(taken.fields.username).toMatchObject({ ok: false, reason: 'TAKEN' });

    const bad = await api.checkSignupDetails({ role: 'DEALER', mobile: '12345', username: 'A B', email: 'nope' });
    expect(bad.fields).toMatchObject({
      mobile: { ok: false, reason: 'INVALID' },
      username: { ok: false, reason: 'INVALID' },
      email: { ok: false, reason: 'INVALID' },
    });

    const fine = await api.checkSignupDetails({ role: 'ELECTRICIAN', mobile: '9123456780', username: 'brand.new', email: 'new@example.com' });
    expect(fine.ok).toBe(true);
  });
});
