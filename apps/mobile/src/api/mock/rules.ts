/**
 * Business rules (build spec §10), as plain functions with no I/O and no clock reads: every
 * function takes `now`/`at` and the state it works on.
 *
 * - `assert*` / `is*` / views only read.
 * - `create*Record`, `transition*`, `credit*`, `processTimers`, `apply*` mutate the `db` object
 *   passed in. Each one is the mock's stand-in for a single Firestore transaction in a Phase 2
 *   Cloud Function (§14.1): validate first, then write, never half-apply.
 *
 * Ledger invariant (tested): for every user, the sum of `points` over their ledger items that
 * count toward the balance (not struck, not a receiver's REDEEM_CANCELLED memo) equals
 * `wallet.available`. Holds, freezes and claims are tracked in the wallet's other buckets.
 */
import { inr, isToday } from '@/utils/format';
import { normaliseCode, parseQr } from '@/utils/qr';

import { ApiError } from '../types';
import type {
  CategoryId,
  ClaimStatus,
  ElectricianRequest,
  FeatureFlag,
  LedgerFilter,
  LedgerItem,
  MyDealer,
  MyDealerRequest,
  MyDistributorRequest,
  NotificationItem,
  Page,
  PartnerRole,
  PartnerSummary,
  PartyRef,
  RedemptionKind,
  RedemptionState,
  Role,
  SignupDetailsCheck,
} from '../types';
import type {
  AppSettings,
  ApplicationDoc,
  ClaimDoc,
  DealerRequestDoc,
  ElectricianRequestDoc,
  LedgerDoc,
  MockDb,
  OfferDoc,
  RedemptionDoc,
  SkuDoc,
  UserDoc,
  WalletDoc,
} from './db';

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

export const addHours = (at: Date | string, hours: number) =>
  new Date(new Date(at).getTime() + hours * HOUR_MS);

const ms = (iso: string) => new Date(iso).getTime();

// ================================================================ accounts (§10.4)

export const normaliseUsername = (u: string) => u.trim().toLowerCase();
/** Lower-case, 3–20 characters, [a-z0-9._]. */
export const isValidUsername = (u: string) => /^[a-z0-9._]{3,20}$/.test(u);

/** Strips spaces, dashes and a leading +91 / 0. */
export function normaliseMobile(raw: string): string {
  let d = raw.replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  else if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return d;
}
/** 10 digits starting 6–9. */
export const isValidMobile = (m: string) => /^[6-9]\d{9}$/.test(m);
/** "At least 8 characters, with a letter and a number." (SignupDetails hint) */
export const isValidPassword = (p: string) => p.length >= 8 && /\d/.test(p) && /[A-Za-z]/.test(p);
export const isValidEmail = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e.trim());
/** 15-character GSTIN: 2-digit state, PAN, entity, Z, checksum. */
export const isValidGstin = (g: string) =>
  /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(g.trim().toUpperCase());

/** An OTP is six digits; the mock rejects 000000 (build spec §9.2 #7). */
export const isAcceptedOtp = (code: string) => /^\d{6}$/.test(code) && code !== '000000';

export function findUserByLogin(db: MockDb, identifier: string): UserDoc | undefined {
  const id = identifier.trim().toLowerCase();
  if (!id) return undefined;
  return Object.values(db.users).find(
    (u) => u.username === id || (!!u.email && u.email.toLowerCase() === id),
  );
}

export const isUsernameTaken = (db: MockDb, username: string) =>
  Object.values(db.users).some((u) => u.username === normaliseUsername(username));

export const isMobileTaken = (db: MockDb, mobile: string) =>
  Object.values(db.users).some((u) => u.mobile === mobile);

export const isEmailTaken = (db: MockDb, email: string, exceptUid?: string) =>
  Object.values(db.users).some(
    (u) => u.uid !== exceptUid && !!u.email && u.email.toLowerCase() === email.trim().toLowerCase(),
  );

export function findUserByPublicId(db: MockDb, publicId: string): UserDoc | undefined {
  return Object.values(db.users).find((u) => u.publicId === publicId);
}

/** Admin approval (§10.4): issues the DS- ID and activates the account. */
export function approveApplication(
  db: MockDb,
  app: ApplicationDoc,
  distributorId: string,
  at: Date,
): UserDoc {
  if (app.status !== 'PENDING') {
    throw new ApiError('INVALID_STATE', `Application ${app.id} is ${app.status}.`, {
      state: app.status,
    });
  }
  const user = db.users[app.uid];
  app.status = 'APPROVED';
  app.reviewedAt = at.toISOString();
  app.reviewedBy = 'demo-admin';
  app.distributorId = distributorId;
  user.status = 'ACTIVE';
  user.publicId = distributorId;
  user.issuedAt = at.toISOString();
  user.takingRedemptions = true;
  return user;
}

// ================================================================ views

/** Electricians are people; dealers and distributors are shown by business name. */
export const displayName = (u: UserDoc) =>
  u.role === 'ELECTRICIAN' ? u.name : (u.businessName ?? u.name);

/** Dealer: "Burrabazar, Kolkata". Distributor and electrician: city. */
export const locationOf = (u: UserDoc) => (u.role === 'DEALER' ? (u.locality ?? u.city) : u.city);

export function toPartnerSummary(u: UserDoc): PartnerSummary {
  return {
    uid: u.uid,
    role: u.role as PartnerRole,
    publicId: u.publicId,
    name: displayName(u),
    ownerName: u.name,
    location: locationOf(u),
    serviceAreas: u.role === 'DISTRIBUTOR' ? (u.serviceAreas ?? []) : undefined,
    takingRedemptions: u.takingRedemptions !== false,
  };
}

export function toPartyRef(u: UserDoc): PartyRef {
  return {
    uid: u.uid,
    role: u.role,
    publicId: u.publicId,
    name: displayName(u),
    mobile: u.role === 'ELECTRICIAN' ? u.mobile : undefined,
    location: locationOf(u),
  };
}

// ================================================================ wallets

export type WalletDelta = Partial<Record<Exclude<keyof WalletDoc, 'updatedAt'>, number>>;

export const zeroWallet = (at: string): WalletDoc => ({
  available: 0,
  onHold: 0,
  frozen: 0,
  inClaims: 0,
  lifetimeEarned: 0,
  updatedAt: at,
});

/** Read-only: the user's wallet, or zeros if they have none yet. */
export const walletOf = (db: MockDb, uid: string): WalletDoc =>
  db.wallets[uid] ?? zeroWallet(db.seededAt);

/** Adds `delta` to the wallet. A bucket going negative is a rules bug, so it throws. */
export function applyWalletDelta(db: MockDb, uid: string, delta: WalletDelta, at: Date): WalletDoc {
  const w = db.wallets[uid] ?? (db.wallets[uid] = zeroWallet(at.toISOString()));
  const next = { ...w };
  for (const [k, v] of Object.entries(delta) as [keyof WalletDelta, number][]) {
    next[k] += v;
    if (next[k] < 0) throw new Error(`Wallet ${uid}.${k} would go negative (${next[k]}).`);
  }
  if (Object.keys(delta).length) next.updatedAt = at.toISOString();
  db.wallets[uid] = next;
  return next;
}

// ================================================================ redemption (§10.2)

export const redemptionKindFor = (role: Role): RedemptionKind | null =>
  role === 'ELECTRICIAN' ? 'E2D' : role === 'DEALER' ? 'D2S' : null;

/** Who a role redeems with: electrician → any dealer, dealer → their distributor. */
export const partnerRoleFor = (role: Role): PartnerRole | null =>
  role === 'ELECTRICIAN' ? 'DEALER' : role === 'DEALER' ? 'DISTRIBUTOR' : null;

/** Electrician 100 (config); dealer and distributor have no minimum (≥ 1). */
export const minRedeemFor = (role: Role, s: AppSettings) =>
  role === 'ELECTRICIAN' ? s.minRedeemElectrician : 1;

/** The states that lock the redeemer's app until the handshake ends (ADR-0014 §1). */
export const OPEN_REDEMPTION_STATES: readonly RedemptionState[] = ['HELD', 'CASH_GIVEN'];
export const isOpenRedemption = (r: { state: RedemptionState }) => OPEN_REDEMPTION_STATES.includes(r.state);

