import {
  focusManager,
  QueryClient,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationOptions,
} from '@tanstack/react-query';
import { useCallback, useEffect } from 'react';
import { AppState } from 'react-native';

import {
  api,
  ApiError,
  isGuestSession,
  type AppConfig,
  type BoxScanCredit,
  type CategoryId,
  type ElectricianRequest,
  type FeatureFlag,
  type LedgerFilter,
  type MyDealerRequest,
  type PartnerRole,
  type PartnerSummary,
  type ProductScanPreview,
  type Session,
} from '@/api';
import { buildQr } from '@/utils/qr';
import { useSession } from '@/store/session';

/**
 * TanStack Query wrappers: screens call these, never `api` directly (build spec §11.1).
 * Queries are scoped by uid so switching persona never shows the previous user's data.
 */

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: 1, staleTime: 15_000, refetchOnWindowFocus: false },
    mutations: { retry: 0 },
  },
});

/**
 * React Native has no window focus, so tell TanStack Query when the app is in the foreground.
 * Interval refetches (useAppConfig, RedeemWaiting's poll) then pause while the app is in the
 * background (ADR-0009 §12). Only queries that opt in (useAppConfig) refetch on coming back.
 */
focusManager.setEventListener((setFocused) => {
  const sub = AppState.addEventListener('change', (state) => setFocused(state === 'active'));
  return () => sub.remove();
});

const useUid = () => useSession((s) => s.session?.uid ?? 'anon');

type MutationOptions<TData, TVars> = Omit<UseMutationOptions<TData, Error, TVars>, 'mutationFn'>;

// ------------------------------------------------------------------ app config (ADR-0012 §4)

const APP_CONFIG_KEY = ['appConfig'] as const;
const APP_CONFIG_MS = 5 * 60_000;
let appConfigFetchedAt = 0;

/**
 * At most one get_app_config call per 5 minutes, however many components read the flags and
 * however often a mutation invalidates every query (ADR-0009 §12). Inside the window it returns
 * what it already has.
 */
async function fetchAppConfig(): Promise<AppConfig> {
  const cached = queryClient.getQueryData<AppConfig>(APP_CONFIG_KEY);
  if (cached && Date.now() - appConfigFetchedAt < APP_CONFIG_MS - 1_000) return cached;
  appConfigFetchedAt = Date.now();
  return api.getAppConfig();
}

/**
 * The feature flags (get_app_config). Read when first used (mount it near the root so that is
 * at start-up), then refreshed at most every 5 minutes while the app is in the foreground. Not
 * per user: works before sign-in.
 */
export const useAppConfig = () =>
  useQuery({
    queryKey: APP_CONFIG_KEY,
    queryFn: fetchAppConfig,
    staleTime: APP_CONFIG_MS,
    gcTime: Infinity,
    refetchInterval: APP_CONFIG_MS,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
  });

/**
 * Whether a feature is on. The last value read wins, even when a later refresh failed (TanStack
 * keeps the old data then). True only while nothing has been read yet (loading, or never read)
 * and for any flag the config doesn't list, so the app never locks itself out. The server
 * enforces every flag anyway (FEATURE_OFF).
 */
export function useFeature(flag: FeatureFlag): boolean {
  const q = useAppConfig();
  return q.data?.flags[flag] ?? true;
}

/** Re-reads the flags now, skipping the 5-minute wait (e.g. after the Demo Panel flips one). */
export async function refreshAppConfig(): Promise<void> {
  appConfigFetchedAt = 0;
  await queryClient.refetchQueries({ queryKey: APP_CONFIG_KEY });
}

// ------------------------------------------------------------------ session

/** An electrician awaiting his dealer's approval (ADR-0013 §3): browse only. */
export const useIsGuest = () => useSession((s) => isGuestSession(s.session));

/**
 * Re-reads the session from the server into the session store, then refetches everything. Use
 * it once a guest is approved (useMyDealerRequest does this by itself) or to recheck by hand.
 */
export function useRefreshSession(): () => Promise<Session | null> {
  const qc = useQueryClient();
  return useCallback(async () => {
    const s = await api.getSession();
    if (s) useSession.getState().setChecked(s);
    await qc.invalidateQueries();
    return s;
  }, [qc]);
}

// ------------------------------------------------------------------ account

export const useMe = () => {
  const uid = useUid();
  return useQuery({ queryKey: [uid, 'me'], queryFn: () => api.getMe() });
};

export const useWallet = () => {
  const uid = useUid();
  return useQuery({ queryKey: [uid, 'wallet'], queryFn: () => api.getWallet() });
};

