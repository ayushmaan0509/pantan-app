/**
 * Milestone gifts in the mock (ADR-0022, supabase/CONTRACT-0022.md). Plain functions over the
 * `db` object, like rules.ts: each mutating one is the mock's stand-in for one server
 * transaction (validate first, then write).
 *
 * Gifts spend the same balance as cash. Redeeming debits `available` at once and writes one
 * GIFT_DEBIT ledger row (pending); Pantan delivers it (done) or rejects it (struck, points back),
 * so the ledger invariant in rules.ts holds throughout.
 */
import { groupIN } from '@/utils/format';

import { ApiError } from '../types';
import type { Gift, GiftRequest, GiftsOverview, Role } from '../types';
import type { GiftDoc, GiftRequestDoc, LedgerDoc, MockDb } from './db';
import { applyWalletDelta, walletOf } from './rules';
import { SAMPLE_GIFTS } from './seed/sampleGifts';

export type GiftRole = GiftDoc['role'];

export const isGiftRole = (role: Role): role is GiftRole => role === 'ELECTRICIAN' || role === 'DEALER';

/**
 * The mock's starting gifts: ADR-0024's six samples for each role, with their descriptions and no
 * pictures (the app shows the gift icon). GF-00001… for electricians, then dealers. Pantan sets the
 * real ones.
 */
export function seedGifts(): GiftDoc[] {
  const list = (role: GiftRole, start: number): GiftDoc[] =>
    SAMPLE_GIFTS.map((g, i) => ({
      id: `GF-${String(start + i).padStart(5, '0')}`,
      role,
      name: g.name,
      points: g.points,
      description: g.description,
      active: true,
      order: i + 1,
    }));
  return [...list('ELECTRICIAN', 1), ...list('DEALER', 1 + SAMPLE_GIFTS.length)];
}

/** Every gift (both roles, on and off). Seeds the starting gifts on first use. */
export const giftsOf = (db: MockDb): GiftDoc[] => (db.gifts ??= seedGifts());

export const giftRequestsOf = (db: MockDb): Record<string, GiftRequestDoc> => (db.giftRequests ??= {});

/** The role's gifts that are on, in Pantan's order. */
export const activeGifts = (db: MockDb, role: GiftRole): GiftDoc[] =>
  giftsOf(db)
    .filter((g) => g.role === role && g.active)
    .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));

export const toGift = (g: GiftDoc): Gift => ({
  id: g.id,
  name: g.name,
  points: g.points,
  ...(g.imageUrl ? { imageUrl: g.imageUrl } : {}),
  ...(g.description ? { description: g.description } : {}),
});

export function toGiftRequest(db: MockDb, r: GiftRequestDoc): GiftRequest {
  const g = r.giftId ? giftsOf(db).find((x) => x.id === r.giftId) : undefined;
  return {
    id: r.id,
    ...(r.giftId ? { giftId: r.giftId } : {}),
    name: r.name,
    points: r.points,
    ...(g?.imageUrl ? { imageUrl: g.imageUrl } : {}),
    status: r.status,
    createdAt: r.createdAt,
    ...(r.decidedAt ? { decidedAt: r.decidedAt } : {}),
    ...(r.note ? { note: r.note } : {}),
  };
}

/** Points spent on gifts: pending and delivered requests (a rejection gave them back). */
export const giftPointsRedeemed = (db: MockDb, uid: string): number =>
  Object.values(giftRequestsOf(db))
    .filter((r) => r.uid === uid && r.status !== 'REJECTED')
    .reduce((sum, r) => sum + r.points, 0);

export function giftsOverview(db: MockDb, uid: string, role: GiftRole): GiftsOverview {
  const w = walletOf(db, uid);
  return {
    gifts: activeGifts(db, role).map(toGift),
    available: w.available,
    redeemed: giftPointsRedeemed(db, uid),
    lifetimeEarned: w.lifetimeEarned,
  };
}

/** My requests, newest first, at most 50. */
export const myGiftRequests = (db: MockDb, uid: string): GiftRequestDoc[] =>
  Object.values(giftRequestsOf(db))
    .filter((r) => r.uid === uid)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))
    .slice(0, 50);

const STATUS_WORD: Record<GiftRequestDoc['status'], string> = {
  PENDING: 'Requested',
  DELIVERED: 'Delivered',
  REJECTED: 'Rejected',
};

/** The request's one ledger row (`led_<id>`), rewritten on every change. */
function syncGiftLedger(db: MockDb, r: GiftRequestDoc): void {
  const id = `led_${r.id}`;
  const row: LedgerDoc = {
    id,
    uid: r.uid,
    type: 'GIFT_DEBIT',
    points: -r.points,
    title: `Gift: ${r.name}`,
    subtitle: `${r.id} · ${STATUS_WORD[r.status]}`,
    status: r.status === 'PENDING' ? 'pending' : r.status === 'DELIVERED' ? 'done' : 'rejected',
    struck: r.status === 'REJECTED',
    icon: 'redeem',
    refType: 'GIFT',
    refId: r.id,
    createdAt: r.createdAt,
  };
  db.ledger[id] = row;
}

/**
 * Redeems a gift: checks, then debits the points and opens a PENDING request. The caller has
 * already checked the account (active, not a guest), the role and the `gifts` flag.
 */
export function redeemGiftRecord(
  db: MockDb,
  p: { id: string; uid: string; role: GiftRole; giftId: string; at: Date },
): GiftRequestDoc {
  const giftId = (p.giftId ?? '').trim().toUpperCase();
  if (!giftId) throw new ApiError('VALIDATION', 'Choose a gift.', { field: 'giftId' });
  const g = activeGifts(db, p.role).find((x) => x.id === giftId);
  if (!g) throw new ApiError('NOT_FOUND', "This gift isn't available any more.");
  const available = walletOf(db, p.uid).available;
  if (available < g.points) {
    throw new ApiError(
      'INSUFFICIENT',
      `You have ${groupIN(available)} points. This gift needs ${groupIN(g.points)}.`,
      { available, points: g.points },
    );
  }
  const r: GiftRequestDoc = {
    id: p.id,
    uid: p.uid,
    giftId: g.id,
    name: g.name,
    points: g.points,
    status: 'PENDING',
    createdAt: p.at.toISOString(),
  };
  giftRequestsOf(db)[r.id] = r;
  applyWalletDelta(db, p.uid, { available: -g.points }, p.at);
  syncGiftLedger(db, r);
  return r;
}

/** Pantan's answer (admin panel; the Demo Panel in the mock). Reject returns the points. */
export function decideGiftRequest(
  db: MockDb,
  r: GiftRequestDoc,
  action: 'DELIVER' | 'REJECT',
  note: string | undefined,
  at: Date,
): GiftRequestDoc {
  if (r.status !== 'PENDING') {
    throw new ApiError('INVALID_STATE', `This request is already ${r.status.toLowerCase()}.`, { status: r.status });
  }
  if (action === 'REJECT' && !note?.trim()) {
    throw new ApiError('VALIDATION', 'Give a reason; the user sees it.', { field: 'reason' });
  }
  r.status = action === 'DELIVER' ? 'DELIVERED' : 'REJECTED';
  r.decidedAt = at.toISOString();
  r.note = note?.trim() || undefined;
  if (action === 'REJECT') applyWalletDelta(db, r.uid, { available: r.points }, at);
  syncGiftLedger(db, r);
  return r;
}

/** GR-123456 */
export const giftRequestId = () => `GR-${String(Math.floor(Math.random() * 1e6)).padStart(6, '0')}`;
