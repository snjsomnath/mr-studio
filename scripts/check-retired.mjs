#!/usr/bin/env node
// The retired-words ratchet of the authoring model port (docs/authoring-model.md, "Keeping legacy out").
//
//   node scripts/check-retired.mjs           count the old words; exits 1 if a count went up or down
//   node scripts/check-retired.mjs --update  write the new, lower counts to scripts/retired-words.json
//   node scripts/check-retired.mjs --where <word>   list the files and lines that still use a word
//
// Each word of the old model (format 3) is counted in source, docs and the MCP server. A word that
// is also plain English (items, steps, stack) is counted by its old-model forms instead, listed
// under `forms` in retired-words.json: the format 3 keys and types, and the phrases the old model
// used them in. A CSS `align-items`, a wind kernel's time steps or an error's call stack is not the
// old model and is not counted. A count may
// only go down: a pull request that adds a use fails. A pull request that removes uses runs
// --update in the same pull request, so the lower count is locked in and cannot creep back. Every
// count must be 0 before `authoring-model` merges to main.
//
// Some of these words also mean something unrelated (an error's stack trace, a menu's items). Those
// uses are renamed where a clearer word exists; otherwise the file goes in `allow` in
// retired-words.json with the reason beside it.
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const listFile = path.join(root, 'scripts', 'retired-words.json');

/** Folders that hold source, docs and the MCP server. */
const ROOTS = ['packages', 'plugins', 'apps', 'crates', 'docs', 'scripts', 'templates', 'README.md', 'ARCHITECTURE.md', 'CONTRIBUTING.md'];
const SKIP_DIRS = new Set(['node_modules', 'dist', 'target', '.git', 'e2e-results', 'screenshots', 'gen']);
const TEXT = /\.(ts|tsx|js|mjs|cjs|html|css|rs|json|md|toml|yml|yaml|svg)$/;
/** Files that name the old words on purpose: this check, its list and test, and the model that retires them. */
const OWN = new Set(['scripts/check-retired.mjs', 'scripts/check-retired.test.mjs', 'scripts/retired-words.json', 'docs/authoring-model.md']);

export function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  if (fs.statSync(dir).isFile()) {
    out.push(dir);
    return out;
  }
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (TEXT.test(entry.name)) out.push(full);
  }
  return out;
}

/** The pattern that finds a word: whole words, any case; a word ending in ':' is a prefix such as `custom:`. */
export function pattern(word) {
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+');
  const end = word.endsWith(':') ? '' : word.includes(' ') ? 's?\\b' : '\\b';
  return new RegExp(`\\b${escaped}${end}`, 'gi');
}

/** The patterns that find a word: its old-model forms (regular expressions, any case) when it has them, else the word. */
export function patterns(word, forms = {}) {
  return forms[word]?.length ? forms[word].map((form) => new RegExp(form, 'gi')) : [pattern(word)];
}

/** How many times each word appears in each text, leaving out allowed files. */
export function count(words, files, allow = {}, forms = {}) {
  const totals = Object.fromEntries(words.map((w) => [w, 0]));
  const where = Object.fromEntries(words.map((w) => [w, []]));
  for (const { rel, text } of files) {
    for (const word of words) {
      if ((allow[word] ?? {})[rel]) continue;
      const lines = text.split('\n');
      const res = patterns(word, forms);
      lines.forEach((line, i) => {
        const n = res.reduce((sum, re) => sum + (line.match(re) ?? []).length, 0);
        if (n) {
          totals[word] += n;
          where[word].push(`${rel}:${i + 1}: ${line.trim().slice(0, 120)}`);
        }
      });
    }
  }
  return { totals, where };
}

/** What changed against the saved counts: words that went up (a failure) and words that went down (update the list). */
export function compare(saved, totals) {
  const up = [];
  const down = [];
  for (const [word, was] of Object.entries(saved)) {
    const now = totals[word] ?? 0;
    if (now > was) up.push({ word, was, now });
    else if (now < was) down.push({ word, was, now });
  }
  return { up, down };
}

function main() {
  const list = JSON.parse(fs.readFileSync(listFile, 'utf8'));
  const words = Object.keys(list.counts);
  const files = ROOTS.flatMap((d) => walk(path.join(root, d)))
    .map((f) => ({ rel: path.relative(root, f).split(path.sep).join('/'), full: f }))
    .filter(({ rel }) => !OWN.has(rel))
    .map(({ rel, full }) => ({ rel, text: fs.readFileSync(full, 'utf8') }));
  const { totals, where } = count(words, files, list.allow, list.forms);

  const at = process.argv.indexOf('--where');
  if (at > 0) {
    const word = process.argv[at + 1];
    if (!where[word]) {
      console.error(`Not a retired word: ${word}. The words are: ${words.join(', ')}`);
      process.exit(2);
    }
    console.log(where[word].join('\n'));
    console.log(`\n${totals[word]} uses of "${word}"`);
    return;
  }

  if (process.argv.includes('--update')) {
    const { up } = compare(list.counts, totals);
    if (up.length) {
      for (const u of up) console.error(`"${u.word}" went up from ${u.was} to ${u.now}; --update only lowers counts.`);
      process.exit(1);
    }
    list.counts = totals;
    fs.writeFileSync(listFile, JSON.stringify(list, null, 2) + '\n');
    console.log('Saved the new counts to scripts/retired-words.json.');
    return;
  }

  const { up, down } = compare(list.counts, totals);
  for (const [word, n] of Object.entries(totals)) console.log(`${String(n).padStart(5)}  ${word}`);
  if (up.length) {
    console.error('');
    for (const u of up) console.error(`"${u.word}" is used ${u.now} times, more than the ${u.was} allowed. Use the authoring model's word instead (docs/authoring-model.md). See: node scripts/check-retired.mjs --where "${u.word}"`);
  }
  if (down.length) {
    console.error('');
    for (const d of down) console.error(`"${d.word}" went down from ${d.was} to ${d.now}. Lock it in: node scripts/check-retired.mjs --update`);
  }
  if (up.length || down.length) process.exit(1);
  const left = Object.values(totals).reduce((a, b) => a + b, 0);
  console.log(`\n${left} old words left to remove before authoring-model merges.`);
}

if (import.meta.url === `file://${process.argv[1]}`) main();
