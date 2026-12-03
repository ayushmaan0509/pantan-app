/**
 * The only place that chooses the API implementation (build spec §11.1, ADR-0009 §4).
 * Screens never import from ./mock or ./supabase.
 */
import { API_MODE, DEMO_MODE } from '@/config/app';

import type { DemoControls } from './demo';
import { createMockApi } from './mock/MockApi';
import { createSupabaseApi } from './supabase/SupabaseApi';
import type { PantanApi } from './types';

export * from './types';
export type { DemoControls, DemoQr, NextScanOverride } from './demo';

function build(): { api: PantanApi; demo: DemoControls | null; now: () => Date } {
  if (API_MODE === 'supabase') {
    const real = createSupabaseApi();
    return { api: real.api, demo: null, now: real.now };
  }
  const mock = createMockApi();
  return { api: mock.api, demo: DEMO_MODE ? mock.demo : null, now: mock.now };
}

const built = build();

export const api: PantanApi = built.api;
/** Demo Panel controls; null unless EXPO_PUBLIC_DEMO_MODE=true. */
export const demo: DemoControls | null = built.demo;
/**
 * Current time as the backend sees it. In the mock this is the demo clock (time travel moves
 * it); with Supabase it's device time. Use it for "Today" labels and countdowns, never Date.now().
 */
export const now: () => Date = built.now;