/** The redeemer's one HELD or CASH_GIVEN redemption, if any (one-active rule). */
export const heldRedemptionOf = (db: MockDb, redeemerUid: string) =>
  Object.values(db.redemptions).find((r) => r.redeemerUid === redeemerUid && isOpenRedemption(r));

const notPartnerMessage = (role: PartnerRole) =>
  role === 'DEALER' ? 'This is not a Pantan dealer QR.' : 'This is not a Pantan distributor QR.';

/** Why an account can't be used as a partner now (app.status_reason), or null when ACTIVE. */
export type StatusReason = 'PENDING_APPROVAL' | 'PAUSED' | 'TERMINATED';
export const statusReason = (u: UserDoc): StatusReason | null =>
  u.status === 'PENDING_APPROVAL'
    ? 'PENDING_APPROVAL'
    : u.status === 'BLOCKED'
      ? 'PAUSED'
      : u.status === 'TERMINATED'
        ? 'TERMINATED'
        : null;

/** "This dealer isn't approved yet." / "ABC Electricals's account is paused." (app.not_active_message) */
export function notActiveMessage(who: string, reason: StatusReason | null): string {
  switch (reason) {
    case 'PENDING_APPROVAL':
      return `${who} isn't approved yet.`;
    case 'PAUSED':
      return `${who}'s account is paused.`;
    case 'TERMINATED':
      return `${who}'s account is closed.`;
    default:
      return `${who} is not active.`;
  }
}

/**
 * Partner checks shared by resolvePartnerQr and createRedemption, in order: role and exists
 * (INVALID), active (NOT_ACTIVE, ADR-0014 §3), linked distributor (NOT_LINKED), taking
 * redemptions (PAUSED).
 */
export function assertPartner(
  db: MockDb,
  redeemer: UserDoc,
  partner: UserDoc | undefined,
  expect?: PartnerRole,
): UserDoc {
  const want = partnerRoleFor(redeemer.role);
  if (!want) {
    throw new ApiError('WRONG_ROLE', 'Distributors claim their points from Pantan instead.');
  }
  if (expect && expect !== want) {
    throw new ApiError(
      'WRONG_ROLE',
      want === 'DEALER'
        ? 'Electricians redeem at a dealer counter.'
        : 'Dealers redeem with their distributor.',
    );
  }
  if (!partner || partner.role !== want) {
    throw new ApiError('INVALID', notPartnerMessage(want));
  }
  if (partner.status !== 'ACTIVE') {
    const reason = statusReason(partner);
    throw new ApiError(
      'NOT_ACTIVE',
      `${notActiveMessage(displayName(partner), reason)} ${
        reason === 'TERMINATED'
          ? `Choose another ${want.toLowerCase()}.`
          : "They can't take cash requests right now."
      }`,
      { reason, partner: toPartnerSummary(partner) },
    );
  }
  if (want === 'DISTRIBUTOR' && partner.uid !== redeemer.linkedDistributorUid) {
    const linked = redeemer.linkedDistributorUid
      ? db.users[redeemer.linkedDistributorUid]
      : undefined;
    throw new ApiError(
      'NOT_LINKED',
      linked
        ? `This is not your linked distributor (${displayName(linked)} · ${linked.publicId}).`
        : 'You are not linked to a distributor.',
      { linked: linked ? toPartnerSummary(linked) : null },
    );
  }
  if (partner.takingRedemptions === false) {
    throw new ApiError('PAUSED', `${displayName(partner)} has paused redemptions right now.`, {
      partner: toPartnerSummary(partner),
    });
  }
  return partner;
}

/**
 * Everything createRedemption must re-check (§10.2): partner rules, one HELD/CASH_GIVEN per redeemer
 * (ACTIVE_EXISTS), whole points, the role minimum (BELOW_MIN) and the balance (INSUFFICIENT).
 */
export function assertCanCreateRedemption(
  db: MockDb,
  redeemer: UserDoc,
  partner: UserDoc | undefined,
  points: number,
  s: AppSettings,
): UserDoc {
  const p = assertPartner(db, redeemer, partner);
  const held = heldRedemptionOf(db, redeemer.uid);
  if (held) {
    throw new ApiError('ACTIVE_EXISTS', 'Finish your current redemption first.', {
      redemptionId: held.id,
    });
  }
  if (!Number.isInteger(points)) {
    throw new ApiError('VALIDATION', 'Points must be a whole number.', { field: 'points' });
  }
  const min = minRedeemFor(redeemer.role, s);
  if (points < min) {
    throw new ApiError('BELOW_MIN', `Minimum ${min} points to redeem.`, { min });
  }
  const { available } = walletOf(db, redeemer.uid);
  if (points > available) {
    throw new ApiError('INSUFFICIENT', `You have ${available} points.`, { available });
  }
  return p;
}

/**
 * The cash handshake (ADR-0014 §1) plus the old cancel path, which only redemptions cancelled
 * before ADR-0014 still take (RETURN / REPORT from CANCELLED_RETURNING).
 */
export type RedemptionAction =
  | 'GIVE_CASH'
  | 'DECLINE'
  | 'CANCEL'
  | 'EXPIRE'
  | 'CONFIRM'
  | 'AUTO_COMPLETE'
  | 'NO_CASH'
  | 'RETURN'
  | 'REPORT'
  | 'RESOLVE_RECEIVER'
  | 'RESOLVE_REDEEMER';

/** The state machine (supabase app.transition_redemption). Anything not listed is INVALID_STATE. */
export const REDEMPTION_TRANSITIONS: Record<
  RedemptionAction,
  { from: RedemptionState; to: RedemptionState }
> = {
  GIVE_CASH: { from: 'HELD', to: 'CASH_GIVEN' },
  DECLINE: { from: 'HELD', to: 'RETURNED' },
  CANCEL: { from: 'HELD', to: 'RETURNED' },
  EXPIRE: { from: 'HELD', to: 'RETURNED' },
  CONFIRM: { from: 'CASH_GIVEN', to: 'COMPLETED' },
  AUTO_COMPLETE: { from: 'CASH_GIVEN', to: 'COMPLETED' },
  NO_CASH: { from: 'CASH_GIVEN', to: 'DISPUTED' },
  RETURN: { from: 'CANCELLED_RETURNING', to: 'RETURNED' },
  REPORT: { from: 'CANCELLED_RETURNING', to: 'DISPUTED' },
  RESOLVE_RECEIVER: { from: 'DISPUTED', to: 'RESOLVED_RECEIVER' },
  RESOLVE_REDEEMER: { from: 'DISPUTED', to: 'RESOLVED_REDEEMER' },
};

/** "This redemption is cash given." (lower case, underscores as spaces). */
export const stateMessage = (state: RedemptionState) =>
  `This redemption is ${state.toLowerCase().replace(/_/g, ' ')}.`;

export function nextRedemptionState(
  state: RedemptionState,
  action: RedemptionAction,
): RedemptionState | null {
  const t = REDEMPTION_TRANSITIONS[action];
  return t.from === state ? t.to : null;
}

/**
 * Wallet effect of each event (§10.2). The receiver's balance never moves until the points
 * are theirs (COMPLETED or RESOLVED_RECEIVER).
 */
export function redemptionWalletEffects(
  event: 'CREATE' | RedemptionAction,
  points: number,
): { redeemer: WalletDelta; receiver: WalletDelta } {
  const p = points;
  switch (event) {
    case 'CREATE':
      return { redeemer: { available: -p, onHold: p }, receiver: {} };
    case 'GIVE_CASH':
      return { redeemer: {}, receiver: {} };
    case 'CONFIRM':
    case 'AUTO_COMPLETE':
      return { redeemer: { onHold: -p }, receiver: { available: p, lifetimeEarned: p } };
    case 'DECLINE':
    case 'CANCEL':
    case 'EXPIRE':
    case 'RETURN':
      return { redeemer: { onHold: -p, available: p }, receiver: {} };
    case 'NO_CASH':
    case 'REPORT':
      return { redeemer: { onHold: -p, frozen: p }, receiver: {} };
    case 'RESOLVE_RECEIVER':
      return { redeemer: { frozen: -p }, receiver: { available: p, lifetimeEarned: p } };
    case 'RESOLVE_REDEEMER':
      return { redeemer: { frozen: -p, available: p }, receiver: {} };
  }
}

