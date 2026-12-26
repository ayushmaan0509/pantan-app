/**
 * The admin panel's contract with the backend (ADR-0011; ADR-0014's changes are in
 * supabase/CONTRACT-0014.md §7).
 *
 * Every call goes through `public.api(op, args)`. This file is the single source of truth for
 * each admin operation's arguments and result. supabase/migrations/*_admin*.sql implements exactly
 * these shapes, and the panel's pages read exactly these shapes.
 *
 * Conventions (the same as the mobile app's API):
 * - Dates are ISO 8601 strings in UTC, e.g. "2026-11-29T06:54:38.241Z".
 * - Points are whole numbers. Rupee amounts are whole rupees.
 * - Optional (`?`) fields are left out when empty; they are never `null`. Only fields typed
 *   `| null` can be null.
 * - Lists are paged: at most 50 items and an opaque `nextCursor`. Pass it back as `cursor` for
 *   the next page; it's `null` on the last page.
 */

export type Role = 'ELECTRICIAN' | 'DEALER' | 'DISTRIBUTOR';
/**
 * BLOCKED = paused by Pantan (Resume undoes it); TERMINATED = closed for good (ADR-0014 §3).
 * PENDING_APPROVAL: an electrician awaiting his dealer, a dealer awaiting Pantan (ADR-0025), or a
 * distributor's application awaiting Pantan.
 */
export type UserStatus = 'ACTIVE' | 'PENDING_APPROVAL' | 'BLOCKED' | 'TERMINATED';
export type ApplicationStatus = 'PENDING' | 'APPROVED' | 'REJECTED';
export type ClaimStatus = 'SUBMITTED' | 'UNDER_REVIEW' | 'APPROVED' | 'PAID' | 'REJECTED';
/** CASH_GIVEN (ADR-0014 §1): the receiver tapped Give cash; waiting for the redeemer's slide. */
export type RedemptionState =
  | 'HELD'
  | 'CASH_GIVEN'
  | 'COMPLETED'
  | 'CANCELLED_RETURNING'
  | 'RETURNED'
  | 'DISPUTED'
  | 'RESOLVED_RECEIVER'
  | 'RESOLVED_REDEEMER';

export type Page<T> = { items: T[]; nextCursor: string | null };

/** A person as other screens refer to them. */
export type Party = {
  uid: string;
  role: Role;
  /** EL-10245 (ADR-0021), DL-2231, DS-0417, or AP-xxxxx while a distributor is pending. */
  publicId: string;
  name: string;
  /** Dealer shop or distributor company. */
  businessName?: string;
  /** 10 digits, no +91. */
  mobile: string;
  city: string;
};

export type Wallet = {
  available: number;
  onHold: number;
  frozen: number;
  inClaims: number;
  lifetimeEarned: number;
};

// ------------------------------------------------------------------ admin_dashboard  {}

export type Dashboard = {
  generatedAt: string;
  /** Rupees per point (the `point_value_inr` setting). */
  pointValueInr: number;
  /**
   * Only the role/status combinations that exist. Distributors whose application was rejected
   * aren't counted (their profile stays PENDING_APPROVAL, but they aren't waiting).
   */
  users: { role: Role; status: UserStatus; count: number }[];
  applicationsPending: number;
  /** One entry per claim status that has any claims. */
  claims: { status: ClaimStatus; count: number; points: number }[];
  /** Redemptions in state DISPUTED. */
  disputesOpen: number;
  /** Redemptions in state HELD or CASH_GIVEN: their points are still on hold. */
  redemptionsHeld: { count: number; points: number };
  /** Electricians waiting for their dealer's approval (ADR-0013). */
  electricianRequestsPending: number;
  /** New dealers waiting for Pantan's approval (ADR-0025). */
  dealerRequestsPending: number;
  points: {
    /** SCAN_CREDIT + BONUS ledger points since midnight IST: product scans, box scans and bonuses. */
    creditedToday: number;
    /**
     * Points ever credited by scans and bonuses: electricians' lifetime earnings plus dealers'
     * box-scan credits. Points received in redemptions are never counted.
     */
    creditedTotal: number;
    /** Sums over all wallets. */
    available: number;
    onHold: number;
    inClaims: number;
  };
  /** Codes used since midnight IST: product codes and box codes. */
  codesUsedToday: number;
};

// ------------------------------------------------------------------ distributor applications

export type ApplicationRow = {
  applicationId: string;
  status: ApplicationStatus;
  submittedAt: string;
  reviewedAt?: string;
  /** The admin's email. */
  reviewedBy?: string;
  /** Set once approved, e.g. DS-0417. */
  distributorId?: string;
  rejectReason?: string;
  applicant: {
    uid: string;
    name: string;
    businessName?: string;
    username: string;
    email?: string;
    mobile: string;
    address?: string;
    city: string;
    state: string;
    pincode: string;
    gstin?: string;
    serviceAreas?: string[];
  };
};

