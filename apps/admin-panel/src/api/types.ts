/**
 * The admin panel's contract with the backend (ADR-0011).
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
export type UserStatus = 'ACTIVE' | 'PENDING_APPROVAL' | 'BLOCKED';
export type ApplicationStatus = 'PENDING' | 'APPROVED' | 'REJECTED';
export type ClaimStatus = 'SUBMITTED' | 'UNDER_REVIEW' | 'APPROVED' | 'PAID' | 'REJECTED';
export type RedemptionState =
  | 'HELD'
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
  /** PAN-10245, DL-2231, DS-0417, or AP-xxxxx while a distributor is pending. */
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
  /** Redemptions in state HELD. */
  redemptionsHeld: { count: number; points: number };
  /** Electricians waiting for their dealer's approval (ADR-0013). */
  electricianRequestsPending: number;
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
  /** UTR / payment reference, set when paid. */
  paymentRef?: string;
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
/** admin_pay_claim. `paymentRef` (UTR) is required, up to 60 characters. */
export type PayClaimArgs = { id: string; paymentRef: string };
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
  cancelledAt?: string;
  reportedAt?: string;
  resolvedAt?: string;
  resolution?: 'RECEIVER' | 'REDEEMER';
  /** The person cashing out points. `reportedCancels` = cancellations reported against them. */
  redeemer: Party & { reportedCancels: number };
  /** The dealer or distributor who handed over the cash. */
  receiver: Party;
};

/** admin_list_disputes. 'DISPUTED' (the default) oldest first; 'RESOLVED' newest first. */
export type ListDisputesArgs = { state?: 'DISPUTED' | 'RESOLVED'; cursor?: string };
/**
 * admin_resolve_dispute. `to` is who the points go to. `note` (up to 300 characters) explains
 * the decision; the backend keeps it in the activity log.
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
};

/**
 * admin_list_users, newest first. `search` (up to 60 characters) matches name, business name,
 * username, public ID, mobile or email, case-insensitively, anywhere in the text.
 */
export type ListUsersArgs = { role?: Role; status?: UserStatus; search?: string; cursor?: string };

export type LedgerRow = {
  id: string;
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
  paymentRef?: string;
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
  /** Newest 50 ledger rows. */
  ledger: LedgerRow[];
  /** Newest 20 redemptions on either side. */
  redemptions: RedemptionRow[];
  /** Newest 20 claims (distributors only; otherwise empty). */
  claims: ClaimSummary[];
  /** How many product codes this user has scanned. */
  scans: number;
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
  /** Per-product dealer points per box. Null = use the group's default. */
  dealerPoints: number | null;
  /** What a box scan credits the dealer now: null if it doesn't earn for dealers. */
  effectiveDealerPoints: number | null;
  /** Whole rupees. Null = not set. */
  mrp: number | null;
  earnsPoints: boolean;
  active: boolean;
  /** Product codes (inside the box) in batches that aren't voided. */
  codesIssued: number;
  /** Product codes scanned. */
  codesUsed: number;
  /** Box codes (on top of the box) in batches that aren't voided; equals codesIssued. */
  boxCodesIssued: number;
  boxCodesUsed: number;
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
  voided: boolean;
  voidedAt?: string;
  /** Product codes (inside the box) from this batch already scanned. */
  used: number;
  /** Box codes from this batch already scanned (ADR-0013). */
  boxUsed: number;
};

/** admin_generate_qr_batch / admin_get_qr_batch / admin_void_qr_batch. */
export type BatchDetail = {
  batchId: string;
  productId: string;
  firstSerial: number;
  /** Boxes: the batch has this many product codes and as many box codes. */
  count: number;
  voided: boolean;
  /** Product labels (inside the box), in serial order, e.g. "PAN-7100-000Z-ZAH0". */
  codes: string[];
  /** Box labels (outside), same order as `codes`: boxCodes[k] belongs with codes[k]. */
  boxCodes: string[];
};

/** admin_list_qr_batches, newest first. */
export type ListBatchesArgs = { productId?: string; cursor?: string };
/** admin_generate_qr_batch. `count` is 1–2,000. */
export type GenerateBatchArgs = { productId: string; count: number };
export type BatchIdArgs = { batchId: string };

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
  | 'electrician_dealer_approval';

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
  /** meta: { reason: 'REQUESTS_PER_DAY' | 'DEALER_PENDING'; limit: number } */
  | 'LIMIT_REACHED'
  | (string & {});
