#!/usr/bin/env node
/**
 * Extracts the HTML prototype into reusable artefacts (build spec §1.2).
 *
 *   node scripts/extract-design.mjs [path/to/prototype.html] [--png]
 *
 * Writes to docs/design-extract/:
 *   <Screen>.txt          visible text, one block per line, for copying strings verbatim
 *   (html-lite/<Screen>.html is written by scripts/glyph-catalog.mjs: markup with SVGs named)
 *   js/<Screen>.js        the screen's SCREENS["…"] logic block (mock lists, carousels, filters)
 *   svg/<Screen>-<n>.svg  every distinct inline <svg> in the template
 *   png/<Screen>.png      390×844 screenshot of each screen (only with --png; needs Playwright
 *                         and Microsoft Edge or Chrome installed)
 *   index.json            screen ids in sidebar order, with text/svg counts
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const wantPng = args.includes('--png');
const htmlPath = resolve(
  args.find((a) => !a.startsWith('--')) ?? resolve(root, '../../pantan-rewards-prototype_4.html'),
);
const out = resolve(root, 'docs/design-extract');
for (const d of ['', 'js', 'svg', 'png']) mkdirSync(resolve(out, d), { recursive: true });

const source = readFileSync(htmlPath, 'utf8');

const templates = [...source.matchAll(/<template id="tpl-([^"]+)">([\s\S]*?)<\/template>/g)].map(
  ([, id, body]) => ({ id, body }),
);

const BLOCK = /<\/?(div|p|h[1-6]|li|ul|ol|button|a|section|header|footer|nav|label|input|textarea|select|option|tr|td|th|table|br|sc-if|sc-for)\b[^>]*>/gi;

function visibleText(html) {
  return html
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<input\b[^>]*placeholder="([^"]*)"[^>]*>/gi, '\n[placeholder] $1\n')
    .replace(BLOCK, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
}

function screenScript(id) {
  const start = source.indexOf(`SCREENS["${id}"] = {`);
  if (start < 0) return null;
  const next = source.indexOf('SCREENS["', start + 10);
  const end = next < 0 ? source.indexOf('</script>', start) : next;
  return source.slice(start, end).trim();
}

const index = [];
for (const { id, body } of templates) {
  const text = visibleText(body);
  writeFileSync(resolve(out, `${id}.txt`), text + '\n');
  const js = screenScript(id);
  if (js) writeFileSync(resolve(out, 'js', `${id}.js`), js + '\n');

  const seen = new Set();
  let n = 0;
  for (const [svg] of body.matchAll(/<svg\b[\s\S]*?<\/svg>/gi)) {
    if (seen.has(svg)) continue;
    seen.add(svg);
    n += 1;
    const withNs = svg.includes('xmlns=') ? svg : svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
    writeFileSync(resolve(out, 'svg', `${id}-${n}.svg`), withNs + '\n');
  }
  index.push({ id, textLines: text.split('\n').length, svgs: n, hasScript: Boolean(js) });
}
writeFileSync(resolve(out, 'index.json'), JSON.stringify(index, null, 2) + '\n');
console.log(`Extracted ${templates.length} screens from ${htmlPath} → ${out}`);

if (wantPng) {
  const { chromium } = await import('playwright');
  const browser = await chromium
    .launch({ channel: 'msedge' })
    .catch(() => chromium.launch({ channel: 'chrome' }));
  const page = await browser.newPage({ viewport: { width: 1400, height: 1000 }, deviceScaleFactor: 2 });
  const url = pathToFileURL(htmlPath).href;
  for (const { id } of templates) {
    await page.goto(`${url}#${id}`, { waitUntil: 'load' });
    await page.waitForTimeout(400);
    const frame = await page.evaluateHandle(() => {
      // The phone frame is the 390×844 box that holds the rendered screen.
      return [...document.querySelectorAll('div')].find((el) => {
        const r = el.getBoundingClientRect();
        return Math.round(r.width) === 390 && Math.round(r.height) === 844;
      });
    });
    const el = frame.asElement();
    if (!el) {
      console.warn(`No 390×844 frame found for ${id}`);
      continue;
    }
    await el.screenshot({ path: resolve(out, 'png', `${id}.png`) });
    // Long screens scroll inside the frame: capture the bottom too, as <Screen>-end.png.
    const scrolled = await el.evaluate((frameEl) => {
      const scroller = [...frameEl.querySelectorAll('*')].find((n) => {
        const s = getComputedStyle(n);
        return /(auto|scroll)/.test(s.overflowY) && n.scrollHeight > n.clientHeight + 8;
      });
      if (!scroller) return false;
      scroller.scrollTop = scroller.scrollHeight;
      return true;
    });
    if (scrolled) {
      await page.waitForTimeout(150);
      await el.screenshot({ path: resolve(out, 'png', `${id}-end.png`) });
    }
  }
  await browser.close();
  console.log(`Screenshots → ${resolve(out, 'png')}`);
}