/** admin_list_applications. PENDING is listed oldest first (a queue); the others newest first. */
export type ListApplicationsArgs = { status?: ApplicationStatus; cursor?: string };
/** admin_approve_distributor: creates the Distributor ID and activates the account. */
export type ApproveDistributorArgs = { applicationId: string };
/** admin_reject_distributor. `reason` is up to 300 characters. */
export type RejectDistributorArgs = { applicationId: string; reason?: string };

// ------------------------------------------------------------------ claims

export type ClaimRow = {
  id: string;
  status: ClaimStatus;
  points: number;
  amountInr: number;
  createdAt: string;
  reviewedAt?: string;
  paidAt?: string;
  /** UTR / payment reference: only on claims paid before ADR-0014, which made it optional. */
  paymentRef?: string;
  /** The admin's notes when marking it paid (ADR-0014 §6), up to 200 characters. */
  notes?: string;
  rejectReason?: string;
  /** `path` is the object path in the private `invoices` storage bucket. */
  invoice?: { name: string; mime: string; path: string };
  distributor: Party & { gstin?: string; bankLast4?: string };
};

/**
 * admin_list_claims. 'OPEN' (the default) = SUBMITTED, UNDER_REVIEW and APPROVED, oldest first.
 * A single status is listed newest first.
 */
export type ListClaimsArgs = { status?: ClaimStatus | 'OPEN'; cursor?: string };
/** admin_review_claim / admin_approve_claim. */
export type ClaimIdArgs = { id: string };
/**
 * admin_pay_claim. Both optional (ADR-0014 §6): `notes` up to 200 characters (the panel's
 * "Notes (optional)"); `paymentRef` up to 60, kept for callers that still send a UTR.
 */
export type PayClaimArgs = { id: string; notes?: string; paymentRef?: string };
/** admin_reject_claim. `reason` is required, up to 300 characters. */
export type RejectClaimArgs = { id: string; reason: string };

// ------------------------------------------------------------------ disputes

export type DisputeRow = {
  /** RD-xxxxx (electrician → dealer) or ST-xxxx (dealer → distributor). */
  id: string;
  kind: 'E2D' | 'D2S';
  state: RedemptionState;
  points: number;
  amountInr: number;
  createdAt: string;
  /** When the receiver tapped Give cash (ADR-0014 §1). */
  cashGivenAt?: string;
  cancelledAt?: string;
  /** When the dispute was raised: the redeemer's "I didn't get the cash", or the receiver's report on the old cancel path. */
  reportedAt?: string;
  /**
   * Who raised it. REDEEMER: after Give cash, the redeemer said the cash never came (ADR-0014).
   * RECEIVER: the old path, where the redeemer cancelled and the receiver reported he had paid.
   * Absent on disputes from before ADR-0014 (the old path).
   */
  disputedBy?: 'REDEEMER' | 'RECEIVER';
  resolvedAt?: string;
  resolution?: 'RECEIVER' | 'REDEEMER';
  /** The person cashing out points. `reportedCancels` = cancellations reported against them. */
  redeemer: Party & { reportedCancels: number };
  /** The dealer or distributor who handed over the cash. */
  receiver: Party;
  /** ADR-0023: messages in the dispute's thread, decisions included. */
  messageCount: number;
  /** When the last message was sent. Left out when there's none. */
  lastMessageAt?: string;
  /** Who wrote last. REDEEMER or RECEIVER: a reply Pantan hasn't answered yet ("New reply"). */
  lastMessageBy?: DisputeAuthor;
};

// ------------------------------------------------------------------ dispute messages (ADR-0023, supabase/CONTRACT-0023.md)

export type DisputeAuthor = 'REDEEMER' | 'RECEIVER' | 'ADMIN';

export type DisputeMessage = {
  id: string;
  author: DisputeAuthor;
  /** DECISION: written by admin_resolve_dispute (who got the points, then the note). */
  kind: 'MESSAGE' | 'DECISION';
  body: string;
  createdAt: string;
  /** The person, for REDEEMER and RECEIVER; null for ADMIN. */
  by: Party | null;
  /** The admin who wrote it, for ADMIN; null otherwise. The app shows only "Pantan". */
  adminEmail: string | null;
};

/** admin_list_dispute_messages / admin_post_dispute_message: the row and its whole thread, oldest first. */
export type DisputeThread = { dispute: DisputeRow; messages: DisputeMessage[] };

/** admin_list_dispute_messages. Any redemption. */
export type DisputeIdArgs = { id: string };
/**
 * admin_post_dispute_message: 1–500 characters after trimming. Works while the redemption is
 * DISPUTED or resolved. Both people get an alert and a push. Audited.
 */
export type PostDisputeMessageArgs = { id: string; body: string };

