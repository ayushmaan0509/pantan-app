/**
 * Products, product groups, brochures, downloads and QR codes for the demo backend.
 *
 * Products and groups come from Pantan's sheet via ../../catalogue.json (ADR-0010), the same
 * file the database seed loads. Points are the demo placeholders in config/app.ts; in the real
 * backend Pantan sets them from the admin portal.
 *
 * The prototype's seeded history (§11.4) scanned five demo products. Real products stand in for
 * them below (DEMO_STAND_INS), with the same points, so the seeded balances are unchanged.
 */
import { DEMO_GROUP_DEALER_POINTS, DEMO_GROUP_POINTS } from '@/config/app';

import catalogue from '../../catalogue.json';
import type { Brochure, CategoryPdf, DownloadDoc, PdfDocument, ProductKind } from '../../types';
import type { QrCodeDoc, SkuDoc } from '../db';
import { absDate } from './time';

interface CatalogueGroup {
  id: string;
  name: string;
  kind: ProductKind;
  order: number;
  series: string[];
}

interface CatalogueProduct {
  id: string;
  group: string;
  series: string | null;
  name: string;
  fullName: string;
  description: string;
  order: number;
}

const GROUPS = catalogue.groups as CatalogueGroup[];
const PRODUCTS = catalogue.products as CatalogueProduct[];
const group = (id: string) => GROUPS.find((g) => g.id === id)!;

/**
 * Real products standing in for the prototype's demo SKUs in the seeded history, with the
 * prototype's points. `notEligible` is taken out of the programme to demo that error.
 */
export const DEMO_STAND_INS = {
  switch16: { id: 'P-107', points: 100 },
  socket6: { id: 'P-112', points: 30 },
  mcb32: { id: 'P-1106', points: 100 },
  plate: { id: 'P-941', points: 40 },
  regulator: { id: 'P-146', points: 250 },
  notEligible: { id: 'P-108K', points: 0 },
} as const;

const POINT_OVERRIDES: Record<string, number> = Object.fromEntries(
  Object.values(DEMO_STAND_INS).map((s) => [s.id, s.points]),
);

/** Groups with a bundled sample PDF (assets/pdfs); the others have none yet (ADR-0010 §4). */
const SAMPLE_PDFS: Record<string, { pages: number; sizeMb: number; features: string[] }> = {
  switches: { pages: 16, sizeMb: 4.2, features: ['Regular, Flat, Vivo and Jumbo series', 'Fits all Pantan modular plates', '6 A and 16 A options'] },
  sockets: { pages: 12, sizeMb: 3.1, features: ['Child-safe shutters', 'Universal pin support', '6 A and 16 A options'] },
  mcbs: { pages: 10, sizeMb: 2.6, features: ['Single and double pole', '6 A to 32 A', 'Snap-in modular fit'] },
  accessories: { pages: 8, sizeMb: 1.9, features: ['Holders and ceiling roses', 'Doorbells and testers', 'Power strips and cords'] },
};

const KEYWORDS: Record<string, string[]> = {
  switches: ['switch', 'modular', '1-way', '2-way', 'bell'],
  sockets: ['socket', 'plug', 'usb', 'tv', 'telephone'],
  'support-modules': ['blank', 'fuse', 'indicator', 'motor', 'starter'],
  'dimmers-regulators': ['dimmer', 'regulator', 'fan'],
  plates: ['plate', 'cover', 'slimlux', 'silvera', 'platina', 'curvia'],
  'non-modular': ['bolt', 'piano', 'non-modular', 'brown'],
  'silver-series': ['silver'],
  boxes: ['box', 'gang', 'surface'],
  mcbs: ['mcb', 'breaker'],
  accessories: ['holder', 'rose', 'doorbell', 'tester', 'strip', 'cord'],
};

// ---------------------------------------------------------------- products

export function buildSkus(): Record<string, SkuDoc> {
  const out: Record<string, SkuDoc> = {};
  for (const p of PRODUCTS) {
    const g = group(p.group);
    const points = POINT_OVERRIDES[p.id] ?? DEMO_GROUP_POINTS[p.group] ?? 0;
    // Box codes earn the dealer only while the product is in the programme (ADR-0013 §1).
    const dealerPoints = points > 0 ? DEMO_GROUP_DEALER_POINTS[p.group] : undefined;
    const brochure = BROCHURE_DEFS.find((b) => b.group === p.group);
    out[p.id] = {
      ...(dealerPoints ? { dealerPoints } : {}),
      id: p.id,
      name: p.name,
      fullName: p.fullName,
      category: p.group,
      categoryName: g.name,
      series: p.series ?? undefined,
      variant: p.series ? `${p.id} · ${p.series}` : p.id,
      kind: g.kind,
      points,
      earnsPoints: points > 0,
      description: p.description,
      specs: [
        { label: 'Model No.', value: p.id },
        ...(p.series ? [{ label: 'Series', value: p.series }] : []),
        { label: 'Category', value: g.name },
      ],
      brochureDocId: brochure?.id,
      brochureTitle: brochure?.title,
      brochurePages: brochure?.pages,
      active: true,
      order: p.order,
    };
  }
  return out;
}

