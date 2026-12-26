#!/usr/bin/env node
/**
 * Adds the six sample gifts (ADR-0024 §6) to the live project, for electricians and dealers, with
 * their placeholder pictures and sample descriptions. Pantan edits or deletes them in the panel.
 *
 *   cd supabase/scripts/sample-gifts
 *   SUPABASE_PROJECT_REF=<ref> SUPABASE_ACCESS_TOKEN=<personal access token> node seed.mjs [--dry-run]
 *
 * (PowerShell: $env:SUPABASE_PROJECT_REF = '<ref>'; $env:SUPABASE_ACCESS_TOKEN = '<token>'; node seed.mjs)
 *
 * Needs migration 20261225000032 (gift descriptions) on the live database first; it stops before
 * changing anything if it isn't there.
 *
 * What it does (supabase/CONTRACT-0024.md):
 *   - Lists the gifts already there. A gift whose name (any case) is already on that role's list is
 *     skipped, and a list never goes over 20, so running it again adds nothing.
 *   - Reads the project's service_role key from the Management API at run time, kept in memory only,
 *     and uploads each missing gift's picture to the public `banners` bucket under gifts/, as the
 *     panel does (one copy per role, so deleting one role's gift doesn't remove the other's picture).
 *   - Inserts each gift with SQL through the Management API, as admin_save_gift would (a GF- id, last
 *     in the role's order, on), and logs it in the panel's Activity log as "sample-gifts script".
 *
 * It never prints a key or the token: only a summary. (Node may first print a harmless
 * MODULE_TYPELESS_PACKAGE_JSON warning: gifts.mjs reads the sample list from the app's TypeScript.)
 * The SQL it runs is in sql.mjs and tested on PGlite by supabase/tests/sample_gifts.test.ts.
 */
import { readFileSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { GIFTS } from './gifts.mjs';
import { COLUMNS_SQL, EXISTING_SQL, imagePath, insertGiftSql, LIST_MAX } from './sql.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const ROLES = [
  { role: 'ELECTRICIAN', label: 'Electricians' },
  { role: 'DEALER', label: 'Dealers' },
];
const BUCKET = 'banners';
const IMAGE_MAX_BYTES = 300 * 1024;

const dryRun = process.argv.includes('--dry-run');
const ref = (process.env.SUPABASE_PROJECT_REF ?? '').trim();
const token = (process.env.SUPABASE_ACCESS_TOKEN ?? '').trim();

function fail(message) {
  console.error(`sample gifts: ${message}`);
  process.exit(1);
}

if (!/^[a-z0-9]{20}$/.test(ref)) fail('set SUPABASE_PROJECT_REF to the project ref (20 lower-case letters and digits).');
if (!token) fail('set SUPABASE_ACCESS_TOKEN to a Supabase personal access token (Account → Access Tokens).');

const MGMT = `https://api.supabase.com/v1/projects/${ref}`;
const STORAGE = `https://${ref}.supabase.co/storage/v1`;

const normal = (name) => name.trim().replace(/\s+/g, ' ').toLowerCase();

