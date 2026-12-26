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
  /** Receiver side: a seeded electrician (dealer) or linked dealer (distributor) asks me for cash. */
  simulateIncomingRequest(): Promise<string>;
  /** Receiver side: the redeemer slides to confirm on my newest incoming CASH_GIVEN. */
  simulateRedeemerConfirms(): Promise<string>;
  /** Receiver side: the redeemer cancels my newest incoming HELD. */
  simulateRedeemerCancels(): Promise<string>;
  /** Receiver side: the redeemer says "I didn't get the cash" on my newest incoming CASH_GIVEN. */
  simulateRedeemerNoCash(): Promise<string>;
  /** Redeemer side: the receiver taps Give cash / Decline on my HELD request (ADR-0014 §1). */
  simulateReceiverAnswers(answer: 'GIVE_CASH' | 'DECLINE'): Promise<string>;
  /** Admin resolves the newest DISPUTED redemption involving me (with a decision message, ADR-0023). */
  resolveDispute(to: 'RECEIVER' | 'REDEEMER'): Promise<string>;
  /** Pantan writes in the newest DISPUTED redemption involving me (ADR-0023). */
  pantanDisputeMessage(): Promise<string>;
  /** Admin approves the newest PENDING distributor application (issues a DS- ID). */
  approveDistributorApplication(): Promise<string>;
  /** Admin pays / rejects my latest open claim (distributor). */
  payLatestClaim(): Promise<string>;
  rejectLatestClaim(): Promise<string>;
  /** Admin delivers / rejects my newest pending gift request, else the newest of all (ADR-0022). */
  deliverLatestGift(): Promise<string>;
  rejectLatestGift(): Promise<string>;

  // Dealer approval (ADR-0013 §2)
  /** Log in as the seeded guest electrician (Bikash Mondal, waiting for ABC Electricals). */
  switchToGuestElectrician(): Promise<Session>;
  /**
   * The dealer approves / rejects the pending request of the guest who is logged in, or else
   * the newest pending request of all.
   */
  simulateDealerApproves(): Promise<string>;
  simulateDealerRejects(): Promise<string>;

  // Dealer approval (ADR-0014 §2): Pantan's admin decides (ADR-0025)
  /** Log in as the seeded guest dealer (Maa Tara Electricals, who chose PQR Distributors). */
  switchToGuestDealer(): Promise<Session>;
  /** Pantan approves / rejects the logged-in guest dealer's request, else the newest. */
  simulatePantanApprovesDealer(): Promise<string>;
  simulatePantanRejectsDealer(): Promise<string>;

  // Paused / closed accounts (ADR-0014 §3)
  /** Pantan pauses or closes the logged-in account (the app then signs out with the message). */
  setMyAccountStatus(action: 'PAUSE' | 'TERMINATE'): Promise<string>;
  /** Undo every pause and close (demo only; a real close is for good). */
  resumeAllAccounts(): Promise<string>;

  // Feature flags (ADR-0012 §4). The app re-reads them through refreshAppConfig() (hooks/api).
  setFeatureFlag(flag: FeatureFlag, on: boolean): Promise<string>;

  // Time (runs expiry, auto-complete and return timers)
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
