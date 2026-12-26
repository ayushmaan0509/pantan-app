/**
 * The real backend (ADR-0009): PantanApi over Supabase. Screens can't tell it from the mock.
 *
 * - Every data call is public.api(op, args) (supabase/migrations), which applies the usage
 *   limits and returns { data } or { error: { code, message, meta } }.
 * - Login goes through the sign-in Edge Function (username → email stays server-side).
 * - Sign-up's code is sent and checked by Supabase Auth (email now, mobile later: §5–6).
 * - Photos and invoices are uploaded to the user's own Storage folder first; the API stores the
 *   path, and reads turn paths back into short-lived URLs.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { File } from 'expo-file-system';
import { AppState } from 'react-native';

import { SUPABASE_ANON_KEY, SUPABASE_URL } from '@/config/app';

import {
  ApiError,
  FEATURE_FLAGS,
  type ApiErrorCode,
  type AppConfig,
  type ContentBlock,
  type ContentKey,
  type Faq,
  type FeatureFlag,
  type HomeBanner,
  type LocalFile,
  type OfferDetail,
  type OffersFeed,
  type PantanApi,
  type Session,
  type SignupTarget,
  type UserProfile,
} from '../types';

import { buildContent, buildFaqs } from '../mock/seed/content';

import { bundledHero, bundledHomeBanners, bundledOffer } from './bundledBanners';

/** No such row on the server, or no connection: the bundled text stands in (ADR-0019). */
const isUnavailable = (e: unknown) => e instanceof ApiError && (e.code === 'NOT_FOUND' || e.code === 'NETWORK');
const bundledContent = (key: ContentKey): ContentBlock => buildContent().blocks[key];

type Envelope<T> = { data?: T; error?: { code: ApiErrorCode; message: string; meta?: Record<string, unknown> } };

const SIGNED_URL_SEC = 3600;

