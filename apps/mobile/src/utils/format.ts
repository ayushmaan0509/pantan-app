/**
 * Indian formatting (build spec §6.2, §10.5): en-IN digit grouping, ₹, U+2212 minus, and the
 * prototype's date styles. Pure functions; `now` is passed in so the demo clock drives them.
 */

const MINUS = '−';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/** 2000 → "2,000", 100000 → "1,00,000". Same output on every engine, unlike Intl. */
export function groupIN(n: number): string {
  const neg = n < 0;
  const s = String(Math.trunc(Math.abs(n)));
  if (s.length <= 3) return (neg ? MINUS : '') + s;
  const last3 = s.slice(-3);
  const rest = s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return (neg ? MINUS : '') + rest + ',' + last3;
}

/** "₹2,000" (negative: "−₹500"). */
export const inr = (n: number) => (n < 0 ? MINUS : '') + '₹' + groupIN(Math.abs(n));

/** Signed points for ledgers: "+100", "−500". */
export const signedPoints = (n: number) => (n > 0 ? '+' : n < 0 ? MINUS : '') + groupIN(Math.abs(n));

export function time12(d: Date): string {
  let h = d.getHours();
  const m = d.getMinutes();
  const ap = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return `${h}:${String(m).padStart(2, '0')} ${ap}`;
}

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
const dayDiff = (a: Date, b: Date) => Math.round((startOfDay(a) - startOfDay(b)) / 86_400_000);

/** "24 Sep" */
export const dayMonth = (d: Date) => `${d.getDate()} ${MONTHS[d.getMonth()]}`;
/** "24 Sep 2026" */
export const dayMonthYear = (d: Date) => `${dayMonth(d)} ${d.getFullYear()}`;
/** "24 Sep, 11:42 AM" */
export const dayMonthTime = (d: Date) => `${dayMonth(d)}, ${time12(d)}`;
/** "September 2026" (ledger section headers) */
export const monthYear = (d: Date) => `${MONTHS_LONG[d.getMonth()]} ${d.getFullYear()}`;

/** "Today, 4:20 PM" · "Yesterday, 9:10 AM" · "24 Sep, 11:42 AM" */
export function relativeDateTime(iso: string, now: Date): string {
  const d = new Date(iso);
  const diff = dayDiff(now, d);
  if (diff === 0) return `Today, ${time12(d)}`;
  if (diff === 1) return `Yesterday, ${time12(d)}`;
  return dayMonthTime(d);
}

/** "Today" · "Yesterday" · "24 Sep" */
export function relativeDay(iso: string, now: Date): string {
  const d = new Date(iso);
  const diff = dayDiff(now, d);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  return dayMonth(d);
}

/** True when `iso` falls on the same calendar day as `now`. */
export const isToday = (iso: string, now: Date) => dayDiff(now, new Date(iso)) === 0;

/** "Tomorrow, 4:30 PM" style, for future times (RedeemCancelled "Back by"). */
export function futureDateTime(iso: string, now: Date): string {
  const d = new Date(iso);
  const diff = dayDiff(d, now);
  if (diff === 0) return `Today, ${time12(d)}`;
  if (diff === 1) return `Tomorrow, ${time12(d)}`;
  return dayMonthTime(d);
}

/** Return-window countdown: "23:41 hrs". */
export function hoursMinutesLeft(untilIso: string, now: Date): string {
  const ms = Math.max(0, new Date(untilIso).getTime() - now.getTime());
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')} hrs`;
}

/** Banner pill: "Ends in 6d 14h" (under a day: "Ends in 5h 12m"). */
export function endsIn(untilIso: string, now: Date): string {
  const ms = Math.max(0, new Date(untilIso).getTime() - now.getTime());
  const d = Math.floor(ms / 86_400_000);
  const h = Math.floor((ms % 86_400_000) / 3_600_000);
  if (d > 0) return `Ends in ${d}d ${h}h`;
  const m = Math.floor((ms % 3_600_000) / 60_000);
  return `Ends in ${h}h ${m}m`;
}

/** Offers hero countdown boxes: { days: "06", hrs: "14", min: "32" }. */
export function countdownParts(untilIso: string, now: Date) {
  const ms = Math.max(0, new Date(untilIso).getTime() - now.getTime());
  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    days: pad(Math.floor(ms / 86_400_000)),
    hrs: pad(Math.floor((ms % 86_400_000) / 3_600_000)),
    min: pad(Math.floor((ms % 3_600_000) / 60_000)),
  };
}

/** "+91 98765 43210" */
export function formatMobile(mobile10: string): string {
  const d = mobile10.replace(/\D/g, '').slice(-10);
  return `+91 ${d.slice(0, 5)} ${d.slice(5)}`;
}

/** Profile masking: "+91 XXXXX XXXXX". */
export const maskedMobile = () => '+91 XXXXX XXXXX';

/** "Nabil" → "N", "ABC Electricals" → "AE". */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '';
  if (parts.length === 1) return parts[0].slice(0, 1).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

export const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;

/** Largest round hundred ≤ n, for the "You can now redeem ₹500!" nudge. */
export const roundHundredBelow = (n: number) => Math.floor(n / 100) * 100;

export const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);
