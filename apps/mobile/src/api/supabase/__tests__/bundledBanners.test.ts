jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

import AsyncStorage from '@react-native-async-storage/async-storage';

import { bundledHero, bundledHomeBanners, bundledOffer } from '../bundledBanners';

// The owner asked (2026-11-29) that the live app always shows the demo's three banners until
// Pantan manages banners from the admin portal. These tests pin them.
describe('bundled home banners', () => {
  beforeEach(() => AsyncStorage.clear());

  it('are the demo three, in order, with a live Double Points countdown', async () => {
    const list = await bundledHomeBanners();
    expect(list.map((b) => b.title)).toEqual(['Double Points Week', '+50 Bonus Points', 'Modular Switches 2026']);
    expect(new Date(list[0].endsAt!).getTime()).toBeGreaterThan(Date.now());
    expect(list[2].cta.link).toEqual({ screen: 'PdfViewer', params: { id: 'switches' } });
  });

  it('give the Offers screen its hero', async () => {
    const hero = await bundledHero();
    expect(hero.title).toBe('Double Points Week');
    expect(hero.subtitle).toBe('Switches & sockets par har scan pe 2× points');
    expect(hero.total).toBe(3);
  });

  it('open their offer pages, and nothing else', async () => {
    expect((await bundledOffer('double-points'))?.title).toBe('Double Points Week');
    expect(await bundledOffer('festive')).toBeDefined();
    expect(await bundledOffer('wire-month')).toBeUndefined();
    expect(await bundledOffer('nope')).toBeUndefined();
  });

  it('restart the countdown once it has run out', async () => {
    await AsyncStorage.setItem('pantan.bundledBanners.anchor', new Date(Date.now() - 30 * 86_400_000).toISOString());
    const [first] = await bundledHomeBanners();
    expect(new Date(first.endsAt!).getTime()).toBeGreaterThan(Date.now());
  });
});