/** Runs SQL as the database owner through the Management API; returns the rows. */
async function sql(query) {
  const res = await fetch(`${MGMT}/database/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query }),
  });
  const text = await res.text();
  if (!res.ok) fail(`a database query failed (HTTP ${res.status}): ${text.slice(0, 300)}`);
  const data = JSON.parse(text);
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.result)) return data.result;
  fail(`unexpected answer from the database query endpoint: ${text.slice(0, 200)}`);
}

/** The service_role key, from the Management API. Held in memory only, never printed. */
async function serviceKey() {
  const res = await fetch(`${MGMT}/api-keys?reveal=true`, { headers: { Authorization: `Bearer ${token}` } });
  // Don't echo this response: it holds keys.
  if (!res.ok) fail(`couldn't read the project's API keys (HTTP ${res.status}). Check the token and the project ref.`);
  const keys = await res.json();
  const legacy = keys.find((k) => k.name === 'service_role' && typeof k.api_key === 'string' && k.api_key.startsWith('eyJ'));
  const secret = keys.find((k) => k.type === 'secret' && typeof k.api_key === 'string' && k.api_key.startsWith('sb_secret_'));
  const key = legacy?.api_key ?? secret?.api_key;
  if (!key) fail("the project has no service_role or secret API key the Management API will reveal.");
  return key;
}

async function upload(key, path, file) {
  const body = readFileSync(file);
  const headers = {
    apikey: key,
    'Content-Type': 'image/png',
    'cache-control': 'max-age=31536000',
    // Same path on a re-run after a half-finished run: replace rather than fail.
    'x-upsert': 'true',
  };
  // A legacy service_role key is a JWT; a new secret key goes in `apikey` only.
  if (key.startsWith('eyJ')) headers.Authorization = `Bearer ${key}`;
  const res = await fetch(`${STORAGE}/object/${BUCKET}/${path}`, { method: 'POST', headers, body });
  if (!res.ok) fail(`couldn't upload ${path} (HTTP ${res.status}): ${(await res.text()).slice(0, 300)}`);
}

/** Inserts one gift (sql.mjs). Returns the new id, or null if it was skipped. */
async function insertGift(role, g, path) {
  const rows = await sql(insertGiftSql(role, g, path));
  return rows[0]?.id ?? null;
}

// ------------------------------------------------------------------ check, plan, add

for (const g of GIFTS) {
  const file = resolve(here, `${g.slug}.png`);
  let size;
  try {
    size = statSync(file).size;
  } catch {
    fail(`${g.slug}.png is missing; run node build-images.mjs first.`);
  }
  if (size > IMAGE_MAX_BYTES) fail(`${g.slug}.png is over 300 KB, the banners bucket's limit.`);
}

const columns = await sql(COLUMNS_SQL);
const has = new Set(columns.map((c) => c.column_name));
if (!has.has('id')) fail('app.gifts is missing: push migration 20261223000030 (milestone gifts) first. Nothing changed.');
if (!has.has('description')) fail('app.gifts.description is missing: push migration 20261225000032 (gift descriptions) first. Nothing changed.');

const existing = await sql(EXISTING_SQL);
const plan = ROLES.map(({ role, label }) => {
  const names = new Set(existing.filter((e) => e.role === role).map((e) => normal(e.name)));
  let count = existing.filter((e) => e.role === role).length;
  const add = [];
  const there = [];
  const full = [];
  for (const g of GIFTS) {
    if (names.has(normal(g.name))) there.push(g.name);
    else if (count >= LIST_MAX) full.push(g.name);
    else {
      add.push(g);
      count += 1;
    }
  }
  return { role, label, add, there, full, added: [] };
});

const key = dryRun || plan.every((p) => p.add.length === 0) ? null : await serviceKey();
for (const p of plan) {
  for (const g of p.add) {
    const path = imagePath(g.slug, p.role);
    if (dryRun) {
      p.added.push(`${g.name} (${g.points})`);
      continue;
    }
    await upload(key, path, resolve(here, `${g.slug}.png`));
    const id = await insertGift(p.role, g, path);
    if (id) p.added.push(`${g.name} (${g.points}, ${id})`);
    else p.there.push(g.name);
  }
}

console.log(dryRun ? 'Sample gifts, dry run (nothing changed):' : 'Sample gifts:');
for (const p of plan) {
  console.log(`  ${p.label}:`);
  console.log(`    ${dryRun ? 'would add' : 'added'}: ${p.added.length ? p.added.join(', ') : 'none'}`);
  if (p.there.length) console.log(`    already there: ${p.there.join(', ')}`);
  if (p.full.length) console.log(`    skipped, list full (${LIST_MAX}): ${p.full.join(', ')}`);
}
