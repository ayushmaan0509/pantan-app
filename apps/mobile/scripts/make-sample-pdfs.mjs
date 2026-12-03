#!/usr/bin/env node
/**
 * Writes the bundled sample PDFs (build spec §3.1, §9.6 #55 and #71) into assets/pdfs/.
 * One file per `assetKey` the mock API uses. Hand-written PDF 1.4, no dependencies:
 * one A4 page per file with a title, a subtitle and a few lines of text (Helvetica, ASCII).
 *
 * Phase 2 replaces these with the real PDFs from Firebase Storage.
 *
 *   node scripts/make-sample-pdfs.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'pdfs');

const category = (title, updated, features, rows) => ({
  title: `${title} Catalogue`,
  subtitle: `Pantan product range 2026 - updated ${updated}`,
  lines: [
    'Key features',
    ...features.map((f) => `  - ${f}`),
    '',
    'Range & codes (product / rating / code)',
    ...rows.map((r) => `  ${r}`),
  ],
});

const DOCS = {
  switches: category('Switches', '18 Sep 2026', [
    'Silent, smooth operation',
    'Fits all Pantan modular plates',
    '6 A and 16 A options',
  ], [
    'Modular Switch 1-Way / 6 A / PAN-MS06',
    'Modular Switch 1-Way / 16 A / PAN-MS16',
    '2-Way Switch / 6 A / PAN-TW06',
    'Bell Push / 6 A / PAN-BP06',
  ]),
  sockets: category('Sockets', '02 Sep 2026', [
    'Child-safe shutters',
    'Universal pin support',
    '6 A and 16 A options',
  ], [
    '3-Pin Socket / 6 A / PAN-SK06',
    '3-Pin Socket / 16 A / PAN-SK16',
    'Universal Socket / 13 A / PAN-US13',
    'USB Socket / 2.4 A / PAN-USB2',
  ]),
  mcbs: category('MCBs', '26 Aug 2026', [
    '10 kA breaking capacity',
    'B and C curve',
    'Single to four pole',
  ], [
    'MCB SP - C Curve / 16 A / PAN-MC16',
    'MCB SP - C Curve / 32 A / PAN-MC32',
    'MCB DP - C Curve / 40 A / PAN-MD40',
    'RCCB 4P / 63 A / PAN-RC63',
  ]),
  wires: category('Wires', '10 Sep 2026', [
    'FR and FRLS insulation',
    '99.97% pure copper',
    '90 m coils',
  ], [
    'FR Wire / 1.0 sq mm / PAN-FR10',
    'FR Wire / 1.5 sq mm / PAN-FR15',
    'FR Wire / 2.5 sq mm / PAN-FR25',
    'FRLS Wire / 4.0 sq mm / PAN-FL40',
  ]),
  fans: category('Fans', '21 Sep 2026', [
    'High air delivery',
    'BLDC energy-saving range',
    '2-year warranty',
  ], [
    'Ceiling Fan / 1200 mm / PAN-CF12',
    'BLDC Ceiling Fan / 1200 mm / PAN-BF12',
    'Wall Fan / 400 mm / PAN-WF40',
    'Exhaust Fan / 225 mm / PAN-EF22',
  ]),
  accessories: category('Accessories', '15 Aug 2026', [
    'Plates, boxes and regulators',
    'Matching modular finish',
    'Easy install',
  ], [
    'Cover Plate / 4 Module / PAN-CP04',
    'Fan Regulator / Step type / PAN-FR02',
    'Metal Box / 6 Module / PAN-MB06',
    'Indicator / Red / PAN-IN01',
  ]),
  catalogue: {
    title: 'Product Catalogue 2026',
    subtitle: 'Complete range - all 6 categories - updated 21 Sep 2026',
    lines: [
      'Switches, sockets, MCBs, wires, fans',
      'Codes, ratings and pack sizes',
      'All 6 categories in one PDF',
      '',
      'Modular Switch 1-Way / 16 A / PAN-MS16',
      '3-Pin Socket / 16 A / PAN-SK16',
      'MCB SP - C Curve / 32 A / PAN-MC32',
      'FR Wire / 1.5 sq mm / PAN-FR15',
      'Ceiling Fan / 1200 mm / PAN-CF12',
      'Fan Regulator / Step type / PAN-FR02',
    ],
  },
  'scheme-guide': {
    title: 'Pantan Rewards Scheme Guide',
    subtitle: 'How to earn and redeem points',
    lines: [
      '1. Scan the QR code on an eligible Pantan product.',
      '   Points are added to your account instantly.',
      '2. 1 point = Rs 1. Redeem from 100 points at any dealer.',
      '3. Scan the dealer QR, choose the amount, take the cash,',
      '   then tap I Got the Cash.',
      '',
      'Sample document. Replace with Pantan\'s approved guide.',
    ],
  },
  'double-points-leaflet': {
    title: 'Double Points Week',
    subtitle: 'Offer leaflet - switches and sockets earn 2x points',
    lines: [
      'Scan eligible Pantan switches and sockets this week',
      'and earn double points on every scan.',
      '',
      'Valid 20-30 Sep 2026. Terms apply.',
      '',
      'Sample document. Replace with Pantan\'s approved leaflet.',
    ],
  },
  'safe-wiring-checklist': {
    title: 'Safe Wiring Checklist',
    subtitle: 'Before you switch on',
    lines: [
      '[ ] Main supply switched off and tested dead',
      '[ ] Correct wire size for the load (FR / FRLS)',
      '[ ] MCB rating matches the circuit',
      '[ ] Earth continuity checked',
      '[ ] All terminals tight, no exposed copper',
      '[ ] Cover plates fitted',
      '',
      'Sample document. Replace with Pantan\'s approved checklist.',
    ],
  },
};

/** Escape a string for a PDF literal; keep it ASCII. */
const lit = (s) =>
  '(' +
  s
    .replace(/[^\x20-\x7E]/g, '-')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)') +
  ')';

function pdf({ title, subtitle, lines }) {
  // Page content: red header band, title, subtitle, body lines.
  const ops = [
    '0.784 0.063 0.180 rg 0 742 595 100 re f',
    'BT 1 1 1 rg /F2 14 Tf 56 806 Td (Pantan) Tj ET',
    `BT 1 1 1 rg /F2 24 Tf 56 760 Td ${lit(title)} Tj ET`,
    `BT 0.369 0.353 0.333 rg /F1 12 Tf 56 712 Td ${lit(subtitle)} Tj ET`,
    'BT 0.110 0.106 0.102 rg /F1 12 Tf 56 676 Td 18 TL',
    ...lines.map((l) => `${lit(l)} '`),
    'ET',
    'BT 0.369 0.353 0.333 rg /F1 9 Tf 56 40 Td (Pantan Electricals - sample PDF bundled with the Pantan Rewards app) Tj ET',
  ].join('\n');

  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
    `<< /Length ${Buffer.byteLength(ops, 'latin1')} >>\nstream\n${ops}\nendstream`,
    `<< /Title ${lit(title)} /Producer (Pantan Rewards make-sample-pdfs) >>`,
  ];

  let body = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n';
  const offsets = [];
  objects.forEach((o, i) => {
    offsets.push(Buffer.byteLength(body, 'latin1'));
    body += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = Buffer.byteLength(body, 'latin1');
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  body += offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info ${objects.length} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(body, 'latin1');
}

mkdirSync(OUT, { recursive: true });
for (const [key, doc] of Object.entries(DOCS)) {
  const file = join(OUT, `${key}.pdf`);
  writeFileSync(file, pdf(doc));
  console.log(`wrote ${file}`);
}
