/**
 * In-memory mock database (build spec §11.2–11.3), shaped like the Phase 2 Firestore
 * collections so FirebaseApi maps 1 : 1. Loaded from AsyncStorage on start, seeded on first run
 * or reset, persisted after every mutating call.
 *
 * Every document type is plain JSON with ISO timestamps. The store never exposes these objects
 * to screens: MockApi maps them to the `types.ts` shapes and deep-copies every result.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

import { FEATURE_FLAGS } from '../types';
import type {
  Banner,
  Brochure,
  CategoryId,
  CategoryPdf,
  ClaimStatus,
  ContentBlock,
  ContentKey,
  DealerRequestStatus,
  DeepLink,
  DownloadDoc,
  Faq,
  FeatureFlag,
  ISODate,
  Lang,
  LedgerItem,
  NotificationItem,
  PdfDocument,
  PictureBanner,
  Product,
  ProductKind,
  RedemptionKind,
  RedemptionState,
  Role,
  UserStatus,
} from '../types';

export const DB_KEY = 'pantan.mockdb.v1';
/**
 * Bumped when the seed's shape changes, so devices reseed. 2: Pantan's real catalogue (ADR-0010).
 * 3: box codes and dealer approval (ADR-0013), feature flags and picture banners (ADR-0012).
 * 4: the cash handshake, distributors approving dealers, paused/closed accounts (ADR-0014).
 * 5: electrician IDs start with EL- (ADR-0021).
 */
export const DB_SCHEMA = 5;

/** settings/app (§11.2). Refreshed from src/config/app.ts on every load. */
export interface AppSettings {
  pointValueInr: number;
  minRedeemElectrician: number;
  cancelReturnHours: number;
  autoCompleteHours: number;
  reportWindowHours: number;
  /** Dealer requests one electrician may send per IST day, sign-up included (ADR-0013 §2). */
  electricianRequestsPerDay: number;
  /** Requests one dealer may have waiting (ADR-0013 §2). */
  dealerPendingRequestsMax: number;
  /** A receiver's time to answer a cash request before it expires (ADR-0014 §1). */
  receiverAnswerMinutes: number;
  /** Distributor requests one dealer may send per IST day, sign-up included (ADR-0014 §2). */
  dealerRequestsPerDay: number;
  /** Requests one distributor may have waiting (ADR-0014 §2). */
  distributorPendingRequestsMax: number;
}

/** Every flag on: the seed, and the fallback for any flag a stored database lacks. */
export const allFlagsOn = (): Record<FeatureFlag, boolean> =>
  Object.fromEntries(FEATURE_FLAGS.map((f) => [f, true])) as Record<FeatureFlag, boolean>;

/** users/{uid} */
export interface UserDoc {
  uid: string;
  role: Role;
  status: UserStatus;
  /** Person's name (electrician, dealer owner, distributor contact). */
  name: string;
  /** Dealer shop / distributor company. */
  businessName?: string;
  username: string;
  email?: string;
  /** 10 digits, no +91. */
  mobile: string;
  mobileVerified: boolean;
  /** EL-/DL-/DS- (ADR-0021), or the AP- application ID while a distributor is pending. */
  publicId: string;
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
  linkedDistributorUid?: string;
  takingRedemptions?: boolean;
  bankLast4?: string;
  issuedAt?: ISODate;
  applicationId?: string;
  createdAt: ISODate;
  /** Seeded demo account: any non-empty password logs in (build spec §11.4). */
  seeded?: boolean;
  /** Only while BLOCKED (paused): the status Resume restores (ADR-0014 §3). */
  pausedFrom?: 'ACTIVE' | 'PENDING_APPROVAL';
}

/**
 * Firebase Auth stand-in. Kept apart from users/{uid} the way Phase 2 keeps passwords in Auth.
 * Seeded accounts have no password (any non-empty one works); sign-ups store theirs.
 */
export interface AuthDoc {
  password?: string;
}

/** wallets/{uid} */
export interface WalletDoc {
  available: number;
  onHold: number;
  frozen: number;
  inClaims: number;
  lifetimeEarned: number;
  updatedAt: ISODate;
}

/** ledger/{id} */
export interface LedgerDoc extends LedgerItem {
  uid: string;
}

/** skus/{skuId}. The product view plus admin state. */
export interface SkuDoc extends Product {
  active: boolean;
  /** Display order within its category (CategoryProducts). */
  order: number;
  /**
   * What a box code of this product earns the dealer (ADR-0013 §1): the product's override, else
   * its group's default. Absent = box codes don't earn (NOT_ELIGIBLE).
   */
  dealerPoints?: number;
}

