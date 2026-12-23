/** A QR batch's On/Off switch (ADR-0014 §7). `active` is new; before it, a batch was on unless voided. */
export function batchOn(b: { active?: boolean; voided: boolean }): boolean {
  return b.active ?? !b.voided;
}
