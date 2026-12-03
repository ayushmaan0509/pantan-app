#!/usr/bin/env node
/**
 * Groups the extracted SVGs (docs/design-extract/svg) into distinct glyphs, ignoring colour,
 * size and stroke width, and renders a labelled contact sheet so each glyph can be named.
 *
 *   node scripts/glyph-catalog.mjs [--png]
 *
 * Writes docs/design-extract/glyphs/gNN.svg, glyphs.json (gNN → source files, viewBox, size)
 * and, with --png, contact-small.png / contact-large.png.
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const src = resolve(root, 'docs/design-extract/svg');
const out = resolve(root, 'docs/design-extract/glyphs');
mkdirSync(out, { recursive: true });

const key = (s) =>
  s
    .replace(/stroke="[^"]*"/g, '')
    .replace(/fill="#[^"]*"/g, '')
    .replace(/(width|height)="[^"]*"/g, '')
    .replace(/stroke-width="[^"]*"/g, '');

const groups = new Map();
for (const f of readdirSync(src).sort()) {
  const s = readFileSync(resolve(src, f), 'utf8').trim();
  const k = key(s);
  if (!groups.has(k)) groups.set(k, { svg: s, files: [] });
  groups.get(k).files.push(f);
}

const list = [...groups.values()]
  .sort((a, b) => b.files.length - a.files.length)
  .map((g, i) => {
    const id = `g${String(i + 1).padStart(2, '0')}`;
    writeFileSync(resolve(out, `${id}.svg`), g.svg + '\n');
    const viewBox = g.svg.match(/viewBox="([^"]+)"/)?.[1] ?? null;
    return { id, uses: g.files.length, chars: g.svg.length, viewBox, files: g.files };
  });
writeFileSync(resolve(out, 'glyphs.json'), JSON.stringify(list, null, 2) + '\n');
console.log(`${list.length} glyphs → ${out}`);

// html-lite/<Screen>.html: each template's markup with every <svg> collapsed to a one-line stub
// naming the icon or illustration (scripts/glyph-names.json), properly indented.
const names = JSON.parse(readFileSync(resolve(root, 'scripts/glyph-names.json'), 'utf8'));
const glyphOfFile = new Map(list.flatMap((g) => g.files.map((f) => [f, g.id])));
const htmlSource = readFileSync(resolve(root, '../../pantan-rewards-prototype_4.html'), 'utf8');
const lite = resolve(root, 'docs/design-extract/html-lite');
mkdirSync(lite, { recursive: true });

function stub(svg, screen, n) {
  const attr = (a) => svg.match(new RegExp(`\\b${a}="([^"]*)"`))?.[1];
  const file = `${screen}-${n}.svg`;
  const g = glyphOfFile.get(file);
  const name = g ? names[g] : undefined;
  const size = `${attr('width') ?? '?'}x${attr('height') ?? '?'}`;
  const style = attr('style') ? ` style="${attr('style')}"` : '';
  if (name && name.startsWith('@')) return `<Illustration name="${name.slice(1)}" size="${size}" file="svg/${file}"${style}/>`;
  const color = attr('stroke') && attr('stroke') !== 'none' ? attr('stroke') : attr('fill');
  const sw = attr('stroke-width');
  return `<Icon name="${name ?? `UNNAMED:${g}`}" size="${size}" color="${color ?? 'currentColor'}"${sw ? ` sw="${sw}"` : ''}${style} file="svg/${file}"/>`;
}

const VOID = /^<(input|br|img|hr|meta|Icon|Illustration)\b/;
function indent(html) {
  const tokens = html.split(/(<[^>]+>)/).map((t) => t.trim()).filter(Boolean);
  let depth = 0;
  const lines = [];
  for (const t of tokens) {
    if (t.startsWith('</')) {
      depth = Math.max(0, depth - 1);
      lines.push('  '.repeat(depth) + t);
    } else if (t.startsWith('<')) {
      lines.push('  '.repeat(depth) + t);
      if (!VOID.test(t) && !t.endsWith('/>')) depth += 1;
    } else {
      lines.push('  '.repeat(depth) + t);
    }
  }
  return lines.join('\n');
}

for (const [, screen, body] of htmlSource.matchAll(/<template id="tpl-([^"]+)">([\s\S]*?)<\/template>/g)) {
  const seen = new Map();
  const collapsed = body.replace(/<svg\b[\s\S]*?<\/svg>/gi, (svg) => {
    if (!seen.has(svg)) seen.set(svg, seen.size + 1);
    return stub(svg, screen, seen.get(svg));
  });
  writeFileSync(resolve(lite, `${screen}.html`), indent(collapsed) + '\n');
}
console.log(`html-lite → ${lite}`);

if (process.argv.includes('--png')) {
  const { chromium } = await import('playwright');
  const browser = await chromium.launch({ channel: 'msedge' });
  const sheet = (items, cell) => `<!doctype html><body style="margin:0;font:12px sans-serif;background:#fff">
    <div style="display:flex;flex-wrap:wrap;width:${cell * 8}px">${items
      .map(
        (g) => `<div style="width:${cell}px;height:${cell + 18}px;border:1px solid #eee;box-sizing:border-box;
          display:flex;flex-direction:column;align-items:center;justify-content:center;background:#F6F4F1">
          <div style="width:${cell - 30}px;height:${cell - 30}px;display:flex;align-items:center;justify-content:center;color:#1C1B1A">
          ${g.svg.replace(/width="[^"]*"/, 'width="100%"').replace(/height="[^"]*"/, 'height="100%"')}</div>
          <b>${g.id}</b></div>`,
      )
      .join('')}</div></body>`;
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  const small = list.filter((g) => g.chars < 1500).map((g) => ({ ...g, svg: readFileSync(resolve(out, `${g.id}.svg`), 'utf8') }));
  const large = list.filter((g) => g.chars >= 1500).map((g) => ({ ...g, svg: readFileSync(resolve(out, `${g.id}.svg`), 'utf8') }));
  for (const [name, items, cell] of [['small', small, 90], ['large', large, 180]]) {
    await page.setContent(sheet(items, cell));
    await page.setViewportSize({ width: cell * 8, height: 400 });
    await page.screenshot({ path: resolve(out, `contact-${name}.png`), fullPage: true });
  }
  await browser.close();
  console.log('contact sheets written');
}