export const useLedger = (filter: LedgerFilter) => {
  const uid = useUid();
  return useInfiniteQuery({
    queryKey: [uid, 'ledger', filter],
    queryFn: ({ pageParam }) => api.getLedger({ filter, cursor: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor,
  });
};

/** Last N ledger items for "Recent Activity". */
export const useRecentLedger = (count = 3) => {
  const uid = useUid();
  return useQuery({
    queryKey: [uid, 'ledger', 'ALL', 'recent', count],
    queryFn: async () => (await api.getLedger({ filter: 'ALL' })).items.slice(0, count),
  });
};

// ------------------------------------------------------------------ redemption

export const useActiveRedemption = () => {
  const uid = useUid();
  return useQuery({ queryKey: [uid, 'activeRedemption'], queryFn: () => api.getActiveRedemption() });
};

/** RedeemWaiting refetches every 10 s to notice auto-complete or demo-panel changes. */
export const useRedemption = (id: string | undefined, opts?: { poll?: boolean }) => {
  const uid = useUid();
  return useQuery({
    queryKey: [uid, 'redemption', id],
    queryFn: () => api.getRedemption(id as string),
    enabled: Boolean(id),
    refetchInterval: opts?.poll ? 10_000 : false,
  });
};

export const useIncomingRedemptions = () => {
  const uid = useUid();
  return useQuery({ queryKey: [uid, 'incoming'], queryFn: () => api.listIncomingRedemptions() });
};

export const useMyQr = () => {
  const uid = useUid();
  return useQuery({ queryKey: [uid, 'myQr'], queryFn: () => api.getMyQr() });
};

export const useDistributorCard = () => {
  const uid = useUid();
  return useQuery({ queryKey: [uid, 'distributorCard'], queryFn: () => api.getDistributorCard() });
};

export const useClaims = () => {
  const uid = useUid();
  return useQuery({ queryKey: [uid, 'claims'], queryFn: () => api.listClaims() });
};

export const useClaim = (id: string | undefined) => {
  const uid = useUid();
  return useQuery({
    queryKey: [uid, 'claim', id],
    queryFn: () => api.getClaim(id as string),
    enabled: Boolean(id),
  });
};

// ------------------------------------------------------------------ content

/** Pass `enabled: useFeature('offers')`: with the switch off the server refuses them (FEATURE_OFF). */
export const useHomeBanners = (opts?: { enabled?: boolean }) =>
  useQuery({ queryKey: ['banners'], queryFn: () => api.getHomeBanners(), enabled: opts?.enabled ?? true });

export const useOffers = () => {
  const uid = useUid();
  // Per user: campaign progress ("4/10 scans") is personal.
  return useQuery({ queryKey: [uid, 'offers'], queryFn: () => api.getOffers() });
};

export const useOffer = (id: string, opts?: { enabled?: boolean }) =>
  useQuery({ queryKey: ['offer', id], queryFn: () => api.getOffer(id), enabled: opts?.enabled ?? true });

export const useCategories = () => useQuery({ queryKey: ['categories'], queryFn: () => api.getCategories() });

export const useDocument = (id: string, opts?: { enabled?: boolean }) =>
  useQuery({ queryKey: ['document', id], queryFn: () => api.getDocument(id), enabled: opts?.enabled ?? true });

/**
 * A document only if it's already cached; never fetches. The Downloads rows use it to know
 * about an uploaded PDF (ADR-0012 §2) without one get_document call per row (ADR-0009 §12).
 */
export const useCachedDocument = (id: string | undefined) =>
  useQuery({ queryKey: ['document', id ?? ''], queryFn: () => api.getDocument(id ?? ''), enabled: false });

/** Reads a document when a button needs it (cached for 5 minutes, like the flags). */
export const fetchDocument = (id: string) =>
  queryClient.fetchQuery({ queryKey: ['document', id], queryFn: () => api.getDocument(id), staleTime: 5 * 60_000 });

export const useBrochures = () => useQuery({ queryKey: ['brochures'], queryFn: () => api.getBrochures() });

export const useDownloads = () => useQuery({ queryKey: ['downloads'], queryFn: () => api.getDownloads() });

export const useProduct = (id: string) => useQuery({ queryKey: ['product', id], queryFn: () => api.getProduct(id) });

export const useProducts = (category: CategoryId) =>
  useQuery({ queryKey: ['products', category], queryFn: () => api.getProducts(category) });

export const useNotifications = () => {
  const uid = useUid();
  return useQuery({ queryKey: [uid, 'notifications'], queryFn: () => api.getNotifications() });
};

export const useUnreadCount = () => {
  const q = useNotifications();
  return q.data?.filter((n) => !n.read).length ?? 0;
};

export const useFaqs = () => useQuery({ queryKey: ['faqs'], queryFn: () => api.getFaqs() });

export const useContent = (key: Parameters<typeof api.getContent>[0]) =>
  useQuery({ queryKey: ['content', key], queryFn: () => api.getContent(key) });

// ------------------------------------------------------------------ mutations

/**
 * Any mutation. On success it invalidates every query: the mock is one shared database for
 * all personas, so one change (e.g. a redemption) touches many views.
 */
export function useApiMutation<TData, TVars = void>(
  mutationFn: (vars: TVars) => Promise<TData>,
  options?: Omit<UseMutationOptions<TData, Error, TVars>, 'mutationFn'>,
) {
  const qc = useQueryClient();
  return useMutation<TData, Error, TVars>({
    mutationFn,
    ...options,
    onSuccess: async (data, vars, onMutateResult, context) => {
      await qc.invalidateQueries();
      await options?.onSuccess?.(data, vars, onMutateResult, context);
    },
  });
}

// ------------------------------------------------------------------ sign-up (auth area)

/** Distributor application status (SignupReviewDistributor, DistApproved). Works logged out. */
export const useApplicationStatus = (applicationId: string) =>
  useQuery({
    queryKey: ['application', applicationId],
    queryFn: () => api.getApplicationStatus(applicationId),
    staleTime: 0,
  });

/**
 * SignupDealer "Distributor ID" lookup. Pass the already-debounced ID; empty = no lookup.
 * NOT_FOUND / NOT_ACTIVE come back as the query error, so no retry.
 */
export const useDistributorLookup = (distributorId: string) =>
  useQuery({
    queryKey: ['distributorLookup', distributorId],
    queryFn: () => api.lookupDistributor(distributorId),
    enabled: distributorId.length > 0,
    retry: false,
  });

/**
 * Electrician sign-up's / Change dealer's "Your dealer" lookup (ADR-0013 §2). Pass the
 * already-debounced DL-xxxx or scanned PANTAN:D: payload; empty = no lookup. Works logged out.
 * NOT_FOUND / NOT_ACTIVE come back as the query error, so no retry.
 */
export const useDealerLookup = (dealerId: string) =>
  useQuery({
    queryKey: ['dealerLookup', dealerId],
    queryFn: () => api.lookupDealer(dealerId),
    enabled: dealerId.length > 0,
    retry: false,
  });

// ------------------------------------------------------------------ scanning & redemption (redeem area)

/**
 * ScanResult's preview of a product code. Scan/ManualCode seed this cache through
 * useVerifyProductCode, so it normally renders instantly. Scan errors (ALREADY_USED…) are the
 * query error, so no retry.
 */
export const useProductScanPreview = (code: string, opts?: { enabled?: boolean }) => {
  const uid = useUid();
  return useQuery({
    queryKey: [uid, 'scanPreview', code],
    queryFn: () => api.verifyProductCode(code),
    enabled: opts?.enabled ?? true,
    retry: false,
  });
};

/** Scan / ManualCode lookup. A read: it seeds the preview cache and invalidates nothing. */
export const useVerifyProductCode = () => {
  const uid = useUid();
  const qc = useQueryClient();
  return useMutation<ProductScanPreview, Error, string>({
    mutationFn: (codeOrPayload) => api.verifyProductCode(codeOrPayload),
    onSuccess: (preview) => qc.setQueryData([uid, 'scanPreview', preview.code], preview),
  });
};

// ------------------------------------------------------------------ box scanning (dealer, ADR-0013 §1)

/**
 * The dealer's preview of a box code. useVerifyBoxCode seeds this cache, so it normally renders
 * instantly. Errors (WRONG_CODE_KIND, ALREADY_USED…) are the query error, so no retry.
 */
export const useBoxScanPreview = (code: string, opts?: { enabled?: boolean }) => {
  const uid = useUid();
  return useQuery({
    queryKey: [uid, 'boxScanPreview', code],
    queryFn: () => api.verifyBoxCode(code),
    enabled: opts?.enabled ?? true,
    retry: false,
  });
};

/** The dealer's box scanner / typed code. A read: it seeds the preview cache, invalidates nothing. */
export const useVerifyBoxCode = () => {
  const uid = useUid();
  const qc = useQueryClient();
  return useMutation<ProductScanPreview, Error, string>({
    mutationFn: (codeOrPayload) => api.verifyBoxCode(codeOrPayload),
    onSuccess: (preview) => qc.setQueryData([uid, 'boxScanPreview', preview.code], preview),
  });
};

/** Credits the dealer's box scan instantly. */
export const useClaimBoxPoints = (options?: MutationOptions<BoxScanCredit, string>) =>
  useApiMutation((qrId: string) => api.claimBoxPoints(qrId), options);

const partnerKind = (expect: PartnerRole) => (expect === 'DEALER' ? 'DEALER' : 'DISTRIBUTOR');

/**
 * A dealer / distributor by public ID (RedeemConfirm, DealerSettle, RedeemPaused). A paused
 * partner is still returned (takingRedemptions false) instead of the PAUSED error.
 */
export const usePartner = (partnerId: string | undefined, expect: PartnerRole) => {
  const uid = useUid();
  return useQuery({
    queryKey: [uid, 'partner', expect, partnerId],
    queryFn: async () => {
      try {
        return await api.resolvePartnerQr(buildQr(partnerKind(expect), partnerId as string), expect);
      } catch (e) {
        if (e instanceof ApiError && e.code === 'PAUSED' && e.meta?.partner) return e.meta.partner as PartnerSummary;
        throw e;
      }
    },
    enabled: Boolean(partnerId),
    retry: false,
  });
};

/** RedeemScan / DealerScan lookup of a scanned QR or typed ID. A read: seeds usePartner's cache. */
export const useResolvePartner = () => {
  const uid = useUid();
  const qc = useQueryClient();
  return useMutation<PartnerSummary, Error, { payload: string; expect: PartnerRole }>({
    mutationFn: ({ payload, expect }) => api.resolvePartnerQr(payload, expect),
    onSuccess: (p, { expect }) => qc.setQueryData([uid, 'partner', expect, p.publicId], p),
  });
};

/** History taps: fetch (or reuse) one redemption to route to its current status screen. */
export const useRedemptionFetcher = () => {
  const uid = useUid();
  const qc = useQueryClient();
  return (id: string) =>
    qc.fetchQuery({ queryKey: [uid, 'redemption', id], queryFn: () => api.getRedemption(id), staleTime: 0 });
};

// ------------------------------------------------------------------ dealer approval (ADR-0013 §2–3)

/**
 * uid → the session refresh started when his request read APPROVED. One per user however many
 * screens read the request. A failed one is forgotten, so the next read of the request (pull-to-
 * refresh, "Check again") tries again. One that still leaves him a guest is kept, so it can't loop.
 */
const approvalRefresh = new Map<string, Promise<void>>();

/**
 * The guest electrician's request: his dealer, status and requests left today. Null when he has
 * none. Runs only for a guest unless `enabled` says otherwise. No polling: it refetches on
 * mount, on pull-to-refresh and after any mutation. Once it reads APPROVED it refreshes the
 * session itself, which unlocks the app.
 */
export const useMyDealerRequest = (opts?: { enabled?: boolean }) => {
  const uid = useUid();
  const guest = useIsGuest();
  const refreshSession = useRefreshSession();
  const q = useQuery({
    queryKey: [uid, 'myDealerRequest'],
    queryFn: () => api.getMyDealerRequest(),
    enabled: opts?.enabled ?? guest,
  });
  const approved = guest && q.data?.status === 'APPROVED';
  const readAt = q.dataUpdatedAt;
  useEffect(() => {
    if (!approved || approvalRefresh.has(uid)) return;
    approvalRefresh.set(
      uid,
      refreshSession().then(
        (s) => {
          if (!isGuestSession(s)) approvalRefresh.delete(uid);
        },
        () => {
          approvalRefresh.delete(uid);
        },
      ),
    );
  }, [approved, uid, readAt, refreshSession]);
  return q;
};

/** "Change dealer": cancels his pending request and sends a new one. Pass the DL- ID or payload. */
export const useChangeDealer = (options?: MutationOptions<MyDealerRequest, string>) =>
  useApiMutation((dealerId: string) => api.changeDealer(dealerId), options);

/** The dealer's "New electricians" list: PENDING (oldest first) or DECIDED (newest 50). */
export const useElectricianRequests = (status: 'PENDING' | 'DECIDED' = 'PENDING') => {
  const uid = useUid();
  return useQuery({
    queryKey: [uid, 'electricianRequests', status],
    queryFn: () => api.listElectricianRequests(status),
  });
};

export const useApproveElectrician = (options?: MutationOptions<ElectricianRequest, string>) =>
  useApiMutation((requestId: string) => api.approveElectrician(requestId), options);

/** `reason` is optional (up to 300 characters); it's shown to the electrician. */
export const useRejectElectrician = (
  options?: MutationOptions<ElectricianRequest, { requestId: string; reason?: string }>,
) => useApiMutation((v: { requestId: string; reason?: string }) => api.rejectElectrician(v.requestId, v.reason), options);
