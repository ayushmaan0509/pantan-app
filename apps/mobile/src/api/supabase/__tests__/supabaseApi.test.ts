jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('@/config/app', () => ({
  ...jest.requireActual('@/config/app'),
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_ANON_KEY: 'test-key',
}));
jest.mock('expo-file-system', () => ({ File: class {} }));

/** The Supabase client: only public.api (rpc) and a signed-in session are needed here. */
const mockRpc = jest.fn();
jest.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    rpc: (...args: unknown[]) => mockRpc(...args),
    auth: {
      getSession: async () => ({ data: { session: { user: { id: 'u1' } } } }),
      startAutoRefresh: jest.fn(),
      stopAutoRefresh: jest.fn(),
    },
  }),
}));

import { FEATURE_FLAGS, type PictureBanner } from '../../types';
import { createSupabaseApi } from '../SupabaseApi';

/** public.api answers `{ data }` inside the rpc's own `{ data, error }`. */
const answer = (data: unknown) => mockRpc.mockResolvedValueOnce({ data: { data }, error: null });
const lastCall = () => mockRpc.mock.calls[mockRpc.mock.calls.length - 1];

describe('SupabaseApi: ADR-0012 / ADR-0013 operations', () => {
  const { api } = createSupabaseApi();
  beforeEach(() => mockRpc.mockReset());

  it('reads every flag, counting a missing one as on', async () => {
    answer({ flags: { scanning: false, offers: true } });
    const { flags } = await api.getAppConfig();
    expect(lastCall()).toEqual(['api', { op: 'get_app_config', args: {} }]);
    expect(Object.keys(flags).sort()).toEqual([...FEATURE_FLAGS].sort());
    expect(flags.scanning).toBe(false);
    expect(flags.catalogue).toBe(true);
  });

  it('passes picture banners through, and falls back to the bundled banners only when empty', async () => {
    const pic: PictureBanner = { id: 'BN-12345', order: 2, type: 'PICTURE', imageUrl: 'https://x/banners/home/a.webp', label: 'Diwali offer' };
    answer([pic]);
    expect(await api.getHomeBanners()).toEqual([pic]);
    // This build draws picture banners, so it must ask for them (older apps never get any).
    expect(lastCall()).toEqual(['api', { op: 'get_home_banners', args: { pictures: true } }]);
    answer([]);
    expect((await api.getHomeBanners()).map((b) => b.id)).toEqual(['banner-double-points', 'banner-festive', 'banner-new-range']);
  });

  it('calls each new operation with the contract arguments', async () => {
    const calls: [() => Promise<unknown>, string, Record<string, unknown>][] = [
      [() => api.lookupDealer('DL-2231'), 'lookup_dealer', { dealerId: 'DL-2231' }],
      [() => api.getMyDealerRequest(), 'get_my_dealer_request', {}],
      [() => api.changeDealer('PANTAN:D:DL-2187'), 'change_dealer', { dealerId: 'PANTAN:D:DL-2187' }],
      [() => api.verifyBoxCode('PAN-0A7K-3M2Q-9XR4'), 'verify_box_code', { code: 'PAN-0A7K-3M2Q-9XR4' }],
      [() => api.claimBoxPoints('PAN-0A7K-3M2Q-9XR4'), 'claim_box_points', { qrId: 'PAN-0A7K-3M2Q-9XR4' }],
      [() => api.listElectricianRequests(), 'list_electrician_requests', {}],
      [() => api.listElectricianRequests('DECIDED'), 'list_electrician_requests', { status: 'DECIDED' }],
      [() => api.approveElectrician('ER-123456'), 'approve_electrician', { requestId: 'ER-123456' }],
      [() => api.rejectElectrician('ER-123456'), 'reject_electrician', { requestId: 'ER-123456' }],
      [() => api.rejectElectrician('ER-123456', 'Not my customer.'), 'reject_electrician', { requestId: 'ER-123456', reason: 'Not my customer.' }],
      // ADR-0016
      [() => api.registerPushToken('fcm-token-abc'), 'register_push_token', { token: 'fcm-token-abc' }],
      [() => api.unregisterPushToken('fcm-token-abc'), 'unregister_push_token', { token: 'fcm-token-abc' }],
    ];
    for (const [call, op, args] of calls) {
      answer(null);
      await call();
      expect(lastCall()).toEqual(['api', { op, args }]);
    }
  });

  it('turns a server error into an ApiError with its meta', async () => {
    mockRpc.mockResolvedValueOnce({
      data: { error: { code: 'NOT_ACTIVE', message: "Your dealer hasn't approved your account yet.", meta: { reason: 'AWAITING_DEALER_APPROVAL' } } },
      error: null,
    });
    await expect(api.getWallet()).rejects.toMatchObject({ code: 'NOT_ACTIVE', meta: { reason: 'AWAITING_DEALER_APPROVAL' } });
  });
});