export interface RedemptionTransition {
  redemptionId: string;
  action: 'CREATE' | RedemptionAction;
  from: RedemptionState | null;
  to: RedemptionState;
  at: string;
}

/** Writes a new HELD redemption (caller has run assertCanCreateRedemption). */
export function createRedemptionRecord(
  db: MockDb,
  p: { id: string; redeemer: UserDoc; receiver: UserDoc; points: number; at: Date },
): RedemptionDoc {
  const kind = redemptionKindFor(p.redeemer.role);
  if (!kind) throw new ApiError('WRONG_ROLE', 'This account cannot redeem with a partner.');
  const r: RedemptionDoc = {
    id: p.id,
    kind,
    redeemerUid: p.redeemer.uid,
    receiverUid: p.receiver.uid,
    points: p.points,
    state: 'HELD',
    createdAt: p.at.toISOString(),
    answerBy: new Date(p.at.getTime() + db.settings.receiverAnswerMinutes * 60_000).toISOString(),
  };
  db.redemptions[r.id] = r;
  const fx = redemptionWalletEffects('CREATE', r.points);
  applyWalletDelta(db, r.redeemerUid, fx.redeemer, p.at);
  syncRedemptionLedger(db, r);
  return r;
}

/** Applies one state-machine step with its timestamps, wallet effects and ledger rows. */
export function transitionRedemption(
  db: MockDb,
  r: RedemptionDoc,
  action: RedemptionAction,
  at: Date,
): RedemptionTransition {
  const to = nextRedemptionState(r.state, action);
  if (!to) throw new ApiError('INVALID_STATE', stateMessage(r.state), { state: r.state });
  const from = r.state;
  const t = at.toISOString();
  const s = db.settings;
  r.state = to;
  switch (action) {
    case 'GIVE_CASH':
      r.cashGivenAt = t;
      r.autoCompleteAt = addHours(at, s.autoCompleteHours).toISOString();
      break;
    case 'DECLINE':
    case 'CANCEL':
    case 'EXPIRE':
      r.returnedAt = t;
      r.returnReason = action === 'DECLINE' ? 'DECLINED' : action === 'CANCEL' ? 'CANCELLED' : 'EXPIRED';
      if (action === 'CANCEL') r.cancelledAt = t;
      break;
    case 'CONFIRM':
    case 'AUTO_COMPLETE':
      r.completedAt = t;
      r.completedBy = action === 'CONFIRM' ? 'REDEEMER' : 'AUTO';
      break;
    case 'NO_CASH':
      r.reportedAt = t;
      r.disputedBy = 'REDEEMER';
      break;
    case 'RETURN':
      r.returnedAt = t;
      r.returnReason = 'CANCELLED';
      break;
    case 'REPORT': {
      r.reportedAt = t;
      r.disputedBy = 'RECEIVER';
      const f = db.fraudFlags[r.redeemerUid] ?? { reportedCancels: 0 };
      db.fraudFlags[r.redeemerUid] = { reportedCancels: f.reportedCancels + 1 };
      break;
    }
    case 'RESOLVE_RECEIVER':
    case 'RESOLVE_REDEEMER':
      r.resolvedAt = t;
      r.resolution = action === 'RESOLVE_RECEIVER' ? 'RECEIVER' : 'REDEEMER';
      break;
  }
  const fx = redemptionWalletEffects(action, r.points);
  applyWalletDelta(db, r.redeemerUid, fx.redeemer, at);
  applyWalletDelta(db, r.receiverUid, fx.receiver, at);
  syncRedemptionLedger(db, r);
  return { redemptionId: r.id, action, from, to, at: t };
}

/**
 * The receiver's report check (§10.2): only CANCELLED_RETURNING, only until reportDeadline.
 * A redemption the timer already returned reads as WINDOW_CLOSED, not INVALID_STATE.
 */
export function assertCanReport(r: RedemptionDoc, at: Date): void {
  if (r.state === 'RETURNED') {
    throw new ApiError('WINDOW_CLOSED', 'Report window closed.');
  }
  if (r.state !== 'CANCELLED_RETURNING') {
    throw new ApiError('INVALID_STATE', stateMessage(r.state), { state: r.state });
  }
  if (!r.reportDeadline || at.getTime() > ms(r.reportDeadline)) {
    throw new ApiError('WINDOW_CLOSED', 'Report window closed.');
  }
}

/** The timer a redemption is waiting on, if it is due at `now`. */
export function dueTimer(
  r: RedemptionDoc,
  now: Date,
): { action: 'EXPIRE' | 'AUTO_COMPLETE' | 'RETURN'; at: Date } | null {
  if (r.state === 'HELD' && r.answerBy && now.getTime() >= ms(r.answerBy)) {
    return { action: 'EXPIRE', at: new Date(r.answerBy) };
  }
  if (r.state === 'CASH_GIVEN' && r.autoCompleteAt && now.getTime() >= ms(r.autoCompleteAt)) {
    return { action: 'AUTO_COMPLETE', at: new Date(r.autoCompleteAt) };
  }
  if (r.state === 'CANCELLED_RETURNING' && r.returnAt && now.getTime() >= ms(r.returnAt)) {
    return { action: 'RETURN', at: new Date(r.returnAt) };
  }
  return null;
}

/**
 * Runs on every API call (§11.3): HELD past answerBy → RETURNED (EXPIRED), CASH_GIVEN past
 * autoCompleteAt → COMPLETED (AUTO), old CANCELLED_RETURNING
 * past returnAt (not reported) → RETURNED. Each transition is stamped with its deadline, as a
 * scheduled Cloud Function would have done. Returns what it did so the caller can notify.
 */
export function processTimers(db: MockDb, now: Date): RedemptionTransition[] {
  const due = Object.values(db.redemptions)
    .map((r) => ({ r, timer: dueTimer(r, now) }))
    .filter((x): x is { r: RedemptionDoc; timer: NonNullable<ReturnType<typeof dueTimer>> } =>
      x.timer !== null,
    )
    .sort((a, b) => a.timer.at.getTime() - b.timer.at.getTime());
  return due.map(({ r, timer }) => transitionRedemption(db, r, timer.action, timer.at));
}

// ================================================================ ledger

type LedgerView = Pick<
  LedgerItem,
  'type' | 'points' | 'title' | 'subtitle' | 'status' | 'struck' | 'icon' | 'createdAt'
>;

/**
 * How a redemption reads in each party's history, for its current state (HTML History,
 * DealerHistory, DistHistory rows). The redeemer always has one REDEEM_DEBIT row whose chip
 * follows the state; the receiver gets a row once the redemption leaves HELD.
 */
