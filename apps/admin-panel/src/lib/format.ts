/** Indian digit grouping: 1234567 → "12,34,567". */
export function num(n: number | null | undefined): string {
  if (n === null || n === undefined) return '—';
  return n.toLocaleString('en-IN');
}

/** Whole rupees: 1500 → "₹1,500". */
export function inr(n: number | null | undefined): string {
  if (n === null || n === undefined) return '—';
  return `₹${n.toLocaleString('en-IN')}`;
}

const IST = 'Asia/Kolkata';

/** "29 Nov 2026, 12:21 pm" in India time. */
export function dateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('en-IN', {
    timeZone: IST,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

/** "29 Nov 2026" in India time. */
export function date(iso: string | null | undefined): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('en-IN', { timeZone: IST, day: 'numeric', month: 'short', year: 'numeric' });
}

/** Bytes as "860 B", "245 KB" or "12.4 MB" (1 MB = 1,048,576 bytes, as Storage counts). */
export function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1048576) return `${Math.round(bytes / 1024)} KB`;
  const mb = bytes / 1048576;
  return `${mb < 10 ? mb.toFixed(2) : mb < 100 ? mb.toFixed(1) : Math.round(mb)} MB`;
}

/**
 * A file's size for a "too big" message: KB to one decimal below 1 MB, MB to two decimals from
 * there, always rounded up, so a file just over a limit never reads as the limit itself.
 */
export function overLimitSize(bytes: number): string {
  if (bytes < 1048576) return `${(Math.ceil(bytes / 102.4) / 10).toFixed(1)} KB`;
  return `${(Math.ceil(bytes / 10485.76) / 100).toFixed(2)} MB`;
}

/** "+120" or "−50", with Indian digit grouping. */
export function signed(points: number): string {
  if (points > 0) return `+${num(points)}`;
  if (points < 0) return `−${num(-points)}`;
  return '0';
}

/** "2026-12-17" (a date box's value) → the ISO instant that day starts in India, or undefined. */
export function istDayStart(day: string): string | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return undefined;
  const t = Date.parse(`${day}T00:00:00+05:30`);
  return Number.isNaN(t) ? undefined : new Date(t).toISOString();
}

/** The ISO instant the day after `day` starts in India: an exclusive end for "up to and including `day`". */
export function istDayEnd(day: string): string | undefined {
  const start = istDayStart(day);
  return start ? new Date(Date.parse(start) + 86_400_000).toISOString() : undefined;
}

/** Today's date in India as "2026-12-17", for a date box's max. */
export function istToday(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: IST });
}

/** "ELECTRICIAN" → "Electrician", "UNDER_REVIEW" → "Under review". */
export function label(code: string): string {
  const s = code.replace(/_/g, ' ').toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}
