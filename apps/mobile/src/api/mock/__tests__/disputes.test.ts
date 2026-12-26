import AsyncStorage from '@react-native-async-storage/async-storage';

import { ApiError, type PantanApi } from '../../types';
import type { DemoControls } from '../../demo';
import { createMockApi } from '../MockApi';
import { disputeBody, disputeSnippet } from '../disputes';

// babel-jest hoists this above the imports, so the modules above see the in-memory storage.
jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

/**
 * Dispute messages in the demo backend (ADR-0023), which must match the live backend
 * (supabase/CONTRACT-0023.md): one thread per redemption for its redeemer, its receiver and Pantan;
 * the two people write only while DISPUTED; the decision lands in the thread; alerts go to the
 * other person (or both, from Pantan).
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

/** Nabil redeems 300 at ABC Electricals, ABC taps Give cash, Nabil says the cash never came. */
async function nabilDisputes(): Promise<string> {
  await api.login({ role: 'ELECTRICIAN', identifier: 'nabil', password: 'demo1234' });
  const r = await api.createRedemption({ partnerId: 'DL-2231', points: 300 });
  await demo.simulateReceiverAnswers('GIVE_CASH');
  expect((await api.reportCashNotReceived(r.id)).state).toBe('DISPUTED');
  return r.id;
}

describe('dispute messages (ADR-0023)', () => {
  it('both people read and write while DISPUTED; each alert goes to the other person', async () => {
    const id = await nabilDisputes();
    expect(await api.listDisputeMessages(id)).toEqual({ redemptionId: id, state: 'DISPUTED', canPost: true, messages: [] });

    const t = await api.postDisputeMessage(id, '  ABC tapped Give cash\r\n\n\n\nbut paid nothing.  ');
    expect(t.messages).toEqual([
      expect.objectContaining({ author: 'REDEEMER', mine: true, name: 'Nabil', body: 'ABC tapped Give cash\n\nbut paid nothing.' }),
    ]);

    await demo.switchPersona('DEALER');
    expect((await api.getNotifications())[0]).toMatchObject({
      type: 'DISPUTE_MESSAGE',
      title: 'New Message',
      body: `Nabil on ${id}: ABC tapped Give cash but paid nothing.`,
      deepLink: { screen: 'DealerReported', params: { id } },
    });
    const seen = await api.postDisputeMessage(id, 'I handed over ₹300 at 4 PM.');
    expect(seen.messages.map((m) => [m.author, m.mine, m.name])).toEqual([
      ['REDEEMER', false, 'Nabil'],
      ['RECEIVER', true, 'ABC Electricals'],
    ]);

    await demo.switchPersona('ELECTRICIAN');
    expect((await api.getNotifications())[0]).toMatchObject({
      title: 'New Message',
      deepLink: { screen: 'RedeemDisputed', params: { id } },
    });
  });

  it('Pantan\'s message reaches both; the decision lands in the thread, which is then read only', async () => {
    const id = await nabilDisputes();
    expect(await demo.pantanDisputeMessage()).toContain(id);
    const t = await api.listDisputeMessages(id);
    expect(t.messages[0]).toMatchObject({ author: 'ADMIN', name: 'Pantan', mine: false });
    expect((await api.getNotifications())[0]).toMatchObject({
      title: 'Message from Pantan',
      tone: 'blue',
      deepLink: { screen: 'RedeemDisputed', params: { id } },
    });

    await demo.resolveDispute('REDEEMER');
    const after = await api.listDisputeMessages(id);
    expect([after.state, after.canPost]).toEqual(['RESOLVED_REDEEMER', false]);
    expect(after.messages[1]).toMatchObject({
      author: 'ADMIN',
      decision: true,
      body: 'Decision: the 300 points went back to Nabil.\nPantan spoke to both of you before deciding.',
    });
    expect(await err(api.postDisputeMessage(id, 'Thanks!'))).toMatchObject({
      code: 'INVALID_STATE',
      meta: { state: 'RESOLVED_REDEEMER', reason: 'RESOLVED' },
    });
    await demo.switchPersona('DEALER');
    expect((await api.listDisputeMessages(id)).messages).toHaveLength(2);
  });

  it('validation, state and who may read', async () => {
    const id = await nabilDisputes();
    expect(await err(api.postDisputeMessage(id, '  \n '))).toMatchObject({ code: 'VALIDATION', meta: { field: 'body' } });
    expect(await err(api.postDisputeMessage(id, 'x'.repeat(501)))).toMatchObject({
      code: 'VALIDATION',
      meta: { field: 'body', max: 500 },
    });
    // A redemption that isn't disputed has an empty thread nobody can write in.
    await demo.switchPersona('DEALER');
    const st = await api.createRedemption({ partnerId: 'DS-0417', points: 100 });
    expect((await api.listDisputeMessages(st.id)).canPost).toBe(false);
    expect(await err(api.postDisputeMessage(st.id, 'hello'))).toMatchObject({ code: 'INVALID_STATE', meta: { state: 'HELD' } });
    // Someone who isn't a party: NOT_FOUND.
    await demo.switchPersona('DISTRIBUTOR');
    expect((await err(api.listDisputeMessages(id))).code).toBe('NOT_FOUND');
  });

  it('cleans text and alert snippets as the server does', () => {
    expect(disputeBody(' a\n \n\t\n\nb ')).toBe('a\n\nb');
    expect(() => disputeBody(42)).toThrow('Write a message.');
    expect(disputeSnippet('one\ntwo   three')).toBe('one two three');
    const long = disputeSnippet(`${'word '.repeat(40)}`);
    expect(long.length).toBeLessThanOrEqual(120);
    expect(long.endsWith('…')).toBe(true);
  });
});
