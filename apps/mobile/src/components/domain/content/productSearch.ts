import type { Product } from '@/api';

/** Lower-cased, and also with hyphens, slashes and spaces dropped, so "p101" finds "P-101". */
function haystack(p: Product) {
  const text = [p.name, p.fullName, p.id, p.series ?? ''].join(' ').toLowerCase();
  return `${text} ${text.replace(/[-/\s]+/g, '')}`;
}

/**
 * CategoryProducts' search: every word of the query must appear in the name, full name, model
 * number or series, case-insensitively ("wooden 4m", "2-way", "101"). Local only, over the
 * products already loaded; no API call.
 */
export function filterProducts(products: Product[], query: string): Product[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return products;
  return products.filter((p) => {
    const h = haystack(p);
    return words.every((w) => h.includes(w));
  });
}

/** Products grouped by series, in catalogue order (ADR-0010). Groups without series: one section. */
export function bySeries(products: Product[]): [string | undefined, Product[]][] {
  const out = new Map<string | undefined, Product[]>();
  for (const p of products) {
    const list = out.get(p.series);
    if (list) list.push(p);
    else out.set(p.series, [p]);
  }
  return [...out.entries()];
}
