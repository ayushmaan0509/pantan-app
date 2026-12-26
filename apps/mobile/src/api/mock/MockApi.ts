/**
 * The Phase 1 mock backend: implements PantanApi (src/api/types.ts) and the Demo Panel controls
 * (src/api/demo.ts) over one shared on-device database (build spec §11.3, §12).
 *
 * Every API call: await the DB load → simulated latency / failure → run due timers (and notify)
 * → do the work → persist if anything changed. Results are deep copies, so screens can never
 * mutate the database through a cached object.
 */
import { ids } from '@/utils/ids';
import { buildQr, normaliseCode, parseQr } from '@/utils/qr';

import type { DemoControls, DemoQr, NextScanOverride } from '../demo';
import {
  ApiError,
  type ApplicationStatus,
  type Banner,
  type Claim,
  type ContentKey,
  type DistributorCard,
  type FeatureFlag,
  type AlertsSince,
  type HomeBanner,
  type IncomingGroups,
  type LedgerItem,
  type MyQr,
  type OfferDetail,
  type OffersFeed,
  type PantanApi,
  type Product,
  type Redemption,
  type Role,
  type Session,
  type UserProfile,
  type Wallet,
} from '../types';
import { createClock } from './clock';
import {
  allFlagsOn,
  MockStore,
  type ClaimDoc,
  type DealerRequestDoc,
  type ElectricianRequestDoc,
  type LedgerDoc,
  type MockDb,
  type RedemptionDoc,
  type SkuDoc,
  type UserDoc,
} from './db';
import { addDecisionMessage, disputeThread, postAdminMessage, postPartyMessage } from './disputes';
import {
  decideGiftRequest,
  giftRequestId,
  giftRequestsOf,
  giftsOverview,
  isGiftRole,
  myGiftRequests,
  redeemGiftRecord,
  toGiftRequest,
} from './gifts';
import { Latency } from './latency';
import {
  approvedNotice,
  bonusNotice,
  boxPointsAddedNotice,
  claimNotices,
  dealerApprovedNotice,
  dealerLinkedNotice,
  dealerRejectedNotice,
  deliver,
  electricianApprovedNotice,
  electricianRejectedNotice,
  electricianRequestNotice,
  giftNotice,
  pointsAddedNotice,
  redemptionNotices,
} from './notifications';
import { QrCodeService } from './qrCodeService';
import {
  accountStatusError,
  advanceCampaigns,
  alertsSince,
  applyMultiplier,
  approveApplication,
  assertCanClaim,
  assertCanCreateRedemption,
  assertCanReport,
  assertCanRequestDealer,
  assertCanRequestDistributor,
  assertFlag,
  assertPartner,
  campaignProgress,
  checkSignupDetails,
  compareNewestFirst,
  createClaimRecord,
  createRedemptionRecord,
  creditBoxScan,
  creditScan,
  dealerRequests,
  dealerRequestView,
  decideDealerRequest,
  decideElectricianRequest,
  displayName,
  findDealer,
  findDistributor,
  findUserByLogin,
  findUserByPublicId,
  groupIncoming,
  guestLockError,
  isAcceptedOtp,
  isBannerForRole,
  isBannerShowing,
  isEmailTaken,
  isFlagOn,
  isGuest,
  isMobileTaken,
  isOpenClaim,
  isOpenRedemption,
  isUsernameTaken,
  isValidEmail,
  isValidGstin,
  isValidMobile,
  isValidPassword,
  isValidUsername,
  latestDealerRequestOf,
  latestRequestOf,
  ledgerFor,
  myDealers,
  myDistributorRequestView,
  myRequestView,
  normaliseMobile,
  normaliseUsername,
  openDealerRequest,
  openElectricianRequest,
  paginate,
  processTimers,
  receiverStats,
  redeemFlagFor,
  selectMultiplier,
  toPartnerSummary,
  toPartyRef,
  todayEarned,
  transitionClaim,
  transitionRedemption,
  walletOf,
  type RedemptionAction,
  type RedemptionTransition,
} from './rules';
import { buildSeed, OFFER_IDS, PERSONA_UID, refreshFromConfig, UID } from './seed';
import { DEMO_CODES, DEMO_STAND_INS } from './seed/catalog';
import { offerRulesText } from './seed/offers';

/** The admin panel's names for the flags (supabase 20261201000013_flags.sql), for demo toasts. */
const FLAG_LABELS: Record<FeatureFlag, string> = {
  signup_electrician: 'Electrician sign-up',
  signup_dealer: 'Dealer sign-up',
  signup_distributor: 'Distributor applications',
  scanning: 'Product scanning',
  redeem_electrician: 'Electrician redemptions',
  redeem_dealer: 'Dealer redemptions',
  distributor_claims: 'Distributor claims',
  offers: 'Offers and banners',
  catalogue: 'Products and PDFs',
  dealer_box_scanning: 'Dealer box scanning',
  electrician_dealer_approval: 'Dealer approves electricians',
  dealer_distributor_approval: 'Pantan approves new dealers',
  gifts: 'Milestone gifts',
};

/** Demo reason when the panel rejects an electrician. */
const DEMO_REJECT_REASON = 'Not a customer of this shop.';
/** Demo reason when Pantan rejects a new dealer (ADR-0025). */
const DEMO_DEALER_REJECT_REASON = 'Shop details could not be verified.';
/** Who decides a dealer request in the demo: Pantan's admin (ADR-0025). */
const DEMO_ADMIN = 'demo-admin';
/** Demo reason when Pantan rejects a gift request. */
const DEMO_GIFT_REJECT_REASON = 'Out of stock this month.';

const clone = <T>(x: T): T => (x === undefined ? x : (JSON.parse(JSON.stringify(x)) as T));

function uniqueId(gen: () => string, exists: (id: string) => boolean): string {
  for (let i = 0; i < 1000; i++) {
    const id = gen();
    if (!exists(id)) return id;
  }
  throw new Error('Could not generate a unique id');
}

/** "Valid 20–30 Sep 2026" / "Valid 29 Oct – 8 Nov 2026" / across years. */
function validRange(startIso: string, endIso: string): string {
  const M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const a = new Date(startIso);
  const b = new Date(endIso);
  if (a.getFullYear() !== b.getFullYear()) {
    return `Valid ${a.getDate()} ${M[a.getMonth()]} ${a.getFullYear()} – ${b.getDate()} ${M[b.getMonth()]} ${b.getFullYear()}`;
  }
  if (a.getMonth() !== b.getMonth()) {
    return `Valid ${a.getDate()} ${M[a.getMonth()]} – ${b.getDate()} ${M[b.getMonth()]} ${b.getFullYear()}`;
  }
  return `Valid ${a.getDate()}–${b.getDate()} ${M[b.getMonth()]} ${b.getFullYear()}`;
}

export interface MockApiHandle {
  api: PantanApi;
  demo: DemoControls;
  now: () => Date;
}

