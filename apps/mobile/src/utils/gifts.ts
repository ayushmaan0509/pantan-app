import type { Gift } from '@/api/types';

/**
 * Milestone gifts (ADR-0022): pure helpers for the Home card, the My Rewards link and the Gifts
 * screen. Progress is always the points available now (gifts spend the same balance as cash).
 */

export interface GiftProgress {
  /** 0..1, for the bar. */
  fraction: number;
  /** Points still needed; 0 once he can redeem it. */
  short: number;
  ready: boolean;
}

export function giftProgress(points: number, available: number): GiftProgress {
  const have = Math.max(0, available);
  const need = Math.max(1, points);
  return {
    fraction: Math.min(1, have / need),
    short: Math.max(0, need - have),
    ready: have >= need,
  };
}

/** How many of the gifts he can redeem now. */
export const readyCount = (gifts: readonly Gift[], available: number) =>
  gifts.filter((g) => giftProgress(g.points, available).ready).length;

/**
 * The gift the Home card shows: the dearest one he can redeem now, else the cheapest one (his
 * next goal). Ties keep Pantan's order. Null for an empty list.
 */
export function spotlightGift(gifts: readonly Gift[], available: number): Gift | null {
  let best: Gift | null = null;
  for (const g of gifts) {
    if (!giftProgress(g.points, available).ready) continue;
    if (!best || g.points > best.points) best = g;
  }
  if (best) return best;
  for (const g of gifts) if (!best || g.points < best.points) best = g;
  return best;
}

// ---------------------------------------------------------------- ADR-0024

/**
 * My Rewards' "Avail Gifts" card: his next goal, the cheapest gift he can't redeem yet; once he
 * can redeem them all, the dearest. Ties keep Pantan's order. Null for an empty list.
 */
export function nextGift(gifts: readonly Gift[], available: number): Gift | null {
  let best: Gift | null = null;
  for (const g of gifts) {
    if (giftProgress(g.points, available).ready) continue;
    if (!best || g.points < best.points) best = g;
  }
  if (best) return best;
  for (const g of gifts) if (!best || g.points > best.points) best = g;
  return best;
}

/** One row of the Gifts screen's milestone timeline, top to bottom. */
export type TimelineRow =
  | { kind: 'start' }
  | { kind: 'gift'; gift: Gift; reached: boolean }
  /** "You are here: 1,250 pts". */
  | { kind: 'here'; points: number };

/**
 * The Gifts screen's timeline (ADR-0024 §2): "0 pts", then the gifts from fewest points to most
 * (ties keep Pantan's order), with "You are here" straight after the last gift his available
 * points reach. Every row above "You are here" is on the red (filled) part of the line.
 */
export function giftTimeline(gifts: readonly Gift[], available: number): TimelineRow[] {
  const have = Math.max(0, available);
  const sorted = gifts.map((g, i) => ({ g, i })).sort((a, b) => a.g.points - b.g.points || a.i - b.i);
  const rows: TimelineRow[] = [{ kind: 'start' }];
  let placed = false;
  for (const { g } of sorted) {
    const reached = giftProgress(g.points, have).ready;
    if (!reached && !placed) {
      rows.push({ kind: 'here', points: have });
      placed = true;
    }
    rows.push({ kind: 'gift', gift: g, reached });
  }
  if (!placed) rows.push({ kind: 'here', points: have });
  return rows;
}

/** Index of the "You are here" row: rows before it are filled red, rows after it grey. */
export const hereIndex = (rows: readonly TimelineRow[]) => rows.findIndex((r) => r.kind === 'here');

/** The marquee's list of gifts, in Pantan's order: "Steam Iron • Bicycle • Holiday Trip". */
export const giftNamesLine = (gifts: readonly Gift[]) => gifts.map((g) => g.name).join('  •  ');