/** A product group (CategoryPdf) plus admin state. `visible: false` = hidden (ADR-0012). */
export interface CategoryDoc extends CategoryPdf {
  visible?: boolean;
}

/** Which scanner a code is for (ADR-0013 §1): PRODUCT inside the box, BOX on top of it. */
export type QrKind = 'PRODUCT' | 'BOX';

/** qrCodes/{qrId}. qrId is the printed code itself, so lookup is O(1) (ADR-0006). */
export interface QrCodeDoc {
  id: string;
  skuId: string;
  /** "PAN-0A7K-3M2Q-9XR4" (ADR-0010 §3) */
  code: string;
  /** Absent = PRODUCT (every code before ADR-0013). Live, the serial carries it (box = + 2²⁴). */
  kind?: QrKind;
  status: 'UNUSED' | 'USED' | 'VOID';
  usedBy?: string;
  usedAt?: ISODate;
  batchId: string;
  /** Demo only: order in which the viewfinder-tap simulation hands out unused codes. */
  demoOrder?: number;
}

/** redemptions/{id} */
export interface RedemptionDoc {
  id: string;
  kind: RedemptionKind;
  redeemerUid: string;
  receiverUid: string;
  points: number;
  state: RedemptionState;
  createdAt: ISODate;
  /** HELD: when the request expires unanswered (ADR-0014 §1). */
  answerBy?: ISODate;
  cashGivenAt?: ISODate;
  /** Set from CASH_GIVEN: cashGivenAt + autoCompleteHours. */
  autoCompleteAt?: ISODate;
  completedAt?: ISODate;
  completedBy?: 'REDEEMER' | 'AUTO';
  cancelledAt?: ISODate;
  returnedAt?: ISODate;
  returnReason?: 'CANCELLED' | 'DECLINED' | 'EXPIRED';
  disputedBy?: 'REDEEMER' | 'RECEIVER';
  /** Old cancel path only (CANCELLED_RETURNING). */
  returnAt?: ISODate;
  reportDeadline?: ISODate;
  reportedAt?: ISODate;
  resolvedAt?: ISODate;
  resolution?: 'RECEIVER' | 'REDEEMER';
}

/** claims/{id} */
export interface ClaimDoc {
  id: string;
  distributorUid: string;
  points: number;
  invoice?: { name: string; mimeType: string; uri?: string };
  status: ClaimStatus;
  createdAt: ISODate;
  reviewedAt?: ISODate;
  paidAt?: ISODate;
  paymentRef?: string;
  rejectReason?: string;
}

/** distributorApplications/{id} (id = AP-xxxxx) */
export interface ApplicationDoc {
  id: string;
  uid: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  submittedAt: ISODate;
  reviewedBy?: string;
  reviewedAt?: ISODate;
  distributorId?: string;
}

/** offers/{id} */
export interface OfferDoc {
  id: string;
  type: 'MULTIPLIER' | 'CAMPAIGN' | 'ANNOUNCEMENT' | 'NEW_PRODUCT';
  order: number;
  title: string;
  /** Card body / multiplier label source. */
  subtitle: string;
  /** Card date as printed ("19 Sep"). */
  dateText: string;
  startsAt?: ISODate;
  endsAt?: ISODate;
  /** MULTIPLIER and CAMPAIGN: categories that count. Undefined = every eligible product. */
  eligibleCategories?: CategoryId[];
  /** MULTIPLIER */
  multiplier?: number;
  /** MULTIPLIER: shown on ScanResult and in the ledger subtitle ("Double Points Week"). */
  label?: string;
  /** CAMPAIGN */
  goal?: number;
  bonus?: number;
  bonusTitle?: string;
  /** Offers-screen card. */
  card?: { kind: 'OFFER' | 'CAMPAIGN'; tag: string; showProgress: boolean; linkLabel?: string };
  /** NEW_PRODUCT / ANNOUNCEMENT */
  kind?: ProductKind;
  isNew?: boolean;
  link?: DeepLink;
  linkLabel?: string;
  /** OfferDetail content. `validText` undefined = computed from startsAt/endsAt. */
  detail?: {
    eyebrow: string;
    title: string;
    subtitle: string;
    validText?: string;
    showEndsAt: boolean;
    coinBig: string;
    coinSmall: string;
    rows: { label: string; value: string }[];
    steps: string[];
  };
}

/** banners/{id}. `endsAt` is read live from the linked offer. */
export interface BannerDoc extends Omit<Banner, 'endsAt'> {
  offerId?: string;
  /** ADR-0020: who sees it on Home. Absent = everyone. */
  roles?: Role[];
  /** Offers-hero variant of the subtitle (the HTML words it slightly differently). */
  heroSubtitle?: string;
}

