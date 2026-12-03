/**
 * Content-area date/size formats. The HTML zero-pads the day on content dates ("Updated 02 Sep",
 * "Added 05 Sep", "Last updated 02 Sep 2026"), unlike utils/format `dayMonth` ("2 Sep") used
 * for ledger dates, so these live here.
 */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "02 Sep" */
export function ddMon(iso: string): string {
  const d = new Date(iso);
  return `${String(d.getDate()).padStart(2, '0')} ${MONTHS[d.getMonth()]}`;
}

/** "02 Sep 2026" */
export const ddMonYyyy = (iso: string) => `${ddMon(iso)} ${new Date(iso).getFullYear()}`;

/** 4.2 → "4.2 MB", 18.4 → "18.4 MB" */
export const sizeMb = (mb: number) => `${mb.toFixed(1)} MB`;