export function createSupabaseApi(): { api: PantanApi; now: () => Date } {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    throw new Error('Set EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY for API_MODE=supabase.');
  }
  const sb: SupabaseClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { storage: AsyncStorage, autoRefreshToken: true, persistSession: true, detectSessionInUrl: false },
  });
  // Refresh tokens only while the app is in the foreground (Supabase's React Native guidance).
  AppState.addEventListener('change', (state) => {
    if (state === 'active') void sb.auth.startAutoRefresh();
    else void sb.auth.stopAutoRefresh();
  });

  // ------------------------------------------------------------ plumbing

  const unwrap = <T>(body: Envelope<T> | null): T => {
    if (body?.error) throw new ApiError(body.error.code, body.error.message, body.error.meta);
    return body?.data as T;
  };

  /** One call to public.api. A transport failure is NETWORK; anything else unexpected throws. */
  async function op<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
    const { data, error } = await sb.rpc('api', { op: name, args });
    if (error) {
      if (!error.code) throw new ApiError('NETWORK', error.message);
      throw new Error(`api(${name}) failed: ${error.code} ${error.message}`);
    }
    return unwrap(data as Envelope<T>);
  }

  const signedIn = async () => (await sb.auth.getSession()).data.session;

  async function myUid(): Promise<string> {
    const s = await signedIn();
    if (!s) throw new ApiError('UNAUTHENTICATED', 'Please log in again.');
    return s.user.id;
  }

  /** Uploads a local file to <bucket>/<uid>/… and returns "<bucket>/<uid>/…" for the API. */
  async function upload(bucket: 'avatars' | 'invoices' | 'issues', file: LocalFile): Promise<string> {
    const uid = await myUid();
    const safe = (file.name || 'file').replace(/[^A-Za-z0-9._-]/g, '_').slice(-60);
    const name = `${uid}/${Date.now()}-${safe}`;
    const bytes = await new File(file.uri).bytes();
    const { error } = await sb.storage.from(bucket).upload(name, bytes, { contentType: file.mimeType, upsert: false });
    if (error) {
      // Over the size or daily cap, or a type the bucket doesn't take (ADR-0009 §12).
      throw new ApiError('VALIDATION', 'This file could not be uploaded. Use a smaller photo or PDF.', { field: bucket });
    }
    return `${bucket}/${name}`;
  }

  /** "avatars/<uid>/x.jpg" → a short-lived URL the Image component can show. */
  async function viewUrl(path?: string): Promise<string | undefined> {
    if (!path || /^https?:|^file:/.test(path)) return path;
    const [bucket, ...rest] = path.split('/');
    const { data } = await sb.storage.from(bucket).createSignedUrl(rest.join('/'), SIGNED_URL_SEC);
    return data?.signedUrl;
  }

  const withPhoto = async (p: UserProfile): Promise<UserProfile> => ({ ...p, photoUri: await viewUrl(p.photoUri) });

  const authError = (message: string, status?: number): never => {
    if (status === 429) throw new ApiError('RATE_LIMITED', 'Too many requests. Please try again in a little while.');
    throw new ApiError('VALIDATION', message);
  };

  async function sendCode(target: SignupTarget): Promise<{ resendInSec: number }> {
    await op('check_signup', { mobile: target.mobile, email: target.email });
    const { error } =
      target.channel === 'email'
        ? await sb.auth.signInWithOtp({ email: (target.email ?? '').trim(), options: { shouldCreateUser: true } })
        : await sb.auth.signInWithOtp({ phone: `+91${target.mobile}`, options: { shouldCreateUser: true } });
    if (error) authError(error.message, error.status);
    return { resendInSec: 60 };
  }

  /** The verified OTP session is the sign-up's proof; set the password, then create the profile. */
  async function register<T>(name: string, password: string, args: Record<string, unknown>): Promise<T> {
    if (!(await signedIn())) throw new ApiError('VALIDATION', 'Verify your email first.', { field: 'verificationToken' });
    const { error } = await sb.auth.updateUser({ password });
    // A retry after a failed register* sends the same password again; Supabase calls that
    // `same_password`. The password is already set, so carry on to the registration.
    if (error && error.code !== 'same_password') authError('At least 8 characters, with a letter and a number.', error.status);
    return op<T>(name, args);
  }

  // ------------------------------------------------------------ the API

  const api: PantanApi = {
    // ---- app config: every flag present; a missing or unknown one counts as on (ADR-0012 §4)
    getAppConfig: async () => {
      const live = await op<Partial<AppConfig> | null>('get_app_config');
      const flags = Object.fromEntries(FEATURE_FLAGS.map((f) => [f, live?.flags?.[f] !== false])) as Record<FeatureFlag, boolean>;
      // `milestones` (ADR-0015 §2's old levels) is still served for older apps; ADR-0022 replaced it.
      return { flags };
    },

    // ---- session & auth
    // An electrician awaiting his dealer gets his session too (status PENDING_APPROVAL), and so
    // does sign-in below: the server returns { session, user } for him with no error.
    getSession: async () => ((await signedIn()) ? op<Session | null>('get_session') : null),

    login: async ({ role, identifier, password }) => {
      const { data, error } = await sb.functions.invoke('sign-in', { body: { role, identifier, password } });
      if (error) throw new ApiError('NETWORK', error.message);
      const body = data as Envelope<{ session: { access_token: string; refresh_token: string }; user: Session }>;
      // PENDING_APPROVAL comes with a session, so DistApproved can activate the account later.
      if (body.data?.session) await sb.auth.setSession(body.data.session);
      return unwrap(body).user;
    },

    logout: async () => {
      await sb.auth.signOut();
    },

    requestPasswordReset: async (email) => {
      // Like the mock: never reveal whether the email is registered.
      await sb.auth.resetPasswordForEmail(email.trim());
    },

    sendSignupOtp: sendCode,

    verifySignupOtp: async (target, code) => {
      const { data, error } =
        target.channel === 'email'
          ? await sb.auth.verifyOtp({ email: (target.email ?? '').trim(), token: code, type: 'email' })
          : await sb.auth.verifyOtp({ phone: `+91${target.mobile}`, token: code, type: 'sms' });
      if (error || !data.user) {
        if (error?.status === 429) authError(error.message, 429);
        throw new ApiError('WRONG_CODE', 'Wrong code. Try again.');
      }
      return { verificationToken: data.user.id };
    },

    isUsernameAvailable: (username) => op('is_username_available', { username }),

    // ADR-0014 §6: only the fields given are checked (passwords never go to the server here).
    checkSignupDetails: (p) =>
      op('check_signup_details', Object.fromEntries(Object.entries(p).filter(([, v]) => v !== undefined))),

    registerElectrician: (p) =>
      register('register_electrician', p.password, {
        name: p.name, mobile: p.mobile, username: p.username,
        city: p.city, state: p.state, pincode: p.pincode, language: p.language, dealerId: p.dealerId,
      }),

    lookupDealer: (dealerId) => op('lookup_dealer', { dealerId }),
    lookupDistributor: (distributorId) => op('lookup_distributor', { distributorId }),

    registerDealer: (p) =>
      register('register_dealer', p.password, {
        name: p.name, mobile: p.mobile, username: p.username, shopName: p.shopName, gstin: p.gstin,
        address: p.address, city: p.city, state: p.state, pincode: p.pincode, distributorId: p.distributorId,
      }),

    registerDistributor: (p) =>
      register('register_distributor', p.password, {
        name: p.name, mobile: p.mobile, username: p.username, companyName: p.companyName, gstin: p.gstin,
        address: p.address, city: p.city, state: p.state, pincode: p.pincode, serviceAreas: p.serviceAreas,
      }),

    getApplicationStatus: (applicationId) => op('get_application_status', { applicationId }),
    activateApprovedDistributor: (applicationId) => op('activate_approved_distributor', { applicationId }),

    // ---- profile
    getMe: async () => withPhoto(await op<UserProfile>('get_me')),

    updateProfile: async (p) => {
      const { email, photoUri, ...rest } = p;
      const args: Record<string, unknown> = { ...rest };
      if (email !== undefined) {
        // Email is the login, so Supabase Auth verifies the new address; the profile follows.
        const { error } = await sb.auth.updateUser({ email: email.trim() });
        if (error) authError('Enter a valid email.', error.status);
      }
      if (photoUri !== undefined) {
        args.photoUri = /^file:|^content:/.test(photoUri)
          ? await upload('avatars', { uri: photoUri, name: 'photo.jpg', mimeType: 'image/jpeg' })
          : photoUri;
      }
      return withPhoto(await op<UserProfile>('update_profile', args));
    },

    // ---- dealer approval (ADR-0013 §2)
    getMyDealerRequest: () => op('get_my_dealer_request'),
    changeDealer: (dealerId) => op('change_dealer', { dealerId }),
    listElectricianRequests: (status) => op('list_electrician_requests', status ? { status } : {}),
    approveElectrician: (requestId) => op('approve_electrician', { requestId }),
    rejectElectrician: (requestId, reason) =>
      op('reject_electrician', reason === undefined ? { requestId } : { requestId, reason }),

    // ---- dealer approval (ADR-0014 §2): Pantan decides (ADR-0025, supabase/migrations/20261225000033)
    getMyDistributorRequest: () => op('get_my_distributor_request'),
    changeDistributor: (distributorId) => op('change_distributor', { distributorId }),
    listMyDealers: () => op('list_my_dealers'),

    // ---- wallet & ledger
    getWallet: () => op('get_wallet'),
    getLedger: ({ filter, cursor }) => op('get_ledger', cursor ? { filter, cursor } : { filter }),

    // ---- milestone gifts (ADR-0022, supabase/CONTRACT-0022.md)
    listGifts: () => op('list_gifts'),
    redeemGift: (giftId) => op('redeem_gift', { giftId }),
    listMyGiftRequests: () => op('list_my_gift_requests'),

    // ---- product scan
    verifyProductCode: (code) => op('verify_product_code', { code }),
    claimProductPoints: (qrId) => op('claim_product_points', { qrId }),

    // ---- box scan (dealer, ADR-0013 §1)
    verifyBoxCode: (code) => op('verify_box_code', { code }),
    claimBoxPoints: (qrId) => op('claim_box_points', { qrId }),

    // ---- redemption, redeemer side
    resolvePartnerQr: (payload, expect) => op('resolve_partner_qr', { payload, expect }),
    createRedemption: ({ partnerId, points }) => op('create_redemption', { partnerId, points }),
    getRedemption: (id) => op('get_redemption', { id }),
    getActiveRedemption: () => op('get_active_redemption'),
    confirmCashReceived: (id) => op('confirm_cash_received', { id }),
    cancelRedemption: (id) => op('cancel_redemption', { id }),
    reportCashNotReceived: (id) => op('report_cash_not_received', { id }),
    listDisputeMessages: (id) => op('list_dispute_messages', { id }),
    postDisputeMessage: (id, body) => op('post_dispute_message', { id, body }),

    // ---- redemption, receiver side
    listIncomingRedemptions: () => op('list_incoming_redemptions'),
    answerRedemption: (id, answer) => op('answer_redemption', { id, answer }),
    reportCashGiven: (id) => op('report_cash_given', { id }),
    getMyQr: () => op('get_my_qr'),
    setTakingRedemptions: (on) => op('set_taking_redemptions', { on }),
    getDistributorCard: () => op('get_distributor_card'),

    // ---- claims
    createClaim: async ({ points, invoice }) => {
      const path = invoice ? await upload('invoices', invoice) : undefined;
      return op('create_claim', invoice ? { points, invoice: { name: invoice.name, mimeType: invoice.mimeType, path } } : { points });
    },
    listClaims: () => op('list_claims'),
    getClaim: (id) => op('get_claim', { id }),

    // ---- content
    // Until Pantan adds banners in the database, show the app's bundled ones (bundledBanners.ts).
    // Anything the server returns (designed or picture banners) passes through unchanged.
    // The server returns only the banners for this user's role (ADR-0020), so the fallback is
    // per person: a role with nothing targeted at it sees the bundled banners.
    getHomeBanners: async () => {
      // { pictures: true }: this build draws picture banners (CONTRACT-0012-0013, get_home_banners).
      const live = await op<HomeBanner[]>('get_home_banners', { pictures: true });
      return live.length ? live : bundledHomeBanners();
    },
    getOffers: async () => {
      const feed = await op<OffersFeed>('get_offers');
      return feed.hero ? feed : { ...feed, hero: await bundledHero() };
    },
    getOffer: async (id) => {
      try {
        return await op<OfferDetail>('get_offer', { id });
      } catch (e) {
        const bundled = e instanceof ApiError && e.code === 'NOT_FOUND' ? await bundledOffer(id) : undefined;
        if (bundled) return bundled;
        throw e;
      }
    },
    getCategories: () => op('get_categories'),
    getDocument: (id) => op('get_document', { id }),
    getBrochures: () => op('get_brochures'),
    getDownloads: () => op('get_downloads'),
    getProduct: (id) => op('get_product', { id }),
    getProducts: (category) => op('get_products', { category }),
    getNotifications: () => op('get_notifications'),
    markAllNotificationsRead: () => op('mark_all_notifications_read'),
    markNotificationRead: (id) => op('mark_notification_read', { id }),
    getAlertsSince: (since) => op('get_alerts_since', since ? { since } : {}),
    // ADR-0016 (supabase/CONTRACT-0016.md).
    registerPushToken: async (token) => {
      await op('register_push_token', { token });
    },
    unregisterPushToken: async (token) => {
      await op('unregister_push_token', { token });
    },
    // ADR-0019: with nothing on the server, or no connection, the app shows its bundled text, so
    // nothing visible disappears. An empty FAQ list is the admin's choice and is kept.
    getFaqs: async () => {
      try {
        return await op<Faq[]>('get_faqs');
      } catch (e) {
        if (isUnavailable(e)) return buildFaqs();
        throw e;
      }
    },
    getContent: async (key) => {
      try {
        return await op<ContentBlock>('get_content', { key });
      } catch (e) {
        if (isUnavailable(e)) return bundledContent(key);
        throw e;
      }
    },

    submitIssue: async ({ category, text, photo, refId }) => {
      const photoPath = photo && (await signedIn()) ? await upload('issues', photo) : undefined;
      return op('submit_issue', { category, text, refId, photoPath });
    },
  };

  return { api, now: () => new Date() };
}