/** A picture banner (ADR-0012) and when it shows: `active` and `startsAt ≤ now < endsAt`. */
export interface PictureBannerDoc extends PictureBanner {
  active: boolean;
  /** ADR-0020: who sees it on Home. Absent = everyone (banners saved before ADR-0020). */
  roles?: Role[];
  startsAt?: ISODate;
  endsAt?: ISODate;
}

/** electricianRequests/{id} (id = ER-123456): an electrician asking a dealer to approve him. */
export interface ElectricianRequestDoc {
  id: string;
  electricianUid: string;
  dealerUid: string;
  status: DealerRequestStatus;
  createdAt: ISODate;
  decidedAt?: ISODate;
  /** 'DEALER', or the admin who decided for him. */
  decidedBy?: string;
  rejectReason?: string;
}

/**
 * dealerRequests/{id} (id = DR-123456): a new dealer asking to join, naming his distributor
 * (ADR-0014 §2). Pantan's admin decides (ADR-0025).
 */
export interface DealerRequestDoc {
  id: string;
  dealerUid: string;
  distributorUid: string;
  status: DealerRequestStatus;
  createdAt: ISODate;
  decidedAt?: ISODate;
  /** The admin who decided; 'DISTRIBUTOR' on requests decided before ADR-0025. */
  decidedBy?: string;
  rejectReason?: string;
}

/** tickets/{id} */
export interface TicketDoc {
  id: string;
  uid: string | null;
  category: string;
  text: string;
  photoUrl?: string;
  refId?: string;
  status: 'OPEN';
  createdAt: ISODate;
}

/** content/{key}. Rebuilt from config on every load so placeholder edits apply without a reset. */
export interface ContentDoc {
  faqs: Faq[];
  blocks: Record<ContentKey, ContentBlock>;
}

export interface CampaignProgressDoc {
  count: number;
  bonusCredited: boolean;
}

export interface MockDb {
  schema: number;
  seededAt: ISODate;
  /** Demo clock offset (time travel), build spec §11.3. */
  demoOffsetMs: number;
  session: { uid: string } | null;
  users: Record<string, UserDoc>;
  auth: Record<string, AuthDoc>;
  wallets: Record<string, WalletDoc>;
  ledger: Record<string, LedgerDoc>;
  skus: Record<string, SkuDoc>;
  qrCodes: Record<string, QrCodeDoc>;
  redemptions: Record<string, RedemptionDoc>;
  claims: Record<string, ClaimDoc>;
  distributorApplications: Record<string, ApplicationDoc>;
  offers: Record<string, OfferDoc>;
  banners: BannerDoc[];
  /** Picture banners uploaded in the admin panel (ADR-0012). None in the seed. */
  pictureBanners: PictureBannerDoc[];
  categories: Record<string, CategoryDoc>;
  documents: Record<string, PdfDocument>;
  brochures: Brochure[];
  downloads: DownloadDoc[];
  /** notifications/{uid}/items, newest first. */
  notifications: Record<string, NotificationItem[]>;
  content: ContentDoc;
  settings: AppSettings;
  tickets: Record<string, TicketDoc>;
  /** Fraud flags (data only in Phase 1, §10.2): reported cancellations per redeemer. */
  fraudFlags: Record<string, { reportedCancels: number }>;
  /** Campaign progress per offer per user (§10.1). */
  campaignProgress: Record<string, Record<string, CampaignProgressDoc>>;
  /** Sign-up OTP verification tokens → mobile. */
  otpTokens: Record<string, { mobile: string; createdAt: ISODate }>;
  /** Feature flags (ADR-0012 §4). All on in the seed; the Demo Panel can flip them. */
  flags: Record<FeatureFlag, boolean>;
  /** Dealer requests from new electricians (ADR-0013 §2). */
  electricianRequests: Record<string, ElectricianRequestDoc>;
  /** Dealer requests to their distributor (ADR-0014 §2). */
  dealerRequests: Record<string, DealerRequestDoc>;
  /**
   * Milestone gifts (ADR-0022), set by Pantan in the admin panel. Optional so stored databases
   * need no reseed: absent → the starting gifts in gifts.ts.
   */
  gifts?: GiftDoc[];
  /** giftRequests/{id} (ADR-0022). Absent = none yet. */
  giftRequests?: Record<string, GiftRequestDoc>;
  /** Dispute threads (ADR-0023), every message of every redemption. Absent = none yet. */
  disputeMessages?: DisputeMessageDoc[];
}