export function redemptionLedgerViews(
  r: RedemptionDoc,
  redeemer: UserDoc,
  receiver: UserDoc,
  s: AppSettings,
): { redeemer: LedgerView; receiver: LedgerView | null } {
  const p = r.points;
  const e2d = r.kind === 'E2D';
  const rx = displayName(receiver);
  const from = displayName(redeemer);
  const cash = inr(p);

  const out = (
    title: string,
    subtitle: string,
    status: LedgerItem['status'],
    struck = false,
  ): LedgerView => ({
    type: 'REDEEM_DEBIT',
    points: -p,
    title,
    subtitle,
    status,
    struck,
    icon: 'redeem',
    createdAt: r.createdAt,
  });
  const redeemedTitle = e2d ? 'Reward Redeemed' : `Redeemed with ${rx}`;
  const byRedeemer = r.disputedBy === 'REDEEMER';
  let redeemerView: LedgerView;
  switch (r.state) {
    case 'HELD':
    case 'CASH_GIVEN':
      redeemerView = out(
        redeemedTitle,
        e2d ? `${cash} cash · ${rx}` : `Collecting ${cash} cash · ${r.id}`,
        'collecting',
      );
      break;
    case 'COMPLETED':
    case 'RESOLVED_RECEIVER':
      redeemerView = out(
        redeemedTitle,
        e2d ? `${cash} cash · ${rx}` : `Got ${cash} cash · ${r.id}`,
        'done',
      );
      break;
    case 'CANCELLED_RETURNING':
      redeemerView = out(
        'Redemption Cancelled',
        `${rx} · Cancelled by you · returning in ${s.cancelReturnHours} hrs`,
        'returning',
      );
      break;
    case 'DISPUTED':
      redeemerView = byRedeemer
        ? out(redeemedTitle, `${rx} · Cash not received · under review`, 'review')
        : out(
            'Redemption Cancelled',
            `${rx} · Reported by ${e2d ? 'dealer' : 'distributor'} · under review`,
            'review',
          );
      break;
    case 'RETURNED':
      redeemerView =
        r.returnReason === 'DECLINED'
          ? out('Redemption Declined', `${rx} · Declined · points returned`, 'cancelled', true)
          : r.returnReason === 'EXPIRED'
            ? out('Redemption Expired', `${rx} · No answer · points returned`, 'cancelled', true)
            : out('Redemption Cancelled', `${rx} · Cancelled by you · points returned`, 'cancelled', true);
      break;
    case 'RESOLVED_REDEEMER':
      redeemerView = out(
        'Redemption Cancelled',
        `${rx} · Points returned after review`,
        'cancelled',
        true,
      );
      break;
  }

  const credit = (subtitle: string, createdAt: string): LedgerView => ({
    type: 'REDEEM_CREDIT',
    points: p,
    title: `From ${from}`,
    subtitle,
    status: 'credited',
    struck: false,
    icon: 'earn',
    createdAt,
  });
  // The receiver's cancelled row shows the amount struck through but never counts (memo).
  const memo = (
    subtitle: string,
    status: LedgerItem['status'],
    struck: boolean,
    title = 'Request Cancelled',
  ): LedgerView => ({
    type: 'REDEEM_CANCELLED',
    points: p,
    title,
    subtitle,
    status,
    struck,
    icon: 'earn',
    createdAt: r.cancelledAt ?? r.returnedAt ?? r.reportedAt ?? r.createdAt,
  });
  const cancelledBy = `${from} · Cancelled by ${e2d ? 'electrician' : 'dealer'}`;
  let receiverView: LedgerView | null;
  switch (r.state) {
    case 'HELD':
    case 'CASH_GIVEN':
      receiverView = null;
      break;
    case 'COMPLETED':
      receiverView = credit(`Gave ${cash} cash`, r.completedAt ?? r.createdAt);
      break;
    case 'RESOLVED_RECEIVER':
      receiverView = credit(`Gave ${cash} cash · confirmed by Pantan`, r.resolvedAt ?? r.createdAt);
      break;
    case 'CANCELLED_RETURNING':
      receiverView = memo(cancelledBy, 'cancelled', true);
      break;
    case 'RETURNED':
      receiverView =
        r.returnReason === 'DECLINED'
          ? memo(`${from} · Declined by you`, 'cancelled', true, 'Request Declined')
          : r.returnReason === 'EXPIRED'
            ? memo(`${from} · Not answered in time`, 'cancelled', true, 'Request Expired')
            : memo(cancelledBy, 'cancelled', true);
      break;
    case 'DISPUTED':
      receiverView = byRedeemer
        ? memo(`${from} · Says cash not received`, 'review', false, 'Cash Disputed')
        : memo(`${from} · Reported to Pantan`, 'review', false);
      break;
    case 'RESOLVED_REDEEMER':
      receiverView = memo(
        `${from} · Points returned after review`,
        'cancelled',
        true,
        byRedeemer ? 'Cash Disputed' : 'Request Cancelled',
      );
      break;
  }
  return { redeemer: redeemerView, receiver: receiverView };
}

export const ledgerIdsFor = (redemptionId: string) => ({
  redeemer: `led_${redemptionId}_out`,
  receiver: `led_${redemptionId}_in`,
});

/** Rewrites both parties' ledger rows for a redemption so they reflect its current state. */
export function syncRedemptionLedger(db: MockDb, r: RedemptionDoc): void {
  const redeemer = db.users[r.redeemerUid];
  const receiver = db.users[r.receiverUid];
  const views = redemptionLedgerViews(r, redeemer, receiver, db.settings);
  const lid = ledgerIdsFor(r.id);
  db.ledger[lid.redeemer] = {
    id: lid.redeemer,
    uid: r.redeemerUid,
    refType: 'REDEMPTION',
    refId: r.id,
    ...views.redeemer,
  };
  if (views.receiver) {
    db.ledger[lid.receiver] = {
      id: lid.receiver,
      uid: r.receiverUid,
      refType: 'REDEMPTION',
      refId: r.id,
      ...views.receiver,
    };
  } else {
    delete db.ledger[lid.receiver];
  }
}

/** Whether a ledger row is part of the spendable balance (see the invariant at the top). */
export const countsTowardBalance = (item: LedgerItem) =>
  !item.struck && item.type !== 'REDEEM_CANCELLED';

/** Sum of the balance-counting rows. Equals wallet.available for every user. */
export const ledgerBalance = (db: MockDb, uid: string) =>
  Object.values(db.ledger)
    .filter((l) => l.uid === uid && countsTowardBalance(l))
    .reduce((sum, l) => sum + l.points, 0);

/** EARNED = positive rows, REDEEMED = negative rows (redemption debits and claims). */
export function matchesLedgerFilter(item: LedgerItem, filter: LedgerFilter): boolean {
  if (filter === 'EARNED') return item.points > 0;
  if (filter === 'REDEEMED') return item.points < 0;
  return true;
}

/** Newest first; ties broken by id so pagination is stable. */
export function compareNewestFirst(
  a: { createdAt: string; id: string },
  b: { createdAt: string; id: string },
): number {
  const d = ms(b.createdAt) - ms(a.createdAt);
  if (d !== 0) return d;
  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
}

export function ledgerFor(db: MockDb, uid: string, filter: LedgerFilter): LedgerDoc[] {
  return Object.values(db.ledger)
    .filter((l) => l.uid === uid && matchesLedgerFilter(l, filter))
    .sort(compareNewestFirst);
}

export const LEDGER_PAGE_SIZE = 20;

const encodeCursor = (item: { createdAt: string; id: string }) =>
  encodeURIComponent(`${item.createdAt}|${item.id}`);

function decodeCursor(cursor: string): { createdAt: string; id: string } | null {
  try {
    const [createdAt, id] = decodeURIComponent(cursor).split('|');
    if (!createdAt || !id || Number.isNaN(ms(createdAt))) return null;
    return { createdAt, id };
  } catch {
    return null;
  }
}

/**
 * Keyset pagination over a newest-first list. The cursor names the last item of the previous
 * page, so rows added meanwhile don't shift or duplicate later pages.
 */
export function paginate<T extends { createdAt: string; id: string }>(
  sorted: T[],
  cursor?: string,
  size = LEDGER_PAGE_SIZE,
): Page<T> {
  let start = 0;
  if (cursor) {
    const key = decodeCursor(cursor);
    if (!key) throw new ApiError('VALIDATION', 'Bad page cursor.', { field: 'cursor' });
    start = sorted.findIndex((x) => compareNewestFirst(x, key) > 0);
    if (start < 0) start = sorted.length;
  }
  const items = sorted.slice(start, start + size);
  const more = start + size < sorted.length;
  return { items, nextCursor: more ? encodeCursor(items[items.length - 1]) : undefined };
}

/** Points credited today: scans, bonuses and received redemptions (§8 PointsCard). */
export function todayEarned(db: MockDb, uid: string, now: Date): number {
  return Object.values(db.ledger)
    .filter(
      (l) =>
        l.uid === uid &&
        !l.struck &&
        (l.type === 'SCAN_CREDIT' || l.type === 'BONUS' || l.type === 'REDEEM_CREDIT') &&
        isToday(l.createdAt, now),
    )
    .reduce((sum, l) => sum + l.points, 0);
}

// ================================================================ receiver views

/** IN PROGRESS = HELD and CASH_GIVEN; TODAY / EARLIER by creation day. Each group newest first. */
export function groupIncoming(list: RedemptionDoc[], now: Date) {
  const sorted = [...list].sort(compareNewestFirst);
  const done = sorted.filter((r) => !isOpenRedemption(r));
  return {
    inProgress: sorted.filter(isOpenRedemption),
    today: done.filter((r) => isToday(r.createdAt, now)),
    earlier: done.filter((r) => !isToday(r.createdAt, now)),
  };
}

