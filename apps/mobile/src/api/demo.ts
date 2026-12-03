import type { FeatureFlag, Role, Session } from './types';

/**
 * Presenter / Demo Panel controls (build spec §12). Mock-only and NOT part of PantanApi:
 * Phase 2 never implements this. Only src/screens/demo imports it, via `demo` from '@/api'.
 * Every method returns a short human message for the panel's toast.
 */
/** 'alreadyUsed' and 'notEligible' apply to the dealer's box scanner ('BOX') too. */
export type NextScanOverride =
  | 'valid'
  | 'alreadyUsed'
  | 'notEligible'
  | 'pausedDealer'
  | 'wrongDistributor'
  | null;

export interface DemoQr {
  label: string;
  sublabel: string;
  payload: string;
}

export interface DemoControls {
  /** Log in as the seeded Nabil / ABC Electricals / PQR Distributors. */
  switchPersona(role: Role): Promise<Session>;

  // Simulate the other party (acts on the current user's newest relevant redemption)
  /** Receiver side: the redeemer taps I Got the Cash on my newest incoming HELD. */
  simulateRedeemerConfirms(): Promise<string>;
  /** Receiver side: the redeemer cancels my newest incoming HELD. */
  simulateRedeemerCancels(): Promise<string>;
  /** Redeemer side: the receiver reports cash given on my latest cancelled redemption. */
  simulateReceiverReports(): Promise<string>;
  /** Admin resolves the newest DISPUTED redemption involving me. */
  resolveDispute(to: 'RECEIVER' | 'REDEEMER'): Promise<string>;
  /** Admin approves the newest PENDING distributor application (issues a DS- ID). */
  approveDistributorApplication(): Promise<string>;
  /** Admin pays / rejects my latest open claim (distributor). */
  payLatestClaim(): Promise<string>;
  rejectLatestClaim(): Promise<string>;

  // Dealer approval (ADR-0013 §2)
  /** Log in as the seeded guest electrician (Bikash Mondal, waiting for ABC Electricals). */
  switchToGuestElectrician(): Promise<Session>;
  /**
   * The dealer approves / rejects the pending request of the guest who is logged in, or else
   * the newest pending request of all.
   */
  simulateDealerApproves(): Promise<string>;
  simulateDealerRejects(): Promise<string>;

  // Feature flags (ADR-0012 §4). The app re-reads them through refreshAppConfig() (hooks/api).
  setFeatureFlag(flag: FeatureFlag, on: boolean): Promise<string>;

  // Time (runs auto-complete and return timers)
  advanceClock(hours: number): Promise<string>;
  resetClock(): Promise<string>;

  // Scanner helpers
  setNextScan(o: NextScanOverride): void;
  getNextScan(): NextScanOverride;
  /**
   * Payload the viewfinder-tap simulation should "scan" next (honours setNextScan). 'PRODUCT' =
   * the electrician's product code (inside the box), 'BOX' = the dealer's box code (on top).
   */
  nextSimulatedScan(expect: 'PRODUCT' | 'BOX' | 'DEALER' | 'DISTRIBUTOR'): Promise<string>;
  demoQrCodes(): Promise<DemoQr[]>;

  // Network
  setSlowNetwork(on: boolean): void;
  getSlowNetwork(): boolean;
  failNextRequest(): void;

  // Data
  resetAll(): Promise<string>;
  exportDb(): Promise<string>;
}