/** admin_list_disputes. 'DISPUTED' (the default) oldest first; 'RESOLVED' newest first. */
export type ListDisputesArgs = { state?: 'DISPUTED' | 'RESOLVED'; cursor?: string };
/**
 * admin_resolve_dispute. `to` is who the points go to. `note` (up to 300 characters) explains
 * the decision. It's kept in the activity log and, since ADR-0023, shown to both people in the
 * dispute's messages, after "Decision: the N points went to …".
 */
export type ResolveDisputeArgs = { id: string; to: 'RECEIVER' | 'REDEEMER'; note: string };

// ------------------------------------------------------------------ users

export type UserRow = Party & {
  status: UserStatus;
  username: string;
  email?: string;
  state: string;
  createdAt: string;
  wallet: Wallet;
  /** Only while BLOCKED (paused): the status Resume restores. */
  pausedFrom?: 'ACTIVE' | 'PENDING_APPROVAL';
  /** When an admin last paused, resumed or closed the account. */
  statusChangedAt?: string;
  /** Distributors only: linked dealers that are ACTIVE or paused. */
  dealerCount?: number;
};

/**
 * admin_list_users, newest first. `search` (up to 60 characters) matches name, business name,
 * username, public ID, mobile or email, case-insensitively, anywhere in the text.
 */
export type ListUsersArgs = { role?: Role; status?: UserStatus; search?: string; cursor?: string };

/** A pause, resume or closure, newest first in UserDetail.statusHistory (at most 20). */
export type StatusChange = {
  at: string;
  action: UserStatusAction;
  fromStatus: UserStatus;
  toStatus: UserStatus;
  reason?: string;
  /** The admin's email. */
  by: string;
};

/** What carries on under its own rules if the user is paused or closed: the panel warns first. */
export type OpenItems = {
  /** HELD, CASH_GIVEN or CANCELLED_RETURNING, with this user cashing out. */
  redemptionsAsRedeemer: number;
  /** The same states, with this user handing over the cash. */
  redemptionsAsReceiver: number;
  /** SUBMITTED, UNDER_REVIEW or APPROVED. */
  claims: number;
  /** DISPUTED, either side. */
  disputes: number;
  /** Pending electrician and dealer approval requests, either side. */
  requests: number;
};

/** A dealer linked to a distributor, on the distributor's page (any status). */
export type LinkedDealer = {
  uid: string;
  publicId: string;
  name: string;
  businessName?: string;
  mobile: string;
  city: string;
  status: UserStatus;
  available: number;
};

/**
 * admin_set_user_status (ADR-0014 §3) → UserDetail.
 * - PAUSE: reason required (≤300). ACTIVE or PENDING_APPROVAL → BLOCKED.
 * - RESUME: reason optional. BLOCKED → pausedFrom.
 * - TERMINATE: reason required; `confirm` must equal the user's public ID (case-insensitive). Permanent.
 * Errors: VALIDATION { field: 'action' | 'reason' | 'confirm' }, NOT_FOUND,
 * INVALID_STATE { reason: 'ADMIN' } or { state: 'TERMINATED' }.
 */
export type UserStatusAction = 'PAUSE' | 'RESUME' | 'TERMINATE';
export type SetUserStatusArgs = { uid: string; action: UserStatusAction; reason?: string; confirm?: string };

export type LedgerRow = {
  id: string;
  /** A LedgerType, or REDEEM_CANCELLED for a receiver's struck memo. */
  type: string;
  points: number;
  title: string;
  subtitle: string;
  status: string;
  struck: boolean;
  createdAt: string;
};

export type RedemptionRow = {
  id: string;
  kind: 'E2D' | 'D2S';
  state: RedemptionState;
  points: number;
  createdAt: string;
  /** True if this user was cashing out; false if they were the receiver. */
  asRedeemer: boolean;
  counterparty: Party;
};

export type ClaimSummary = {
  id: string;
  status: ClaimStatus;
  points: number;
  createdAt: string;
  paidAt?: string;
  /** Legacy UTR, on claims paid before ADR-0014. */
  paymentRef?: string;
  notes?: string;
};

export type UserDetail = {
  user: UserRow & {
    address?: string;
    locality?: string;
    pincode: string;
    gstin?: string;
    serviceAreas?: string[];
    /** A dealer's distributor. */
    linkedDistributor?: Party;
    applicationId?: string;
    mobileVerified: boolean;
  };
  /** Open work that carries on if he's paused or closed (ADR-0014 §3). */
  openItems: OpenItems;
  /** Pauses, resumes and closures, newest first, at most 20. */
  statusHistory: StatusChange[];
  /** Newest 50 ledger rows. */
  ledger: LedgerRow[];
  /** Newest 20 redemptions on either side. */
  redemptions: RedemptionRow[];
  /** Newest 20 claims (distributors only; otherwise empty). */
  claims: ClaimSummary[];
  /** How many product codes this user has scanned. */
  scans: number;
  /** Distributors only: every linked dealer, any status, by shop name (at most 200). */
  dealers?: LinkedDealer[];
};