/** States that count as a redemption at the counter (cancelled, declined, expired ones don't). */
const COUNTED_STATES: RedemptionState[] = ['HELD', 'CASH_GIVEN', 'COMPLETED', 'RESOLVED_RECEIVER'];

/** "Today: 3 redemptions · ₹2,000" (dealer) and "This week: …" (distributor, rolling 7 days). */
export function receiverStats(list: RedemptionDoc[], now: Date) {
  const counted = list.filter((r) => COUNTED_STATES.includes(r.state));
  const today = counted.filter((r) => isToday(r.createdAt, now));
  const week = counted.filter((r) => now.getTime() - ms(r.createdAt) < 7 * DAY_MS);
  const sum = (rs: RedemptionDoc[]) => rs.reduce((a, r) => a + r.points, 0);
  return {
    todayCount: today.length,
    todayAmount: sum(today),
    weekCount: week.length,
    weekAmount: sum(week),
  };
}

// ================================================================ claims (§10.3)

export function assertCanClaim(
  user: UserDoc,
  points: number,
  available: number,
  hasInvoice: boolean,
  requireInvoice: boolean,
): void {
  if (user.role !== 'DISTRIBUTOR') {
    throw new ApiError('WRONG_ROLE', 'Only distributors claim points from Pantan.');
  }
  if (!Number.isInteger(points)) {
    throw new ApiError('VALIDATION', 'Points must be a whole number.', { field: 'points' });
  }
  if (points < 1) throw new ApiError('BELOW_MIN', 'Enter the points to claim.', { min: 1 });
  if (points > available) {
    throw new ApiError('INSUFFICIENT', `You have ${available} points.`, { available });
  }
  if (requireInvoice && !hasInvoice) {
    throw new ApiError('VALIDATION', 'Attach your invoice.', { field: 'invoice' });
  }
}

export type ClaimAction = 'REVIEW' | 'APPROVE' | 'PAY' | 'REJECT';

const OPEN_CLAIM: ClaimStatus[] = ['SUBMITTED', 'UNDER_REVIEW', 'APPROVED'];

/** SUBMITTED → UNDER_REVIEW → APPROVED → PAID, or REJECTED from any open status. */
export const CLAIM_TRANSITIONS: Record<ClaimAction, { from: ClaimStatus[]; to: ClaimStatus }> = {
  REVIEW: { from: ['SUBMITTED'], to: 'UNDER_REVIEW' },
  APPROVE: { from: ['SUBMITTED', 'UNDER_REVIEW'], to: 'APPROVED' },
  PAY: { from: OPEN_CLAIM, to: 'PAID' },
  REJECT: { from: OPEN_CLAIM, to: 'REJECTED' },
};

export const isOpenClaim = (c: ClaimDoc) => OPEN_CLAIM.includes(c.status);

/** Reserve on submit, deduct on PAID, give back on REJECTED. */
export function claimWalletEffects(event: 'CREATE' | ClaimAction, points: number): WalletDelta {
  switch (event) {
    case 'CREATE':
      return { available: -points, inClaims: points };
    case 'PAY':
      return { inClaims: -points };
    case 'REJECT':
      return { inClaims: -points, available: points };
    default:
      return {};
  }
}

export function claimLedgerView(c: ClaimDoc): LedgerView {
  const base = {
    type: 'CLAIM_DEBIT' as const,
    points: -c.points,
    title: 'Claim to Pantan',
    icon: 'claim' as const,
    createdAt: c.createdAt,
    struck: false,
  };
  switch (c.status) {
    case 'SUBMITTED':
    case 'UNDER_REVIEW':
      return { ...base, subtitle: `${c.id} · Under review`, status: 'pending' };
    case 'APPROVED':
      return { ...base, subtitle: `${c.id} · Approved`, status: 'approved' };
    case 'PAID':
      return { ...base, subtitle: `${c.id} · Paid to bank`, status: 'paid' };
    case 'REJECTED':
      return { ...base, subtitle: `${c.id} · Rejected`, status: 'rejected', struck: true };
  }
}

function syncClaimLedger(db: MockDb, c: ClaimDoc): void {
  const id = `led_${c.id}`;
  db.ledger[id] = {
    id,
    uid: c.distributorUid,
    refType: 'CLAIM',
    refId: c.id,
    ...claimLedgerView(c),
  };
}

export function createClaimRecord(
  db: MockDb,
  p: {
    id: string;
    distributorUid: string;
    points: number;
    invoice?: ClaimDoc['invoice'];
    at: Date;
  },
): ClaimDoc {
  const c: ClaimDoc = {
    id: p.id,
    distributorUid: p.distributorUid,
    points: p.points,
    invoice: p.invoice,
    status: 'SUBMITTED',
    createdAt: p.at.toISOString(),
  };
  db.claims[c.id] = c;
  applyWalletDelta(db, c.distributorUid, claimWalletEffects('CREATE', c.points), p.at);
  syncClaimLedger(db, c);
  return c;
}

export function transitionClaim(
  db: MockDb,
  c: ClaimDoc,
  action: ClaimAction,
  at: Date,
  extra: { paymentRef?: string; rejectReason?: string } = {},
): ClaimDoc {
  const t = CLAIM_TRANSITIONS[action];
  if (!t.from.includes(c.status)) {
    throw new ApiError('INVALID_STATE', `Claim ${c.id} is ${c.status.toLowerCase()}.`, {
      state: c.status,
    });
  }
  const iso = at.toISOString();
  c.status = t.to;
  if (action !== 'PAY' || !c.reviewedAt) c.reviewedAt = iso;
  if (action === 'PAY') {
    c.paidAt = iso;
    c.paymentRef = extra.paymentRef;
  }
  if (action === 'REJECT') c.rejectReason = extra.rejectReason;
  applyWalletDelta(db, c.distributorUid, claimWalletEffects(action, c.points), at);
  syncClaimLedger(db, c);
  return c;
}

// ================================================================ scanning, offers (§10.1)

export function isOfferActive(o: OfferDoc, at: Date): boolean {
  const t = at.getTime();
  if (o.startsAt && t < ms(o.startsAt)) return false;
  if (o.endsAt && t >= ms(o.endsAt)) return false;
  return true;
}

const offerCovers = (o: OfferDoc, category: CategoryId) =>
  !o.eligibleCategories || o.eligibleCategories.includes(category);

/** The best active multiplier offer covering the category (e.g. Double Points Week, 2×). */
export function selectMultiplier(
  offers: OfferDoc[],
  category: CategoryId,
  at: Date,
): { factor: number; label: string; offerId: string } | undefined {
  const best = offers
    .filter(
      (o) =>
        o.type === 'MULTIPLIER' &&
        typeof o.multiplier === 'number' &&
        isOfferActive(o, at) &&
        offerCovers(o, category),
    )
    .sort((a, b) => (b.multiplier ?? 1) - (a.multiplier ?? 1))[0];
  if (!best || !best.multiplier || best.multiplier <= 1) return undefined;
  return { factor: best.multiplier, label: best.label ?? best.title, offerId: best.id };
}

export const applyMultiplier = (base: number, m?: { factor: number }) =>
  m ? Math.round(base * m.factor) : base;

/** Credits a scan instantly: +points to available and lifetime, one "Product Reward" row. */
export function creditScan(
  db: MockDb,
  p: {
    uid: string;
    sku: SkuDoc;
    points: number;
    at: Date;
    multiplier?: { factor: number; label: string };
    refId?: string;
    /** Seeded history only: one row standing for several scans ("× 4"). */
    count?: number;
    ledgerId?: string;
  },
): LedgerDoc {
  const parts = [p.sku.name + (p.count && p.count > 1 ? ` × ${p.count}` : '')];
  if (p.multiplier) parts.push(`${p.multiplier.factor}× ${p.multiplier.label}`);
  const id = p.ledgerId ?? `led_scan_${p.refId ?? p.at.getTime()}`;
  const item: LedgerDoc = {
    id,
    uid: p.uid,
    type: 'SCAN_CREDIT',
    points: p.points,
    title: 'Product Reward',
    subtitle: parts.join(' · '),
    status: 'credited',
    struck: false,
    icon: 'earn',
    refType: 'QR',
    refId: p.refId,
    createdAt: p.at.toISOString(),
  };
  db.ledger[id] = item;
  applyWalletDelta(db, p.uid, { available: p.points, lifetimeEarned: p.points }, p.at);
  return item;
}

