#!/usr/bin/env node
// Lists names a package exports that nothing uses (#1147): not another file, not a test, not a
// sample, not the docs.
//
//   node scripts/unused-exports.mjs      list them; exits 1 if any is not on the allow-list
//
// A name counts as used when it appears as a whole word anywhere else: in TypeScript or
// JavaScript under packages, apps, samples, scripts and the layer templates, or in the docs
// (an SDK name the docs teach is part of what layer authors may use). Only the name is looked
// at, so a common word that is also an export can hide; that errs on the side of keeping code.
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const skip = new Set(['node_modules', 'dist', 'target', '.git', 'e2e-results', 'screenshots', 'results']);

/** Names kept on purpose though nothing here uses them; say why beside each. */
const ALLOW = new Map([
  // Dropped with the tools they belong to when the MCP becomes a wrapper over the CLI (#1143).
  ['writeDraft', '#1143'],
  ['submitDraft', '#1143'],
  ['TOOL_NAMES', '#1143'],
]);

function walk(dir, out) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (skip.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

const all = ['packages', 'apps', 'samples', 'scripts', 'docs', 'plugins', 'templates', path.join('crates', 'mrs-cli', 'templates')]
  .filter((d) => fs.existsSync(path.join(root, d)))
  .flatMap((d) => walk(path.join(root, d), []));
// The generated copy of the SDK's types repeats every export, so it proves nothing.
const read = all.filter((f) => /\.(ts|tsx|js|mjs|cjs|html|md|json)$/.test(f) && !f.endsWith('mrstudio-sdk.d.ts'));

const uses = new Map();
for (const file of read) {
  for (const word of fs.readFileSync(file, 'utf8').match(/[A-Za-z_$][\w$]*/g) ?? []) uses.set(word, (uses.get(word) ?? 0) + 1);
}

const EXPORT = /^export\s+(?:declare\s+)?(?:async\s+)?(?:function\*?|const|let|class|interface|type|enum)\s+([A-Za-z_$][\w$]*)/gm;
const sources = read.filter((f) => {
  const rel = path.relative(root, f).split(path.sep).join('/');
  return /^packages\/[^/]+\/src\/.*\.ts$/.test(rel) || /^packages\/layers\/[^/]+\/src\/.*\.ts$/.test(rel);
});

const unused = [];
for (const file of sources) {
  for (const [, name] of fs.readFileSync(file, 'utf8').matchAll(EXPORT)) {
    if ((uses.get(name) ?? 0) <= 1 && !ALLOW.has(name)) unused.push(`${path.relative(root, file)}: ${name}`);
  }
}

if (unused.length) {
  console.log(`${unused.length} exported name${unused.length > 1 ? 's' : ''} nothing uses:`);
  for (const line of unused) console.log(`  ${line}`);
  console.log('Remove it, stop exporting it, or add it to ALLOW in scripts/unused-exports.mjs with the reason.');
  process.exit(1);
}
console.log('Every exported name is used somewhere.');