/** admin_get_user */
export type GetUserArgs = { uid: string };

// ------------------------------------------------------------------ points and products

/** Which drawing the app uses for a group's products, until there are real photos. */
export type ProductKind = 'switch' | 'socket' | 'mcb' | 'wire' | 'fan' | 'acc';

export type GroupRow = {
  /** Made from the name when the group is created; never changes. */
  id: string;
  name: string;
  kind: ProductKind;
  sortOrder: number;
  /** The group's default points per scan. Null = not set yet (its products don't earn). */
  defaultPoints: number | null;
  /** The group's default dealer points per box code (ADR-0013). Null = box codes don't earn. */
  dealerDefaultPoints: number | null;
  /** Hidden groups aren't listed in the app. */
  visible: boolean;
  /** Search words, lower-case. */
  keywords: string[];
  productCount: number;
  /** Products in the group that currently earn points. */
  earningCount: number;
  updatedAt: string;
};

export type ProductRow = {
  /** The model number, e.g. "P-101". Never changes. */
  id: string;
  /** The number inside the product's QR codes. Never changes. */
  qrNo: number;
  groupId: string;
  series?: string;
  name: string;
  fullName: string;
  description: string;
  specs: { label: string; value: string }[];
  /** Per-product override. Null = use the group's default. */
  points: number | null;
  /** What a scan credits now: null if it doesn't earn (no points, earnsPoints off, or inactive). */
  effectivePoints: number | null;
  /** Per-product dealer points per dealer code (per carton, ADR-0026). Null = use the group's default. */
  dealerPoints: number | null;
  /** What a box scan credits the dealer now: null if it doesn't earn for dealers. */
  effectiveDealerPoints: number | null;
  /** Whole rupees. Null = not set. */
  mrp: number | null;
  earnsPoints: boolean;
  active: boolean;
  /** Product (electrician) codes in batches that aren't voided. */
  codesIssued: number;
  /** Product codes scanned. */
  codesUsed: number;
  /** Dealer carton codes in batches that aren't voided (ADR-0026: one per carton, so ≤ codesIssued). */
  boxCodesIssued: number;
  boxCodesUsed: number;
  /** ADR-0026: boxes per carton, 1–2,000 (1 = one dealer code per box). New batches use it. */
  unitsPerCarton: number;
  /** ADR-0026: the uploaded picture's path in the `products` bucket; null = the app draws the product. */
  imagePath: string | null;
  imageUrl: string | null;
};

/** admin_list_products. Always returns all groups; `products` is that group's, in display order, or empty without a groupId. */
export type ListProductsArgs = { groupId?: string };
export type ProductList = { groups: GroupRow[]; products: ProductRow[] };
/** admin_set_group_points. Only the fields present change; null clears one. */
export type SetGroupPointsArgs = { categoryId: string; points?: number | null; dealerPoints?: number | null };
/**
 * admin_update_product. Only the fields present change; `points`, `dealerPoints`, `mrp` and
 * `series` null clear them. The model number and QR number never change.
 */
export type UpdateProductArgs = {
  productId: string;
  points?: number | null;
  dealerPoints?: number | null;
  mrp?: number | null;
  earnsPoints?: boolean;
  active?: boolean;
  name?: string;
  fullName?: string;
  series?: string | null;
  description?: string;
  specs?: { label: string; value: string }[];
  groupId?: string;
  /** ADR-0026: 1–2,000; applies to batches generated afterwards. */
  unitsPerCarton?: number;
  /** ADR-0026: a path in the `products` bucket (uploaded first), or null to remove the picture. */
  imagePath?: string | null;
};
/** admin_create_product → ProductRow. The next free QR number is assigned. */
export type CreateProductArgs = {
  /** Model number, e.g. "P-1107". */
  id: string;
  groupId: string;
  name: string;
  fullName?: string;
  series?: string;
  description?: string;
  specs?: { label: string; value: string }[];
  points?: number | null;
  dealerPoints?: number | null;
  mrp?: number;
  earnsPoints?: boolean;
  active?: boolean;
  /** ADR-0026: 1–2,000; default 1. */
  unitsPerCarton?: number;
};
/** admin_create_group → GroupRow. The id is made from the name. */
export type CreateGroupArgs = { name: string; kind: ProductKind; keywords?: string[]; visible?: boolean };
/** admin_update_group → GroupRow. Only the fields present change. */
export type UpdateGroupArgs = { groupId: string; name?: string; kind?: ProductKind; keywords?: string[]; visible?: boolean };
/** admin_delete_group → null. Only an empty group. */
export type GroupIdArgs = { groupId: string };
/** admin_reorder_banners / admin_reorder_groups: every id exactly once, in the new order. */
export type ReorderArgs = { ids: string[] };

// ------------------------------------------------------------------ QR batches

