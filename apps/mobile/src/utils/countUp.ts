/**
 * Count-up maths for animated numbers (ADR-0024 §1: the My Rewards balance runs from 0 to the
 * balance in about a second). Pure, so it can be tested without timers.
 */

/** Ease-out cubic: fast at first, gently settling. `t` is clamped to 0..1. */
export function easeOutCubic(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return 1 - (1 - x) ** 3;
}

/** The whole number to show at `elapsed` ms of a `duration` ms run from `from` to `to`. */
export function countUpAt(from: number, to: number, elapsed: number, duration: number): number {
  if (duration <= 0 || elapsed >= duration) return to;
  return Math.round(from + (to - from) * easeOutCubic(elapsed / duration));
}
