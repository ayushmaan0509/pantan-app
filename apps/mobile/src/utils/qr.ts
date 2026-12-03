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
 * Upper-cases, trims, and puts back dashes the user left out ("dashes are optional"). Product
 * codes are Crockford base-32 (ADR-0010 §3), so I, L and O read as 1, 1 and 0. Mirrors
 * app.normalise_code in supabase/migrations.
 */
export function normaliseCode(raw: string): string {
  const s = raw.trim().toUpperCase().replace(/\s+/g, '');
  const product = s.match(/^PAN-?([0-9A-Z]{4})-?([0-9A-Z]{4})-?([0-9A-Z]{4})$/);
  if (product) return `PAN-${crockford(`${product[1]}-${product[2]}-${product[3]}`)}`;
  const partner = s.match(/^(DL|DS)-?(\d{4})$/);
  if (partner) return `${partner[1]}-${partner[2]}`;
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
  if (/^PAN-[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/.test(code)) return { kind: 'PRODUCT', id: code };
  if (/^DL-\d{4}$/.test(code)) return { kind: 'DEALER', id: code };
  if (/^DS-\d{4}$/.test(code)) return { kind: 'DISTRIBUTOR', id: code };
  return { kind: 'INVALID' };
}