export type BatchRow = {
  batchId: string;
  productId: string;
  productName: string;
  series?: string;
  firstSerial: number;
  count: number;
  createdAt: string;
  /** The admin's email (or 'seed' / 'test-…' for batches made outside the panel). */
  createdBy?: string;
  /** Switched off (ADR-0014 §7: "Off" is the old void, and can now be switched back on). */
  voided: boolean;
  /** When it was switched off. */
  voidedAt?: string;
  /** The On/Off switch: = !voided. */
  active: boolean;
  /** Product codes (inside the box) from this batch already scanned. */
  used: number;
  /** Box codes from this batch already scanned (ADR-0013); dealer carton codes since ADR-0026. */
  boxUsed: number;
  /** ADR-0026: the code prefix the batch was made with, e.g. "PAN". */
  prefix: string;
  /** ADR-0026: boxes per carton when it was made. */
  unitsPerCarton: number;
  /** ADR-0026: its dealer carton codes, ⌈count ÷ unitsPerCarton⌉. */
  cartonCount: number;
};

/** What one kind of printed label shows under its QR (ADR-0014 §7). */
export type LabelKind = {
  kind: 'PRODUCT' | 'BOX';
  audience: 'ELECTRICIAN' | 'DEALER';
  audienceLabel: 'Electrician' | 'Dealer';
  /** The points a scan earns now; null when that code doesn't earn. */
  points: number | null;
  /** "Electrician / 25 pts", "Dealer / 10 pts", or just "Electrician" when points is null. */
  caption: string;
};

/** admin_generate_qr_batch / admin_get_qr_batch / admin_void_qr_batch / admin_set_qr_batch_active. */
export type BatchDetail = {
  batchId: string;
  productId: string;
  firstSerial: number;
  /** Boxes: the batch has this many product (electrician) codes. */
  count: number;
  voided: boolean;
  /** The On/Off switch: = !voided. */
  active: boolean;
  productName: string;
  series?: string;
  /** ADR-0026: the code prefix the batch was made with; its codes always carry it. */
  prefix: string;
  /** ADR-0026: boxes per carton when it was made (1 = one dealer code per box). */
  unitsPerCarton: number;
  /** ADR-0026: dealer carton codes, ⌈count ÷ unitsPerCarton⌉ = boxCodes.length. */
  cartonCount: number;
  /** Product labels (one per box, electricians), in serial order, e.g. "PAN-7100-000Z-ZAH0". */
  codes: string[];
  /**
   * Dealer carton labels: boxCodes[j] goes on the carton holding codes[j·unitsPerCarton] …
   * codes[j·unitsPerCarton + unitsPerCarton − 1] (with 1 per carton, boxCodes[k] belongs with codes[k]).
   */
  boxCodes: string[];
  /** Each label, top to bottom: productCode (P-101), the QR, the kind's caption, the code. */
  label: { productCode: string; product: LabelKind; box: LabelKind };
};

/** admin_list_qr_batches, newest first. */
export type ListBatchesArgs = { productId?: string; cursor?: string };
/** admin_generate_qr_batch. `count` is 1–2,000. */
export type GenerateBatchArgs = { productId: string; count: number };
export type BatchIdArgs = { batchId: string };
/** admin_set_qr_batch_active. Off: the batch's codes don't scan; On: they scan again. Already-scanned codes stay scanned. */
export type SetBatchActiveArgs = { batchId: string; active: boolean };

/** admin_get_qr_settings / admin_set_qr_prefix (ADR-0026 §2). */
export type QrSettings = {
  /** The prefix new batches get, e.g. "PAN". */
  prefix: string;
  /** Prefixes on batches made so far (printed labels), oldest first. */
  inUse: { prefix: string; batches: number }[];
  /** Changes, newest first (at most 50). The first "PAN" row is by "system". */
  history: { prefix: string; setAt: string; setBy: string }[];
  /** Prefixes that can't be used: they start IDs the app gives people or records. */
  reserved: string[];
};
/** admin_set_qr_prefix: 2–4 letters A–Z, not reserved. Batches already made keep theirs. */
export type SetQrPrefixArgs = { prefix: string };

// ------------------------------------------------------------------ activity log

export type AuditRow = {
  id: number;
  at: string;
  adminEmail: string;
  op: string;
  args: Record<string, unknown>;
  /** 'ok', or the error code the action returned. */
  outcome: string;
};

/** admin_list_audit, newest first. */
export type ListAuditArgs = { cursor?: string };

// ------------------------------------------------------------------ feature flags (ADR-0012 §4)

export type FeatureFlag =
  | 'signup_electrician'
  | 'signup_dealer'
  | 'signup_distributor'
  | 'scanning'
  | 'redeem_electrician'
  | 'redeem_dealer'
  | 'distributor_claims'
  | 'offers'
  | 'catalogue'
  | 'dealer_box_scanning'
  | 'electrician_dealer_approval'
  | 'dealer_distributor_approval'
  /** ADR-0022: milestone gifts. */
  | 'gifts';

