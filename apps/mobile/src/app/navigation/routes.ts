import type { CategoryId, LocalFile, Role, Session, SignupTarget } from '@/api';

/**
 * Every route, named after its HTML template id (spec/ui/screens.yaml) so QA maps 1:1.
 *
 * Structure (build spec §7):
 *   RootStack
 *     auth screens ................ when logged out
 *     App (RoleTabs) .............. when logged in: HomeTab · ProductsTab · centre · RewardsTab · ProfileTab
 *     full-screen screens ......... when logged in, pushed over the tabs
 *
 * Screens that show the tab bar live inside a tab's stack (TAB_ROUTES); everything else is
 * a root screen. Navigate with `go()` from ./nav, which knows where each route lives.
 */

type NoParams = undefined;
type Id = { id: string };

export type AppParamList = {
  // ---------------------------------------------------------------- auth & signup (logged out)
  Splash: NoParams;
  Welcome: NoParams;
  Login: { role?: Role } | undefined;
  ForgotPassword: NoParams;
  SignupRole: NoParams;
  /** `draft` + `fieldError`: sent back from step 4 because the server refused a field here (ADR-0014 §6). */
  SignupDetails: { role: Role; draft?: SignupDetailsDraft; fieldError?: { field: DetailsField; message: string } };
  OTP: { role: Role; target: SignupTarget; details: SignupDetailsDraft };
  SignupElectrician: { details: SignupDetailsDraft; verificationToken: string };
  /** The new account's session; signed in only when the user leaves this screen. */
  SignupDone: { session: Session; username: string; /** ADR-0013: the dealer asked to approve him. */ dealerName?: string };
  SignupDealer: { details: SignupDetailsDraft; verificationToken: string };
  SignupReview: { session: Session; username: string; distributorName: string; distributorId: string };
  SignupDistributor: { details: SignupDetailsDraft; verificationToken: string };
  /** `mobile` (10 digits) is known only right after sign-up; from Login it's absent. */
  SignupReviewDistributor: { applicationId: string; mobile?: string };
  DistApproved: { applicationId: string };

  // ---------------------------------------------------------------- both
  Language: { from?: 'welcome' } | undefined;
  /** ADR-0013: reads a dealer's QR for "Your dealer" (sign-up step 4, Change Dealer). */
  ScanDealerQr: NoParams;

  // ---------------------------------------------------------------- tab stacks
  Main: NoParams;
  DealerHome: NoParams;
  DistHome: NoParams;
  Offers: NoParams;
  DealerQR: NoParams;
  DealerRequests: NoParams;
  DistQR: NoParams;
  DistRequests: NoParams;
  Catalogue: NoParams;
  CategoryProducts: { category: CategoryId };
  Brochures: NoParams;
  Downloads: NoParams;
  Rewards: NoParams;
  DealerRewards: NoParams;
  DistRewards: NoParams;
  History: NoParams;
  DealerHistory: NoParams;
  DistHistory: NoParams;
  Profile: NoParams;
  DealerProfile: NoParams;
  DistProfile: NoParams;
  Help: NoParams;

  // ---------------------------------------------------------------- full-screen, electrician
  Scan: NoParams;
  /** box: the dealer's box code (ADR-0013 §1), from DealerBoxScan. */
  ManualCode: { box?: boolean } | undefined;
  ScanResult: { code: string; box?: boolean };
  ClaimSubmitted: { credited: number; productName: string; bonus?: number; bonusTitle?: string; box?: boolean };
  ScanError: {
    code: string;
    reason: 'ALREADY_USED' | 'NOT_ELIGIBLE' | 'INVALID';
    usedAt?: string;
    byYou?: boolean;
    productName?: string;
    box?: boolean;
  };
  /** ADR-0013 §3: a guest electrician picks another dealer. */
  ChangeDealer: NoParams;
  Redeem: NoParams;
  RedeemScan: { points: number };
  RedeemConfirm: { points: number; partnerId: string };
  RedeemWaiting: Id;
  RedeemDone: Id;
  RedeemCancelled: Id;
  RedeemDisputed: Id;
  RedeemPaused: { partnerId: string; points: number };

  // ---------------------------------------------------------------- full-screen, dealer
  DealerScan: NoParams;
  /** ADR-0013 §1: the dealer scans the box code on top of a box and earns at once. */
  DealerBoxScan: NoParams;
  /** ADR-0013 §2: "New Electricians", approve or reject. The backend's notification links here. */
  DealerElectricians: NoParams;
  /** ADR-0014 §2: a guest dealer sends his request to another distributor. */
  ChangeDistributor: NoParams;
  DealerSettle: { partnerId: string };
  DealerSettleWaiting: Id;
  DealerSettleDone: Id;
  DealerSettleCancelled: Id;
  DealerRequestDetail: Id;
  DealerCancelNotice: Id;
  /** fromList: opened to view a dispute (Redemptions list), not right after reporting, so Back pops instead of going Home. */
  DealerReported: Id & { fromList?: boolean };

  // ---------------------------------------------------------------- full-screen, distributor
  /**
   * "My Dealers" (ADR-0025): his linked dealers, read only. The backend's "New Dealer Linked"
   * notification (and ADR-0014's old "New Dealer" ones) links here.
   */
  DistDealers: NoParams;
  DistRequestDetail: Id;
  DistCancelNotice: Id;
  /** See DealerReported. */
  DistReported: Id & { fromList?: boolean };
  DistClaim: NoParams;
  DistClaimDone: Id;

  // ---------------------------------------------------------------- full-screen, shared
  Notifications: NoParams;
  /** CatalogueBrochure, Pdf{Category} and BrochureViewer in the HTML. id: 'switches'…'catalogue' or a brochure id. */
  PdfViewer: { id: string; search?: string };
  ProductDetail: Id;
  OfferDetail: Id;
  /** ADR-0022: milestone gifts (electrician and dealer). Not in the prototype. */
  Gifts: NoParams;
  EditProfile: NoParams;
  ReportIssue: { category?: string; refId?: string; photo?: LocalFile } | undefined;
  SocialMedia: NoParams;
  About: NoParams;
  Privacy: NoParams;
  Terms: NoParams;
  DemoQrCodes: NoParams;
};

