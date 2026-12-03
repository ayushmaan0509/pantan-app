/**
 * QrCodeService (ADR-0006, ADR-0008 §7, ADR-0013 §1): the ONLY module that parses product QR
 * payloads, looks up qrCodes, decides whether a code is valid / the right kind / used / eligible,
 * and moves a code from UNUSED to USED. MockApi's verify/claim product and box operations are its
 * only callers; nothing else checks or writes QrCodeDoc.status.
 *
 * Two kinds of code share one format (ADR-0013 §1): PRODUCT codes inside the box, which only an
 * electrician scans, and BOX codes on top of it, which only a dealer scans. Scanning the wrong
 * kind is WRONG_CODE_KIND: a friendly message, and the code stays unused.
 *
 * Seeding writes codes in their initial state (the "QR batch generation" step ADR-0006 leaves
 * to the admin), which is creation, not validation. The demo helper `peekNextUnused` is a
 * read-only, demo-only view kept here so the "is it used" knowledge stays in one place.
 *
 * Phase 2: supabase/migrations' qr schema (qr.check, qr.validate, qr.consume) is the real one.
 */
import { buildQr, normaliseCode, parseQr } from '@/utils/qr';

import { ApiError } from '../types';
import type { Role } from '../types';
import type { MockDb, QrCodeDoc, QrKind, SkuDoc } from './db';

export interface QrActor {
  uid: string;
  role: Role;
}

export interface QrValidation {
  qr: QrCodeDoc;
  sku: SkuDoc;
  /** What the scan earns: the electrician's product points, or the dealer's box points. */
  points: number;
}

/** Who scans each kind of code. */
const SCANNER: Record<QrKind, { role: Role; wrongRole: string }> = {
  PRODUCT: { role: 'ELECTRICIAN', wrongRole: 'Only electricians scan product QR codes.' },
  BOX: { role: 'DEALER', wrongRole: 'Only dealers scan box codes.' },
};

const WRONG_KIND: Record<QrKind, string> = {
  BOX: 'This is the dealer\'s box code. Scan the code inside the box.',
  PRODUCT: 'This code is for electricians.',
};

export const kindOf = (qr: QrCodeDoc): QrKind => qr.kind ?? 'PRODUCT';

/** In order: valid code, not voided, the right kind for the scanner, not used, eligible. */
function check(db: MockDb, qr: QrCodeDoc | undefined, actor: QrActor, scanner: QrKind): QrValidation {
  if (!qr) throw new ApiError('INVALID', 'This is not a Pantan product QR code.');
  if (qr.status === 'VOID') {
    throw new ApiError('INVALID', 'This QR code is no longer valid.', { reason: 'VOID' });
  }
  const kind = kindOf(qr);
  if (kind !== scanner) throw new ApiError('WRONG_CODE_KIND', WRONG_KIND[kind], { kind });
  const sku = db.skus[qr.skuId];
  if (qr.status === 'USED') {
    throw new ApiError('ALREADY_USED', 'This QR code was already used.', {
      usedAt: qr.usedAt,
      byYou: qr.usedBy === actor.uid,
      productName: sku?.name ?? '',
    });
  }
  const points = !sku || !sku.earnsPoints ? 0 : kind === 'BOX' ? (sku.dealerPoints ?? 0) : sku.points;
  if (!sku || !sku.active || points <= 0) {
    throw new ApiError('NOT_ELIGIBLE', 'This product is not part of the rewards program.', {
      productName: sku?.name ?? '',
    });
  }
  return { qr, sku, points };
}

function assertRole(actor: QrActor, scanner: QrKind): void {
  if (actor.role !== SCANNER[scanner].role) throw new ApiError('WRONG_ROLE', SCANNER[scanner].wrongRole);
}

export const QrCodeService = {
  /**
   * Read-only validation of a raw scan or typed code (bare code, dashes optional, or the
   * `PANTAN:P:` payload) for the electrician's product scanner or, with `scanner` 'BOX', the
   * dealer's box scanner. Errors: WRONG_ROLE, INVALID, WRONG_CODE_KIND {kind}, ALREADY_USED
   * {usedAt, byYou, productName}, NOT_ELIGIBLE.
   */
  validate(db: MockDb, raw: string, actor: QrActor, scanner: QrKind = 'PRODUCT'): QrValidation {
    assertRole(actor, scanner);
    const parsed = parseQr(raw);
    if (parsed.kind !== 'PRODUCT') {
      throw new ApiError('INVALID', 'This is not a Pantan product QR code.');
    }
    return check(db, db.qrCodes[parsed.id], actor, scanner);
  },

  /** Same checks by qrId (never trust an earlier validate result; state may have changed). */
  validateById(db: MockDb, qrId: string, actor: QrActor, scanner: QrKind = 'PRODUCT'): QrValidation {
    assertRole(actor, scanner);
    return check(db, db.qrCodes[normaliseCode(qrId)], actor, scanner);
  },

  /**
   * The one UNUSED → USED transition. Re-validates first, inside the same synchronous step as
   * the caller's credit write (the mock's equivalent of one database transaction).
   */
  consume(db: MockDb, qrId: string, actor: QrActor, at: Date, scanner: QrKind = 'PRODUCT'): QrValidation {
    const v = QrCodeService.validateById(db, qrId, actor, scanner);
    v.qr.status = 'USED';
    v.qr.usedBy = actor.uid;
    v.qr.usedAt = at.toISOString();
    return v;
  },

  /** Demo only: the next code of this kind the viewfinder-tap simulation should "scan". */
  peekNextUnused(db: MockDb, kind: QrKind = 'PRODUCT'): QrCodeDoc | undefined {
    return Object.values(db.qrCodes)
      .filter(
        (q) =>
          kindOf(q) === kind &&
          q.status === 'UNUSED' &&
          q.demoOrder !== undefined &&
          db.skus[q.skuId]?.active,
      )
      .sort((a, b) => (a.demoOrder ?? 0) - (b.demoOrder ?? 0))[0];
  },

  /** Both kinds use the product payload, PANTAN:P:<code>. */
  payloadFor(code: string): string {
    return buildQr('PRODUCT', code);
  },
};
