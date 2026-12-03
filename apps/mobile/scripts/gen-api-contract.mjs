#!/usr/bin/env node
/**
 * Generates docs/API_CONTRACT.md from src/api/types.ts (build spec §5): every PantanApi method
 * with its parameters, response, documented errors and notes, plus the error-code list and the
 * domain types. Run after changing the contract:  node scripts/gen-api-contract.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const src = readFileSync(resolve(root, 'src/api/types.ts'), 'utf8');

const iface = src.slice(src.indexOf('export interface PantanApi {'));
// Join multi-line signatures (a `Promise<{` … `}>;` return spread over lines) onto one line.
const body = iface
  .slice(iface.indexOf('{') + 1, iface.lastIndexOf('}'))
  .replace(/Promise<\{\s*\n([\s\S]*?)\n\s*\}>;/g, (_, inner) => `Promise<{ ${inner.trim().replace(/\s+/g, ' ')} }>;`);

const methods = [];
let section = '';
let doc = '';
for (const raw of body.split('\n')) {
  const line = raw.trim();
  if (line.startsWith('// ')) {
    section = line.slice(3);
    continue;
  }
  if (line.startsWith('/**')) {
    doc = line.replace(/^\/\*\*\s?/, '').replace(/\s?\*\/$/, '');
    continue;
  }
  const m = line.match(/^(\w+)\((.*)\): Promise<(.+)>;$/);
  if (m) {
    const errors = doc.match(/Errors?: ([A-Z_, ]+)/)?.[1]?.split(/,\s*/) ?? [];
    methods.push({ section, name: m[1], params: m[2] || '—', returns: m[3], note: doc.replace(/Errors?: [A-Z_, ]+\.?/, '').trim(), errors });
    doc = '';
  } else if (line && !line.startsWith('*')) {
    doc = '';
  }
}

const codes = [...src.matchAll(/\|\s*'([A-Z_]+)'(?:\s*\/\/\s*(.*))?/g)]
  .filter((m) => src.indexOf('export type ApiErrorCode') < m.index && m.index < src.indexOf('// ---------------------------------------------------------------- session'))
  .map((m) => ({ code: m[1], meta: m[2] ?? '' }));

const types = [...src.matchAll(/export (?:interface|type) (\w+)/g)].map((m) => m[1]).filter((n) => n !== 'PantanApi');

let md = `# Pantan Rewards API contract

> **Generated** from \`src/api/types.ts\` by \`scripts/gen-api-contract.mjs\`. Don't edit by hand.

\`PantanApi\` is the Phase 1 → Phase 2 contract (build spec §11.1, ADR-0008 §6). Screens call
hooks, hooks call \`api\`, and \`api\` implements this interface: the on-device mock
(\`src/api/mock\`) and Supabase (\`src/api/supabase\`, ADR-0009), with **no screen changes**.

All payloads are plain JSON with ISO-8601 timestamps. Every method can throw \`ApiError\`
\`{ code, message, meta? }\`; \`NETWORK\` is possible on any call.

`;
let current = '';
for (const m of methods) {
  if (m.section !== current) {
    current = m.section;
    md += `\n## ${current.charAt(0).toUpperCase() + current.slice(1)}\n\n| Method | Params | Returns | Errors | Notes |\n|---|---|---|---|---|\n`;
  }
  const esc = (s) => s.replace(/\|/g, '\\|');
  md += `| \`${m.name}\` | \`${esc(m.params)}\` | \`${esc(m.returns)}\` | ${m.errors.map((e) => `\`${e}\``).join(', ') || '—'} | ${esc(m.note) || ''} |\n`;
}
md += `\n## Error codes\n\n| Code | Meta |\n|---|---|\n${codes.map((c) => `| \`${c.code}\` | ${c.meta.replace(/\|/g, '\\|')} |`).join('\n')}\n`;
md += `\n## Domain types\n\nDefined in \`src/api/types.ts\`: ${types.map((t) => `\`${t}\``).join(', ')}.\n`;
md += `\n## Not part of the contract\n\n\`DemoControls\` (\`src/api/demo.ts\`) drives the presenter's Demo Panel against the mock only. Phase 2 never implements it.\n`;

writeFileSync(resolve(root, 'docs/API_CONTRACT.md'), md);
console.log(`docs/API_CONTRACT.md: ${methods.length} methods, ${codes.length} error codes`);
