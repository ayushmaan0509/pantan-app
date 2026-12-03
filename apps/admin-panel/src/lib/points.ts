/** Points and rupee inputs, shared by the catalogue's dialogs. */

/** The backend's limits (admin_set_group_points, admin_update_product, admin_create_product). */
export const MAX_POINTS = 1_000_000;
export const MAX_MRP = 100_000_000;

/** '' → null (cleared); a whole number from 0 to `max` → that number; anything else → undefined. */
export function parseWhole(text: string, max: number): number | null | undefined {
  const t = text.trim();
  if (t === '') return null;
  if (!/^\d+$/.test(t)) return undefined;
  const n = Number(t);
  return n <= max ? n : undefined;
}

/** A scan earns only with more than 0 points (qr.check). */
export function earns(points: number | null | undefined): boolean {
  return typeof points === 'number' && points > 0;
}

/** The text box's starting value for points that may be null. */
export function pointsText(points: number | null): string {
  return points === null ? '' : String(points);
}