/** One message in a redemption's dispute thread (ADR-0023, supabase/CONTRACT-0023.md). */
export interface DisputeMessageDoc {
  id: string;
  redemptionId: string;
  author: 'REDEEMER' | 'RECEIVER' | 'ADMIN';
  /** DECISION: Pantan's resolution (who got the points, then the note). */
  kind: 'MESSAGE' | 'DECISION';
  /** The person who wrote it; unset for ADMIN. */
  authorUid?: string;
  body: string;
  createdAt: ISODate;
}

/** gifts/{id} (ADR-0022): one gift on one role's list. */
export interface GiftDoc {
  /** GF-00001 */
  id: string;
  role: 'ELECTRICIAN' | 'DEALER';
  name: string;
  points: number;
  imageUrl?: string;
  /** ADR-0024: unset or '' when there is none. */
  description?: string;
  active: boolean;
  order: number;
}

/** giftRequests/{id} (ADR-0022). The points left the wallet when it was made. */
export interface GiftRequestDoc {
  /** GR-000001 */
  id: string;
  uid: string;
  /** Unset once Pantan deletes the gift. */
  giftId?: string;
  /** The gift's name and points when requested. */
  name: string;
  points: number;
  status: 'PENDING' | 'DELIVERED' | 'REJECTED';
  createdAt: ISODate;
  decidedAt?: ISODate;
  note?: string;
}

/** A database with no documents. Seeds and tests start from this. */
export function emptyDb(now: Date, settings: AppSettings): MockDb {
  return {
    schema: DB_SCHEMA,
    seededAt: now.toISOString(),
    demoOffsetMs: 0,
    session: null,
    users: {},
    auth: {},
    wallets: {},
    ledger: {},
    skus: {},
    qrCodes: {},
    redemptions: {},
    claims: {},
    distributorApplications: {},
    offers: {},
    banners: [],
    pictureBanners: [],
    categories: {},
    documents: {},
    brochures: [],
    downloads: [],
    notifications: {},
    content: { faqs: [], blocks: {} as Record<ContentKey, ContentBlock> },
    settings,
    tickets: {},
    fraudFlags: {},
    campaignProgress: {},
    otpTokens: {},
    flags: allFlagsOn(),
    electricianRequests: {},
    dealerRequests: {},
  };
}

export interface MockStoreOptions {
  /** Builds a fresh seeded database anchored at real time `now` (first launch or reset). */
  seed: (now: Date) => MockDb;
  /** Runs after every load or reset (refreshes settings and content from config). */
  onLoad?: (db: MockDb) => void;
  realNow?: () => Date;
}

/**
 * Owns the one shared database for every persona on the device (build spec §11.3). Loading is
 * async; callers await `ready` before touching `db`.
 */
export class MockStore {
  readonly ready: Promise<void>;
  private current: MockDb | null = null;
  private dirty = false;
  private writes: Promise<void> = Promise.resolve();
  private readonly realNow: () => Date;

  constructor(private readonly opts: MockStoreOptions) {
    this.realNow = opts.realNow ?? (() => new Date());
    this.ready = this.load();
  }

  get loaded(): boolean {
    return this.current !== null;
  }

  get db(): MockDb {
    if (!this.current) throw new Error('Mock DB is not loaded yet; await store.ready first.');
    return this.current;
  }

  markDirty(): void {
    this.dirty = true;
  }

  /** Persists if anything changed since the last flush. Writes are serialised in call order. */
  flush(): Promise<void> {
    if (!this.dirty || !this.current) return this.writes;
    this.dirty = false;
    const json = JSON.stringify(this.current);
    this.writes = this.writes.then(() => AsyncStorage.setItem(DB_KEY, json)).catch(() => undefined);
    return this.writes;
  }

  /** Throws the current data away and reseeds relative to real time now. */
  async reset(): Promise<MockDb> {
    await this.ready;
    const db = this.opts.seed(this.realNow());
    this.opts.onLoad?.(db);
    this.current = db;
    this.dirty = true;
    await this.flush();
    return db;
  }

  private async load(): Promise<void> {
    let db: MockDb | null = null;
    try {
      const raw = await AsyncStorage.getItem(DB_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as MockDb;
        if (parsed && parsed.schema === DB_SCHEMA && parsed.users) db = parsed;
      }
    } catch {
      db = null;
    }
    if (!db) {
      db = this.opts.seed(this.realNow());
      this.dirty = true;
    }
    this.opts.onLoad?.(db);
    this.current = db;
    await this.flush();
  }
}