export function campaignProgress(db: MockDb, offer: OfferDoc, uid: string) {
  const doc = db.campaignProgress[offer.id]?.[uid];
  const goal = offer.goal ?? 0;
  return { current: Math.min(doc?.count ?? 0, goal), goal, bonusCredited: !!doc?.bonusCredited };
}

/**
 * Counts an eligible scan toward every active campaign (§10.1). Reaching the goal credits the
 * bonus once, as its own BONUS row ("Festive Bonus").
 */
export function advanceCampaigns(
  db: MockDb,
  uid: string,
  sku: SkuDoc,
  at: Date,
): { offerId: string; points: number; title: string; goal: number; ledgerItem: LedgerDoc }[] {
  const bonuses: ReturnType<typeof advanceCampaigns> = [];
  for (const o of Object.values(db.offers)) {
    if (o.type !== 'CAMPAIGN' || !o.goal || !o.bonus) continue;
    if (!isOfferActive(o, at) || !offerCovers(o, sku.category)) continue;
    const byUser = (db.campaignProgress[o.id] ??= {});
    const prog = (byUser[uid] ??= { count: 0, bonusCredited: false });
    if (prog.bonusCredited) continue;
    prog.count += 1;
    if (prog.count >= o.goal) {
      prog.bonusCredited = true;
      const title = o.bonusTitle ?? o.title;
      const ledgerItem: LedgerDoc = {
        id: `led_bonus_${o.id}_${uid}`,
        uid,
        type: 'BONUS',
        points: o.bonus,
        title,
        subtitle: `Scanned ${o.goal} eligible products`,
        status: 'credited',
        struck: false,
        icon: 'earn',
        refType: 'OFFER',
        refId: o.id,
        createdAt: at.toISOString(),
      };
      db.ledger[ledgerItem.id] = ledgerItem;
      applyWalletDelta(db, uid, { available: o.bonus, lifetimeEarned: o.bonus }, at);
      bonuses.push({ offerId: o.id, points: o.bonus, title, goal: o.goal, ledgerItem });
    }
  }
  return bonuses;
}

// ================================================================ box codes (ADR-0013 §1)

/**
 * Credits a dealer's box scan instantly: +points to available and lifetime, one "Box scan" row.
 * Offers (multipliers, campaigns) are electrician schemes and never apply here.
 */
export function creditBoxScan(
  db: MockDb,
  p: { uid: string; sku: SkuDoc; points: number; code: string; at: Date },
): LedgerDoc {
  const item: LedgerDoc = {
    id: `led_box_${p.code}`,
    uid: p.uid,
    type: 'SCAN_CREDIT',
    points: p.points,
    title: 'Box scan',
    subtitle: p.sku.name,
    status: 'credited',
    struck: false,
    icon: 'earn',
    refType: 'QR',
    refId: p.code,
    createdAt: p.at.toISOString(),
  };
  db.ledger[item.id] = item;
  applyWalletDelta(db, p.uid, { available: p.points, lifetimeEarned: p.points }, p.at);
  return item;
}

// ================================================================ feature flags (ADR-0012 §4)

/** Unknown or missing flags count as on, so a typo can't switch a feature off. */
export const isFlagOn = (db: MockDb, flag: FeatureFlag) => db.flags?.[flag] !== false;

export function assertFlag(db: MockDb, flag: FeatureFlag | null): void {
  if (flag && !isFlagOn(db, flag)) {
    throw new ApiError('FEATURE_OFF', 'This is paused for now. Please try again later.', { flag });
  }
}

/** Starting a redemption (scanning the partner's QR included) is gated per role. */
export const redeemFlagFor = (role: Role): FeatureFlag | null =>
  role === 'ELECTRICIAN' ? 'redeem_electrician' : role === 'DEALER' ? 'redeem_dealer' : null;

// ================================================================ picture banners (ADR-0012)

/** A banner shows while active and in date: startsAt ≤ now < endsAt (either may be unset). */
export function isBannerShowing(
  b: { active: boolean; startsAt?: string; endsAt?: string },
  at: Date,
): boolean {
  const t = at.getTime();
  return b.active && (!b.startsAt || t >= ms(b.startsAt)) && (!b.endsAt || t < ms(b.endsAt));
}

/**
 * ADR-0020: whether a banner with these roles shows to this role. No roles set means everyone; no
 * role (not signed in) sees only the banners meant for everyone.
 */
export function isBannerForRole(roles: readonly Role[] | undefined, role: Role | null): boolean {
  if (!roles) return true;
  return role ? roles.includes(role) : (['ELECTRICIAN', 'DEALER', 'DISTRIBUTOR'] as const).every((r) => roles.includes(r));
}

// ================================================================ dealer approval (ADR-0013 §2–3)

/**
 * An electrician whose dealer hasn't approved him, or a dealer Pantan hasn't approved yet
 * (ADR-0014 §2, ADR-0025), or one rejected, until he picks another.
 */
export const isGuest = (u: UserDoc) =>
  (u.role === 'ELECTRICIAN' || u.role === 'DEALER') && u.status === 'PENDING_APPROVAL';

/**
 * What every locked operation answers a guest (ADR-0013 §3, ADR-0014 §2). A dealer waits for
 * Pantan since ADR-0025; the reason code is unchanged.
 */
export const guestLockError = (role: Role = 'ELECTRICIAN') =>
  role === 'DEALER'
    ? new ApiError('NOT_ACTIVE', "Pantan hasn't approved your account yet.", {
        reason: 'AWAITING_DISTRIBUTOR_APPROVAL',
      })
    : new ApiError('NOT_ACTIVE', "Your dealer hasn't approved your account yet.", {
        reason: 'AWAITING_DEALER_APPROVAL',
      });

/** public.api's access check for a paused or closed account (ADR-0014 §3). */
export function accountStatusError(u: UserDoc): ApiError | null {
  if (u.status === 'BLOCKED') {
    return new ApiError('UNAUTHENTICATED', 'Your account is paused. Contact Pantan.', { reason: 'PAUSED' });
  }
  if (u.status === 'TERMINATED') {
    return new ApiError('UNAUTHENTICATED', 'This account has been closed.', { reason: 'TERMINATED' });
  }
  return null;
}

const IST_OFFSET_MS = 330 * 60_000;

/** The start of `now`'s day in India (IST, UTC+5:30), when the daily request count resets. */
export const istMidnight = (now: Date) =>
  new Date(Math.floor((now.getTime() + IST_OFFSET_MS) / DAY_MS) * DAY_MS - IST_OFFSET_MS);

/** Requests he may still send today: the daily limit minus those sent since IST midnight. */
export function requestsLeftToday(db: MockDb, electricianUid: string, now: Date): number {
  const since = istMidnight(now).getTime();
  const sent = Object.values(db.electricianRequests).filter(
    (r) => r.electricianUid === electricianUid && ms(r.createdAt) >= since,
  ).length;
  return Math.max(0, db.settings.electricianRequestsPerDay - sent);
}

/** The active dealer a typed ID (DL-xxxx, any case or spacing) or scanned QR names. */
export function findDealer(db: MockDb, raw: string | undefined): UserDoc {
  const s = raw?.trim() ?? '';
  if (!s) throw new ApiError('VALIDATION', "Enter your dealer's ID.", { field: 'dealerId' });
  if (s.length > 200) throw new ApiError('VALIDATION', 'Too long.', { field: 'dealerId', max: 200 });
  const parsed = parseQr(s);
  const d = parsed.kind === 'DEALER' ? findUserByPublicId(db, parsed.id) : undefined;
  if (!d || d.role !== 'DEALER') throw new ApiError('NOT_FOUND', 'No dealer found with this ID.');
  if (d.status !== 'ACTIVE') {
    const reason = statusReason(d);
    throw new ApiError('NOT_ACTIVE', `${notActiveMessage('This dealer', reason)} Choose another dealer.`, {
      reason,
    });
  }
  return d;
}

/**
 * The active distributor a typed DS- ID, a scanned distributor QR or an approved AP- application
 * ID names (app.find_distributor, ADR-0014 §2).
 */