/** admin_list_flags (in display order) and admin_set_flag. */
export type FlagRow = {
  key: FeatureFlag;
  enabled: boolean;
  label: string;
  description: string;
  updatedAt: string;
  /** The admin's email; null until first flipped. */
  updatedBy: string | null;
};
/** admin_set_flag */
export type SetFlagArgs = { key: FeatureFlag; enabled: boolean };

// ------------------------------------------------------------------ milestone gifts (ADR-0022)

/** Gifts are for electricians and dealers; distributors have none. */
export type GiftRole = 'ELECTRICIAN' | 'DEALER';
/** One of Pantan's gifts (admin_list_gifts, admin_save_gift, admin_reorder_gifts). */
export type AdminGift = {
  id: string;
  role: GiftRole;
  name: string;
  points: number;
  order: number;
  /** In the public `banners` bucket (gifts/…); null: the app shows a gift icon. */
  imagePath: string | null;
  imageUrl: string | null;
  /** Off: hidden from the app; requests already made keep going. */
  active: boolean;
  /** ADR-0024: the details the app shows when the gift is opened; '' when none. */
  description: string;
  /** Requests for this gift waiting, and delivered. */
  pending: number;
  delivered: number;
  updatedAt: string;
};
/** admin_list_gifts: every gift (electricians' then dealers', each in order) and the pending count. */
export type GiftList = { gifts: AdminGift[]; pendingRequests: number };
/**
 * admin_save_gift: no `id` creates (role, name, points required); with `id`, only the fields sent
 * change and the role never does. `imagePath: null` removes the picture. Names 1–40 characters,
 * points 1–10,000,000, at most 20 gifts a role. `description` (ADR-0024): 0–1,000 characters once
 * trimmed, line breaks kept; '' or null clears it. Errors: VALIDATION (field role | name | points |
 * imagePath | description | active), NOT_FOUND.
 */
export type SaveGiftArgs = {
  id?: string;
  role?: GiftRole;
  name?: string;
  points?: number;
  imagePath?: string | null;
  description?: string | null;
  active?: boolean;
};
/** admin_reorder_gifts: every gift of the role once, in the new order. */
export type ReorderGiftsArgs = { role: GiftRole; ids: string[] };
export type GiftIdArgs = { id: string };

export type GiftRequestStatus = 'PENDING' | 'DELIVERED' | 'REJECTED';
/** A user's gift request (admin_list_gift_requests, admin_deliver/reject_gift_request). */
export type AdminGiftRequest = {
  id: string;
  status: GiftRequestStatus;
  /** Null once the gift is deleted; the request keeps its name and points. */
  giftId: string | null;
  name: string;
  points: number;
  imageUrl: string | null;
  role: GiftRole;
  user: Party;
  createdAt: string;
  decidedAt: string | null;
  /** The admin's email. */
  decidedBy: string | null;
  /** DELIVERED: the optional note. REJECTED: the reason. The user sees both. */
  note: string | null;
};
/** PENDING (default) oldest first; DELIVERED / REJECTED newest decided first. */
export type ListGiftRequestsArgs = { status?: GiftRequestStatus; cursor?: string };
/** No points move; `note` (≤ 300) is shown to the user. Errors: NOT_FOUND, INVALID_STATE. */
export type DeliverGiftRequestArgs = { id: string; note?: string };
/** The points go back. `reason` (1–300) is required and shown to the user. */
export type RejectGiftRequestArgs = { id: string; reason: string };

// ------------------------------------------------------------------ app text (ADR-0019)

/** The two legal texts the admin edits. */
export type LegalKey = 'terms' | 'privacy';
/**
 * Terms or Privacy as the admin edits it: plain text with blank lines between paragraphs, "# "
 * headings and "- " bullets. `lastUpdated` is the app's "Last updated" date (e.g. "21 Dec 2026"),
 * set on save. `isSample` while the app still shows the starting sample text.
 */
export type LegalText = { body: string; lastUpdated: string | null; updatedAt: string | null; isSample: boolean };
/** Help & Support contact details. null hides that row in the app. */
export type SupportDetails = {
  phone: string | null;
  hours: string | null;
  email: string | null;
  whatsapp: string | null;
  /** True while these are the starting placeholders. */
  isSample: boolean;
};
/** admin_get_content. */
export type AdminContent = { terms: LegalText; privacy: LegalText; support: SupportDetails };
/** admin_set_content: 1–50,000 characters after trimming. Errors: VALIDATION meta.field 'key' | 'body'. */
export type SetContentArgs = { key: LegalKey; body: string };
/**
 * admin_set_support: replaces all four; empty or null clears one. Phone and WhatsApp: 6–20 of
 * digits, spaces, + and -. Email: valid. Hours: up to 60 characters. VALIDATION meta.field names the field.
 */
