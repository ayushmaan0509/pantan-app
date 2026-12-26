import AsyncStorage from '@react-native-async-storage/async-storage';

import { ApiError, type PantanApi } from '../../types';
import type { DemoControls } from '../../demo';
import { DB_KEY, type MockDb } from '../db';
import { createMockApi } from '../MockApi';
import { ledgerBalance, walletOf } from '../rules';

// babel-jest hoists this above the imports, so the modules above see the in-memory storage.
jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

/**
 * Milestone gifts in the demo backend (ADR-0022), which must match the live backend
 * (supabase/CONTRACT-0022.md): same balance as cash, debit on request, Pantan delivers or
 * rejects (points back), guests look but can't redeem, distributors have none.
 */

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

/** The stored database (written after every call). */
async function storedDb(): Promise<MockDb> {
  return JSON.parse((await AsyncStorage.getItem(DB_KEY)) ?? 'null') as MockDb;
}

/** Ledger rows that count (not struck) sum to `available`, for every user. */
async function expectLedgerInvariant() {
  const db = await storedDb();
  for (const uid of Object.keys(db.users)) {
    expect([uid, ledgerBalance(db, uid)]).toEqual([uid, walletOf(db, uid).available]);
  }
}

const loginNabil = () => api.login({ role: 'ELECTRICIAN', identifier: 'nabil', password: 'demo1234' });

