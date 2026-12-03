#!/usr/bin/env node
/**
 * Renders the app icon, Android adaptive-icon foreground and splash image from the HTML's
 * Pantan vector (build spec §16: white Pantan symbol on #C8102E; splash = white lockup).
 *   node scripts/make-brand-assets.mjs   (needs Playwright + Microsoft Edge)
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const glyph = (id) =>
  readFileSync(resolve(root, `docs/design-extract/glyphs/${id}.svg`), 'utf8')
    .replace(/fill="[^"]*"/g, 'fill="#ffffff"')
    .replace(/\s(width|height)="[^"]*"/g, '')
    .replace('<svg', '<svg width="100%" height="100%"');
const symbol = glyph('g26');
const lockup = glyph('g17');

const page = (size, bg, svg, inner) => `<!doctype html><html><body style="margin:0">
<div style="width:${size}px;height:${size}px;background:${bg};display:flex;align-items:center;justify-content:center">
<div style="width:${inner}px;height:${inner}px;display:flex;align-items:center;justify-content:center">${svg}</div></div></body></html>`;

const browser = await chromium.launch({ channel: 'msedge' });
const p = await browser.newPage({ deviceScaleFactor: 1 });
const shot = async (html, size, file, omitBackground = false) => {
  await p.setViewportSize({ width: size, height: size });
  await p.setContent(html);
  await p.screenshot({ path: resolve(root, 'assets/images', file), omitBackground });
};
await shot(page(1024, '#C8102E', symbol, 560), 1024, 'icon.png');
// Adaptive icon: foreground only (background colour is set in app.config.ts); keep within the 66% safe zone.
await shot(page(1024, 'transparent', symbol, 440), 1024, 'adaptive-icon.png', true);
await shot(page(1024, 'transparent', lockup, 900), 1024, 'splash.png', true);
await browser.close();
console.log('assets/images: icon.png, adaptive-icon.png, splash.png');
