import catalogue from '@/api/catalogue.json';
import type { Product } from '@/api/types';
import { filterProducts } from '@/components/domain/content/productSearch';

import { categorySample, describeProduct, finishOf, type ArtInput } from '../productArtSpec';

type Row = { id: string; group: string; series?: string; name: string; fullName: string };
const rows = (catalogue as unknown as { products: Row[] }).products;
const input = (r: Row): ArtInput => ({
  category: r.group,
  name: r.name,
  series: r.series,
  fullName: r.fullName,
});
const byId = (id: string) => describeProduct(input(rows.find((r) => r.id === id) as Row));

describe('describeProduct', () => {
  it('draws every real product as something specific to its group', () => {
    const expected: Record<string, string[]> = {
      switches: ['switch'],
      sockets: ['socket'],
      'support-modules': ['switch'],
      'dimmers-regulators': ['reg'],
      plates: ['plate'],
      'non-modular': ['switch', 'socket', 'reg'],
      'silver-series': ['switch', 'socket', 'reg', 'mcb'],
      boxes: ['box'],
      mcbs: ['mcb'],
      accessories: ['acc'],
    };
    for (const r of rows) {
      const art = describeProduct(input(r));
      expect([r.id, expected[r.group]?.includes(art.t)]).toEqual([r.id, true]);
      if (art.t === 'acc') expect([r.id, art.which]).not.toEqual([r.id, 'generic']);
    }
  });

  it('reads plate module counts, layout and finish', () => {
    expect(byId('P-708')).toMatchObject({ t: 'plate', cols: 8, rows: 1, finish: 'white', style: 'chrome' });
    expect(byId('P-707')).toMatchObject({ cols: 4, rows: 2 });
    expect(byId('P-918')).toMatchObject({ cols: 6, rows: 3, finish: 'wooden', style: 'slim' });
    expect(byId('P-724')).toMatchObject({ cols: 4, finish: 'cherry' });
    expect(byId('P-1682')).toMatchObject({ cols: 2, finish: 'black' });
    expect(byId('P-622')).toMatchObject({ finish: 'cyan', style: 'curvia' });
    expect(byId('P-1664')).toMatchObject({ finish: 'silver' });
  });

  it('tells switches, sockets and breakers apart', () => {
    expect(byId('P-102')).toMatchObject({ t: 'switch', variant: 'twoway', style: 'regular' });
    expect(byId('P-457')).toMatchObject({ variant: 'oneway', style: 'jumbo', heavy: true });
    expect(byId('P-206')).toMatchObject({ variant: 'bell', mods: 2, indicator: true, style: 'flat' });
    expect(byId('P-115')).toMatchObject({ t: 'socket', pins: 'three', heavy: true, mods: 2 });
    expect(byId('P-119')).toMatchObject({ pins: 'usb' });
    expect(byId('P-116')).toMatchObject({ pins: 'tv' });
    expect(byId('P-1112')).toMatchObject({ t: 'mcb', poles: 2, rating: 32 });
    expect(byId('P-1101')).toMatchObject({ poles: 1, rating: 6 });
    expect(byId('P-321')).toMatchObject({ t: 'switch', bolt: true, finish: 'brown' });
    expect(byId('P-1501')).toMatchObject({ finish: 'silver' });
    expect(byId('P-145')).toMatchObject({ t: 'reg', finish: 'white', steps: 4 });
  });

  it('has a picture for groups Pantan adds later', () => {
    expect(describeProduct(categorySample('new-group', 'mcb')).t).toBe('mcb');
    expect(finishOf({ name: 'Regular' })).toBeNull();
  });
});

describe('filterProducts', () => {
  const products = rows.map(
    (r) => ({ id: r.id, name: r.name, fullName: r.fullName, series: r.series, category: r.group }) as Product,
  );

  it('matches name, full name, model number and series, case-insensitively', () => {
    const ids = (q: string) => filterProducts(products, q).map((p) => p.id);
    expect(ids('2-WAY')).toContain('P-102');
    expect(ids('P-101')).toEqual(['P-101']);
    expect(ids('p101')).toEqual(['P-101']);
    expect(ids('1101')).toEqual(['P-1101']);
    expect(ids('slimlux wooden 4m')).toEqual(['P-904']);
    expect(ids('nothing like this')).toEqual([]);
    expect(filterProducts(products, '  ')).toBe(products);
  });
});