export type RouteName = keyof AppParamList;

/** The details step's fields that step 4 can send the user back to. */
export type DetailsField = 'name' | 'mobile' | 'username' | 'email' | 'password';

/** Collected across SignupDetails → OTP → step 4. */
export type SignupDetailsDraft = {
  name: string;
  mobile: string;
  username: string;
  email?: string;
  password: string;
};

export type TabName = 'HomeTab' | 'ProductsTab' | 'CenterTab' | 'RewardsTab' | 'ProfileTab';

/** Routes that render inside a tab's stack (they show the tab bar). */
export const TAB_ROUTES: Partial<Record<RouteName, Exclude<TabName, 'CenterTab'>>> = {
  Main: 'HomeTab',
  DealerHome: 'HomeTab',
  DistHome: 'HomeTab',
  Offers: 'HomeTab',
  DealerQR: 'HomeTab',
  DealerRequests: 'HomeTab',
  DistQR: 'HomeTab',
  DistRequests: 'HomeTab',
  Catalogue: 'ProductsTab',
  CategoryProducts: 'ProductsTab',
  Brochures: 'ProductsTab',
  Downloads: 'ProductsTab',
  Rewards: 'RewardsTab',
  DealerRewards: 'RewardsTab',
  DistRewards: 'RewardsTab',
  History: 'RewardsTab',
  DealerHistory: 'RewardsTab',
  DistHistory: 'RewardsTab',
  Profile: 'ProfileTab',
  DealerProfile: 'ProfileTab',
  DistProfile: 'ProfileTab',
  Help: 'ProfileTab',
};

/** Tab-stack screens on which no tab is highlighted (the HTML shows none active). */
export const NEUTRAL_TAB_ROUTES: RouteName[] = ['DealerQR', 'DealerRequests', 'DistQR', 'DistRequests'];

/** Each role's own screen for the role-specific slots (build spec §7 "Shared screens"). */
export const ROLE_ROUTES = {
  ELECTRICIAN: { home: 'Main', rewards: 'Rewards', history: 'History', profile: 'Profile', center: 'Scan' },
  DEALER: { home: 'DealerHome', rewards: 'DealerRewards', history: 'DealerHistory', profile: 'DealerProfile', center: 'DealerScan' },
  DISTRIBUTOR: { home: 'DistHome', rewards: 'DistRewards', history: 'DistHistory', profile: 'DistProfile', center: 'DistQR' },
} as const satisfies Record<Role, Record<string, RouteName>>;

/** HTML aliases → the route that implements them (spec/ui/screens.yaml `aliases`). */
export const ROUTE_ALIASES: Record<string, { route: RouteName; params?: Record<string, string> }> = {
  CatalogueBrochure: { route: 'PdfViewer', params: { id: 'catalogue' } },
  PdfSwitches: { route: 'PdfViewer', params: { id: 'switches' } },
  PdfSockets: { route: 'PdfViewer', params: { id: 'sockets' } },
  PdfMCBs: { route: 'PdfViewer', params: { id: 'mcbs' } },
  PdfAccessories: { route: 'PdfViewer', params: { id: 'accessories' } },
  BrochureViewer: { route: 'PdfViewer' },
  DealerNotifications: { route: 'Notifications' },
  DistNotifications: { route: 'Notifications' },
  SignupDetailsDealer: { route: 'SignupDetails' },
  SignupDetailsDistributor: { route: 'SignupDetails' },
  OTPDealer: { route: 'OTP' },
  OTPDistributor: { route: 'OTP' },
};
