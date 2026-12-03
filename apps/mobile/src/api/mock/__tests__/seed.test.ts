jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

import { buildSeed } from '../seed';
import { UID } from '../seed/people';
import { ledgerBalance, processTimers, todayEarned, walletOf } from '../rules';

/** Seeds at several times of day, including just after midnight (the "today" clamp). */
const LAUNCHES = [
  new Date(2026, 10, 2, 18, 45),
  new Date(2026, 10, 2, 9, 5),
  new Date(2026, 10, 2, 0, 20),
  new Date(2026, 10, 2, 23, 50),
  new Date(),
];

describe.each(LAUNCHES.map((d) => [d.toString(), d] as const))('seed at %s', (_label, now) => {
  const db = buildSeed(now);

  it('matches the §11.4 balances', () => {
    expect(walletOf(db, UID.nabil).available).toBe(420);
    expect(todayEarned(db, UID.nabil, now)).toBe(0);
    expect(walletOf(db, UID.abc).available).toBe(2000);
    expect(todayEarned(db, UID.abc, now)).toBe(1500);
    expect(walletOf(db, UID.pqr).available).toBe(8500);
    expect(todayEarned(db, UID.pqr, now)).toBe(2000);
    expect(walletOf(db, UID.pqr).inClaims).toBe(0);
  });

  it('keeps every ledger in step with its wallet', () => {
    for (const uid of Object.keys(db.users)) {
      expect([uid, ledgerBalance(db, uid)]).toEqual([uid, walletOf(db, uid).available]);
    }
  });

  it('dates nothing after first launch and has no timer already due', () => {
    for (const r of Object.values(db.redemptions)) {
      expect(new Date(r.createdAt).getTime()).toBeLessThanOrEqual(now.getTime());
    }
    for (const l of Object.values(db.ledger)) {
      expect(new Date(l.createdAt).getTime()).toBeLessThanOrEqual(now.getTime());
    }
    const copy = JSON.parse(JSON.stringify(db));
    expect(processTimers(copy, now)).toEqual([]);
  });

  it('seeds the in-progress and cancelled requests', () => {
    expect(db.redemptions['RD-20930']).toMatchObject({ state: 'HELD', receiverUid: UID.abc, redeemerUid: UID.mithun });
    expect(db.redemptions['ST-5521']).toMatchObject({ state: 'HELD', receiverUid: UID.pqr });
    expect(db.redemptions['RD-20918'].state).toBe('CANCELLED_RETURNING');
    expect(db.redemptions['ST-5517'].state).toBe('CANCELLED_RETURNING');
    const left = new Date(db.redemptions['RD-20918'].returnAt!).getTime() - now.getTime();
    // "~23:41 left" (launching just after midnight clamps it to stay "today": a little more).
    if (now.getHours() >= 1) expect(Math.round(left / 60_000)).toBe(24 * 60 - 19);
    else expect(left).toBeLessThanOrEqual(24 * 3_600_000);
    // HELD seeds have at least 1.5 h before auto-complete.
    for (const id of ['RD-20930', 'ST-5521']) {
      expect(new Date(db.redemptions[id].autoCompleteAt).getTime() - now.getTime()).toBeGreaterThan(90 * 60_000);
    }
    expect(db.claims['CL-0912'].status).toBe('PAID');
    expect(db.users[UID.sen].takingRedemptions).toBe(false);
  });
});
