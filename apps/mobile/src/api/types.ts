/**
 * The Phase 1 → Phase 2 contract (build spec §11.1, ADR-0008 §6).
 *
 * Screens call hooks, hooks call `api` (src/api/index.ts), and `api` implements PantanApi.
 * Phase 2 adds a FirebaseApi implementing this same interface, with no screen changes. So:
 * - every type here is plain serialisable JSON with ISO timestamps (maps 1:1 to Firestore);
 * - anything the UI needs must come through these types, never from mock internals.
 *
 * Methods marked "addition" aren't in the build spec's interface list but are needed by its
 * screens (e.g. CategoryProducts needs products by category).
 */

export type Role = 'ELECTRICIAN' | 'DEALER' | 'DISTRIBUTOR';
export type PartnerRole = Exclude<Role, 'ELECTRICIAN'>;
/** BLOCKED is "paused" in the admin panel; TERMINATED is "closed" (ADR-0014 §4). */
export type UserStatus = 'ACTIVE' | 'PENDING_APPROVAL' | 'BLOCKED' | 'TERMINATED';
export type Lang = 'en' | 'bn' | 'hi';
/** ISO-8601 timestamp. */
export type ISODate = string;

/** Thrown by every API method. Screens map `code` to the exact copy (build spec §11.1). */
export class ApiError extends Error {
  constructor(
    public code: ApiErrorCode,
    message: string,
    public meta?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export type ApiErrorCode =
  | 'NETWORK'
  /** meta { reason: 'PAUSED' | 'TERMINATED' } when the account was paused or closed (ADR-0014 §4). */
  | 'UNAUTHENTICATED'
  | 'NOT_FOUND'
  // auth & signup
  | 'INVALID_CREDENTIALS'
  | 'ROLE_MISMATCH' // meta: { actualRole: Role }
  | 'PENDING_APPROVAL' // meta: { applicationId: string }
  | 'WRONG_CODE'
  | 'USERNAME_TAKEN'
  | 'MOBILE_TAKEN'
  /**
   * Also meta { reason: 'AWAITING_DEALER_APPROVAL' | 'AWAITING_DISTRIBUTOR_APPROVAL' } for the guest
   * lock (ADR-0013 §3, ADR-0014 §3); sign-in's { reason: 'PAUSED' | 'TERMINATED' }; and a partner
   * that can't take cash requests { reason: 'PENDING_APPROVAL' | 'PAUSED' | 'TERMINATED' } (ADR-0014 §4).
   */
  | 'NOT_ACTIVE'
  | 'VALIDATION' // meta: { field: string }
  // product scan
  | 'ALREADY_USED' // meta: { usedAt: ISODate, byYou: boolean, productName: string }
  | 'NOT_ELIGIBLE'
  | 'INVALID'
  | 'WRONG_ROLE'
  | 'WRONG_CODE_KIND' // meta: { kind: 'BOX' | 'PRODUCT' } (the kind of the code scanned)
  // feature flags (ADR-0012 §4)
  | 'FEATURE_OFF' // meta: { flag: FeatureFlag }
  // dealer requests (ADR-0013 §2)
  | 'LIMIT_REACHED' // meta: { reason: 'REQUESTS_PER_DAY' | 'DEALER_PENDING' | 'DISTRIBUTOR_PENDING' | 'DISPUTE_MESSAGES'; limit: number }
  // redemption
  | 'PAUSED' // meta: { partner: PartnerSummary }
  | 'NOT_LINKED' // meta: { linked: PartnerSummary }
  | 'BELOW_MIN' // meta: { min: number }
  | 'INSUFFICIENT' // meta: { available: number }
  | 'ACTIVE_EXISTS' // meta: { redemptionId: string }
  | 'WINDOW_CLOSED'
  | 'INVALID_STATE'
  // usage limits (ADR-0009 §12); meta: { retryAfterSec: number }
  | 'RATE_LIMITED';

// ---------------------------------------------------------------- session & users

export interface Session {
  uid: string;
  role: Role;
  /**
   * ACTIVE, or PENDING_APPROVAL for an electrician whose dealer hasn't approved him yet: a guest
   * (ADR-0013 §3). See `isGuestSession`. A pending distributor never gets a session.
   */
  status: UserStatus;
  /** EL-10245 (ADR-0021) / DL-2231 / DS-0417, or the AP- application ID while pending. */
  publicId: string;
  /** Person's name for electricians, business name for dealers and distributors. */
  displayName: string;
}

/**
 * An electrician awaiting his dealer's approval (ADR-0013 §3), or a dealer awaiting Pantan's
 * (ADR-0014 §3, ADR-0025). He can browse, but points, scanning, redeeming and rewards answer
 * NOT_ACTIVE (meta.reason 'AWAITING_DEALER_APPROVAL' / 'AWAITING_DISTRIBUTOR_APPROVAL').
 */
export const isGuestSession = (s: Session | null | undefined): boolean =>
  !!s && (s.role === 'ELECTRICIAN' || s.role === 'DEALER') && s.status === 'PENDING_APPROVAL';

// ---------------------------------------------------------------- feature flags (ADR-0012 §4)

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

/** Every flag, in the admin panel's order. All start on; an unknown or missing one counts as on. */
export const FEATURE_FLAGS: readonly FeatureFlag[] = [
  'signup_electrician',
  'signup_dealer',
  'signup_distributor',
  'scanning',
  'redeem_electrician',
  'redeem_dealer',
  'distributor_claims',
  'offers',
  'catalogue',
  'dealer_box_scanning',
  'electrician_dealer_approval',
  'dealer_distributor_approval',
  'gifts',
];

export interface AppConfig {
  flags: Record<FeatureFlag, boolean>;
}

// ---------------------------------------------------------------- milestone gifts (ADR-0022)

/** A gift Pantan offers the caller's role, e.g. Bicycle for 500 points. */
export interface Gift {
  /** GF-00001 */
  id: string;
  name: string;
  points: number;
  /** Public URL of the uploaded picture; absent → the gift icon. */
  imageUrl?: string;
  /** ADR-0024: Pantan's details (plain text, line breaks kept, ≤ 1,000 chars); absent when empty. */
  description?: string;
}

/** `listGifts`: the caller's role's active gifts, in Pantan's order, and his figures. */
export interface GiftsOverview {
  gifts: Gift[];
  /** Spendable points, the same balance cash redemptions use. */
  available: number;
  /** Points spent on gifts (pending + delivered; rejected ones came back). */
  redeemed: number;
  lifetimeEarned: number;
}

export type GiftRequestStatus = 'PENDING' | 'DELIVERED' | 'REJECTED';

/** One of my gift requests. Points left the balance when it was made; a rejection returns them. */
export interface GiftRequest {
  /** GR-000001 */
  id: string;
  /** Absent once Pantan has deleted the gift. */
  giftId?: string;
  /** The gift's name when it was requested. */
  name: string;
  points: number;
  imageUrl?: string;
  status: GiftRequestStatus;
  createdAt: ISODate;
  decidedAt?: ISODate;
  /** Pantan's note on delivery, or the reason for a rejection. */
  note?: string;
}

// ---------------------------------------------------------------- dealer approval (ADR-0013 §2)

export type DealerRequestStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';

/** The electrician's own request (ADR-0013 §2). */
export interface MyDealerRequest {
  requestId: string;
  status: DealerRequestStatus;
  dealer: PartnerSummary;
  requestedAt: ISODate;
  decidedAt?: ISODate;
  rejectReason?: string;
  requestsLeftToday: number;
}

/** A request as the dealer sees it ("New electricians"). */
export interface ElectricianRequest {
  requestId: string;
  status: DealerRequestStatus;
  electrician: { uid: string; publicId: string; name: string; mobile: string; city: string; state: string; pincode: string };
  requestedAt: ISODate;
  decidedAt?: ISODate;
  rejectReason?: string;
}

/**
 * The dealer's own request (ADR-0014 §3): it names his distributor, and Pantan approves it
 * (ADR-0025).
 */
export interface MyDistributorRequest {
  /** DR-123456 */
  requestId: string;
  status: DealerRequestStatus;
  distributor: PartnerSummary;
  requestedAt: ISODate;
  decidedAt?: ISODate;
  rejectReason?: string;
  requestsLeftToday: number;
}

/** A dealer linked to the distributor, on his "My Dealers" list (ADR-0025). */
export interface MyDealer {
  uid: string;
  /** DL-2231 */
  publicId: string;
  /** Owner's name. */
  name: string;
  shopName: string;
  mobile: string;
  city: string;
  state?: string;
  /** BLOCKED: paused by Pantan. */
  status: 'ACTIVE' | 'BLOCKED';
  /** When Pantan approved him (or, before ADR-0025, the distributor did); else when he signed up. */
  linkedAt: ISODate;
}

/** get_alerts_since (ADR-0014 §5): notifications created since `since`, newest first. */
export interface AlertsSince {
  items: NotificationItem[];
  serverTime: ISODate;
  unreadCount: number;
}

/** check_signup_details (ADR-0014 §6): per-field verdicts, only for the fields sent. */
export type SignupField = 'mobile' | 'username' | 'email' | 'gstin';
export type SignupFieldCheck =
  | { ok: true; value?: string }
  | { ok: false; reason: 'INVALID' | 'TAKEN'; message: string };
export interface SignupDetailsCheck {
  ok: boolean;
  fields: Partial<Record<SignupField, SignupFieldCheck>>;
}

export interface PartnerSummary {
  uid: string;
  role: PartnerRole;
  /** DL-2231 / DS-0417 */
  publicId: string;
  /** Business name: "ABC Electricals", "PQR Distributors". */
  name: string;
  ownerName?: string;
  /** Dealer: "Burrabazar, Kolkata". Distributor: "Kolkata". */
  location: string;
  /** Distributor only: ["Kolkata", "Howrah", "Hooghly"]. */
  serviceAreas?: string[];
  takingRedemptions: boolean;
}

export interface UserProfile {
  uid: string;
  role: Role;
  status: UserStatus;
  publicId: string;
  /** Person's name: "Nabil", "Amit Shaw" (dealer owner), "Sanjay Bose" (distributor contact). */
  name: string;
  /** Dealer shop / distributor company name. */
  businessName?: string;
  username: string;
  email?: string;
  /** 10 digits, no +91. */
  mobile: string;
  mobileVerified: boolean;
  city: string;
  state: string;
  pincode: string;
  address?: string;
  /** Dealer: "Burrabazar, Kolkata". */
  locality?: string;
  gstin?: string;
  serviceAreas?: string[];
  language: Lang;
  photoUri?: string;
  /** Dealer only. */
  linkedDistributor?: PartnerSummary;
  /** Dealer and distributor. */
  takingRedemptions?: boolean;
  /** Distributor only: "4471". */
  bankLast4?: string;
  /** Distributor only: when the DS- ID was issued. */
  issuedAt?: ISODate;
  applicationId?: string;
  createdAt: ISODate;
}

export type UserProfileEditable = Pick<
  UserProfile,
  'name' | 'email' | 'pincode' | 'city' | 'state' | 'photoUri' | 'language'
>;

/** Where sign-up's code goes (ADR-0009 §5). `email` is required when channel is 'email'. */
export interface SignupTarget {
  channel: 'email' | 'mobile';
  mobile: string;
  email?: string;
}

interface RegisterBase {
  name: string;
  mobile: string;
  username: string;
  email?: string;
  password: string;
  /** From verifySignupOtp. */
  verificationToken: string;
}
export interface RegisterElectrician extends RegisterBase {
  pincode: string;
  city: string;
  state: string;
  language: Lang;
  /** DL-xxxx or the dealer QR payload. Required while flag electrician_dealer_approval is on. */
  dealerId?: string;
}
export interface RegisterDealer extends RegisterBase {
  shopName: string;
  gstin?: string;
  address: string;
  pincode: string;
  city: string;
  state: string;
  distributorId: string;
}
export interface RegisterDistributor extends RegisterBase {
  companyName: string;
  gstin: string;
  address: string;
  pincode: string;
  city: string;
  state: string;
  serviceAreas: string[];
}

export interface ApplicationStatus {
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  applicationId: string;
  companyName: string;
  /** Contact person, for the Distributor ID card on DistApproved. */
  ownerName: string;
  serviceAreas: string[];
  distributorId?: string;
  issuedAt?: ISODate;
}

// ---------------------------------------------------------------- wallet & ledger

export interface Wallet {
  /** Spendable. */
  available: number;
  /** HELD + CASH_GIVEN + CANCELLED_RETURNING redemptions where I'm the redeemer. */
  onHold: number;
  /** DISPUTED redemptions where I'm the redeemer. */
  frozen: number;
  /** Distributor: points reserved by pending claims. */
  inClaims: number;
  /** Points credited today (scan credits, bonuses, received redemptions). */
  todayEarned: number;
  lifetimeEarned: number;
}

/** StatusChip keys (build spec §6.3). */
export type StatusKey =
  | 'credited'
  | 'paid'
  | 'approved'
  | 'done'
  | 'received'
  | 'pending'
  | 'requested'
  | 'collecting'
  | 'returning'
  | 'review'
  | 'rejected'
  | 'cancelled';

export type LedgerType =
  | 'SCAN_CREDIT'
  | 'BONUS'
  | 'REDEEM_DEBIT'
  | 'REDEEM_CREDIT'
  | 'RETURN'
  | 'CLAIM_DEBIT'
  | 'CLAIM_RETURN'
  /** Receiver's record of an incoming redemption that was cancelled (0 points). */
  | 'REDEEM_CANCELLED'
  /** ADR-0022: a milestone gift request (struck if Pantan rejects it). */
  | 'GIFT_DEBIT';

export interface LedgerItem {
  id: string;
  type: LedgerType;
  /** Signed: +100, −500. */
  points: number;
  /** "Product Reward", "Reward Redeemed", "From Nabil", "Claim to Pantan". */
  title: string;
  /** "Pantan Modular Switch · 2× Double Points Week", "₹500 cash · ABC Electricals". */
  subtitle: string;
  status: StatusKey;
  /** Strike the amount through (cancelled / rejected / returned). */
  struck: boolean;
  /** Icon bubble: 'earn' = star, 'redeem' = gift, 'claim' = bank card. */
  icon: 'earn' | 'redeem' | 'claim';
  refType?: 'QR' | 'REDEMPTION' | 'CLAIM' | 'OFFER' | 'GIFT';
  refId?: string;
  createdAt: ISODate;
}

export type LedgerFilter = 'ALL' | 'EARNED' | 'REDEEMED';

export interface Page<T> {
  items: T[];
  nextCursor?: string;
}

// ---------------------------------------------------------------- products & scanning

/** A product group from Pantan's catalogue (ADR-0010): 'switches', 'plates', 'mcbs'… */
export type CategoryId = string;
export type ProductKind = 'switch' | 'socket' | 'mcb' | 'wire' | 'fan' | 'acc';

export interface Product {
  /** The model number: "P-101". */
  id: string;
  /** "6A 1-Way Switch" */
  name: string;
  /** "Pantan Regular Series 1-Module Switch (White)" (ProductDetail title). */
  fullName: string;
  category: CategoryId;
  categoryName: string;
  /** "Regular", "Slimlux White". Absent when the group has no series. */
  series?: string;
  /** "P-101 · Regular" */
  variant: string;
  /**
   * Addition: CategoryProducts row subtitle when it differs from `variant`. Fall back to
   * `variant` when absent.
   */
  listVariant?: string;
  kind: ProductKind;
  /** What a scan earns now; 0 while Pantan hasn't set points (ADR-0010 §2). */
  points: number;
  /** Absent until Pantan supplies it. */
  mrp?: number;
  earnsPoints: boolean;
  description: string;
  specs: { label: string; value: string }[];
  /** PdfViewer document for the brochure row, when the product has one. */
  brochureDocId?: string;
  brochureTitle?: string;
  brochurePages?: number;
  /**
   * ADR-0026: public URL of the picture Pantan uploaded (square, 200–400 px, ≤ 60 KB). Absent →
   * the app draws the product (ProductArt), as before.
   */
  imageUrl?: string;
}

export interface ProductScanPreview {
  qrId: string;
  /** "PAN-0A7K-3M2Q-9XR4": a 2–4 letter prefix (PAN, or a newer one, ADR-0026), then 12 characters. */
  code: string;
  product: Product;
  /** Points that will be credited, multiplier applied. */
  points: number;
  basePoints: number;
  multiplier?: { factor: number; label: string; offerId: string };
}

export interface ScanCredit {
  credited: number;
  wallet: Wallet;
  ledgerItem: LedgerItem;
  product: Product;
  /** Campaign bonus credited by this scan, if it hit a goal. */
  bonus?: { points: number; title: string };
}

/** claim_box_points: a ScanCredit without campaign bonuses. */
export type BoxScanCredit = Omit<ScanCredit, 'bonus'>;

// ---------------------------------------------------------------- redemption

export type RedemptionKind = 'E2D' | 'D2S';
export type RedemptionState =
  /** Waiting for the receiver to answer: Give cash or Decline (ADR-0014 §1). */
  | 'HELD'
  /** The receiver says he gave the cash; the redeemer slides to confirm. */
  | 'CASH_GIVEN'
  | 'COMPLETED'
  | 'CANCELLED_RETURNING'
  | 'RETURNED'
  | 'DISPUTED'
  | 'RESOLVED_RECEIVER'
  | 'RESOLVED_REDEEMER';

export interface PartyRef {
  uid: string;
  role: Role;
  publicId: string;
  name: string;
  /** Electrician: 10-digit mobile, shown on DealerRequestDetail. */
  mobile?: string;
  location?: string;
}

export interface Redemption {
  /** RD-20930 (electrician → dealer) or ST-5521 (dealer → distributor). */
  id: string;
  kind: RedemptionKind;
  redeemer: PartyRef;
  receiver: PartyRef;
  points: number;
  state: RedemptionState;
  createdAt: ISODate;
  /** HELD: when the request expires if the receiver doesn't answer. */
  answerBy?: ISODate;
  /** When the receiver tapped Give cash. */
  cashGivenAt?: ISODate;
  /** CASH_GIVEN: when it auto-completes if the redeemer doesn't confirm or dispute. */
  autoCompleteAt?: ISODate;
  completedAt?: ISODate;
  completedBy?: 'REDEEMER' | 'AUTO';
  cancelledAt?: ISODate;
  /** RETURNED straight from HELD: when, and why the points went back. */
  returnedAt?: ISODate;
  returnReason?: 'CANCELLED' | 'DECLINED' | 'EXPIRED';
  /** DISPUTED: who raised it (the receiver after a cancel, or the redeemer: "I didn't get the cash"). */
  disputedBy?: 'REDEEMER' | 'RECEIVER';
  /** CANCELLED_RETURNING: when the points go back to the redeemer. */
  returnAt?: ISODate;
  /** CANCELLED_RETURNING: last moment the receiver can report cash given. */
  reportDeadline?: ISODate;
  reportedAt?: ISODate;
  resolvedAt?: ISODate;
  resolution?: 'RECEIVER' | 'REDEEMER';
}

// ------------------------------------------------------------------ dispute messages (ADR-0023)

/** Who wrote a dispute message: the person cashing out, the one handing over cash, or Pantan. */
export type DisputeAuthor = 'REDEEMER' | 'RECEIVER' | 'ADMIN';

export interface DisputeMessage {
  id: string;
  author: DisputeAuthor;
  /** I wrote it. Never true for Pantan's messages. */
  mine: boolean;
  /** 'Pantan' for ADMIN; else the person's display name (the shop for dealers and distributors). */
  name: string;
  body: string;
  createdAt: ISODate;
  /** Pantan's decision: who got the points, then the admin's note. Left out otherwise. */
  decision?: true;
}

/** One redemption's dispute thread, oldest first (supabase/CONTRACT-0023.md). */
export interface DisputeThread {
  redemptionId: string;
  state: RedemptionState;
  /** DISPUTED: I may write. Once Pantan decides, it's read only. */
  canPost: boolean;
  messages: DisputeMessage[];
}

export interface IncomingGroups {
  inProgress: Redemption[];
  today: Redemption[];
  earlier: Redemption[];
}

export interface MyQr {
  payload: string;
  takingRedemptions: boolean;
  /** Dealer shows today; distributor shows this week (build spec §9.4–9.5). */
  todayCount: number;
  todayAmount: number;
  weekCount: number;
  weekAmount: number;
  /** Newest HELD (else CASH_GIVEN) incoming redemption, for the amber alert. */
  inProgress?: Redemption;
}

export interface DistributorCard {
  name: string;
  ownerName: string;
  serviceAreas: string[];
  distributorId: string;
  issuedAt: ISODate;
  qrPayload: string;
}

// ---------------------------------------------------------------- claims (distributor)

export interface LocalFile {
  uri: string;
  name: string;
  mimeType: string;
  size?: number;
}

export type ClaimStatus = 'SUBMITTED' | 'UNDER_REVIEW' | 'APPROVED' | 'PAID' | 'REJECTED';

export interface Claim {
  /** CL-0937 */
  id: string;
  points: number;
  amount: number;
  invoice?: { name: string; mimeType: string };
  status: ClaimStatus;
  createdAt: ISODate;
  reviewedAt?: ISODate;
  paidAt?: ISODate;
  paymentRef?: string;
  rejectReason?: string;
}

// ---------------------------------------------------------------- content

/** In-app navigation target: a route name from spec/ui/screens.yaml plus params. */
export interface DeepLink {
  screen: string;
  params?: Record<string, string | number | boolean>;
}

export interface Banner {
  id: string;
  order: number;
  /** "LIVE SCHEME", "NEW OFFER", "NEW LAUNCH" */
  pill: string;
  /** Live countdown if `endsAt` is set, else `rightPillText` ("Till 31 Oct", "28 Sep"). */
  endsAt?: ISODate;
  rightPillText?: string;
  eyebrow: string;
  title: string;
  subtitle: string;
  coinBig: string;
  coinSmall: string;
  cta: { label: string; link: DeepLink };
}

/** ADR-0012: a picture banner. The designed `Banner` is unchanged and has no `type`. */
export interface PictureBanner {
  id: string;
  order: number;
  type: 'PICTURE';
  /** Public URL of the uploaded picture (1080 × 600 recommended). */
  imageUrl: string;
  /** Alt text. */
  label: string;
  link?: DeepLink;
}
export type HomeBanner = Banner | PictureBanner;
export const isPictureBanner = (b: HomeBanner): b is PictureBanner => (b as PictureBanner).type === 'PICTURE';

export interface OfferCardItem {
  id: string;
  kind: 'OFFER' | 'CAMPAIGN';
  /** "Offer" / "Reward Campaign" */
  tag: string;
  title: string;
  date: string;
  body: string;
  progress?: { current: number; goal: number; label: string };
  link?: DeepLink;
  linkLabel?: string;
}

export interface NewProductCard {
  id: string;
  title: string;
  date: string;
  /** Addition: card body ("New finishes, same easy wiring. Full specs in the PDF."). */
  body?: string;
  linkLabel: string;
  link: DeepLink;
  kind: ProductKind;
}

export interface UpdateItem {
  id: string;
  title: string;
  date: string;
  isNew: boolean;
  link?: DeepLink;
}

export interface OffersFeed {
  /** Absent when there are no banners (e.g. before Pantan adds any offers). */
  hero?: Banner & { endsAt: ISODate; total: number; index: number };
  offers: OfferCardItem[];
  newProducts: NewProductCard[];
  updates: UpdateItem[];
}

export interface OfferDetail {
  id: string;
  eyebrow: string;
  title: string;
  subtitle: string;
  endsAt?: ISODate;
  /** "Valid 20–30 Sep 2026" */
  validText: string;
  coinBig: string;
  coinSmall: string;
  rows: { label: string; value: string }[];
  steps: string[];
  rules: string;
}

/** A product group on the Products tab (ADR-0010 §4). */
export interface CategoryPdf {
  id: CategoryId;
  name: string;
  keywords: string[];
  kind: ProductKind;
  /** ISO; shown as "Updated 18 Sep". */
  updatedAt: ISODate;
  productCount: number;
  /** Series in the group, in catalogue order ("Regular", "Flat"…). Empty if none. */
  series?: string[];
  /** The group's PDF catalogue, present only once Pantan has uploaded one. */
  docId?: string;
  pages?: number;
  sizeMb?: number;
  /** Public URL of the uploaded PDF; absent → use the bundled sample. */
  fileUrl?: string;
}

export interface PdfDocument {
  /** Route-level id: 'switches' … 'accessories', 'catalogue', or a brochure id. */
  id: string;
  /** "Switches Catalogue" */
  title: string;
  /** Page-1 eyebrow: "PRODUCT RANGE 2026" / "COMPLETE RANGE · 2026". */
  eyebrow: string;
  /** Page-1 title: "Switches" / "Product Catalogue". */
  coverTitle: string;
  kind: ProductKind;
  pages: number;
  sizeMb: number;
  updatedAt: ISODate;
  features: string[];
  rows: { product: string; rating: string; code: string }[];
  /** Key into the bundled sample PDFs (assets/pdfs). "" = no bundled sample: open `fileUrl`. */
  assetKey: string;
  isCatalogue: boolean;
  /** Public URL of the uploaded PDF; absent → use the bundled sample. */
  fileUrl?: string;
}

export interface Brochure {
  id: string;
  category: string;
  title: string;
  pages: number;
  sizeMb: number;
  kind: ProductKind;
  docId: string;
  /** Public URL of the uploaded PDF; absent → use the bundled sample. */
  fileUrl?: string;
  /** The upload's date, when there is one. */
  updatedAt?: ISODate;
}

export interface DownloadDoc {
  id: string;
  title: string;
  sizeMb: number;
  addedAt: ISODate;
  assetKey: string;
  /** Opens in PdfViewer when set; otherwise Open uses the share sheet. */
  docId?: string;
}

export type NotificationTone = 'green' | 'amber' | 'red' | 'ink' | 'blue';

export interface NotificationItem {
  id: string;
  type: string;
  title: string;
  body: string;
  createdAt: ISODate;
  read: boolean;
  tone: NotificationTone;
  /** Icon name from src/components/icons. */
  icon: string;
  deepLink?: DeepLink;
}

export interface Faq {
  id: string;
  q: string;
  a: string;
}

export type ContentKey = 'about' | 'privacy' | 'terms' | 'social' | 'support';

export interface ContentBlock {
  key: ContentKey;
  title: string;
  lastUpdated?: string;
  /** True while the client hasn't supplied real text (shows the amber "Sample text" banner). */
  isSample: boolean;
  /** `url` (addition): the Follow link on 'social' rows, so Phase 2 can serve it from content/. */
  sections: { heading?: string; body: string; url?: string }[];
  /**
   * ADR-0019: 'terms' and 'privacy' text the admin wrote, in the simple format (blank lines
   * between paragraphs, "# " headings, "- " bullets; src/utils/simpleText.ts). When present the
   * app renders it instead of `sections`, which the server keeps for older apps.
   */
  body?: string;
  /** ADR-0019: on 'support' only. Null hides that row; no `support` at all means the bundled details. */
  support?: SupportDetails;
}

/** ADR-0019: the Help & Support contact details the admin sets. */
export interface SupportDetails {
  phone: string | null;
  /** Shown whole, e.g. "Mon–Sat, 9 AM – 7 PM". */
  hours: string | null;
  email: string | null;
  whatsapp: string | null;
}

// ---------------------------------------------------------------- the interface

export interface PantanApi {
  // app config (ADR-0012 §4)
  /** Before sign-in too. */
  getAppConfig(): Promise<AppConfig>;

  // session & auth
  /** A guest electrician gets his session too (status PENDING_APPROVAL). */
  getSession(): Promise<Session | null>;
  /**
   * Errors: INVALID_CREDENTIALS, ROLE_MISMATCH, PENDING_APPROVAL (distributor), NOT_ACTIVE
   * (meta.reason PAUSED / TERMINATED). An electrician awaiting his dealer, or a dealer awaiting his
   * distributor, signs in as a guest (status PENDING_APPROVAL), with no error.
   */
  login(p: { role: Role; identifier: string; password: string }): Promise<Session>;
  logout(): Promise<void>;
  requestPasswordReset(email: string): Promise<void>;
  /** Errors: MOBILE_TAKEN, VALIDATION (field email, reason taken). */
  sendSignupOtp(target: SignupTarget): Promise<{ resendInSec: number }>;
  /** Errors: WRONG_CODE. */
  verifySignupOtp(target: SignupTarget, code: string): Promise<{ verificationToken: string }>;
  isUsernameAvailable(username: string): Promise<boolean>;
  /** ADR-0014 §6: checks the details step's fields before a code is sent. Errors: VALIDATION (role). */
  checkSignupDetails(p: { role?: Role; mobile?: string; username?: string; email?: string; gstin?: string }): Promise<SignupDetailsCheck>;
  /**
   * Approval flag on: needs `dealerId`, returns a guest session (PENDING_APPROVAL) and sends that
   * dealer a request. Flag off: ACTIVE at once. Errors: VALIDATION (field dealerId), NOT_FOUND,
   * NOT_ACTIVE, LIMIT_REACHED (DEALER_PENDING), FEATURE_OFF.
   */
  registerElectrician(p: RegisterElectrician): Promise<Session>;
  /** Errors: NOT_FOUND, NOT_ACTIVE. */
  lookupDealer(dealerId: string): Promise<PartnerSummary>;
  /** Errors: NOT_FOUND, NOT_ACTIVE. */
  lookupDistributor(distributorId: string): Promise<PartnerSummary>;
  /**
   * Approval flag on (dealer_distributor_approval): a guest session (PENDING_APPROVAL), linked to
   * that distributor, and a request for Pantan to approve (ADR-0025). Flag off: ACTIVE at once. Errors: VALIDATION, NOT_FOUND,
   * NOT_ACTIVE, LIMIT_REACHED (DISTRIBUTOR_PENDING).
   */
  registerDealer(p: RegisterDealer): Promise<Session>;
  registerDistributor(p: RegisterDistributor): Promise<{ applicationId: string }>;
  getApplicationStatus(applicationId: string): Promise<ApplicationStatus>;
  /** Addition: logs a just-approved distributor in (DistApproved "Go to Home"). */
  activateApprovedDistributor(applicationId: string): Promise<Session>;

  // profile
  getMe(): Promise<UserProfile>;
  updateProfile(p: Partial<UserProfileEditable>): Promise<UserProfile>;

  // dealer approval, electrician side (ADR-0013 §2)
  /** Pending (guest) electrician. Null when he has no request. */
  getMyDealerRequest(): Promise<MyDealerRequest | null>;
  /** Errors: NOT_FOUND, NOT_ACTIVE, INVALID_STATE, LIMIT_REACHED. */
  changeDealer(dealerId: string): Promise<MyDealerRequest>;

  // dealer approval, dealer side
  /** Dealer. PENDING (default) or DECIDED. */
  listElectricianRequests(status?: 'PENDING' | 'DECIDED'): Promise<ElectricianRequest[]>;
  /** Errors: NOT_FOUND, INVALID_STATE. */
  approveElectrician(requestId: string): Promise<ElectricianRequest>;
  /** Errors: VALIDATION (field reason), NOT_FOUND, INVALID_STATE. */
  rejectElectrician(requestId: string, reason?: string): Promise<ElectricianRequest>;

  // dealer approval (ADR-0014 §3): Pantan's admin decides (ADR-0025), not the distributor
  /** Pending (guest) dealer. Null when he has no request. */
  getMyDistributorRequest(): Promise<MyDistributorRequest | null>;
  /** Re-sends his request naming another distributor. Errors: VALIDATION, NOT_FOUND, NOT_ACTIVE, INVALID_STATE, LIMIT_REACHED. */
  changeDistributor(distributorId: string): Promise<MyDistributorRequest>;
  /** Distributor: his linked dealers, active or paused, by shop name ("My Dealers", ADR-0025). */
  listMyDealers(): Promise<MyDealer[]>;

  // wallet & ledger
  getWallet(): Promise<Wallet>;
  getLedger(q: { filter: LedgerFilter; cursor?: string }): Promise<Page<LedgerItem>>;

  // milestone gifts (ADR-0022, supabase/CONTRACT-0022.md) — electrician and dealer
  /** Guests may look. Errors: WRONG_ROLE. */
  listGifts(): Promise<GiftsOverview>;
  /**
   * Debits the gift's points at once and opens a PENDING request. Errors: NOT_ACTIVE (guest),
   * WRONG_ROLE, FEATURE_OFF (gifts), NOT_FOUND, INSUFFICIENT (meta available, points).
   */
  redeemGift(giftId: string): Promise<{ request: GiftRequest; wallet: Wallet }>;
  /** Newest first, at most 50. */
  listMyGiftRequests(): Promise<GiftRequest[]>;

  // product scan (electrician)
  /** Errors: ALREADY_USED, NOT_ELIGIBLE, INVALID, WRONG_ROLE, WRONG_CODE_KIND, FEATURE_OFF. ADR-0026: a code may carry any 2–4 letter prefix; the server decides which are valid. */
  verifyProductCode(codeOrPayload: string): Promise<ProductScanPreview>;
  claimProductPoints(qrId: string): Promise<ScanCredit>;

  // box scan (dealer, ADR-0013 §1)
  /**
   * Dealer. Errors: INVALID, WRONG_CODE_KIND, ALREADY_USED, NOT_ELIGIBLE, FEATURE_OFF. No
   * `multiplier`; `points`/`basePoints` are the dealer's, `product.points` the electrician's.
   */
  verifyBoxCode(codeOrPayload: string): Promise<ProductScanPreview>;
  claimBoxPoints(qrId: string): Promise<BoxScanCredit>;

  // redemption — redeemer side
  /** Errors: INVALID, PAUSED, NOT_LINKED, NOT_ACTIVE (meta.reason, meta.partner). */
  resolvePartnerQr(payload: string, expect: PartnerRole): Promise<PartnerSummary>;
  /** Errors: BELOW_MIN, INSUFFICIENT, ACTIVE_EXISTS, PAUSED, NOT_LINKED, NOT_ACTIVE. */
  createRedemption(p: { partnerId: string; points: number }): Promise<Redemption>;
  getRedemption(id: string): Promise<Redemption>;
  /** My HELD / CASH_GIVEN (else CANCELLED_RETURNING / DISPUTED) outgoing redemption, if any. */
  getActiveRedemption(): Promise<Redemption | null>;
  /** CASH_GIVEN → COMPLETED. Errors: INVALID_STATE (HELD: reason WAITING_FOR_RECEIVER). */
  confirmCashReceived(id: string): Promise<Redemption>;
  /** HELD → RETURNED (CANCELLED). Errors: INVALID_STATE (CASH_GIVEN). */
  cancelRedemption(id: string): Promise<Redemption>;
  /** "I didn't get the cash": CASH_GIVEN → DISPUTED (by REDEEMER). Errors: INVALID_STATE. */
  reportCashNotReceived(id: string): Promise<Redemption>;

  // dispute messages (ADR-0023) — the redeemer or receiver of that redemption
  /** The thread (empty if it was never disputed). Errors: NOT_FOUND (not mine). */
  listDisputeMessages(id: string): Promise<DisputeThread>;
  /**
   * Writes while DISPUTED; returns the thread. Errors: VALIDATION (field body; max 500),
   * INVALID_STATE (not disputed, or resolved: reason RESOLVED), LIMIT_REACHED (100 per person), NOT_FOUND.
   */
  postDisputeMessage(id: string, body: string): Promise<DisputeThread>;

  // redemption — receiver side (dealer / distributor)
  listIncomingRedemptions(): Promise<IncomingGroups>;
  /** HELD → CASH_GIVEN (GIVE_CASH) or RETURNED (DECLINE). Errors: VALIDATION, NOT_FOUND, INVALID_STATE. */
  answerRedemption(id: string, answer: 'GIVE_CASH' | 'DECLINE'): Promise<Redemption>;
  /** Errors: WINDOW_CLOSED, INVALID_STATE. */
  reportCashGiven(id: string): Promise<Redemption>;
  getMyQr(): Promise<MyQr>;
  setTakingRedemptions(on: boolean): Promise<void>;
  getDistributorCard(): Promise<DistributorCard>;

  // claims (distributor)
  createClaim(p: { points: number; invoice?: LocalFile }): Promise<Claim>;
  listClaims(): Promise<Claim[]>;
  /** Addition. */
  getClaim(id: string): Promise<Claim>;

  // content
  /** Designed and picture banners in carousel order. */
  getHomeBanners(): Promise<HomeBanner[]>;
  getOffers(): Promise<OffersFeed>;
  getOffer(id: string): Promise<OfferDetail>;
  getCategories(): Promise<CategoryPdf[]>;
  getDocument(id: string): Promise<PdfDocument>;
  getBrochures(): Promise<Brochure[]>;
  getDownloads(): Promise<DownloadDoc[]>;
  /** By model number or product code. ADR-0026: `imageUrl` when Pantan uploaded a picture. */
  getProduct(id: string): Promise<Product>;
  /** Addition: CategoryProducts. ADR-0026: `imageUrl` when Pantan uploaded a picture. */
  getProducts(category: CategoryId): Promise<Product[]>;
  getNotifications(): Promise<NotificationItem[]>;
  markAllNotificationsRead(): Promise<void>;
  /** Addition: opening one notification marks it read. */
  markNotificationRead(id: string): Promise<void>;
  /** ADR-0014 §5: live in-app alerts. Without `since`, items is empty (sets the starting point). */
  getAlertsSince(since?: ISODate): Promise<AlertsSince>;
  /**
   * ADR-0016: this device's native FCM token, so redemption pushes reach it. After sign-in, on
   * each app start and when the token changes. Moves the token from any other account.
   */
  registerPushToken(token: string): Promise<void>;
  /** ADR-0016: on logout, before the session is cleared. Only the caller's own token. */
  unregisterPushToken(token: string): Promise<void>;
  getFaqs(): Promise<Faq[]>;
  getContent(key: ContentKey): Promise<ContentBlock>;
  submitIssue(p: { category: string; text: string; photo?: LocalFile; refId?: string }): Promise<{
    ticketId: string;
  }>;
}