export function createMockApi(): MockApiHandle {
  const store = new MockStore({ seed: buildSeed, onLoad: refreshFromConfig });
  const clock = createClock({
    get: () => (store.loaded ? store.db.demoOffsetMs : 0),
    set: (v) => {
      store.db.demoOffsetMs = v;
      store.markDirty();
    },
  });
  const latency = new Latency();
  let nextScan: NextScanOverride = null;
  /** ADR-0016: FCM token → uid. Not persisted: the app registers again on every start. */
  const pushTokens = new Map<string, string>();

  // ------------------------------------------------------------ plumbing

  /** Runs due timers and notifies both parties of each transition. */
  function tick(db: MockDb, now: Date): RedemptionTransition[] {
    const done = processTimers(db, now);
    if (done.length) {
      for (const t of done) deliver(db, redemptionNotices(db, db.redemptions[t.redemptionId], t.action, t.at));
      store.markDirty();
    }
    return done;
  }

  async function call<T>(fn: (db: MockDb, now: Date) => T, opts: { writes?: boolean } = {}): Promise<T> {
    await store.ready;
    await latency.before();
    const db = store.db;
    const now = clock.now();
    try {
      tick(db, now);
      const out = fn(db, now);
      if (opts.writes) store.markDirty();
      return clone(out);
    } finally {
      await store.flush();
    }
  }

  /** Demo controls: no latency or injected failure, but timers still run. */
  async function demoCall<T>(fn: (db: MockDb, now: Date) => T): Promise<T> {
    await store.ready;
    const db = store.db;
    const now = clock.now();
    try {
      tick(db, now);
      const out = fn(db, now);
      store.markDirty();
      return clone(out);
    } finally {
      await store.flush();
    }
  }

  /** Whoever holds the session, whatever his status (get_session answers paused accounts too). */
  const sessionDoc = (db: MockDb): UserDoc | null => {
    const uid = db.session?.uid;
    const u = uid ? db.users[uid] : undefined;
    // A pending distributor never has a session (he waits for Pantan).
    return u && !(u.status === 'PENDING_APPROVAL' && !isGuest(u)) ? u : null;
  };

  /** The signed-in profile: ACTIVE, or a guest awaiting his dealer / distributor (ADR-0013, ADR-0014). */
  const sessionUser = (db: MockDb): UserDoc | null => {
    const u = sessionDoc(db);
    return u && (u.status === 'ACTIVE' || isGuest(u)) ? u : null;
  };

  /**
   * public.api's access check: signed in, and not paused or closed (UNAUTHENTICATED with
   * meta.reason PAUSED / TERMINATED, ADR-0014 §3).
   */
  const requireSignedIn = (db: MockDb): UserDoc => {
    const u = sessionDoc(db);
    if (!u) throw new ApiError('UNAUTHENTICATED', 'Please log in again.');
    const blocked = accountStatusError(u);
    if (blocked) throw blocked;
    return u;
  };

  const requireRole = (u: UserDoc, roles: Role[]) => {
    if (!roles.includes(u.role)) throw new ApiError('WRONG_ROLE', 'Not available for this account.');
  };

  /**
   * public.api's 'user' access: an ACTIVE profile (of `roles`, if given). A guest gets the
   * NOT_ACTIVE lock (meta.reason AWAITING_DEALER_APPROVAL / AWAITING_DISTRIBUTOR_APPROVAL).
   */
  const requireUser = (db: MockDb, roles?: Role[]): UserDoc => {
    const u = requireSignedIn(db);
    if (isGuest(u)) throw guestLockError(u.role);
    if (roles) requireRole(u, roles);
    return u;
  };

  /** public.api's 'guest' access: an ACTIVE profile or a guest (of `roles`). */
  const requireGuestOrUser = (db: MockDb, roles?: Role[]): UserDoc => {
    const u = requireSignedIn(db);
    if (roles) requireRole(u, roles);
    return u;
  };

  /** One of this dealer's requests by id (any case). */
  const dealerRequestFor = (db: MockDb, dealer: UserDoc, requestId: string): ElectricianRequestDoc => {
    const r = db.electricianRequests[(requestId ?? '').trim().toUpperCase()];
    if (!r || r.dealerUid !== dealer.uid) throw new ApiError('NOT_FOUND', 'Request not found.');
    return r;
  };

  /** Sends a request to `dealer` (limits already checked) and tells him. */
  const requestDealer = (db: MockDb, electrician: UserDoc, dealer: UserDoc, at: Date): ElectricianRequestDoc => {
    const r = openElectricianRequest(db, {
      id: uniqueId(ids.electricianRequest, (x) => !!db.electricianRequests[x]),
      electricianUid: electrician.uid,
      dealerUid: dealer.uid,
      at,
    });
    deliver(db, [electricianRequestNotice(dealer.uid, electrician, at)]);
    return r;
  };

  /**
   * Opens a request naming `distributor` (limits already checked). It waits for Pantan, so nobody
   * is notified (ADR-0025).
   */
  const requestDistributor = (db: MockDb, dealer: UserDoc, distributor: UserDoc, at: Date): DealerRequestDoc =>
    openDealerRequest(db, {
      id: uniqueId(ids.dealerRequest, (x) => !!db.dealerRequests[x]),
      dealerUid: dealer.uid,
      distributorUid: distributor.uid,
      at,
    });

  /**
   * Pantan decides a dealer's request (ADR-0025): the dealer is told either way, and on approval
   * his distributor gets "New Dealer Linked".
   */
  const decideDealer = (db: MockDb, r: DealerRequestDoc, approve: boolean, reason: string | undefined, at: Date) => {
    decideDealerRequest(db, r, approve, reason, DEMO_ADMIN, at);
    deliver(
      db,
      approve
        ? [dealerApprovedNotice(r.dealerUid, db.users[r.distributorUid], at), dealerLinkedNotice(r.distributorUid, db.users[r.dealerUid], at)]
        : [dealerRejectedNotice(r.dealerUid, r.rejectReason, at)],
    );
    return r;
  };

  /** Decides a request, with the electrician's notification. */
  const decideRequest = (db: MockDb, r: ElectricianRequestDoc, approve: boolean, reason: string | undefined, at: Date) => {
    decideElectricianRequest(db, r, approve, reason, 'DEALER', at);
    const dealer = db.users[r.dealerUid];
    deliver(db, [
      approve
        ? electricianApprovedNotice(r.electricianUid, dealer, at)
        : electricianRejectedNotice(r.electricianUid, dealer, r.rejectReason, at),
    ]);
    return r;
  };

  const toSession = (u: UserDoc): Session => ({
    uid: u.uid,
    role: u.role,
    status: u.status,
    publicId: u.publicId,
    displayName: displayName(u),
  });

  const toProfile = (db: MockDb, u: UserDoc): UserProfile => ({
    uid: u.uid,
    role: u.role,
    status: u.status,
    publicId: u.publicId,
    name: u.name,
    businessName: u.businessName,
    username: u.username,
    email: u.email,
    mobile: u.mobile,
    mobileVerified: u.mobileVerified,
    city: u.city,
    state: u.state,
    pincode: u.pincode,
    address: u.address,
    locality: u.locality,
    gstin: u.gstin,
    serviceAreas: u.serviceAreas,
    language: u.language,
    photoUri: u.photoUri,
    linkedDistributor:
      u.linkedDistributorUid && db.users[u.linkedDistributorUid]
        ? toPartnerSummary(db.users[u.linkedDistributorUid])
        : undefined,
    takingRedemptions: u.role === 'ELECTRICIAN' ? undefined : u.takingRedemptions !== false,
    bankLast4: u.bankLast4,
    issuedAt: u.issuedAt,
    applicationId: u.applicationId,
    createdAt: u.createdAt,
  });

  const toWallet = (db: MockDb, uid: string, now: Date): Wallet => {
    const w = walletOf(db, uid);
    return {
      available: w.available,
      onHold: w.onHold,
      frozen: w.frozen,
      inClaims: w.inClaims,
      todayEarned: todayEarned(db, uid, now),
      lifetimeEarned: w.lifetimeEarned,
    };
  };

  const toLedgerItem = ({ uid: _uid, ...item }: LedgerDoc): LedgerItem => item;

  const toRedemption = (db: MockDb, r: RedemptionDoc): Redemption => ({
    id: r.id,
    kind: r.kind,
    redeemer: toPartyRef(db.users[r.redeemerUid]),
    receiver: toPartyRef(db.users[r.receiverUid]),
    points: r.points,
    state: r.state,
    createdAt: r.createdAt,
    answerBy: r.answerBy,
    cashGivenAt: r.cashGivenAt,
    autoCompleteAt: r.autoCompleteAt,
    completedAt: r.completedAt,
    completedBy: r.completedBy,
    cancelledAt: r.cancelledAt,
    returnedAt: r.returnedAt,
    returnReason: r.returnReason,
    disputedBy: r.disputedBy,
    returnAt: r.returnAt,
    reportDeadline: r.reportDeadline,
    reportedAt: r.reportedAt,
    resolvedAt: r.resolvedAt,
    resolution: r.resolution,
  });

  const toClaim = (c: ClaimDoc): Claim => ({
    id: c.id,
    points: c.points,
    amount: c.points * 1,
    invoice: c.invoice ? { name: c.invoice.name, mimeType: c.invoice.mimeType } : undefined,
    status: c.status,
    createdAt: c.createdAt,
    reviewedAt: c.reviewedAt,
    paidAt: c.paidAt,
    paymentRef: c.paymentRef,
    rejectReason: c.rejectReason,
  });

  const toProduct = ({ active: _a, order: _o, dealerPoints: _d, ...p }: SkuDoc): Product => p;

  const redemptionFor = (db: MockDb, u: UserDoc, id: string): RedemptionDoc => {
    const r = db.redemptions[id];
    if (!r || (r.redeemerUid !== u.uid && r.receiverUid !== u.uid)) {
      throw new ApiError('NOT_FOUND', 'Redemption not found.');
    }
    return r;
  };

  /** Applies a redemption transition and delivers its notifications. */
  const act = (db: MockDb, r: RedemptionDoc, action: RedemptionAction, at: Date) => {
    const t = transitionRedemption(db, r, action, at);
    deliver(db, redemptionNotices(db, r, action, t.at));
    return r;
  };

  /** The designed banners (the Offers hero only ever uses these). */
  const banners = (db: MockDb): Banner[] =>
    [...db.banners]
      .sort((a, b) => a.order - b.order)
      .map(({ offerId, heroSubtitle: _h, roles: _r, ...b }) => ({
        ...b,
        endsAt: offerId ? db.offers[offerId]?.endsAt : undefined,
      }));

  /**
   * The Home carousel: designed banners plus picture banners showing now, by order then id. Only
   * those for the caller's role (ADR-0020), as get_home_banners filters server-side.
   */
  const homeBanners = (db: MockDb, now: Date): HomeBanner[] => {
    const role = sessionUser(db)?.role ?? null;
    const designedFor = new Set(db.banners.filter((b) => isBannerForRole(b.roles, role)).map((b) => b.id));
    const pictures = (db.pictureBanners ?? [])
      .filter((b) => isBannerShowing(b, now) && isBannerForRole(b.roles, role))
      .map(({ active: _a, startsAt: _s, endsAt: _e, roles: _r, ...b }) => b);
    return [...banners(db).filter((b) => designedFor.has(b.id)), ...pictures].sort(
      (a, b) => a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    );
  };

  const assertSignup = (db: MockDb, p: { name: string; mobile: string; username: string; email?: string; password: string; verificationToken: string }) => {
    if (!p.name?.trim()) throw new ApiError('VALIDATION', 'Enter your name.', { field: 'name' });
    const mobile = normaliseMobile(p.mobile);
    if (!isValidMobile(mobile)) throw new ApiError('VALIDATION', 'Enter a valid 10-digit mobile number.', { field: 'mobile' });
    const username = normaliseUsername(p.username);
    if (!isValidUsername(username)) {
      throw new ApiError('VALIDATION', 'Use 3–20 lower-case letters, numbers, dots or underscores.', { field: 'username' });
    }
    if (isUsernameTaken(db, username)) throw new ApiError('USERNAME_TAKEN', 'This username is taken.');
    if (isMobileTaken(db, mobile)) throw new ApiError('MOBILE_TAKEN', 'This mobile number is already registered.');
    const email = p.email?.trim() || undefined;
    if (email && !isValidEmail(email)) throw new ApiError('VALIDATION', 'Enter a valid email.', { field: 'email' });
    if (email && isEmailTaken(db, email)) {
      throw new ApiError('VALIDATION', 'This email is already registered.', { field: 'email', reason: 'taken' });
    }
    if (!isValidPassword(p.password)) {
      throw new ApiError('VALIDATION', 'At least 8 characters, with a letter and a number.', { field: 'password' });
    }
    const token = db.otpTokens[p.verificationToken];
    if (!token || token.mobile !== mobile) {
      throw new ApiError('VALIDATION', 'Verify your mobile number first.', { field: 'verificationToken' });
    }
    return { mobile, username, email };
  };

  const newUser = (db: MockDb, base: Omit<UserDoc, 'uid' | 'createdAt' | 'mobileVerified' | 'status'> & { status?: UserDoc['status'] }, password: string, token: string, now: Date): UserDoc => {
    const uid = uniqueId(ids.uid, (id) => !!db.users[id]);
    const u: UserDoc = { ...base, uid, status: base.status ?? 'ACTIVE', mobileVerified: true, createdAt: now.toISOString() };
    db.users[uid] = u;
    db.auth[uid] = { password };
    db.wallets[uid] = { available: 0, onHold: 0, frozen: 0, inClaims: 0, lifetimeEarned: 0, updatedAt: now.toISOString() };
    db.notifications[uid] = [];
    delete db.otpTokens[token];
    return u;
  };

  const publicIdTaken = (db: MockDb) => (id: string) => !!findUserByPublicId(db, id);

  const applicationStatus = (db: MockDb, applicationId: string): ApplicationStatus => {
    const app = db.distributorApplications[applicationId.trim().toUpperCase()];
    if (!app) throw new ApiError('NOT_FOUND', 'No application found with this ID.');
    const u = db.users[app.uid];
    return {
      status: app.status,
      applicationId: app.id,
      companyName: u.businessName ?? u.name,
      ownerName: u.name,
      serviceAreas: u.serviceAreas ?? [],
      distributorId: app.status === 'APPROVED' ? app.distributorId : undefined,
      issuedAt: app.status === 'APPROVED' ? u.issuedAt : undefined,
    };
  };

  // ------------------------------------------------------------ the API

  const api: PantanApi = {
    // ---- app config (ADR-0012 §4): every flag, before sign-in too
    getAppConfig: () => call((db) => ({ flags: { ...allFlagsOn(), ...db.flags } })),

    // ---- session & auth
    // A paused or closed account still gets its session back, with that status (ADR-0014 §3).
    getSession: () =>
      call((db) => {
        const u = sessionDoc(db);
        return u ? toSession(u) : null;
      }),

    login: ({ role, identifier, password }) =>
      call((db) => {
        const u = findUserByLogin(db, identifier);
        const stored = u ? db.auth[u.uid]?.password : undefined;
        const ok = !!u && !!password && (stored !== undefined ? stored === password : !!u.seeded);
        if (!u || !ok) throw new ApiError('INVALID_CREDENTIALS', 'Incorrect username or password.');
        if (u.role !== role) {
          throw new ApiError('ROLE_MISMATCH', `This account is registered as a ${u.role.charAt(0) + u.role.slice(1).toLowerCase()}.`, { actualRole: u.role });
        }
        // An electrician awaiting his dealer signs in as a guest (ADR-0013 §3); a distributor waits.
        if (u.status === 'PENDING_APPROVAL' && !isGuest(u)) {
          throw new ApiError('PENDING_APPROVAL', 'Your account is waiting for approval.', { applicationId: u.applicationId ?? u.publicId });
        }
        // Paused or closed by Pantan (ADR-0014 §3): no session.
        if (u.status === 'BLOCKED') throw new ApiError('NOT_ACTIVE', 'Your account is paused. Contact Pantan.', { reason: 'PAUSED' });
        if (u.status === 'TERMINATED') throw new ApiError('NOT_ACTIVE', 'This account has been closed.', { reason: 'TERMINATED' });
        db.session = { uid: u.uid };
        return toSession(u);
      }, { writes: true }),

    logout: () =>
      call((db) => {
        db.session = null;
      }, { writes: true }),

    requestPasswordReset: (email) =>
      call(() => {
        if (!isValidEmail(email)) throw new ApiError('VALIDATION', 'Enter a valid email.', { field: 'email' });
        // Like Firebase Auth, never reveal whether the email is registered.
      }),

    sendSignupOtp: (target) =>
      call((db) => {
        const mobile = normaliseMobile(target.mobile);
        if (!isValidMobile(mobile)) throw new ApiError('VALIDATION', 'Enter a valid 10-digit mobile number.', { field: 'mobile' });
        if (isMobileTaken(db, mobile)) throw new ApiError('MOBILE_TAKEN', 'This mobile number is already registered.');
        if (target.channel === 'email') {
          const email = target.email?.trim() ?? '';
          if (!isValidEmail(email)) throw new ApiError('VALIDATION', 'Enter a valid email.', { field: 'email' });
          if (isEmailTaken(db, email)) {
            throw new ApiError('VALIDATION', 'This email is already registered.', { field: 'email', reason: 'taken' });
          }
        }
        return { resendInSec: 30 };
      }),

    verifySignupOtp: (target, code) =>
      call((db, now) => {
        const mobile = normaliseMobile(target.mobile);
        if (!isValidMobile(mobile)) throw new ApiError('VALIDATION', 'Enter a valid 10-digit mobile number.', { field: 'mobile' });
        if (!isAcceptedOtp(code.trim())) throw new ApiError('WRONG_CODE', 'Wrong code. Try again.');
        const token = uniqueId(() => ids.doc('otp'), (id) => !!db.otpTokens[id]);
        db.otpTokens[token] = { mobile, createdAt: now.toISOString() };
        return { verificationToken: token };
      }, { writes: true }),

    isUsernameAvailable: (username) => call((db) => !isUsernameTaken(db, username)),

    checkSignupDetails: (p) => call((db) => checkSignupDetails(db, p)),

    registerElectrician: (p) =>
      call((db, now) => {
        assertFlag(db, 'signup_electrician');
        const v = assertSignup(db, p);
        // ADR-0013 §2: with dealer approval on, he names his dealer and starts as a guest. Every
        // check runs before anything is written, so a refused sign-up creates nothing.
        const dealer = isFlagOn(db, 'electrician_dealer_approval') ? findDealer(db, p.dealerId) : undefined;
        if (dealer) assertCanRequestDealer(db, null, dealer, now);
        const u = newUser(db, {
          role: 'ELECTRICIAN',
          status: dealer ? 'PENDING_APPROVAL' : 'ACTIVE',
          name: p.name.trim(),
          username: v.username,
          email: v.email,
          mobile: v.mobile,
          publicId: uniqueId(ids.electrician, publicIdTaken(db)),
          city: p.city.trim(),
          state: p.state,
          pincode: p.pincode.trim(),
          language: p.language,
        }, p.password, p.verificationToken, now);
        if (dealer) requestDealer(db, u, dealer, now);
        db.session = { uid: u.uid };
        return toSession(u);
      }, { writes: true }),

    lookupDealer: (dealerId) => call((db) => toPartnerSummary(findDealer(db, dealerId))),

    lookupDistributor: (distributorId) => call((db) => toPartnerSummary(findDistributor(db, distributorId))),

    registerDealer: (p) =>
      call((db, now) => {
        assertFlag(db, 'signup_dealer');
        const v = assertSignup(db, p);
        if (!p.shopName?.trim()) throw new ApiError('VALIDATION', 'Enter your shop name.', { field: 'shopName' });
        const gstin = p.gstin?.trim().toUpperCase() || undefined;
        if (gstin && !isValidGstin(gstin)) throw new ApiError('VALIDATION', 'Enter a valid 15-character GSTIN.', { field: 'gstin' });
        // ADR-0014 §2: with approval on, he starts as a guest, linked to his distributor, until
        // Pantan approves him (ADR-0025). Every check runs before anything is written.
        const dist = findDistributor(db, p.distributorId);
        const approval = isFlagOn(db, 'dealer_distributor_approval');
        if (approval) assertCanRequestDistributor(db, null, dist, now);
        const u = newUser(db, {
          role: 'DEALER',
          status: approval ? 'PENDING_APPROVAL' : 'ACTIVE',
          name: p.name.trim(),
          businessName: p.shopName.trim(),
          username: v.username,
          email: v.email,
          mobile: v.mobile,
          publicId: uniqueId(ids.dealer, publicIdTaken(db)),
          address: p.address.trim(),
          locality: p.city.trim(),
          city: p.city.trim(),
          state: p.state,
          pincode: p.pincode.trim(),
          gstin,
          language: 'en',
          linkedDistributorUid: dist.uid,
          takingRedemptions: true,
        }, p.password, p.verificationToken, now);
        if (approval) requestDistributor(db, u, dist, now);
        db.session = { uid: u.uid };
        return toSession(u);
      }, { writes: true }),

    registerDistributor: (p) =>
      call((db, now) => {
        assertFlag(db, 'signup_distributor');
        const v = assertSignup(db, p);
        if (!p.companyName?.trim()) throw new ApiError('VALIDATION', 'Enter your company name.', { field: 'companyName' });
        const gstin = p.gstin?.trim().toUpperCase() ?? '';
        if (!isValidGstin(gstin)) throw new ApiError('VALIDATION', 'Enter a valid 15-character GSTIN.', { field: 'gstin' });
        const areas = (p.serviceAreas ?? []).map((a) => a.trim()).filter(Boolean);
        if (!areas.length) throw new ApiError('VALIDATION', 'Add at least one district.', { field: 'serviceAreas' });
        const applicationId = uniqueId(ids.application, (id) => !!db.distributorApplications[id]);
        const u = newUser(db, {
          role: 'DISTRIBUTOR',
          status: 'PENDING_APPROVAL',
          name: p.name.trim(),
          businessName: p.companyName.trim(),
          username: v.username,
          email: v.email,
          mobile: v.mobile,
          publicId: applicationId,
          applicationId,
          address: p.address.trim(),
          city: p.city.trim(),
          state: p.state,
          pincode: p.pincode.trim(),
          gstin,
          serviceAreas: areas,
          language: 'en',
        }, p.password, p.verificationToken, now);
        db.distributorApplications[applicationId] = { id: applicationId, uid: u.uid, status: 'PENDING', submittedAt: now.toISOString() };
        return { applicationId };
      }, { writes: true }),

    getApplicationStatus: (applicationId) => call((db) => applicationStatus(db, applicationId)),

    activateApprovedDistributor: (applicationId) =>
      call((db) => {
        const st = applicationStatus(db, applicationId);
        if (st.status === 'PENDING') throw new ApiError('PENDING_APPROVAL', 'Still under review.', { applicationId: st.applicationId });
        if (st.status === 'REJECTED') throw new ApiError('NOT_ACTIVE', 'This application was not approved.');
        const u = db.users[db.distributorApplications[st.applicationId].uid];
        db.session = { uid: u.uid };
        return toSession(u);
      }, { writes: true }),

    // ---- profile (open to a guest electrician too)
    getMe: () => call((db) => toProfile(db, requireGuestOrUser(db))),

    updateProfile: (p) =>
      call((db) => {
        const u = requireGuestOrUser(db);
        if (p.name !== undefined) {
          if (!p.name.trim()) throw new ApiError('VALIDATION', 'Enter your name.', { field: 'name' });
          u.name = p.name.trim();
        }
        if (p.email !== undefined) {
          const email = p.email.trim();
          if (email && !isValidEmail(email)) throw new ApiError('VALIDATION', 'Enter a valid email.', { field: 'email' });
          if (email && isEmailTaken(db, email, u.uid)) {
            throw new ApiError('VALIDATION', 'This email is already registered.', { field: 'email', reason: 'taken' });
          }
          u.email = email || undefined;
        }
        if (p.pincode !== undefined) u.pincode = p.pincode.trim();
        if (p.city !== undefined) u.city = p.city.trim();
        if (p.state !== undefined) u.state = p.state;
        if (p.photoUri !== undefined) u.photoUri = p.photoUri;
        if (p.language !== undefined) u.language = p.language;
        return toProfile(db, u);
      }, { writes: true }),

    // ---- dealer approval, electrician side (ADR-0013 §2)
    getMyDealerRequest: () =>
      call((db, now) => {
        const u = requireGuestOrUser(db, ['ELECTRICIAN']);
        const r = latestRequestOf(db, u.uid);
        return r ? myRequestView(db, r, now) : null;
      }),

    changeDealer: (dealerId) =>
      call((db, now) => {
        const u = requireGuestOrUser(db, ['ELECTRICIAN']);
        if (u.status !== 'PENDING_APPROVAL') {
          throw new ApiError('INVALID_STATE', 'Your account is already active.', { state: 'ACTIVE' });
        }
        const dealer = findDealer(db, dealerId);
        const waiting = Object.values(db.electricianRequests).some(
          (r) => r.electricianUid === u.uid && r.dealerUid === dealer.uid && r.status === 'PENDING',
        );
        if (waiting) throw new ApiError('INVALID_STATE', "You're already waiting for this dealer.", { state: 'PENDING' });
        assertCanRequestDealer(db, u.uid, dealer, now);
        return myRequestView(db, requestDealer(db, u, dealer, now), now);
      }, { writes: true }),

    // ---- dealer approval (ADR-0014 §2): Pantan decides (ADR-0025)
    getMyDistributorRequest: () =>
      call((db, now) => {
        const u = requireGuestOrUser(db, ['DEALER']);
        const r = latestDealerRequestOf(db, u.uid);
        return r ? myDistributorRequestView(db, r, now) : null;
      }),

    changeDistributor: (distributorId) =>
      call((db, now) => {
        const u = requireGuestOrUser(db, ['DEALER']);
        if (u.status !== 'PENDING_APPROVAL') {
          throw new ApiError('INVALID_STATE', 'Your account is already active.', { state: 'ACTIVE' });
        }
        const dist = findDistributor(db, distributorId);
        const waiting = Object.values(db.dealerRequests).some(
          (r) => r.dealerUid === u.uid && r.distributorUid === dist.uid && r.status === 'PENDING',
        );
        if (waiting) throw new ApiError('INVALID_STATE', "You're already waiting for this distributor.", { state: 'PENDING' });
        assertCanRequestDistributor(db, u.uid, dist, now);
        return myDistributorRequestView(db, requestDistributor(db, u, dist, now), now);
      }, { writes: true }),

    listMyDealers: () => call((db) => myDealers(db, requireUser(db, ['DISTRIBUTOR']).uid)),

    // ---- dealer approval, dealer side
    listElectricianRequests: (status) =>
      call((db) => {
        const u = requireUser(db, ['DEALER']);
        const s = status ?? 'PENDING';
        if (s !== 'PENDING' && s !== 'DECIDED') throw new ApiError('VALIDATION', 'Unknown status.', { field: 'status' });
        return dealerRequests(db, u.uid, s).map((r) => dealerRequestView(db, r));
      }),

    approveElectrician: (requestId) =>
      call((db, now) => {
        const u = requireUser(db, ['DEALER']);
        return dealerRequestView(db, decideRequest(db, dealerRequestFor(db, u, requestId), true, undefined, now));
      }, { writes: true }),

    rejectElectrician: (requestId, reason) =>
      call((db, now) => {
        const u = requireUser(db, ['DEALER']);
        const r = dealerRequestFor(db, u, requestId);
        const why = reason?.trim() || undefined;
        if (why && why.length > 300) throw new ApiError('VALIDATION', 'Too long.', { field: 'reason', max: 300 });
        return dealerRequestView(db, decideRequest(db, r, false, why, now));
      }, { writes: true }),

    // ---- wallet & ledger
    getWallet: () => call((db, now) => toWallet(db, requireUser(db).uid, now)),

    getLedger: ({ filter, cursor }) =>
      call((db) => {
        const u = requireUser(db);
        const page = paginate(ledgerFor(db, u.uid, filter), cursor);
        return { items: page.items.map(toLedgerItem), nextCursor: page.nextCursor };
      }),

    // ---- milestone gifts (ADR-0022): electricians and dealers; guests may look
    listGifts: () =>
      call((db) => {
        const u = requireGuestOrUser(db, ['ELECTRICIAN', 'DEALER']);
        return giftsOverview(db, u.uid, isGiftRole(u.role) ? u.role : 'ELECTRICIAN');
      }),

    redeemGift: (giftId) =>
      call((db, now) => {
        const u = requireUser(db, ['ELECTRICIAN', 'DEALER']);
        assertFlag(db, 'gifts');
        const r = redeemGiftRecord(db, {
          id: uniqueId(giftRequestId, (x) => !!giftRequestsOf(db)[x]),
          uid: u.uid,
          role: isGiftRole(u.role) ? u.role : 'ELECTRICIAN',
          giftId,
          at: now,
        });
        return { request: toGiftRequest(db, r), wallet: toWallet(db, u.uid, now) };
      }, { writes: true }),

    listMyGiftRequests: () =>
      call((db) => {
        const u = requireGuestOrUser(db, ['ELECTRICIAN', 'DEALER']);
        return myGiftRequests(db, u.uid).map((r) => toGiftRequest(db, r));
      }),

    // ---- product scan (QrCodeService is the only QR validator, ADR-0006)
    verifyProductCode: (codeOrPayload) =>
      call((db, now) => {
        const u = requireUser(db, ['ELECTRICIAN']);
        assertFlag(db, 'scanning');
        const { qr, sku } = QrCodeService.validate(db, codeOrPayload, u);
        const m = selectMultiplier(Object.values(db.offers), sku.category, now);
        return {
          qrId: qr.id,
          code: qr.code,
          product: toProduct(sku),
          points: applyMultiplier(sku.points, m),
          basePoints: sku.points,
          multiplier: m,
        };
      }),

    claimProductPoints: (qrId) =>
      call((db, now) => {
        const u = requireUser(db, ['ELECTRICIAN']);
        assertFlag(db, 'scanning');
        const { qr, sku } = QrCodeService.consume(db, qrId, u, now);
        const m = selectMultiplier(Object.values(db.offers), sku.category, now);
        const points = applyMultiplier(sku.points, m);
        const ledgerItem = creditScan(db, { uid: u.uid, sku, points, at: now, multiplier: m, refId: qr.id });
        const notices = [pointsAddedNotice(u.uid, points, sku.name, now)];
        const bonuses = advanceCampaigns(db, u.uid, sku, now);
        for (const b of bonuses) notices.push(bonusNotice(u.uid, b.points, b.title, b.goal, now));
        deliver(db, notices);
        return {
          credited: points,
          wallet: toWallet(db, u.uid, now),
          ledgerItem: toLedgerItem(ledgerItem),
          product: toProduct(sku),
          bonus: bonuses[0] ? { points: bonuses[0].points, title: bonuses[0].title } : undefined,
        };
      }, { writes: true }),

    // ---- box scan (dealer, ADR-0013 §1): the dealer's points, no offers
    verifyBoxCode: (codeOrPayload) =>
      call((db) => {
        const u = requireUser(db, ['DEALER']);
        assertFlag(db, 'dealer_box_scanning');
        const { qr, sku, points } = QrCodeService.validate(db, codeOrPayload, u, 'BOX');
        return { qrId: qr.id, code: qr.code, product: toProduct(sku), points, basePoints: points };
      }),

    claimBoxPoints: (qrId) =>
      call((db, now) => {
        const u = requireUser(db, ['DEALER']);
        assertFlag(db, 'dealer_box_scanning');
        const { qr, sku, points } = QrCodeService.consume(db, qrId, u, now, 'BOX');
        const ledgerItem = creditBoxScan(db, { uid: u.uid, sku, points, code: qr.code, at: now });
        deliver(db, [boxPointsAddedNotice(u.uid, points, sku.name, now)]);
        return {
          credited: points,
          wallet: toWallet(db, u.uid, now),
          ledgerItem: toLedgerItem(ledgerItem),
          product: toProduct(sku),
        };
      }, { writes: true }),

    // ---- redemption, redeemer side (starting one is gated per role: redeem_electrician / _dealer)
    resolvePartnerQr: (payload, expect) =>
      call((db) => {
        const u = requireUser(db);
        assertFlag(db, redeemFlagFor(u.role));
        const parsed = parseQr(payload);
        if (parsed.kind !== expect) {
          throw new ApiError('INVALID', expect === 'DEALER' ? 'This is not a Pantan dealer QR.' : 'This is not a Pantan distributor QR.');
        }
        return toPartnerSummary(assertPartner(db, u, findUserByPublicId(db, parsed.id), expect));
      }),

    createRedemption: ({ partnerId, points }) =>
      call((db, now) => {
        const u = requireUser(db);
        assertFlag(db, redeemFlagFor(u.role));
        const partner = db.users[partnerId] ?? findUserByPublicId(db, normaliseCode(partnerId));
        assertCanCreateRedemption(db, u, partner, points, db.settings);
        const id = u.role === 'ELECTRICIAN'
          ? uniqueId(ids.redemptionE2D, (x) => !!db.redemptions[x])
          : uniqueId(ids.redemptionD2S, (x) => !!db.redemptions[x]);
        const r = createRedemptionRecord(db, { id, redeemer: u, receiver: partner!, points, at: now });
        deliver(db, redemptionNotices(db, r, 'CREATE', now));
        return toRedemption(db, r);
      }, { writes: true }),

    getRedemption: (id) => call((db) => toRedemption(db, redemptionFor(db, requireUser(db), id))),

    // HELD / CASH_GIVEN first (they lock the app, ADR-0014 §1); else the newest old-path
    // CANCELLED_RETURNING or DISPUTED, which don't.
    getActiveRedemption: () =>
      call((db) => {
        const u = requireUser(db);
        const mine = Object.values(db.redemptions).filter((x) => x.redeemerUid === u.uid).sort(compareNewestFirst);
        const r = mine.find(isOpenRedemption) ?? mine.find((x) => x.state === 'CANCELLED_RETURNING' || x.state === 'DISPUTED');
        return r ? toRedemption(db, r) : null;
      }),

    // The slide: CASH_GIVEN → COMPLETED.
    confirmCashReceived: (id) =>
      call((db, now) => {
        const u = requireUser(db);
        const r = redemptionFor(db, u, id);
        if (r.redeemerUid !== u.uid) throw new ApiError('INVALID_STATE', 'Only the person redeeming confirms the cash.', { reason: 'NOT_REDEEMER' });
        if (r.state === 'COMPLETED') return toRedemption(db, r); // e.g. auto-completed a moment ago
        if (r.state === 'HELD') {
          throw new ApiError('INVALID_STATE', `Wait for ${displayName(db.users[r.receiverUid])} to give the cash.`, {
            state: 'HELD',
            reason: 'WAITING_FOR_RECEIVER',
          });
        }
        return toRedemption(db, act(db, r, 'CONFIRM', now));
      }, { writes: true }),

    // HELD → RETURNED (CANCELLED): the points come back at once.
    cancelRedemption: (id) =>
      call((db, now) => {
        const u = requireUser(db);
        const r = redemptionFor(db, u, id);
        if (r.redeemerUid !== u.uid) throw new ApiError('INVALID_STATE', 'Only the person redeeming can cancel.', { reason: 'NOT_REDEEMER' });
        if (r.state === 'CANCELLED_RETURNING' || (r.state === 'RETURNED' && r.returnReason === 'CANCELLED')) {
          return toRedemption(db, r);
        }
        if (r.state === 'CASH_GIVEN') {
          throw new ApiError(
            'INVALID_STATE',
            `${displayName(db.users[r.receiverUid])} has already given the cash. Confirm it, or tap "I didn't get the cash".`,
            { state: 'CASH_GIVEN', reason: 'CASH_GIVEN' },
          );
        }
        return toRedemption(db, act(db, r, 'CANCEL', now));
      }, { writes: true }),

    // "I didn't get the cash": CASH_GIVEN → DISPUTED (by the redeemer).
    reportCashNotReceived: (id) =>
      call((db, now) => {
        const u = requireUser(db, ['ELECTRICIAN', 'DEALER']);
        const r = redemptionFor(db, u, id);
        if (r.redeemerUid !== u.uid) throw new ApiError('INVALID_STATE', 'Only the person redeeming can say this.', { reason: 'NOT_REDEEMER' });
        if (r.state === 'DISPUTED' && r.disputedBy === 'REDEEMER') return toRedemption(db, r);
        return toRedemption(db, act(db, r, 'NO_CASH', now));
      }, { writes: true }),

    // ---- dispute messages (ADR-0023): the redeemer or receiver of that redemption
    listDisputeMessages: (id) =>
      call((db) => {
        const u = requireUser(db);
        return disputeThread(db, redemptionFor(db, u, id), u.uid);
      }),

    postDisputeMessage: (id, body) =>
      call((db, now) => {
        const u = requireUser(db);
        return postPartyMessage(db, redemptionFor(db, u, id), u.uid, body, now);
      }, { writes: true }),

    // ---- redemption, receiver side
    listIncomingRedemptions: () =>
      call((db, now): IncomingGroups => {
        const u = requireUser(db);
        requireRole(u, ['DEALER', 'DISTRIBUTOR']);
        const g = groupIncoming(Object.values(db.redemptions).filter((r) => r.receiverUid === u.uid), now);
        return {
          inProgress: g.inProgress.map((r) => toRedemption(db, r)),
          today: g.today.map((r) => toRedemption(db, r)),
          earlier: g.earlier.map((r) => toRedemption(db, r)),
        };
      }),

    // Give cash / Decline (ADR-0014 §1). Repeating the same answer returns it unchanged.
    answerRedemption: (id, answer) =>
      call((db, now) => {
        const u = requireUser(db, ['DEALER', 'DISTRIBUTOR']);
        if (answer !== 'GIVE_CASH' && answer !== 'DECLINE') {
          throw new ApiError('VALIDATION', 'Give cash or decline?', { field: 'answer' });
        }
        const r = redemptionFor(db, u, id);
        if (r.receiverUid !== u.uid) throw new ApiError('INVALID_STATE', 'Only the receiver answers a request.', { reason: 'NOT_RECEIVER' });
        if (answer === 'GIVE_CASH' && r.state === 'CASH_GIVEN') return toRedemption(db, r);
        if (answer === 'DECLINE' && r.state === 'RETURNED' && r.returnReason === 'DECLINED') return toRedemption(db, r);
        if (r.state === 'RETURNED' && r.returnReason === 'EXPIRED') {
          throw new ApiError('INVALID_STATE', 'This request expired before it was answered.', { state: 'RETURNED', reason: 'EXPIRED' });
        }
        if (r.state === 'RETURNED' && r.returnReason === 'CANCELLED') {
          throw new ApiError('INVALID_STATE', `${displayName(db.users[r.redeemerUid])} cancelled this request.`, {
            state: 'RETURNED',
            reason: 'CANCELLED',
          });
        }
        return toRedemption(db, act(db, r, answer, now));
      }, { writes: true }),

    reportCashGiven: (id) =>
      call((db, now) => {
        const u = requireUser(db);
        const r = redemptionFor(db, u, id);
        if (r.receiverUid !== u.uid) throw new ApiError('INVALID_STATE', 'Only the receiver can report cash given.', { reason: 'NOT_RECEIVER' });
        assertCanReport(r, now);
        return toRedemption(db, act(db, r, 'REPORT', now));
      }, { writes: true }),

    getMyQr: () =>
      call((db, now): MyQr => {
        const u = requireUser(db);
        requireRole(u, ['DEALER', 'DISTRIBUTOR']);
        const incoming = Object.values(db.redemptions).filter((r) => r.receiverUid === u.uid);
        // Newest waiting for his answer, else newest waiting for the redeemer's slide.
        const newest = (state: string) => incoming.filter((r) => r.state === state).sort(compareNewestFirst)[0];
        const held = newest('HELD') ?? newest('CASH_GIVEN');
        return {
          payload: buildQr(u.role === 'DEALER' ? 'DEALER' : 'DISTRIBUTOR', u.publicId),
          takingRedemptions: u.takingRedemptions !== false,
          ...receiverStats(incoming, now),
          inProgress: held ? toRedemption(db, held) : undefined,
        };
      }),

    setTakingRedemptions: (on) =>
      call((db) => {
        const u = requireUser(db);
        requireRole(u, ['DEALER', 'DISTRIBUTOR']);
        u.takingRedemptions = on;
      }, { writes: true }),

    getDistributorCard: () =>
      call((db): DistributorCard => {
        const u = requireUser(db);
        requireRole(u, ['DISTRIBUTOR']);
        return {
          name: displayName(u),
          ownerName: u.name,
          serviceAreas: u.serviceAreas ?? [],
          distributorId: u.publicId,
          issuedAt: u.issuedAt ?? u.createdAt,
          qrPayload: buildQr('DISTRIBUTOR', u.publicId),
        };
      }),

    // ---- claims
    createClaim: ({ points, invoice }) =>
      call((db, now) => {
        const u = requireUser(db);
        assertFlag(db, 'distributor_claims');
        // The invoice is optional (ADR-0015 §1), as Pantan's setting is on the server.
        assertCanClaim(u, points, walletOf(db, u.uid).available, !!invoice, false);
        const id = uniqueId(ids.claim, (x) => !!db.claims[x]);
        const c = createClaimRecord(db, {
          id,
          distributorUid: u.uid,
          points,
          invoice: invoice ? { name: invoice.name, mimeType: invoice.mimeType, uri: invoice.uri } : undefined,
          at: now,
        });
        deliver(db, claimNotices(c, 'CREATE', now));
        return toClaim(c);
      }, { writes: true }),

    listClaims: () =>
      call((db) => {
        const u = requireUser(db);
        return Object.values(db.claims).filter((c) => c.distributorUid === u.uid).sort(compareNewestFirst).map(toClaim);
      }),

    getClaim: (id) =>
      call((db) => {
        const u = requireUser(db);
        const c = db.claims[id];
        if (!c || c.distributorUid !== u.uid) throw new ApiError('NOT_FOUND', 'Claim not found.');
        return toClaim(c);
      }),

    // ---- content (open to everyone; gated by the offers / catalogue flags)
    getHomeBanners: () =>
      call((db, now) => {
        assertFlag(db, 'offers');
        return homeBanners(db, now);
      }),

    getOffers: () =>
      call((db): OffersFeed => {
        assertFlag(db, 'offers');
        const u = sessionUser(db);
        const list = banners(db);
        const heroDoc = [...db.banners].sort((a, b) => a.order - b.order)[0];
        const hero = list[0];
        const offers = Object.values(db.offers).sort((a, b) => a.order - b.order);
        return {
          hero: {
            ...hero,
            subtitle: heroDoc.heroSubtitle ?? hero.subtitle,
            endsAt: hero.endsAt ?? db.offers[OFFER_IDS.doublePoints].endsAt!,
            total: list.length,
            index: 0,
          },
          offers: offers
            .filter((o) => o.card)
            .map((o) => {
              const prog = o.card!.showProgress && u?.role === 'ELECTRICIAN' ? campaignProgress(db, o, u.uid) : null;
              return {
                id: o.id,
                kind: o.card!.kind,
                tag: o.card!.tag,
                title: o.title,
                date: o.dateText,
                body: o.subtitle,
                progress: prog ? { current: prog.current, goal: prog.goal, label: `${prog.current}/${prog.goal} scans` } : undefined,
                link: { screen: 'OfferDetail', params: { id: o.id } },
                linkLabel: o.card!.linkLabel,
              };
            }),
          newProducts: offers
            .filter((o) => o.type === 'NEW_PRODUCT')
            .map((o) => ({ id: o.id, title: o.title, date: o.dateText, body: o.subtitle, linkLabel: o.linkLabel ?? '', link: o.link!, kind: o.kind ?? 'switch' })),
          updates: offers
            .filter((o) => o.type === 'ANNOUNCEMENT')
            .map((o) => ({ id: o.id, title: o.title, date: o.dateText, isNew: !!o.isNew, link: o.link })),
        };
      }),

    getOffer: (id) =>
      call((db): OfferDetail => {
        assertFlag(db, 'offers');
        const o = db.offers[id];
        if (!o?.detail) throw new ApiError('NOT_FOUND', 'Offer not found.');
        const d = o.detail;
        return {
          id: o.id,
          eyebrow: d.eyebrow,
          title: d.title,
          subtitle: d.subtitle,
          endsAt: d.showEndsAt ? o.endsAt : undefined,
          validText: d.validText ?? (o.startsAt && o.endsAt ? validRange(o.startsAt, o.endsAt) : ''),
          coinBig: d.coinBig,
          coinSmall: d.coinSmall,
          rows: d.rows,
          steps: d.steps,
          rules: offerRulesText(),
        };
      }),

    getCategories: () =>
      call((db) => {
        assertFlag(db, 'catalogue');
        // Catalogue order (ADR-0010): the seed inserts groups in the sheet's order. Hidden groups
        // (ADR-0012) aren't listed.
        return Object.values(db.categories)
          .filter((c) => c.visible !== false)
          .map(({ visible: _v, ...c }) => c);
      }),

    getDocument: (id) =>
      call((db) => {
        assertFlag(db, 'catalogue');
        const alias: Record<string, string> = {
          PdfSwitches: 'switches', PdfSockets: 'sockets', PdfMCBs: 'mcbs',
          PdfAccessories: 'accessories', CatalogueBrochure: 'catalogue',
        };
        const doc = db.documents[alias[id] ?? id];
        if (!doc) throw new ApiError('NOT_FOUND', 'Document not found.');
        return doc;
      }),

    getBrochures: () =>
      call((db) => {
        assertFlag(db, 'catalogue');
        return db.brochures;
      }),
    getDownloads: () =>
      call((db) => {
        assertFlag(db, 'catalogue');
        return db.downloads;
      }),

    getProduct: (id) =>
      call((db) => {
        assertFlag(db, 'catalogue');
        // A model number ("P-101") or a product or box QR code, even in a hidden group.
        const s = db.skus[id] ?? db.skus[db.qrCodes[normaliseCode(id)]?.skuId ?? ''];
        if (!s || !s.active) throw new ApiError('NOT_FOUND', 'Product not found.');
        return toProduct(s);
      }),

    getProducts: (category) =>
      call((db) => {
        assertFlag(db, 'catalogue');
        if (db.categories[category]?.visible === false) return [];
        return Object.values(db.skus)
          .filter((s) => s.category === category && s.active)
          .sort((a, b) => a.order - b.order)
          .map(toProduct);
      }),

    // Notifications are open to a guest electrician (his approval arrives here).
    getNotifications: () =>
      call((db) => {
        const u = requireGuestOrUser(db);
        return db.notifications[u.uid] ?? [];
      }),

    markAllNotificationsRead: () =>
      call((db) => {
        const u = requireGuestOrUser(db);
        for (const n of db.notifications[u.uid] ?? []) n.read = true;
      }, { writes: true }),

    markNotificationRead: (id) =>
      call((db) => {
        const u = requireGuestOrUser(db);
        const n = (db.notifications[u.uid] ?? []).find((x) => x.id === id);
        if (n) n.read = true;
      }, { writes: true }),

    // Live in-app alerts (ADR-0014 §5).
    getAlertsSince: (since) =>
      call((db, now): AlertsSince => {
        const u = requireGuestOrUser(db);
        const all = db.notifications[u.uid] ?? [];
        return {
          items: alertsSince(all, since, now),
          serverTime: now.toISOString(),
          unreadCount: all.filter((n) => !n.read).length,
        };
      }),

    // Push tokens (ADR-0016): the mock sends no pushes, so it only remembers them in memory.
    registerPushToken: (token) =>
      call((db) => {
        const u = requireGuestOrUser(db);
        pushTokens.set(token, u.uid);
      }),

    unregisterPushToken: (token) =>
      call((db) => {
        const u = requireGuestOrUser(db);
        if (pushTokens.get(token) === u.uid) pushTokens.delete(token);
      }),

    getFaqs: () => call((db) => db.content.faqs),

    getContent: (key: ContentKey) =>
      call((db) => {
        const b = db.content.blocks[key];
        if (!b) throw new ApiError('NOT_FOUND', 'Content not found.');
        return b;
      }),

    submitIssue: ({ category, text, photo, refId }) =>
      call((db, now) => {
        if (!category?.trim()) throw new ApiError('VALIDATION', 'Choose what the problem is about.', { field: 'category' });
        const ticketId = uniqueId(ids.ticket, (x) => !!db.tickets[x]);
        db.tickets[ticketId] = {
          id: ticketId,
          uid: db.session?.uid ?? null,
          category,
          text,
          photoUrl: photo?.uri,
          refId,
          status: 'OPEN',
          createdAt: now.toISOString(),
        };
        return { ticketId };
      }, { writes: true }),
  };

  // ------------------------------------------------------------ demo controls (§12)

  const latestIncoming = (db: MockDb, uid: string, state: RedemptionDoc['state']) =>
    Object.values(db.redemptions).filter((r) => r.receiverUid === uid && r.state === state).sort(compareNewestFirst)[0];
  const latestOutgoingOpen = (db: MockDb, uid: string, state: RedemptionDoc['state']) =>
    Object.values(db.redemptions).filter((r) => r.redeemerUid === uid && r.state === state).sort(compareNewestFirst)[0];

  /** Who walks up to my counter in the demo: a seeded electrician (dealer) or a linked dealer (distributor). */
  const DEMO_ELECTRICIANS = [UID.mithun, UID.sourav, UID.imran, UID.rahul, UID.arup];
  const DEMO_DEALERS = [UID.kumar, UID.sen, UID.abc];

  /** Switches the session to a seeded guest (electrician or dealer). */
  const switchTo = (uid: string) =>
    demoCall((db) => {
      const u = db.users[uid];
      db.session = { uid: u.uid };
      return toSession(u);
    });

  const currentUid = (db: MockDb) => db.session?.uid ?? null;

  const demo: DemoControls = {
    switchPersona: (role) =>
      demoCall((db) => {
        const u = db.users[PERSONA_UID[role]];
        db.session = { uid: u.uid };
        return toSession(u);
      }),

    simulateIncomingRequest: () =>
      demoCall((db, now) => {
        const me = currentUid(db) ? db.users[currentUid(db)!] : undefined;
        if (!me || (me.role !== 'DEALER' && me.role !== 'DISTRIBUTOR')) return 'Switch to a dealer or distributor first.';
        if (me.status !== 'ACTIVE') return "This account isn't active.";
        const pool = me.role === 'DEALER'
          ? DEMO_ELECTRICIANS
          : [...DEMO_DEALERS, ...Object.values(db.users).filter((u) => u.role === 'DEALER' && u.linkedDistributorUid === me.uid).map((u) => u.uid)];
        const from = pool
          .map((uid) => db.users[uid])
          .find((u) => u && u.uid !== me.uid && u.status === 'ACTIVE' && walletOf(db, u.uid).available >= 100 &&
            (me.role === 'DEALER' || u.linkedDistributorUid === me.uid) &&
            !Object.values(db.redemptions).some((r) => r.redeemerUid === u.uid && isOpenRedemption(r)));
        if (!from) return 'Nobody is free to send a cash request right now.';
        const points = Math.min(500, walletOf(db, from.uid).available);
        try {
          assertCanCreateRedemption(db, from, me, points, db.settings);
        } catch (e) {
          return e instanceof Error ? e.message : "That didn't work.";
        }
        const id = from.role === 'ELECTRICIAN'
          ? uniqueId(ids.redemptionE2D, (x) => !!db.redemptions[x])
          : uniqueId(ids.redemptionD2S, (x) => !!db.redemptions[x]);
        const r = createRedemptionRecord(db, { id, redeemer: from, receiver: me, points, at: now });
        deliver(db, redemptionNotices(db, r, 'CREATE', now));
        return `${displayName(from)} asked you for ₹${points} cash (${r.id}).`;
      }),

    simulateRedeemerConfirms: () =>
      demoCall((db, now) => {
        const uid = currentUid(db);
        const r = uid ? latestIncoming(db, uid, 'CASH_GIVEN') : undefined;
        if (!r) return 'No request is waiting for the redeemer to confirm.';
        act(db, r, 'CONFIRM', now);
        return `${displayName(db.users[r.redeemerUid])} confirmed the cash · ${r.points} points received.`;
      }),

    simulateRedeemerCancels: () =>
      demoCall((db, now) => {
        const uid = currentUid(db);
        const r = uid ? latestIncoming(db, uid, 'HELD') : undefined;
        if (!r) return 'No cash request is waiting for your answer.';
        act(db, r, 'CANCEL', now);
        return `${displayName(db.users[r.redeemerUid])} cancelled ${r.id}.`;
      }),

    simulateRedeemerNoCash: () =>
      demoCall((db, now) => {
        const uid = currentUid(db);
        const r = uid ? latestIncoming(db, uid, 'CASH_GIVEN') : undefined;
        if (!r) return 'No request is waiting for the redeemer to confirm.';
        act(db, r, 'NO_CASH', now);
        return `${displayName(db.users[r.redeemerUid])} says the cash wasn't received · ${r.points} points frozen.`;
      }),

    simulateReceiverAnswers: (answer) =>
      demoCall((db, now) => {
        const uid = currentUid(db);
        const r = uid ? latestOutgoingOpen(db, uid, 'HELD') : undefined;
        if (!r) return 'You have no cash request waiting for an answer.';
        act(db, r, answer, now);
        const rx = displayName(db.users[r.receiverUid]);
        return answer === 'GIVE_CASH' ? `${rx} tapped Give cash.` : `${rx} declined ${r.id}.`;
      }),

    resolveDispute: (to) =>
      demoCall((db, now) => {
        const uid = currentUid(db);
        const r = Object.values(db.redemptions)
          .filter((x) => x.state === 'DISPUTED' && (x.redeemerUid === uid || x.receiverUid === uid))
          .sort((a, b) => new Date(b.reportedAt!).getTime() - new Date(a.reportedAt!).getTime())[0];
        if (!r) return 'No dispute to resolve.';
        act(db, r, to === 'RECEIVER' ? 'RESOLVE_RECEIVER' : 'RESOLVE_REDEEMER', now);
        addDecisionMessage(db, r, 'Pantan spoke to both of you before deciding.', now);
        const who = displayName(db.users[to === 'RECEIVER' ? r.receiverUid : r.redeemerUid]);
        return `Dispute ${r.id} resolved · ${r.points} points to ${who}.`;
      }),

    pantanDisputeMessage: () =>
      demoCall((db, now) => {
        const uid = currentUid(db);
        const r = Object.values(db.redemptions)
          .filter((x) => x.state === 'DISPUTED' && (x.redeemerUid === uid || x.receiverUid === uid))
          .sort((a, b) => new Date(b.reportedAt!).getTime() - new Date(a.reportedAt!).getTime())[0];
        if (!r) return 'No open dispute to write in.';
        postAdminMessage(db, r, 'Pantan is checking this with both of you. Please keep any proof ready, such as a receipt or a UPI reference.', now);
        return `Pantan wrote in dispute ${r.id}.`;
      }),

    approveDistributorApplication: () =>
      demoCall((db, now) => {
        const app = Object.values(db.distributorApplications)
          .filter((a) => a.status === 'PENDING')
          .sort((a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime())[0];
        if (!app) return 'No application waiting for approval.';
        const dsId = uniqueId(ids.distributor, publicIdTaken(db));
        const u = approveApplication(db, app, dsId, now);
        deliver(db, [approvedNotice(u, now)]);
        return `${displayName(u)} approved · Distributor ID ${dsId}.`;
      }),

    payLatestClaim: () => settleClaim('PAY'),
    rejectLatestClaim: () => settleClaim('REJECT'),

    deliverLatestGift: () => settleGift('DELIVER'),
    rejectLatestGift: () => settleGift('REJECT'),

    switchToGuestElectrician: () => switchTo(UID.bikash),

    simulateDealerApproves: () => dealerDecides(true),
    simulateDealerRejects: () => dealerDecides(false),

    switchToGuestDealer: () => switchTo(UID.maaTara),
    simulatePantanApprovesDealer: () => pantanDecidesDealer(true),
    simulatePantanRejectsDealer: () => pantanDecidesDealer(false),

    setMyAccountStatus: (action) =>
      demoCall((db) => {
        const uid = currentUid(db);
        const u = uid ? db.users[uid] : undefined;
        if (!u) return 'Log in first.';
        if (u.status === 'TERMINATED') return 'This account is already closed.';
        if (action === 'PAUSE') {
          if (u.status !== 'BLOCKED') {
            u.pausedFrom = u.status === 'PENDING_APPROVAL' ? 'PENDING_APPROVAL' : 'ACTIVE';
            u.status = 'BLOCKED';
          }
          return `Pantan paused ${displayName(u)}.`;
        }
        u.status = 'TERMINATED';
        delete u.pausedFrom;
        return `Pantan closed ${displayName(u)}.`;
      }),

    resumeAllAccounts: () =>
      demoCall((db) => {
        const paused = Object.values(db.users).filter((u) => u.status === 'BLOCKED' || u.status === 'TERMINATED');
        for (const u of paused) {
          u.status = u.pausedFrom ?? 'ACTIVE';
          delete u.pausedFrom;
        }
        return paused.length ? `${paused.length} account${paused.length === 1 ? '' : 's'} resumed.` : 'No paused or closed accounts.';
      }),

    setFeatureFlag: (flag, on) =>
      demoCall((db) => {
        db.flags = { ...allFlagsOn(), ...db.flags, [flag]: on };
        return `${FLAG_LABELS[flag]} switched ${on ? 'on' : 'off'}.`;
      }),

    advanceClock: (hours) =>
      demoCall((db) => {
        clock.advance(hours);
        const done = tick(db, clock.now());
        return `Clock +${hours} h${done.length ? ` · ${done.length} redemption${done.length === 1 ? '' : 's'} updated` : ''}.`;
      }),

    resetClock: () =>
      demoCall(() => {
        clock.reset();
        return 'Clock reset to real time.';
      }),

    setNextScan: (o) => {
      nextScan = o;
    },
    getNextScan: () => nextScan,

    nextSimulatedScan: (expect) =>
      demoCall((db) => {
        const o = nextScan;
        const take = (payload: string) => {
          nextScan = null;
          return payload;
        };
        if (expect === 'PRODUCT') {
          if (o === 'alreadyUsed') return take(QrCodeService.payloadFor(DEMO_CODES.alreadyUsed));
          if (o === 'notEligible') return take(QrCodeService.payloadFor(DEMO_CODES.notEligible));
          const next = QrCodeService.peekNextUnused(db);
          if (o === 'valid') nextScan = null;
          return QrCodeService.payloadFor(next?.code ?? DEMO_CODES.firstScan);
        }
        if (expect === 'BOX') {
          if (o === 'alreadyUsed') return take(QrCodeService.payloadFor(DEMO_CODES.boxAlreadyUsed));
          if (o === 'notEligible') return take(QrCodeService.payloadFor(DEMO_CODES.boxNotEligible));
          const next = QrCodeService.peekNextUnused(db, 'BOX');
          if (o === 'valid') nextScan = null;
          return QrCodeService.payloadFor(next?.code ?? DEMO_CODES.firstBox);
        }
        if (expect === 'DEALER') {
          if (o === 'pausedDealer') return take(buildQr('DEALER', 'DL-2187'));
          if (o === 'valid') nextScan = null;
          return buildQr('DEALER', 'DL-2231');
        }
        if (o === 'wrongDistributor') return take(buildQr('DISTRIBUTOR', 'DS-0999'));
        if (o === 'valid') nextScan = null;
        const me = db.session ? db.users[db.session.uid] : undefined;
        const linked = me?.linkedDistributorUid ? db.users[me.linkedDistributorUid] : undefined;
        return buildQr('DISTRIBUTOR', linked?.publicId ?? 'DS-0417');
      }),

    demoQrCodes: () =>
      demoCall((db): DemoQr[] => {
        const next = QrCodeService.peekNextUnused(db);
        const sen = findUserByPublicId(db, 'DL-2187');
        const out: DemoQr[] = [];
        if (next) {
          out.push({ label: 'Next product', sublabel: `${next.code} · ${db.skus[next.skuId].name}`, payload: QrCodeService.payloadFor(next.code) });
        }
        out.push(
          {
            label: 'Already used product',
            sublabel: `${DEMO_CODES.alreadyUsed} · ${db.skus[DEMO_STAND_INS.mcb32.id].name}`,
            payload: QrCodeService.payloadFor(DEMO_CODES.alreadyUsed),
          },
          { label: 'ABC Electricals', sublabel: 'Dealer · DL-2231', payload: buildQr('DEALER', 'DL-2231') },
          {
            label: 'Sen Lighting',
            sublabel: `Dealer · DL-2187${sen?.takingRedemptions === false ? ' · paused' : ''}`,
            payload: buildQr('DEALER', 'DL-2187'),
          },
          { label: 'PQR Distributors', sublabel: 'Distributor · DS-0417', payload: buildQr('DISTRIBUTOR', 'DS-0417') },
        );
        // The dealer's box code, on top of the box (ADR-0013 §1).
        const box = QrCodeService.peekNextUnused(db, 'BOX');
        if (box) {
          out.push({ label: 'Next box (dealer)', sublabel: `${box.code} · ${db.skus[box.skuId].name}`, payload: QrCodeService.payloadFor(box.code) });
        }
        return out;
      }),

    setSlowNetwork: (on) => {
      latency.slow = on;
    },
    getSlowNetwork: () => latency.slow,
    failNextRequest: () => latency.failNextRequest(),

    resetAll: async () => {
      await store.ready;
      const keep = store.db.session;
      const db = await store.reset();
      if (keep && db.users[keep.uid]) {
        db.session = keep;
        store.markDirty();
        await store.flush();
      }
      nextScan = null;
      return 'Demo data reset.';
    },

    exportDb: async () => {
      await store.ready;
      return JSON.stringify(store.db, null, 2);
    },
  };

  /** The dealer decides the logged-in guest's pending request, or else the newest pending one. */
  function dealerDecides(approve: boolean): Promise<string> {
    return demoCall((db, now) => {
      const uid = currentUid(db);
      const pending = Object.values(db.electricianRequests)
        .filter((r) => r.status === 'PENDING')
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      const r = pending.find((x) => x.electricianUid === uid) ?? pending[0];
      if (!r) return 'No electrician is waiting for approval.';
      decideRequest(db, r, approve, approve ? undefined : DEMO_REJECT_REASON, now);
      const shop = displayName(db.users[r.dealerUid]);
      const name = db.users[r.electricianUid].name;
      return approve ? `${shop} approved ${name}.` : `${shop} didn't approve ${name}.`;
    });
  }

  /** Pantan decides the logged-in guest dealer's pending request, or else the newest one (ADR-0025). */
  function pantanDecidesDealer(approve: boolean): Promise<string> {
    return demoCall((db, now) => {
      const uid = currentUid(db);
      const pending = Object.values(db.dealerRequests)
        .filter((r) => r.status === 'PENDING')
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      const r = pending.find((x) => x.dealerUid === uid) ?? pending[0];
      if (!r) return 'No dealer is waiting for approval.';
      decideDealer(db, r, approve, approve ? undefined : DEMO_DEALER_REJECT_REASON, now);
      const dist = displayName(db.users[r.distributorUid]);
      const shop = displayName(db.users[r.dealerUid]);
      return approve ? `Pantan approved ${shop}, linked to ${dist}.` : `Pantan didn't approve ${shop}.`;
    });
  }

  function settleClaim(action: 'PAY' | 'REJECT'): Promise<string> {
    return demoCall((db, now) => {
      const uid = currentUid(db);
      const mine = Object.values(db.claims).filter(isOpenClaim).sort(compareNewestFirst);
      const c = mine.find((x) => x.distributorUid === uid) ?? mine[0];
      if (!c) return 'No open claim.';
      transitionClaim(db, c, action, now, action === 'PAY'
        ? { paymentRef: `UTR${now.getTime().toString().slice(-10)}` }
        : { rejectReason: 'Invoice could not be verified.' });
      deliver(db, claimNotices(c, action, now));
      return action === 'PAY' ? `Claim ${c.id} paid · ₹${c.points}.` : `Claim ${c.id} rejected · points returned.`;
    });
  }

  /** Pantan answers my newest pending gift request, else the newest of all (ADR-0022). */
  function settleGift(action: 'DELIVER' | 'REJECT'): Promise<string> {
    return demoCall((db, now) => {
      const uid = currentUid(db);
      const pending = Object.values(giftRequestsOf(db))
        .filter((r) => r.status === 'PENDING')
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      const r = pending.find((x) => x.uid === uid) ?? pending[0];
      if (!r) return 'No gift request waiting.';
      decideGiftRequest(db, r, action, action === 'DELIVER' ? undefined : DEMO_GIFT_REJECT_REASON, now);
      deliver(db, [giftNotice(r, now)]);
      return action === 'DELIVER' ? `${r.name} delivered (${r.id}).` : `${r.name} rejected · points returned.`;
    });
  }

  return { api, demo, now: () => clock.now() };
}
