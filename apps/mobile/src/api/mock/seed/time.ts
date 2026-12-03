/**
 * Seed timestamps relative to first launch (build spec §11.3): "today 1:05 PM", "3 days ago",
 * "yesterday". Seeded "today" items must never be dated after `now`, so when the app is first
 * opened before their nominal time they are compressed into the part of today that has passed,
 * keeping their order. Absolute dates (PDF "Updated 18 Sep 2026", DS-0417 issued 24 Sep 2026)
 * don't go through here.
 */

const MIN_MS = 60_000;
const HOUR_MS = 3_600_000;

/** Latest nominal "today" time used by settled seed items (13:12, Sourav Paul's confirm). */
export const TODAY_NOMINAL_MAX_MIN = 13 * 60 + 12;

export interface SeedTime {
  now: Date;
  startOfToday: Date;
  /** "today H:MM" — as given when that time has passed (with a 35 min margin), else compressed. */
  today(h: number, m?: number): Date;
  /** `d` calendar days before today, at H:MM local time. */
  daysAgo(d: number, h?: number, m?: number): Date;
  /** `n` minutes before now, but never before the latest today() item. */
  minutesAgo(n: number): Date;
  plusMinutes(d: Date, n: number): Date;
  /**
   * A time yesterday late enough that a `windowHours` window opened then is still open now with
   * at least `minLeftMinutes` to go (Sen Lighting's ST-5517 "yesterday", still returning).
   */
  yesterdayStillOpen(windowHours: number, minLeftMinutes: number): Date;
}

export function seedTime(now: Date): SeedTime {
  const sod = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const nowMin = (now.getTime() - sod.getTime()) / MIN_MS;
  const cap = nowMin >= 70 ? nowMin - 35 : nowMin / 2;
  const scale = TODAY_NOMINAL_MAX_MIN <= cap ? 1 : cap / TODAY_NOMINAL_MAX_MIN;
  const latestToday = sod.getTime() + TODAY_NOMINAL_MAX_MIN * scale * MIN_MS;

  const today = (h: number, m = 0) => {
    const nominal = h * 60 + m;
    if (nominal > TODAY_NOMINAL_MAX_MIN) {
      throw new Error(`seed today(${h}:${m}) is after TODAY_NOMINAL_MAX_MIN; use minutesAgo()`);
    }
    return new Date(sod.getTime() + Math.round(nominal * scale * MIN_MS));
  };

  const daysAgo = (d: number, h = 11, m = 0) =>
    new Date(now.getFullYear(), now.getMonth(), now.getDate() - d, h, m);

  const minutesAgo = (n: number) => {
    const t = Math.max(now.getTime() - n * MIN_MS, latestToday + MIN_MS);
    return new Date(Math.min(t, now.getTime() - 1000));
  };

  const plusMinutes = (d: Date, n: number) => new Date(d.getTime() + n * MIN_MS);

  const yesterdayStillOpen = (windowHours: number, minLeftMinutes: number) => {
    const nominal = daysAgo(1, 18, 30).getTime();
    const earliestOpen = now.getTime() - windowHours * HOUR_MS + minLeftMinutes * MIN_MS;
    let t = Math.max(nominal, earliestOpen);
    if (t >= sod.getTime()) t = sod.getTime() - 2 * MIN_MS;
    return new Date(t);
  };

  return { now, startOfToday: sod, today, daysAgo, minutesAgo, plusMinutes, yesterdayStillOpen };
}

/** A fixed calendar date at local noon, as ISO (so the day never shifts with the timezone). */
export const absDate = (y: number, m: number, d: number) => new Date(y, m - 1, d, 12).toISOString();