export type SetSupportArgs = { phone: string | null; hours: string | null; email: string | null; whatsapp: string | null };
/** One FAQ on the app's Help screen, in order. */
export type FaqItem = { id: string; question: string; answer: string };
/**
 * admin_save_faqs: replaces the whole list in this order (at most 50; question 1–200 characters,
 * answer 1–2,000). A bad item is VALIDATION with meta { field: 'items.<i>.question' | 'items.<i>.answer', index }.
 */
export type SaveFaqsArgs = { items: { question: string; answer: string }[] };

// ------------------------------------------------------------------ electrician requests (ADR-0013 §2)

export type ElectricianRequestStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
export type ElectricianRequestRow = {
  requestId: string;
  status: ElectricianRequestStatus;
  requestedAt: string;
  decidedAt?: string;
  /** 'DEALER', or the admin's email. */
  decidedBy?: string;
  rejectReason?: string;
  electrician: Party;
  dealer: Party;
};
/** admin_list_electrician_requests. PENDING (default) oldest first; others newest first. */
export type ListElectricianRequestsArgs = { status?: ElectricianRequestStatus; dealerId?: string; cursor?: string };
/** admin_approve_electrician */
export type ElectricianRequestIdArgs = { requestId: string };
/** admin_reject_electrician. `reason` up to 300 characters. */
export type RejectElectricianArgs = { requestId: string; reason?: string };

// ------------------------------------------------------------------ dealer requests (ADR-0014 §2, ADR-0025)

export type DealerRequestStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
/** The dealer on a request: what the admin needs to vet him (ADR-0025). Empty fields are left out. */
export type RequestingDealer = Party & {
  email?: string;
  address?: string;
  state?: string;
  pincode?: string;
  gstin?: string;
};
export type DealerRequestRow = {
  /** DR-123456 */
  requestId: string;
  status: DealerRequestStatus;
  requestedAt: string;
  decidedAt?: string;
  /** The admin's email; 'DISTRIBUTOR' on requests the distributor decided before ADR-0025. */
  decidedBy?: string;
  rejectReason?: string;
  dealer: RequestingDealer;
  /** The distributor he chose at sign-up (or by Change Distributor): he'll redeem with him. */
  distributor: Party;
};
/** admin_list_dealer_requests. PENDING (default) oldest first; others newest first. `distributorId` is a DS- ID. */
export type ListDealerRequestsArgs = { status?: DealerRequestStatus; distributorId?: string; cursor?: string };
/** admin_approve_dealer */
export type DealerRequestIdArgs = { requestId: string };
/** admin_reject_dealer. `reason` up to 300 characters. */
export type RejectDealerArgs = { requestId: string; reason?: string };

// ------------------------------------------------------------------ the alarm (ADR-0014 §6)

export type AlertType = 'CLAIM' | 'APPLICATION' | 'DEALER_REQUEST' | 'ELECTRICIAN_REQUEST' | 'DISPUTE';
/** Something new waiting for the admin. Only items still waiting are listed. */
export type AlertItem = {
  /** CL-…, AP-…, DR-…, ER-…, RD-… or ST-… */
  id: string;
  type: AlertType;
  /** 'New claim' | 'New distributor application' | 'Dealer awaiting approval' | 'Electrician awaiting approval' | 'New dispute' */
  title: string;
  /** "PQR Distributors (DS-0417)" */
  who: string;
  /** The person's user page: /users/:uid */
  uid: string;
  /** "₹3,000 to pay" | a city | "Distributor: … (DS-…)" | "Dealer: … (DL-…)" | "With … (DL-…) · ₹X" */
  detail?: string;
  /** Claims and disputes. */
  points?: number;
  createdAt: string;
};
/** What's waiting now, whatever its age. `claims` = SUBMITTED + UNDER_REVIEW + APPROVED. */
export type AlertCounts = {
  claims: number;
  applications: number;
  dealerRequests: number;
  electricianRequests: number;
  disputes: number;
};
/**
 * admin_alerts_since { since? }. Poll every 20 s with the previous serverTime. Without `since`,
 * items is []. Items are newest first, at most 50, created after since − 10 s: skip ids already shown.
 */
export type AlertsSinceArgs = { since?: string };
export type AlertsSince = { items: AlertItem[]; counts: AlertCounts; serverTime: string };

// ------------------------------------------------------------------ transactions (ADR-0014 §6)

export type TransactionKind = 'PRODUCT_SCAN' | 'BOX_SCAN' | 'CASH_REDEMPTION' | 'DISPUTE_RESOLUTION' | 'CLAIM' | 'BONUS';
export type LedgerType = 'SCAN_CREDIT' | 'BONUS' | 'REDEEM_DEBIT' | 'REDEEM_CREDIT' | 'RETURN' | 'CLAIM_DEBIT' | 'CLAIM_RETURN';
/** One points movement: a ledger row and its user. */
export type TransactionRow = {
  id: string;
  kind: TransactionKind;
  type: LedgerType;
  /** Signed: negative for debits. */
  points: number;
  title: string;
  subtitle?: string;
  /** The app's lowercase ledger status, e.g. 'credited', 'collecting'. */
  status?: string;
  struck: boolean;
  createdAt: string;
  /** e.g. 'REDEMPTION', 'CLAIM', 'QR' */
  refType?: string;
  /** e.g. RD-12345, CL-0937, a PAN- code */
  refId?: string;
  user: Party;
};
/**
 * admin_list_transactions, newest first. `type` filters by kind; `role` by the user's role;
 * from ≤ createdAt < to (ISO date-times; `to` is exclusive); `search` (≤60) matches the user's
 * name, business name, username, public ID or mobile, or the reference.
 */