export function buildCategories(skus: Record<string, SkuDoc>): Record<string, CategoryPdf> {
  const out: Record<string, CategoryPdf> = {};
  for (const g of GROUPS) {
    const pdf = SAMPLE_PDFS[g.id];
    out[g.id] = {
      id: g.id,
      name: g.name,
      keywords: KEYWORDS[g.id] ?? [],
      kind: g.kind,
      updatedAt: absDate(2026, 11, 28),
      productCount: Object.values(skus).filter((s) => s.category === g.id && s.active).length,
      series: g.series,
      ...(pdf ? { docId: g.id, pages: pdf.pages, sizeMb: pdf.sizeMb } : {}),
    };
  }
  return out;
}

/** Up to four products of a group as PDF table rows: name, series, model number. */
const rowsFor = (groupId: string, n = 4) =>
  PRODUCTS.filter((p) => p.group === groupId)
    .slice(0, n)
    .map((p) => ({ product: p.name, rating: p.series ?? '', code: p.id }));

// ---------------------------------------------------------------- documents

/** Brochures (§9.6 #58), one per group that has a sample PDF. */
const BROCHURE_DEFS = [
  { id: 'brochure-switches', group: 'switches', title: 'Modular Switches Range', coverTitle: 'Modular Switches', pages: 12, sizeMb: 4.2 },
  { id: 'brochure-sockets', group: 'sockets', title: 'Sockets & Support Modules', coverTitle: 'Sockets & Modules', pages: 10, sizeMb: 3.3 },
  { id: 'brochure-mcbs', group: 'mcbs', title: 'MCB Range', coverTitle: 'MCB Range', pages: 8, sizeMb: 2.6 },
];

export function buildDocuments(): Record<string, PdfDocument> {
  const out: Record<string, PdfDocument> = {};
  for (const [id, pdf] of Object.entries(SAMPLE_PDFS)) {
    const g = group(id);
    out[id] = {
      id,
      title: `${g.name} Catalogue`,
      eyebrow: 'PRODUCT RANGE 2026',
      coverTitle: g.name,
      kind: g.kind,
      pages: pdf.pages,
      sizeMb: pdf.sizeMb,
      updatedAt: absDate(2026, 11, 28),
      features: pdf.features,
      rows: rowsFor(id),
      assetKey: id,
      isCatalogue: false,
    };
  }
  out.catalogue = {
    id: 'catalogue',
    title: 'Product Catalogue 2026',
    eyebrow: 'COMPLETE RANGE · 2026',
    coverTitle: 'Product Catalogue',
    kind: 'switch',
    pages: 64,
    sizeMb: 18.4,
    updatedAt: absDate(2026, 11, 28),
    features: [
      `${GROUPS.length} product groups in one PDF`,
      'Switches, sockets, plates, MCBs and accessories',
      'Model numbers and series',
    ],
    rows: GROUPS.flatMap((g) => rowsFor(g.id, 1)),
    assetKey: 'catalogue',
    isCatalogue: true,
  };
  for (const b of BROCHURE_DEFS) {
    const g = group(b.group);
    out[b.id] = {
      id: b.id,
      title: b.title,
      eyebrow: 'PRODUCT RANGE 2026',
      coverTitle: b.coverTitle,
      kind: g.kind,
      pages: b.pages,
      sizeMb: b.sizeMb,
      updatedAt: absDate(2026, 11, 28),
      features: SAMPLE_PDFS[b.group].features,
      rows: rowsFor(b.group),
      assetKey: b.group,
      isCatalogue: false,
    };
  }
  return out;
}

export function buildBrochures(): Brochure[] {
  return BROCHURE_DEFS.map((b) => {
    const g = group(b.group);
    return { id: b.id, category: g.name, title: b.title, pages: b.pages, sizeMb: b.sizeMb, kind: g.kind, docId: b.id };
  });
}

/** Downloads (§9.6 #71), sizes and "Added" dates from the HTML. */
export function buildDownloads(): DownloadDoc[] {
  return [
    { id: 'scheme-guide', title: 'Pantan Rewards Scheme Guide', sizeMb: 2.1, addedAt: absDate(2026, 9, 20), assetKey: 'scheme-guide' },
    { id: 'double-points-leaflet', title: 'Double Points Week – Offer Leaflet', sizeMb: 0.8, addedAt: absDate(2026, 9, 20), assetKey: 'double-points-leaflet' },
    { id: 'catalogue', title: 'Product Catalogue 2026', sizeMb: 18.4, addedAt: absDate(2026, 9, 12), assetKey: 'catalogue', docId: 'catalogue' },
    { id: 'switches-brochure', title: 'Modular Switches Brochure', sizeMb: 4.2, addedAt: absDate(2026, 9, 5), assetKey: 'switches', docId: 'brochure-switches' },
    { id: 'safe-wiring-checklist', title: 'Safe Wiring Checklist', sizeMb: 1.3, addedAt: absDate(2026, 8, 28), assetKey: 'safe-wiring-checklist' },
  ];
}

