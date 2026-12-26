/** Public ID formats (build spec §10.4, §9). Random in the mock; Phase 2 generates them server-side. */
const digits = (n: number) => String(Math.floor(Math.random() * 10 ** n)).padStart(n, '0');
const suffix = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

export const ids = {
  /** EL-1xxxx (ADR-0021; was PAN-1xxxx). */
  electrician: () => `EL-1${digits(4)}`,
  dealer: () => `DL-${digits(4)}`,
  distributor: () => `DS-${digits(4)}`,
  application: () => `AP-${digits(5)}`,
  redemptionE2D: () => `RD-${digits(5)}`,
  redemptionD2S: () => `ST-${digits(4)}`,
  claim: () => `CL-${digits(4)}`,
  ticket: () => `T-${digits(4)}`,
  /** A dealer request from an electrician (ADR-0013 §2): ER-123456. */
  electricianRequest: () => `ER-${digits(6)}`,
  /** A dealer's request to his distributor (ADR-0014 §2). */
  dealerRequest: () => `DR-${digits(6)}`,
  uid: () => `u_${suffix()}`,
  doc: (prefix: string) => `${prefix}_${suffix()}`,
};
