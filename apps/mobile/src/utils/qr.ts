/**
 * QR payloads (build spec §11.5). Product `PANTAN:P:<code>`, dealer `PANTAN:D:<DL-id>`,
 * distributor `PANTAN:S:<DS-id>`. Manual entry accepts the bare code or ID.
 */
export type QrKind = 'PRODUCT' | 'DEALER' | 'DISTRIBUTOR';
export type ParsedQr = { kind: QrKind; id: string } | { kind: 'INVALID' };

const PREFIX: Record<QrKind, string> = { PRODUCT: 'P', DEALER: 'D', DISTRIBUTOR: 'S' };

export const buildQr = (kind: QrKind, id: string) => `PANTAN:${PREFIX[kind]}:${id}`;

const crockford = (s: string) => s.replace(/I|L/g, '1').replace(/O/g, '0');

/**
 * A product or dealer code (ADR-0010 §3, ADR-0026 §2): a 2–4 letter prefix (PAN, or whichever
 * Pantan sets for newer batches), then 12 characters. The app accepts any prefix and lets the
 * server decide whether it's one in use, so a new prefix needs no app update.
 */
const PRODUCT_CODE = /^[A-Z]{2,4}-[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/;

/**
 * Upper-cases, trims, and puts back dashes the user left out ("dashes are optional"). Product
 * codes are Crockford base-32 (ADR-0010 §3), so I, L and O read as 1, 1 and 0 in the 12
 * characters after the prefix. An electrician's ID is EL-12345 (ADR-0021); his old PAN-12345
 * (five digits, never a product code) reads as EL-12345. Mirrors app.normalise_code in
 * supabase/migrations.
 */
export function normaliseCode(raw: string): string {
  const s = raw.trim().toUpperCase().replace(/\s+/g, '');
  const product = s.match(/^([A-Z]{2,4})-?([0-9A-Z]{4})-?([0-9A-Z]{4})-?([0-9A-Z]{4})$/);
  if (product) return `${product[1]}-${crockford(`${product[2]}-${product[3]}-${product[4]}`)}`;
  const partner = s.match(/^(DL|DS)-?(\d{4})$/);
  if (partner) return `${partner[1]}-${partner[2]}`;
  const electrician = s.match(/^(?:EL|PAN)-?(\d{5})$/);
  if (electrician) return `EL-${electrician[1]}`;
  return s;
}

export function parseQr(payload: string): ParsedQr {
  const s = payload.trim();
  const m = s.match(/^PANTAN:([PDS]):(.+)$/i);
  if (m) {
    const letter = m[1].toUpperCase() as 'P' | 'D' | 'S';
    const kind = ({ P: 'PRODUCT', D: 'DEALER', S: 'DISTRIBUTOR' } as const)[letter];
    return { kind, id: normaliseCode(m[2]) };
  }
  const code = normaliseCode(s);
  if (PRODUCT_CODE.test(code)) return { kind: 'PRODUCT', id: code };
  if (/^DL-\d{4}$/.test(code)) return { kind: 'DEALER', id: code };
  if (/^DS-\d{4}$/.test(code)) return { kind: 'DISTRIBUTOR', id: code };
  return { kind: 'INVALID' };
}