// ---------------------------------------------------------------- QR codes

const B32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const b32 = (value: number, length: number) => {
  let s = '';
  for (let i = 0, v = value; i < length; i++, v = Math.floor(v / 32)) s = B32[v % 32] + s;
  return s;
};
const QR_NO: Record<string, number> = Object.fromEntries(PRODUCTS.map((p, i) => [p.id, i]));

/**
 * A product code in the real format, PAN-XXXX-XXXX-XXXX (ADR-0010 §3): product number, serial,
 * then a signature. The mock doesn't check signatures, so its last five characters are a
 * stand-in; only the real backend's codes are signed.
 */
export function demoCode(productId: string, serial: number): string {
  const sig = (QR_NO[productId] * 7919 + serial * 104729 + 12345) % 2 ** 25;
  const s = b32(QR_NO[productId], 2) + b32(serial, 5) + b32(sig, 5);
  return `PAN-${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8)}`;
}

/**
 * Box codes (on top of the box, for the dealer) use the top half of a product's serials: box
 * serial = product serial + 2²⁴, so box code #k belongs with product code #k (ADR-0013 §1).
 */
export const BOX_SERIAL_OFFSET = 2 ** 24;
export const demoBoxCode = (productId: string, serial: number) => demoCode(productId, serial + BOX_SERIAL_OFFSET);

/** Codes the demo panel and seeded history refer to. */
export const DEMO_CODES = {
  /** The demo's first scan (the prototype's PAN-MS16-0421). */
  firstScan: demoCode(DEMO_STAND_INS.switch16.id, 421),
  /** Nabil's earlier MCB scan: the ScanError "already used" demo. */
  alreadyUsed: demoCode(DEMO_STAND_INS.mcb32.id, 187),
  notEligible: demoCode(DEMO_STAND_INS.notEligible.id, 1),
  /** The box the first-scan product came in: the dealer's first box scan. */
  firstBox: demoBoxCode(DEMO_STAND_INS.switch16.id, 421),
  /** The box of Nabil's earlier MCB, already scanned by Kumar Electric House. */
  boxAlreadyUsed: demoBoxCode(DEMO_STAND_INS.mcb32.id, 187),
  boxNotEligible: demoBoxCode(DEMO_STAND_INS.notEligible.id, 1),
};

const qr = (
  code: string,
  skuId: string,
  status: QrCodeDoc['status'],
  batchId: string,
  demoOrder?: number,
  kind?: 'BOX',
): QrCodeDoc => ({
  id: code,
  skuId,
  code,
  ...(kind ? { kind } : {}),
  status,
  batchId,
  demoOrder,
});

/**
 * Unused product codes (§11.4): the demo's first scan, then 30 more interleaved across the
 * stand-ins so repeated demos vary. Also the not-eligible code and one voided code. Used codes
 * are written by the history seed.
 *
 * Each of these boxes also has its box code (ADR-0013 §1), in the same demo order, for the
 * dealer's box scanner. Voiding a batch voids both kinds.
 */
export function buildUnusedQrCodes(): Record<string, QrCodeDoc> {
  const out: Record<string, QrCodeDoc> = {};
  const add = (d: QrCodeDoc) => (out[d.id] = d);
  /** The product code and its box code. */
  const both = (sku: string, serial: number, status: QrCodeDoc['status'], batchId: string, demoOrder?: number) => {
    add(qr(demoCode(sku, serial), sku, status, batchId, demoOrder));
    add(qr(demoBoxCode(sku, serial), sku, status, batchId, demoOrder, 'BOX'));
  };
  let order = 0;
  both(DEMO_STAND_INS.switch16.id, 421, 'UNUSED', 'B-2026-09', order++);
  const series: [string, number][] = [
    [DEMO_STAND_INS.switch16.id, 422],
    [DEMO_STAND_INS.socket6.id, 451],
    [DEMO_STAND_INS.plate.id, 1103],
    [DEMO_STAND_INS.regulator.id, 34],
    [DEMO_STAND_INS.mcb32.id, 190],
  ];
  for (let i = 0; i < 6; i++) {
    for (const [sku, start] of series) both(sku, start + i, 'UNUSED', 'B-2026-10', order++);
  }
  both(DEMO_STAND_INS.notEligible.id, 1, 'UNUSED', 'B-2026-SAMPLE');
  both(DEMO_STAND_INS.switch16.id, 99, 'VOID', 'B-2026-07');
  return out;
}

/** A code that was scanned before the demo (history seed). */
export const usedQr = (code: string, skuId: string, uid: string, at: Date, kind?: 'BOX'): QrCodeDoc => ({
  ...qr(code, skuId, 'USED', 'B-2026-08', undefined, kind),
  usedBy: uid,
  usedAt: at.toISOString(),
});
