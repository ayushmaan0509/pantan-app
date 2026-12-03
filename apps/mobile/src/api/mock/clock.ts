/**
 * Demo clock (build spec §11.3). `now()` is real time plus a persisted offset, so the Demo
 * Panel's "+1 hour" / "+24 hours" buttons can time-travel redemptions through their timers.
 * The offset lives in the mock DB (`demoOffsetMs`); this module only reads and writes it
 * through the accessor it is given, so it stays free of storage concerns.
 */

const HOUR_MS = 3_600_000;

export interface OffsetAccessor {
  get(): number;
  set(ms: number): void;
}

export interface DemoClock {
  /** Real time + demo offset. The only "now" the mock backend uses. */
  now(): Date;
  offsetMs(): number;
  advance(hours: number): void;
  reset(): void;
}

export function createClock(offset: OffsetAccessor, realNow: () => number = Date.now): DemoClock {
  return {
    now: () => new Date(realNow() + offset.get()),
    offsetMs: () => offset.get(),
    advance: (hours: number) => offset.set(offset.get() + Math.round(hours * HOUR_MS)),
    reset: () => offset.set(0),
  };
}
