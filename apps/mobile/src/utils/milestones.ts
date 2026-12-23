import type { MilestoneLevel, Milestones } from '@/api/types';

/**
 * Milestone levels (ADR-0015 §2): pure helpers for the My Rewards card. Display only.
 */

/** Where a user stands on a list of levels. */
export interface MilestoneProgress {
  /** Index of the user's level: the highest whose points ≤ lifetime earned. */
  index: number;
  current: MilestoneLevel;
  /** Null at the top level. */
  next: MilestoneLevel | null;
  /** 0–1: how far through the segment from `current` to `next` (1 at the top level). */
  segment: number;
  /** Points still needed for `next` (0 at the top level). */
  toNext: number;
  /** 0–1 along the whole track, nodes evenly spaced: (index + segment) / (levels − 1). */
  position: number;
}

/** Null when there are no levels (the card is hidden). */
export function milestoneProgress(levels: readonly MilestoneLevel[], lifetimeEarned: number): MilestoneProgress | null {
  if (levels.length === 0) return null;
  const earned = Math.max(0, lifetimeEarned);
  let index = 0;
  for (let i = 0; i < levels.length; i++) if (levels[i].points <= earned) index = i;
  const current = levels[index];
  const next = index + 1 < levels.length ? levels[index + 1] : null;
  const span = next ? next.points - current.points : 0;
  const segment = next ? (span > 0 ? Math.min(1, Math.max(0, (earned - current.points) / span)) : 0) : 1;
  const toNext = next ? Math.max(0, next.points - earned) : 0;
  const last = levels.length - 1;
  const position = last === 0 ? 1 : next ? (index + segment) / last : 1;
  return { index, current, next, segment, toNext, position };
}

const cleanList = (raw: unknown): MilestoneLevel[] => {
  if (!Array.isArray(raw)) return [];
  const levels = raw.filter(
    (l): l is MilestoneLevel =>
      !!l && typeof l === 'object' && typeof l.name === 'string' && typeof l.points === 'number' && Number.isFinite(l.points),
  );
  // The server already checks the rules; a list that breaks them anyway is hidden, never drawn wrong.
  const ok = levels.length >= 2 && levels.every((l, i) => (i === 0 ? l.points === 0 : l.points > levels[i - 1].points));
  return ok ? levels.map((l) => ({ name: l.name, points: l.points })) : [];
};

/** The config's `milestones`, safe to draw. A server without them (before ADR-0015) hides the card. */
export function cleanMilestones(raw: unknown): Milestones {
  const m = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return { ELECTRICIAN: cleanList(m.ELECTRICIAN), DEALER: cleanList(m.DEALER) };
}
