/**
 * MOCK — stand-in for POST /qr-codes/validate (spec/api/openapi.yaml, ADR-0006).
 *
 * The app must never interpret a scanned payload itself: it sends the raw string and branches
 * only on the response. This mock inspects the string solely because it plays the server
 * (QrCodeService.validate). Replace the body with the API call and keep the signature.
 *
 * Mock rule (for QA via manual entry): contains "USED" -> qr_already_used, "OLD" ->
 * product_not_eligible, "BAD" or empty -> not_recognized, anything else -> valid.
 */

export type QrValidationFailureReason = 'qr_already_used' | 'product_not_eligible' | 'not_recognized';

export type ValidatedProduct = {
  id: string;
  name: string;
  variant: string;
  code: string;
  points: number;
  /** Server-computed ₹ value of `points` (ADR-0003) — displayed, never derived in UI. */
  valueInr: number;
  /** Not in the task's product shape; ScanResult's "Purchase Value" row needs a source. */
  purchaseValueInr: number;
};

export type QrValidationSuccess = {
  valid: true;
  qrCode: { id: string; code: string };
  product: ValidatedProduct;
};

export type QrValidationResult =
  | QrValidationSuccess
  | { valid: false; reason: QrValidationFailureReason };

const LATENCY_MS = 600;

export async function validateQrCode(raw: string): Promise<QrValidationResult> {
  await new Promise((resolve) => setTimeout(resolve, LATENCY_MS));

  const value = raw.trim();
  const upper = value.toUpperCase();
  if (upper.includes('USED')) return { valid: false, reason: 'qr_already_used' };
  if (upper.includes('OLD')) return { valid: false, reason: 'product_not_eligible' };
  if (!value || upper.includes('BAD')) return { valid: false, reason: 'not_recognized' };

  return {
    valid: true,
    qrCode: { id: 'QR-0421-7781', code: value },
    product: {
      id: 'PRD-MS16',
      name: 'Pantan Modular Switch',
      variant: '16 A · 1-Way · White',
      code: 'PAN-MS16-0421',
      points: 100,
      valueInr: 100,
      purchaseValueInr: 1000,
    },
  };
}
