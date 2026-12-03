/**
 * Lets Node import the app's TypeScript seed modules (apps/mobile/src) directly, so the database
 * seed is built from exactly the data the demo uses. Node strips the types itself; this hook
 * only resolves the app's import style: the `@/` alias, extensionless paths, and JSON without
 * an import attribute.
 *
 *   node --import ./scripts/app-loader.mjs scripts/build_seed.mjs
 */
import { existsSync, readFileSync } from 'node:fs';
import { register } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SRC = new URL('../../apps/mobile/src/', import.meta.url);

export async function resolve(specifier, context, next) {
  let target = specifier;
  if (specifier.startsWith('@/')) target = new URL(specifier.slice(2), SRC).href;
  else if (specifier.startsWith('.') && context.parentURL) target = new URL(specifier, context.parentURL).href;
  else return next(specifier, context);
  if (/\.(ts|tsx|json|mjs|js)$/.test(target)) return next(target, context);
  for (const ext of ['.ts', '.tsx', '/index.ts']) {
    if (existsSync(fileURLToPath(target + ext))) return next(target + ext, context);
  }
  return next(target, context);
}

export async function load(url, context, next) {
  if (url.endsWith('.json')) {
    const json = readFileSync(fileURLToPath(url), 'utf8');
    return { format: 'module', source: `export default ${json};`, shortCircuit: true };
  }
  return next(url, context);
}

if (!globalThis.__pantanLoader) {
  globalThis.__pantanLoader = true;
  register(import.meta.url, pathToFileURL('./'));
}