describe('milestone gifts (ADR-0022)', () => {
  it('lists the role’s gifts with Available / Redeemed / Total earned', async () => {
    await loginNabil();
    const w = await api.getWallet();
    const o = await api.listGifts();
    // ADR-0024's six samples, with descriptions and no pictures.
    expect(o.gifts.map((g) => [g.name, g.points])).toEqual([
      ['Steam Iron', 500],
      ['Electric Kettle', 1000],
      ['Bicycle', 1500],
      ['Smartphone', 3000],
      ['Holiday Trip', 5000],
      ['Motorcycle', 10000],
    ]);
    expect(o.gifts[0]).not.toHaveProperty('imageUrl');
    for (const g of o.gifts) expect(g.description).toMatch(/^Sample gift — Pantan will update the details\. \S/);
    expect(o).toMatchObject({ available: w.available, redeemed: 0, lifetimeEarned: w.lifetimeEarned });
    expect(await api.listMyGiftRequests()).toEqual([]);
  });

  it('redeeming takes the points at once and opens a pending request', async () => {
    await demo.switchPersona('DEALER');
    const before = await api.getWallet();
    expect(before.available).toBeGreaterThanOrEqual(1000);
    const { gifts } = await api.listGifts();
    const iron = gifts.find((g) => g.name === 'Steam Iron')!;

    const res = await api.redeemGift(iron.id);
    expect(res.request).toMatchObject({ giftId: iron.id, name: 'Steam Iron', points: 500, status: 'PENDING' });
    expect(res.request).not.toHaveProperty('description');
    expect(res.request.id).toMatch(/^GR-\d{6}$/);
    expect(res.wallet.available).toBe(before.available - 500);
    expect(res.wallet.lifetimeEarned).toBe(before.lifetimeEarned);
    expect(await api.listGifts()).toMatchObject({ available: before.available - 500, redeemed: 500 });
    expect(await api.listMyGiftRequests()).toEqual([res.request]);

    const ledger = await api.getLedger({ filter: 'REDEEMED' });
    expect(ledger.items[0]).toMatchObject({
      id: `led_${res.request.id}`, type: 'GIFT_DEBIT', points: -500, title: 'Gift: Steam Iron',
      subtitle: `${res.request.id} · Requested`, status: 'pending', struck: false, refType: 'GIFT', refId: res.request.id,
    });
    await expectLedgerInvariant();
  });

  it('refuses a gift he can’t afford, with the figures', async () => {
    await loginNabil();
    const { available, gifts } = await api.listGifts();
    const motorcycle = gifts.find((g) => g.name === 'Motorcycle')!;
    expect(available).toBeLessThan(10000);
    const e = await err(api.redeemGift(motorcycle.id));
    expect(e.code).toBe('INSUFFICIENT');
    expect(e.meta).toEqual({ available, points: 10000 });
    expect((await api.getWallet()).available).toBe(available);
  });

  it('Pantan rejecting returns the points and strikes the row; delivering keeps them spent', async () => {
    await demo.switchPersona('DEALER');
    const start = (await api.getWallet()).available;
    const { gifts } = await api.listGifts();
    const iron = gifts.find((g) => g.name === 'Steam Iron')!;

    const first = (await api.redeemGift(iron.id)).request;
    expect(await demo.rejectLatestGift()).toBe('Steam Iron rejected · points returned.');
    expect((await api.getWallet()).available).toBe(start);
    const [rejected] = await api.listMyGiftRequests();
    expect(rejected).toMatchObject({ id: first.id, status: 'REJECTED', note: 'Out of stock this month.' });
    expect(rejected.decidedAt).toBeDefined();
    expect((await api.getLedger({ filter: 'ALL' })).items.find((l) => l.id === `led_${first.id}`)).toMatchObject({
      status: 'rejected', struck: true, subtitle: `${first.id} · Rejected`,
    });
    expect((await api.getNotifications())[0]).toMatchObject({
      type: 'GIFT_REJECTED', title: 'Gift Rejected', tone: 'red', icon: 'gift', deepLink: { screen: 'Gifts' },
      body: 'Your Steam Iron request was rejected: Out of stock this month. 500 points are back.',
    });
    expect((await api.listGifts()).redeemed).toBe(0);

    const second = (await api.redeemGift(iron.id)).request;
    expect(await demo.deliverLatestGift()).toBe(`Steam Iron delivered (${second.id}).`);
    expect((await api.getWallet()).available).toBe(start - 500);
    expect((await api.listMyGiftRequests())[0]).toMatchObject({ id: second.id, status: 'DELIVERED' });
    expect((await api.getNotifications())[0]).toMatchObject({
      type: 'GIFT_DELIVERED', title: 'Gift Delivered', body: 'Pantan has delivered your Steam Iron.', tone: 'green',
    });
    expect((await api.listGifts()).redeemed).toBe(500);
    expect(await demo.deliverLatestGift()).toBe('No gift request waiting.');
    await expectLedgerInvariant();
  });

  it('a guest can look but not redeem; a distributor has no gifts', async () => {
    await demo.switchToGuestElectrician();
    const { gifts } = await api.listGifts();
    expect(gifts).toHaveLength(6);
    expect(await api.listMyGiftRequests()).toEqual([]);
    const e = await err(api.redeemGift(gifts[0].id));
    expect(e).toMatchObject({ code: 'NOT_ACTIVE', meta: { reason: 'AWAITING_DEALER_APPROVAL' } });

    await demo.switchPersona('DISTRIBUTOR');
    expect((await err(api.listGifts())).code).toBe('WRONG_ROLE');
    expect((await err(api.redeemGift('GF-00001'))).code).toBe('WRONG_ROLE');
  });

  it('honours the gifts switch, and only the caller’s role’s gifts', async () => {
    await demo.switchPersona('DEALER');
    const { gifts } = await api.listGifts();
    await demo.setFeatureFlag('gifts', false);
    expect(await err(api.redeemGift(gifts[0].id))).toMatchObject({ code: 'FEATURE_OFF', meta: { flag: 'gifts' } });
    await demo.setFeatureFlag('gifts', true);

    // GF-00001 is on the electricians' list, not the dealers'.
    expect(gifts.map((g) => g.id)).not.toContain('GF-00001');
    expect((await err(api.redeemGift('GF-00001'))).code).toBe('NOT_FOUND');
    expect((await err(api.redeemGift(''))).code).toBe('VALIDATION');
  });
});
