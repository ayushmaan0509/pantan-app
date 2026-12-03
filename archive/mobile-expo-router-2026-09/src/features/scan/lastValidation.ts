import type { QrValidationSuccess } from './mockQrApi';

/**
 * Hands the validate response from Scan to ScanResult without serialising it into route params.
 * `raw` is kept because POST /claims re-validates from the raw scan, never a client-held id
 * (ADR-0006).
 */
export type LastValidation = QrValidationSuccess & { raw: string };

let lastValidation: LastValidation | null = null;

export function setLastValidation(value: LastValidation) {
  lastValidation = value;
}

export function getLastValidation(): LastValidation | null {
  return lastValidation;
}

export function clearLastValidation() {
  lastValidation = null;
}
