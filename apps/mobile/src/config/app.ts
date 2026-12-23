/**
 * Business constants and client placeholders (build spec §13). The client changes these here
 * and nowhere else. Every PLACEHOLDER needs a real value from Pantan before release; they are
 * listed in spec/README.md "What still blocks full sign-off".
 */

/** 'mock' = the on-device demo backend; 'supabase' = the real backend (ADR-0009). */
export const API_MODE = (process.env.EXPO_PUBLIC_API_MODE ?? 'mock') as 'mock' | 'supabase';
export const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
/** The public "anon" key: safe in the app, because every call passes public.api's checks. */
export const SUPABASE_ANON_KEY =
  process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';
/**
 * Where sign-up's one-time code goes (ADR-0009 §5–6). 'email' until SMS OTP is set up; switch
 * to 'mobile' then. Email is required at sign-up while this is 'email'.
 */
export const SIGNUP_VERIFY_CHANNEL: 'email' | 'mobile' = 'email';
export const DEMO_MODE = (process.env.EXPO_PUBLIC_DEMO_MODE ?? 'true') === 'true';

export const APP_VERSION = '1.0';
export const ANDROID_PACKAGE = 'com.pantan.rewards'; // PLACEHOLDER: confirm with client

export const POINT_VALUE_INR = 1;
export const MIN_REDEEM_ELECTRICIAN = 100;
export const AUTO_COMPLETE_HOURS = 2; // PLACEHOLDER: shown as "[X] hours" in the HTML
export const CANCEL_RETURN_HOURS = 24;
export const REPORT_WINDOW_HOURS = 24;

export const REVIEW_TIME_TEXT = '1–2 working days'; // PLACEHOLDER: "[REVIEW TIME]" in the HTML
export const SUPPORT_PHONE = '1800-XXX-XXXX'; // PLACEHOLDER
export const SUPPORT_HOURS = '9 AM – 7 PM'; // PLACEHOLDER: "[SUPPORT HOURS]" in the HTML

export const SOCIAL_LINKS = {
  // PLACEHOLDER: "[ADD OFFICIAL SOCIAL LINKS]" in the HTML
  youtube: 'https://www.youtube.com/',
  facebook: 'https://www.facebook.com/',
  instagram: 'https://www.instagram.com/',
  whatsapp: 'https://www.whatsapp.com/channels',
} as const;

/**
 * Legal and company text. `null` means "use the HTML's sample text and show the amber
 * 'Sample text' banner". Set a string to supply the real text and hide the banner.
 */
export const ABOUT_COMPANY_TEXT: string | null = null; // PLACEHOLDER
export const PRIVACY_TEXT: string | null = null; // PLACEHOLDER
export const TERMS_TEXT: string | null = null; // PLACEHOLDER
export const OFFER_TERMS_TEXT: string | null = null; // PLACEHOLDER
export const LEGAL_LAST_UPDATED = '20 Sep 2026'; // PLACEHOLDER

/** Demo-only: accepted for every seeded account (build spec §11.4). */
export const DEMO_PASSWORD = 'demo1234';

/**
 * Demo build only (ADR-0010 §2): points per product group, so the mock API has something to
 * credit. PLACEHOLDER: the real values are set by Pantan from the admin portal and live in the
 * database, never here.
 */
export const DEMO_GROUP_POINTS: Record<string, number> = {
  switches: 25,
  sockets: 30,
  'support-modules': 10,
  'dimmers-regulators': 40,
  plates: 15,
  'non-modular': 10,
  'silver-series': 35,
  boxes: 5,
  mcbs: 60,
  accessories: 10,
};

/**
 * Demo build only (ADR-0013 §1): a dealer's points per box code, per product group. PLACEHOLDER:
 * like DEMO_GROUP_POINTS, the real values are set by Pantan in the admin portal (database).
 */
export const DEMO_GROUP_DEALER_POINTS: Record<string, number> = {
  switches: 10,
  sockets: 10,
  'support-modules': 5,
  'dimmers-regulators': 15,
  plates: 5,
  'non-modular': 5,
  'silver-series': 10,
  boxes: 2,
  mcbs: 20,
  accessories: 5,
};

/**
 * Dealer-approval limits (ADR-0013 §2), used by the demo backend. The live backend reads its
 * own copies from app.settings (electrician_requests_per_day, dealer_pending_requests_max).
 */
export const ELECTRICIAN_REQUESTS_PER_DAY = 3;
export const DEALER_PENDING_REQUESTS_MAX = 50;
/**
 * ADR-0014, used by the demo backend; the live backend reads app.settings
 * (dealer_requests_per_day, distributor_pending_requests_max, receiver_answer_minutes).
 */
export const DEALER_REQUESTS_PER_DAY = 3;
export const DISTRIBUTOR_PENDING_REQUESTS_MAX = 100;
/** A receiver's time to tap Give cash or Decline before a cash request expires. */
export const RECEIVER_ANSWER_MINUTES = 15;

/** AmountPicker quick chips per role (build spec §8). "All" is always added. */
export const QUICK_AMOUNTS = {
  ELECTRICIAN: [100, 250, 500],
  DEALER: [500, 1000],
  DISTRIBUTOR: [2000, 5000],
} as const;

/**
 * ADR-0015 §2: the starting milestone levels (placeholders; Pantan edits them in the admin
 * panel). The live app reads Pantan's lists from get_app_config; the mock serves these.
 */
const STARTING_LEVELS = [
  { name: 'Starter', points: 0 },
  { name: 'Bronze', points: 500 },
  { name: 'Silver', points: 2000 },
  { name: 'Gold', points: 5000 },
  { name: 'Platinum', points: 10000 },
];
export const DEFAULT_MILESTONES = {
  ELECTRICIAN: STARTING_LEVELS,
  DEALER: STARTING_LEVELS,
};