export type ListTransactionsArgs = {
  type?: TransactionKind;
  role?: Role;
  from?: string;
  to?: string;
  search?: string;
  cursor?: string;
};

// ------------------------------------------------------------------ banners (ADR-0012 §1)

export type BannerLinkType = 'NONE' | 'GROUP' | 'PRODUCT' | 'DOCUMENT' | 'SCAN';
/** `id` only for GROUP (group id), PRODUCT (model number) and DOCUMENT (a document id). */
export type BannerLink = { type: BannerLinkType; id?: string };
export type AdminBanner = {
  id: string;
  order: number;
  /** Object path in the `banners` bucket. */
  imagePath: string;
  imageUrl: string;
  label: string;
  link: BannerLink;
  /** ADR-0020: who sees it in the app. At least one, always in Electrician, Dealer, Distributor order. */
  roles: Role[];
  active: boolean;
  startsAt: string | null;
  endsAt: string | null;
  /** Active and in date right now. */
  showing: boolean;
  updatedAt: string;
};
/** admin_save_banner. No id = create (imagePath and label required). */
export type SaveBannerArgs = {
  id?: string;
  imagePath?: string;
  label?: string;
  link?: BannerLink | null;
  /** ADR-0020: at least one. Left out on create = all three; on edit = unchanged. */
  roles?: Role[];
  active?: boolean;
  startsAt?: string | null;
  endsAt?: string | null;
};
/** admin_delete_banner */
export type BannerIdArgs = { id: string };

// ------------------------------------------------------------------ PDFs (ADR-0012 §2)

export type PdfFile = {
  docId: string;
  /** Object path in the `catalogue` bucket. */
  path: string;
  fileUrl: string;
  pages: number;
  sizeMb: number;
  updatedAt: string;
  updatedBy: string | null;
};
export type AdminBrochure = {
  id: string;
  order: number;
  title: string;
  category: string;
  kind: ProductKind;
  docId: string;
  pages: number;
  sizeMb: number;
  /** Null for a seeded brochure until a file is uploaded for it. */
  file: PdfFile | null;
};
/** admin_list_pdfs */
export type PdfList = {
  /** The "All products" catalogue. */
  catalogue: PdfFile | null;
  /** `docId` null: the group has no PDF in the app yet. */
  groups: { groupId: string; name: string; docId: string | null; file: PdfFile | null }[];
  brochures: AdminBrochure[];
};
/** admin_set_group_pdf. groupId 'all' = the "All products" catalogue. sizeMb ≤ 8. */
export type SetGroupPdfArgs = { groupId: string; path: string; pages: number; sizeMb: number };
/** admin_clear_group_pdf */
export type ClearGroupPdfArgs = { groupId: string };
/** admin_save_brochure. No id = create (every field required). A new file needs path, pages and sizeMb together. */
export type SaveBrochureArgs = {
  id?: string;
  title?: string;
  category?: string;
  kind?: ProductKind;
  path?: string;
  pages?: number;
  sizeMb?: number;
};
/** admin_delete_brochure */
export type BrochureIdArgs = { id: string };

// ------------------------------------------------------------------ storage (ADR-0012 §5)

/** admin_storage_usage */
export type StorageUsage = {
  buckets: { id: string; public: boolean; files: number; bytes: number; fileSizeLimit: number | null }[];
  /** banners + catalogue, against capBytes (500 MB). */
  customisationBytes: number;
  capBytes: number;
};

// ------------------------------------------------------------------ errors

export type ApiErrorCode =
  | 'UNAUTHENTICATED'
  | 'VALIDATION'
  | 'NOT_FOUND'
  | 'INVALID_STATE'
  | 'RATE_LIMITED'
  | 'NETWORK'
  /** meta: { flag: FeatureFlag } */
  | 'FEATURE_OFF'
  /** meta: { kind: 'BOX' | 'PRODUCT' }, the kind of the code scanned */
  | 'WRONG_CODE_KIND'
  /** meta: { reason: 'REQUESTS_PER_DAY' | 'DEALER_PENDING' | 'DISTRIBUTOR_PENDING'; limit: number } */
  | 'LIMIT_REACHED'
  /** meta: { reason: 'PENDING_APPROVAL' | 'PAUSED' | 'TERMINATED' } */
  | 'NOT_ACTIVE'
  | (string & {});
