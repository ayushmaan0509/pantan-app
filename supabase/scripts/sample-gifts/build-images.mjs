#!/usr/bin/env node
/**
 * Draws the six sample gift pictures (ADR-0024 §6): 400 × 400 PNG, flat illustrations on a light
 * background, each at most 60 KB (the panel allows 300 KB; small keeps the app and Storage light).
 *
 *   cd supabase/scripts/sample-gifts && node build-images.mjs
 *
 * Needs apps/mobile's Playwright and Microsoft Edge, as apps/mobile/scripts/make-brand-assets.mjs
 * does. Writes <slug>.png next to this file; seed.mjs uploads them.
 */
import { statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { GIFTS } from './gifts.mjs';

const here = dirname(fileURLToPath(import.meta.url));
// Playwright is a dev dependency of the mobile app; borrow it rather than add one here.
const { chromium } = createRequire(resolve(here, '../../../apps/mobile/package.json'))('playwright');

const SIZE = 400;
const MAX_BYTES = 60 * 1024;

const INK = '#2E2C2A';
const RED = '#C8102E';
const RED_DARK = '#A00D25';
const STEEL = '#B9C0C9';
const STEEL_LIGHT = '#DDE2E8';

/** The shared backdrop: a warm off-white square with a soft round tint and a ground shadow. */
const backdrop = (shadow) => `
  <rect width="400" height="400" fill="#FFF8F2"/>
  <circle cx="200" cy="200" r="158" fill="#FDECE4"/>
  ${shadow ? `<ellipse cx="${shadow.cx}" cy="${shadow.cy}" rx="${shadow.rx}" ry="11" fill="#5E2A12" opacity="0.08"/>` : ''}`;

const ART = {
  'steam-iron': `${backdrop({ cx: 208, cy: 312, rx: 140 })}
    <g fill="#E3E8EE"><circle cx="70" cy="246" r="12"/><circle cx="56" cy="222" r="15"/><circle cx="76" cy="200" r="11"/><circle cx="94" cy="226" r="9"/></g>
    <path d="M205 196 C205 150 222 138 252 138 L298 138 C315 138 324 150 324 168 L324 200" fill="none" stroke="${RED_DARK}" stroke-width="24" stroke-linecap="round"/>
    <path d="M84 276 C104 228 132 196 176 192 L292 192 C318 192 334 208 334 236 L334 276 Z" fill="${RED}"/>
    <path d="M122 250 C138 226 156 212 182 209 L250 209" fill="none" stroke="#fff" stroke-opacity="0.28" stroke-width="8" stroke-linecap="round"/>
    <rect x="190" y="220" width="72" height="20" rx="10" fill="#BFE3F5"/>
    <rect x="190" y="230" width="40" height="10" rx="5" fill="#7CC4EA"/>
    <circle cx="298" cy="238" r="19" fill="#fff" stroke="${RED_DARK}" stroke-width="3"/>
    <rect x="296" y="223" width="4" height="13" rx="2" fill="${RED}"/>
    <path d="M76 276 L342 276 L342 290 Q342 298 334 298 L86 298 Q70 298 76 284 Z" fill="${STEEL}"/>
    <rect x="98" y="281" width="232" height="4" rx="2" fill="${STEEL_LIGHT}"/>`,

  'electric-kettle': `${backdrop({ cx: 204, cy: 334, rx: 116 })}
    <path d="M266 164 C318 160 336 188 332 228 C328 266 308 288 276 290" fill="none" stroke="${INK}" stroke-width="22" stroke-linecap="round"/>
    <path d="M136 178 L88 152 C81 148 82 139 91 138 L142 151 Z" fill="${RED_DARK}"/>
    <path d="M128 304 L272 304 C286 304 294 295 292 281 L272 154 C270 143 262 136 251 136 L149 136 C138 136 130 143 128 154 L108 281 C106 295 114 304 128 304 Z" fill="${RED}"/>
    <path d="M146 137 C156 112 244 112 254 137 Z" fill="${RED_DARK}"/>
    <rect x="186" y="101" width="28" height="15" rx="7.5" fill="${INK}"/>
    <rect x="150" y="174" width="20" height="98" rx="10" fill="#E8F4FB"/>
    <rect x="150" y="222" width="20" height="50" rx="10" fill="#7CC4EA"/>
    <path d="M246 162 L260 262" stroke="#fff" stroke-opacity="0.28" stroke-width="10" stroke-linecap="round"/>
    <rect x="104" y="300" width="192" height="24" rx="10" fill="${INK}"/>
    <circle cx="200" cy="312" r="4.5" fill="#34D399"/>`,

  bicycle: `${backdrop({ cx: 200, cy: 334, rx: 158 })}
    <g fill="none" stroke-linecap="round" stroke-linejoin="round">
      <circle cx="112" cy="262" r="50" stroke="${STEEL_LIGHT}" stroke-width="3"/>
      <circle cx="288" cy="262" r="50" stroke="${STEEL_LIGHT}" stroke-width="3"/>
      <path d="M112 212 L112 312 M62 262 L162 262 M77 227 L147 297 M77 297 L147 227 M288 212 L288 312 M238 262 L338 262 M253 227 L323 297 M253 297 L323 227" stroke="${STEEL_LIGHT}" stroke-width="2"/>
      <circle cx="112" cy="262" r="62" stroke="${INK}" stroke-width="12"/>
      <circle cx="288" cy="262" r="62" stroke="${INK}" stroke-width="12"/>
      <path d="M112 262 L182 186 L204 262 Z" stroke="${RED}" stroke-width="12"/>
      <path d="M182 186 L266 186 L204 262" stroke="${RED}" stroke-width="12"/>
      <path d="M266 186 L288 262" stroke="${RED_DARK}" stroke-width="10"/>
      <path d="M266 186 L258 162 M244 152 L258 162 L288 156" stroke="${INK}" stroke-width="9"/>
      <path d="M182 186 L176 166" stroke="${INK}" stroke-width="8"/>
      <path d="M156 160 L198 160" stroke="${INK}" stroke-width="13"/>
      <circle cx="204" cy="262" r="15" stroke="${INK}" stroke-width="6"/>
      <path d="M204 262 L222 284 M214 286 L232 282" stroke="${INK}" stroke-width="6"/>
    </g>
    <circle cx="112" cy="262" r="8" fill="${INK}"/>
    <circle cx="288" cy="262" r="8" fill="${INK}"/>`,

  smartphone: `${backdrop({ cx: 204, cy: 340, rx: 96 })}
    <rect x="269" y="122" width="6" height="40" rx="3" fill="${INK}"/>
    <rect x="132" y="62" width="138" height="272" rx="26" fill="${INK}"/>
    <rect x="142" y="76" width="118" height="244" rx="17" fill="#FDECEE"/>
    <rect x="184" y="84" width="34" height="9" rx="4.5" fill="${INK}"/>
    <g>
      <rect x="152" y="108" width="26" height="26" rx="8" fill="${RED}"/>
      <rect x="188" y="108" width="26" height="26" rx="8" fill="#F59E0B"/>
      <rect x="224" y="108" width="26" height="26" rx="8" fill="#15803D"/>
      <rect x="152" y="144" width="26" height="26" rx="8" fill="#2563D9"/>
      <rect x="188" y="144" width="26" height="26" rx="8" fill="#F07A12"/>
      <rect x="224" y="144" width="26" height="26" rx="8" fill="${RED_DARK}"/>
      <rect x="152" y="180" width="26" height="26" rx="8" fill="#15935A"/>
      <rect x="188" y="180" width="26" height="26" rx="8" fill="#4C8DF6"/>
      <rect x="224" y="180" width="26" height="26" rx="8" fill="#9A6412"/>
    </g>
    <rect x="152" y="222" width="98" height="70" rx="12" fill="${RED}"/>
    <rect x="164" y="236" width="50" height="8" rx="4" fill="#fff" opacity="0.9"/>
    <rect x="164" y="252" width="34" height="6" rx="3" fill="#fff" opacity="0.6"/>
    <circle cx="230" cy="272" r="10" fill="#FCD34D"/>
    <rect x="182" y="304" width="38" height="5" rx="2.5" fill="${INK}" opacity="0.45"/>`,

  'holiday-trip': `
    <defs><clipPath id="disc"><circle cx="200" cy="200" r="158"/></clipPath></defs>
    <rect width="400" height="400" fill="#FFF8F2"/>
    <g clip-path="url(#disc)">
      <rect width="400" height="400" fill="#DCEFFA"/>
      <circle cx="272" cy="124" r="34" fill="#FBBF24"/>
      <circle cx="272" cy="124" r="46" fill="#FBBF24" opacity="0.22"/>
      <path d="M70 120 h40 a12 12 0 0 0 0 -24 a16 16 0 0 0 -30 -4 a12 12 0 0 0 -10 28 Z" fill="#fff"/>
      <rect x="0" y="228" width="400" height="70" fill="#4FB3E8"/>
      <path d="M60 248 q12 -8 24 0 t24 0 M220 262 q12 -8 24 0 t24 0 M150 280 q12 -8 24 0 t24 0" fill="none" stroke="#fff" stroke-opacity="0.7" stroke-width="4" stroke-linecap="round"/>
      <path d="M0 292 C80 270 160 282 220 290 C280 298 340 282 400 286 L400 400 L0 400 Z" fill="#F3DDB0"/>
    </g>
    <path d="M138 318 C134 270 140 214 162 172" fill="none" stroke="#8B5A2B" stroke-width="14" stroke-linecap="round"/>
    <g fill="#1F9D55">
      <path d="M162 170 C130 150 100 156 82 178 C110 168 134 172 162 170 Z"/>
      <path d="M162 170 C140 136 112 126 90 134 C118 140 140 152 162 170 Z"/>
      <path d="M162 170 C170 132 196 118 222 122 C196 132 178 148 162 170 Z"/>
      <path d="M162 170 C196 156 226 164 240 188 C214 176 190 172 162 170 Z"/>
      <path d="M162 170 C158 140 164 116 180 102 C172 126 170 146 162 170 Z"/>
    </g>
    <circle cx="160" cy="176" r="7" fill="#7A4E0B"/>
    <path d="M262 322 L250 222" stroke="#5E5A55" stroke-width="6" stroke-linecap="round"/>
    <path d="M196 232 C206 190 290 176 306 214 Z" fill="${RED}"/>
    <path d="M224 225 C232 196 256 186 262 220 Z M270 218 C268 194 284 190 296 214 Z" fill="#fff"/>
    <rect x="286" y="290" width="44" height="34" rx="6" fill="#F59E0B"/>
    <path d="M298 290 v-8 a4 4 0 0 1 4 -4 h12 a4 4 0 0 1 4 4 v8" fill="none" stroke="${INK}" stroke-width="4"/>
    <rect x="286" y="303" width="44" height="5" fill="#B7791F"/>`,

  motorcycle: `${backdrop({ cx: 206, cy: 336, rx: 162 })}
    <g fill="none" stroke-linecap="round" stroke-linejoin="round">
      <path d="M108 274 L196 254" stroke="#5E5A55" stroke-width="11"/>
      <path d="M262 192 L302 274" stroke="#5E5A55" stroke-width="11"/>
      <circle cx="106" cy="274" r="52" stroke="${INK}" stroke-width="17"/>
      <circle cx="302" cy="274" r="52" stroke="${INK}" stroke-width="17"/>
      <path d="M204 282 C190 298 156 298 116 296" stroke="${STEEL}" stroke-width="11"/>
      <path d="M258 240 C276 226 314 226 332 248" stroke="${RED}" stroke-width="9"/>
      <path d="M244 172 L264 184 L282 170" stroke="${INK}" stroke-width="9"/>
    </g>
    <circle cx="106" cy="274" r="31" fill="${STEEL_LIGHT}"/>
    <circle cx="302" cy="274" r="31" fill="${STEEL_LIGHT}"/>
    <circle cx="106" cy="274" r="9" fill="${INK}"/>
    <circle cx="302" cy="274" r="9" fill="${INK}"/>
    <rect x="168" y="226" width="64" height="52" rx="11" fill="#8A847D"/>
    <path d="M178 240 h44 M178 252 h44 M178 264 h44" stroke="#B0AAA3" stroke-width="4" stroke-linecap="round"/>
    <path d="M96 226 L164 214 L156 238 L104 242 Z" fill="${RED_DARK}"/>
    <path d="M118 214 C128 198 156 196 180 202 L176 218 L122 224 Z" fill="${INK}"/>
    <path d="M168 222 C176 190 214 180 248 186 C270 190 276 206 266 222 L176 234 Z" fill="${RED}"/>
    <path d="M190 206 C204 194 226 192 242 196" fill="none" stroke="#fff" stroke-opacity="0.3" stroke-width="7" stroke-linecap="round"/>
    <circle cx="286" cy="206" r="14" fill="#FDE68A" stroke="${INK}" stroke-width="4"/>`,
};

const html = (svg) =>
  `<!doctype html><html><body style="margin:0;background:#fff">` +
  `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 400 400" style="display:block">${svg}</svg>` +
  `</body></html>`;

const browser = await chromium.launch({ channel: 'msedge' });
const page = await browser.newPage({ viewport: { width: SIZE, height: SIZE }, deviceScaleFactor: 1 });
const out = [];
let tooBig = false;
for (const g of GIFTS) {
  const art = ART[g.slug];
  if (!art) throw new Error(`No picture drawn for ${g.slug}`);
  const file = resolve(here, `${g.slug}.png`);
  await page.setContent(html(art));
  await page.screenshot({ path: file, clip: { x: 0, y: 0, width: SIZE, height: SIZE } });
  const bytes = statSync(file).size;
  tooBig ||= bytes > MAX_BYTES;
  out.push(`${g.slug}.png  ${SIZE}×${SIZE}  ${(bytes / 1024).toFixed(1)} KB${bytes > MAX_BYTES ? '  (over 60 KB!)' : ''}`);
}
await browser.close();
console.log(out.join('\n'));
if (tooBig) process.exitCode = 1;
