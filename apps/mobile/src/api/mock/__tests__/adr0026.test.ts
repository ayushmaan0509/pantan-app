import AsyncStorage from '@react-native-async-storage/async-storage';

import { ApiError, type PantanApi } from '../../types';
import type { DemoControls } from '../../demo';
import { DB_KEY, type MockDb } from '../db';
import { createMockApi } from '../MockApi';
import { DEMO_CODES, DEMO_STAND_INS } from '../seed/catalog';

// babel-jest hoists this above the imports, so the modules above see the in-memory storage.
jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

/**
 * The demo backend's side of ADR-0026, matching supabase/CONTRACT-0026.md: a code is valid only
 * with the prefix it was printed with (the demo's codes are all PAN-), and a product's uploaded
 * picture reaches the app as `imageUrl`. The demo doesn't generate batches, so it has no carton
 * ratio of its own: its seeded box codes are one per box, as a ratio of 1.
 */

let api: PantanApi;
let demo: DemoControls;

beforeEach(async () => {
  await AsyncStorage.clear();
  ({ api, demo } = createMockApi());
});

async function err(p: Promise<unknown>): Promise<ApiError> {
  try {
    await p;
  } catch (e) {
    if (e instanceof ApiError) return e;
    throw e;
  }
  throw new Error('expected an ApiError');
}

const loginNabil = () => api.login({ role: 'ELECTRICIAN', identifier: 'nabil', password: 'demo1234' });
const withPrefix = (code: string, prefix: string) => `${prefix}-${code.split('-').slice(1).join('-')}`;

/** Edits the stored database, then starts the app again on it. */
async function restartWith(edit: (db: MockDb) => void) {
  const db = JSON.parse(await demo.exportDb()) as MockDb;
  edit(db);
  await AsyncStorage.setItem(DB_KEY, JSON.stringify(db));
  ({ api, demo } = createMockApi());
}

describe('code prefixes (ADR-0026 §2)', () => {
  it('reads a code typed any way, but only with its own prefix', async () => {
    await loginNabil();
    const code = DEMO_CODES.firstScan;
    expect((await api.verifyProductCode(code.toLowerCase().replace(/-/g, ''))).code).toBe(code);
    for (const prefix of ['PTN', 'PA', 'ABCD']) {
      expect((await err(api.verifyProductCode(withPrefix(code, prefix)))).code).toBe('INVALID');
    }
    // So a used code can't be claimed again under another prefix.
    await api.claimProductPoints(code);
    expect((await err(api.claimProductPoints(withPrefix(code, 'PTN')))).code).toBe('INVALID');
    expect((await err(api.claimProductPoints(code))).code).toBe('ALREADY_USED');
  });
});

describe('product pictures (ADR-0026 §4)', () => {
  const id = DEMO_STAND_INS.switch16.id;
  const url = 'https://example.com/storage/v1/object/public/products/p-x-20261225-060000-abc.webp';

  it('has no imageUrl until Pantan uploads one: the app draws the product', async () => {
    const p = await api.getProduct(id);
    expect('imageUrl' in p).toBe(false);
  });

  it("passes an uploaded picture's URL to the list, the product page and the scan preview", async () => {
    await restartWith((db) => {
      db.skus[id].imageUrl = url;
    });
    const p = await api.getProduct(id);
    expect(p.imageUrl).toBe(url);
    expect((await api.getProducts(p.category)).find((x) => x.id === id)?.imageUrl).toBe(url);
    await loginNabil();
    expect((await api.verifyProductCode(DEMO_CODES.firstScan)).product.imageUrl).toBe(url);
  });
});