export function findDistributor(db: MockDb, raw: string | undefined): UserDoc {
  const s = raw?.trim() ?? '';
  if (!s) throw new ApiError('VALIDATION', "Enter your distributor's ID.", { field: 'distributorId' });
  if (s.length > 200) throw new ApiError('VALIDATION', 'Too long.', { field: 'distributorId', max: 200 });
  const parsed = parseQr(s);
  let d: UserDoc | undefined;
  if (parsed.kind === 'DISTRIBUTOR') {
    d = findUserByPublicId(db, parsed.id);
  } else {
    const app = db.distributorApplications[normaliseCode(s)];
    if (app) {
      if (app.status !== 'APPROVED' || !app.distributorId) {
        throw new ApiError('NOT_ACTIVE', 'This distributor is not active yet.', { reason: 'PENDING_APPROVAL' });
      }
      d = findUserByPublicId(db, app.distributorId);
    }
  }
  if (!d || d.role !== 'DISTRIBUTOR') throw new ApiError('NOT_FOUND', 'No distributor found with this ID.');
  if (d.status !== 'ACTIVE') {
    const reason = statusReason(d);
    throw new ApiError(
      'NOT_ACTIVE',
      reason === 'PENDING_APPROVAL'
        ? 'This distributor is not active yet.'
        : `${notActiveMessage('This distributor', reason)} Choose another distributor.`,
      { reason },
    );
  }
  return d;
}

/**
 * The two request limits, checked before anything is written: the electrician's requests today
 * (skipped for a sign-up, who has sent none) and the dealer's waiting list (his own pending
 * request to that dealer doesn't count).
 */
export function assertCanRequestDealer(
  db: MockDb,
  electricianUid: string | null,
  dealer: UserDoc,
  now: Date,
): void {
  const s = db.settings;
  if (electricianUid && requestsLeftToday(db, electricianUid, now) <= 0) {
    throw new ApiError(
      'LIMIT_REACHED',
      `You can send ${s.electricianRequestsPerDay} dealer requests a day. Please try again tomorrow.`,
      { reason: 'REQUESTS_PER_DAY', limit: s.electricianRequestsPerDay },
    );
  }
  const waiting = Object.values(db.electricianRequests).filter(
    (r) => r.dealerUid === dealer.uid && r.status === 'PENDING' && r.electricianUid !== electricianUid,
  ).length;
  if (waiting >= s.dealerPendingRequestsMax) {
    throw new ApiError(
      'LIMIT_REACHED',
      `${displayName(dealer)} has too many requests waiting. Choose another dealer or try again later.`,
      { reason: 'DEALER_PENDING', limit: s.dealerPendingRequestsMax },
    );
  }
}

/** Writes a new PENDING request (caller ran assertCanRequestDealer), cancelling his pending one. */
export function openElectricianRequest(
  db: MockDb,
  p: { id: string; electricianUid: string; dealerUid: string; at: Date },
): ElectricianRequestDoc {
  const t = p.at.toISOString();
  for (const r of Object.values(db.electricianRequests)) {
    if (r.electricianUid === p.electricianUid && r.status === 'PENDING') {
      r.status = 'CANCELLED';
      r.decidedAt = t;
    }
  }
  const r: ElectricianRequestDoc = {
    id: p.id,
    electricianUid: p.electricianUid,
    dealerUid: p.dealerUid,
    status: 'PENDING',
    createdAt: t,
  };
  db.electricianRequests[r.id] = r;
  return r;
}

/**
 * Approve or reject a PENDING request. Approving activates the electrician; rejecting leaves him
 * a guest until he picks another dealer. `by` is 'DEALER' or the deciding admin.
 */
export function decideElectricianRequest(
  db: MockDb,
  r: ElectricianRequestDoc,
  approve: boolean,
  reason: string | undefined,
  by: string,
  at: Date,
): ElectricianRequestDoc {
  if (r.status !== 'PENDING') {
    throw new ApiError('INVALID_STATE', `This request is ${r.status.toLowerCase()}.`, {
      state: r.status,
    });
  }
  r.status = approve ? 'APPROVED' : 'REJECTED';
  r.decidedAt = at.toISOString();
  r.decidedBy = by;
  if (approve) delete r.rejectReason;
  else if (reason) r.rejectReason = reason;
  const el = db.users[r.electricianUid];
  if (approve && el?.status === 'PENDING_APPROVAL') el.status = 'ACTIVE';
  return r;
}

/** His PENDING request, else his newest one (get_my_dealer_request). */
export function latestRequestOf(db: MockDb, electricianUid: string): ElectricianRequestDoc | undefined {
  return Object.values(db.electricianRequests)
    .filter((r) => r.electricianUid === electricianUid)
    .sort(
      (a, b) =>
        Number(b.status === 'PENDING') - Number(a.status === 'PENDING') ||
        ms(b.createdAt) - ms(a.createdAt) ||
        (b.decidedAt ? ms(b.decidedAt) : -Infinity) - (a.decidedAt ? ms(a.decidedAt) : -Infinity) ||
        (a.id < b.id ? 1 : a.id > b.id ? -1 : 0),
    )[0];
}

/**
 * A dealer's list: PENDING = every waiting request, oldest first; DECIDED = the newest 50
 * approved or rejected, newest decision first. Cancelled requests never show.
 */
export function dealerRequests(
  db: MockDb,
  dealerUid: string,
  status: 'PENDING' | 'DECIDED',
): ElectricianRequestDoc[] {
  const mine = Object.values(db.electricianRequests).filter((r) => r.dealerUid === dealerUid);
  if (status === 'PENDING') {
    return mine
      .filter((r) => r.status === 'PENDING')
      .sort((a, b) => ms(a.createdAt) - ms(b.createdAt) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      .slice(0, 100);
  }
  return mine
    .filter((r) => r.status === 'APPROVED' || r.status === 'REJECTED')
    .sort((a, b) => ms(b.decidedAt!) - ms(a.decidedAt!) || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0))
    .slice(0, 50);
}

export function myRequestView(db: MockDb, r: ElectricianRequestDoc, now: Date): MyDealerRequest {
  return {
    requestId: r.id,
    status: r.status,
    dealer: toPartnerSummary(db.users[r.dealerUid]),
    requestedAt: r.createdAt,
    decidedAt: r.decidedAt,
    rejectReason: r.rejectReason,
    requestsLeftToday: requestsLeftToday(db, r.electricianUid, now),
  };
}

export function dealerRequestView(db: MockDb, r: ElectricianRequestDoc): ElectricianRequest {
  const e = db.users[r.electricianUid];
  return {
    requestId: r.id,
    status: r.status,
    electrician: {
      uid: e.uid,
      publicId: e.publicId,
      name: e.name,
      mobile: e.mobile,
      city: e.city,
      state: e.state,
      pincode: e.pincode,
    },
    requestedAt: r.createdAt,
    decidedAt: r.decidedAt,
    rejectReason: r.rejectReason,
  };
}

// ================================================================ dealer approval (ADR-0014 §2; Pantan decides, ADR-0025)

/** Distributor requests he may still send today (dealer_requests_per_day, IST day). */
export function dealerRequestsLeftToday(db: MockDb, dealerUid: string, now: Date): number {
  const since = istMidnight(now).getTime();
  const sent = Object.values(db.dealerRequests ?? {}).filter(
    (r) => r.dealerUid === dealerUid && ms(r.createdAt) >= since,
  ).length;
  return Math.max(0, db.settings.dealerRequestsPerDay - sent);
}

/**
 * The two limits, checked before anything is written: the dealer's requests today (skipped for a
 * sign-up) and the requests waiting with that distributor (his own pending one doesn't count),
 * which caps Pantan's queue per distributor.
 */
export function assertCanRequestDistributor(
  db: MockDb,
  dealerUid: string | null,
  distributor: UserDoc,
  now: Date,
): void {
  const s = db.settings;
  if (dealerUid && dealerRequestsLeftToday(db, dealerUid, now) <= 0) {
    throw new ApiError(
      'LIMIT_REACHED',
      `You can send ${s.dealerRequestsPerDay} distributor requests a day. Please try again tomorrow.`,
      { reason: 'REQUESTS_PER_DAY', limit: s.dealerRequestsPerDay },
    );
  }
  const waiting = Object.values(db.dealerRequests ?? {}).filter(
    (r) => r.distributorUid === distributor.uid && r.status === 'PENDING' && r.dealerUid !== dealerUid,
  ).length;
  if (waiting >= s.distributorPendingRequestsMax) {
    throw new ApiError(
      'LIMIT_REACHED',
      `${displayName(distributor)} has too many requests waiting. Choose another distributor or try again later.`,
      { reason: 'DISTRIBUTOR_PENDING', limit: s.distributorPendingRequestsMax },
    );
  }
}

/**
 * Writes a new PENDING request (limits checked), cancelling his pending one, and links the dealer
 * to that distributor (app.open_dealer_request).
 */
export function openDealerRequest(
  db: MockDb,
  p: { id: string; dealerUid: string; distributorUid: string; at: Date },
): DealerRequestDoc {
  const t = p.at.toISOString();
  for (const r of Object.values(db.dealerRequests)) {
    if (r.dealerUid === p.dealerUid && r.status === 'PENDING') {
      r.status = 'CANCELLED';
      r.decidedAt = t;
    }
  }
  const r: DealerRequestDoc = {
    id: p.id,
    dealerUid: p.dealerUid,
    distributorUid: p.distributorUid,
    status: 'PENDING',
    createdAt: t,
  };
  db.dealerRequests[r.id] = r;
  const dealer = db.users[p.dealerUid];
  if (dealer) dealer.linkedDistributorUid = p.distributorUid;
  return r;
}

/**
 * Approve or reject a PENDING request (Pantan's admin; `by` is the admin's email). Approving makes
 * the dealer ACTIVE (a dealer paused while he waited stays paused, and Resume then makes him
 * ACTIVE); rejecting leaves him a guest.
 */
export function decideDealerRequest(
  db: MockDb,
  r: DealerRequestDoc,
  approve: boolean,
  reason: string | undefined,
  by: string,
  at: Date,
): DealerRequestDoc {
  if (r.status !== 'PENDING') {
    throw new ApiError('INVALID_STATE', `This request is ${r.status.toLowerCase()}.`, { state: r.status });
  }
  r.status = approve ? 'APPROVED' : 'REJECTED';
  r.decidedAt = at.toISOString();
  r.decidedBy = by;
  if (approve) delete r.rejectReason;
  else if (reason) r.rejectReason = reason;
  const dealer = db.users[r.dealerUid];
  if (approve && dealer) {
    dealer.linkedDistributorUid = r.distributorUid;
    if (dealer.status === 'PENDING_APPROVAL') dealer.status = 'ACTIVE';
    else if (dealer.status === 'BLOCKED' && dealer.pausedFrom === 'PENDING_APPROVAL') dealer.pausedFrom = 'ACTIVE';
  }
  return r;
}

/** His PENDING request, else his newest one (get_my_distributor_request). */
export function latestDealerRequestOf(db: MockDb, dealerUid: string): DealerRequestDoc | undefined {
  return Object.values(db.dealerRequests ?? {})
    .filter((r) => r.dealerUid === dealerUid)
    .sort(
      (a, b) =>
        Number(b.status === 'PENDING') - Number(a.status === 'PENDING') ||
        ms(b.createdAt) - ms(a.createdAt) ||
        (a.id < b.id ? 1 : a.id > b.id ? -1 : 0),
    )[0];
}

/**
 * The distributor's "My Dealers" (list_my_dealers, ADR-0025): his linked dealers, active or paused
 * (not one paused while still waiting), by shop name, at most 200. `linkedAt` is when his request
 * naming this distributor was approved, else when he signed up.
 */
export function myDealers(db: MockDb, distributorUid: string): MyDealer[] {
  return Object.values(db.users)
    .filter(
      (d) =>
        d.role === 'DEALER' &&
        d.linkedDistributorUid === distributorUid &&
        (d.status === 'ACTIVE' || (d.status === 'BLOCKED' && d.pausedFrom !== 'PENDING_APPROVAL')),
    )
    .map((d): MyDealer => {
      const approved = Object.values(db.dealerRequests ?? {})
        .filter((r) => r.dealerUid === d.uid && r.distributorUid === distributorUid && r.status === 'APPROVED' && r.decidedAt)
        .map((r) => r.decidedAt!)
        .sort()
        .pop();
      return {
        uid: d.uid,
        publicId: d.publicId,
        name: d.name,
        shopName: displayName(d),
        mobile: d.mobile,
        city: d.city,
        state: d.state || undefined,
        status: d.status === 'BLOCKED' ? 'BLOCKED' : 'ACTIVE',
        linkedAt: approved ?? d.createdAt,
      };
    })
    .sort((a, b) => {
      const x = a.shopName.toLowerCase();
      const y = b.shopName.toLowerCase();
      return x < y ? -1 : x > y ? 1 : a.uid < b.uid ? -1 : a.uid > b.uid ? 1 : 0;
    })
    .slice(0, 200);
}

export function myDistributorRequestView(db: MockDb, r: DealerRequestDoc, now: Date): MyDistributorRequest {
  return {
    requestId: r.id,
    status: r.status,
    distributor: toPartnerSummary(db.users[r.distributorUid]),
    requestedAt: r.createdAt,
    decidedAt: r.decidedAt,
    rejectReason: r.rejectReason,
    requestsLeftToday: dealerRequestsLeftToday(db, r.dealerUid, now),
  };
}


// ================================================================ sign-up details check (ADR-0014 §6)

export type SignupDetailsInput = {
  role?: Role;
  mobile?: string;
  username?: string;
  email?: string;
  gstin?: string;
};

/** check_signup_details: a verdict for each field given, with the server's exact messages. */
export function checkSignupDetails(db: MockDb, p: SignupDetailsInput): SignupDetailsCheck {
  if (p.role !== undefined && !['ELECTRICIAN', 'DEALER', 'DISTRIBUTOR'].includes(p.role)) {
    throw new ApiError('VALIDATION', 'Unknown role.', { field: 'role' });
  }
  const fields: SignupDetailsCheck['fields'] = {};
  const bad = (reason: 'INVALID' | 'TAKEN', message: string) => ({ ok: false as const, reason, message });
  if (p.mobile !== undefined) {
    const m = normaliseMobile(p.mobile);
    fields.mobile = !isValidMobile(m)
      ? bad('INVALID', 'Enter a valid 10-digit mobile number.')
      : isMobileTaken(db, m)
        ? bad('TAKEN', 'This mobile number is already registered.')
        : { ok: true, value: m };
  }
  if (p.username !== undefined) {
    const u = normaliseUsername(p.username);
    fields.username = !isValidUsername(u)
      ? bad('INVALID', 'Use 3–20 lower-case letters, numbers, dots or underscores.')
      : isUsernameTaken(db, u)
        ? bad('TAKEN', 'This username is taken.')
        : { ok: true, value: u };
  }
  if (p.email !== undefined) {
    const e = p.email.trim().toLowerCase();
    fields.email = !isValidEmail(e)
      ? bad('INVALID', 'Enter a valid email.')
      : isEmailTaken(db, e)
        ? bad('TAKEN', 'This email is already registered.')
        : { ok: true, value: e };
  }
  if (p.gstin !== undefined) {
    const g = p.gstin.trim().toUpperCase();
    fields.gstin = !g
      ? p.role === 'DISTRIBUTOR'
        ? bad('INVALID', 'Enter your GSTIN.')
        : { ok: true }
      : !isValidGstin(g)
        ? bad('INVALID', 'Enter a valid 15-character GSTIN.')
        : { ok: true, value: g };
  }
  return { ok: Object.values(fields).every((f) => f?.ok), fields };
}

// ================================================================ live alerts (ADR-0014 §5)

/**
 * get_alerts_since: notifications created after `since − 10 s` (since clamped to a day ago),
 * newest first, at most 20. Without `since`, none: the first call only fetches the clock.
 */
export function alertsSince(items: NotificationItem[], since: string | undefined, now: Date): NotificationItem[] {
  if (since === undefined) return [];
  const t = ms(since);
  if (Number.isNaN(t)) throw new ApiError('VALIDATION', 'Enter a valid date.', { field: 'since' });
  const from = Math.max(t, now.getTime() - DAY_MS) - 10_000;
  return items
    .filter((n) => ms(n.createdAt) > from)
    .sort((a, b) => ms(b.createdAt) - ms(a.createdAt))
    .slice(0, 20);
}
