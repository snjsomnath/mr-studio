// Which checks a pull request needs, from the files it changes, so a docs or release-note
// change does not wait an hour for Rust, browsers and installers it cannot break.
//
//   node scripts/ci-scope.mjs <base-ref>     prints rust=true, web=false, … for $GITHUB_OUTPUT
//
// Groups: rust (engine/host/CLI tests and lint), web (SDK, runtime, layers, lint, build),
// mcp (MCP server on three systems), browser (end-to-end and engine smoke), app (installers).
// A file no rule names runs everything, so a new folder is checked fully until a rule says
// otherwise. Pushes to main and version tags always run everything (ci.yml, desktop.yml).
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const GROUPS = ['rust', 'web', 'mcp', 'browser', 'app'];
const ALL = GROUPS;
const CODE = ['web', 'mcp', 'browser', 'app'];

// First match wins.
export const RULES = [
  // Release notes, the docs' pictures and the read-me pages: the "Release note and docs" job reads them.
  [/^changes\//, []],
  [/^docs\/screenshots\//, []],
  [/^(README|CONTRIBUTING)\.md$/, []],
  [/^\.github\/(dependabot\.yml|ISSUE_TEMPLATE\/|pull_request_template\.md)/, []],
  // Workflows that are not the checks or the installers.
  [/^\.github\/workflows\/(audit|pages|web-maps|mcp-publish)\.yml$/, []],
  // Scripts only the "Release note and docs" job runs (and their tests).
  [/^scripts\/(release|release-config|size-guard|check-docs|check-retired|unused-css|ci-scope)(\.test)?\.(mjs|json)$/, []],
  [/^scripts\/retired-words\.json$/, []],
  [/^scripts\/mac-run\//, ['web']],
  // The contracts are read by the code (site schema, layer contract): everything.
  [/^docs\/contracts\//, ALL],
  // The Help window is built from the docs and the changelog when the runtime builds.
  [/^docs\//, ['web']],
  [/^CHANGELOG\.md$/, ['web']],
  // Rust: the engine, host, CLI and relay are tested here and are in the app and the browser runs.
  // The MCP server changes tables through the command line (#1143), so the table's rules and the CLI run its tests too.
  [/^crates\/(mrs-site|mrs-cli)\//, ['rust', 'mcp', 'browser', 'app']],
  [/^crates\//, ['rust', 'browser', 'app']],
  [/^(Cargo\.(toml|lock)|rustfmt\.toml)$/, ['rust', 'browser', 'app']],
  // The desktop shell builds only with the installers; rustfmt still reads it.
  [/^apps\/studio\/src-tauri\//, ['rust', 'app']],
  [/^apps\/studio\//, ['web', 'app']],
  [/^packages\/mcp\//, ['web', 'mcp']],
  [/^(packages|plugins)\//, CODE],
  [/^(package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|tsconfig\.base\.json|eslint\.config\.mjs)$/, CODE],
  [/^scripts\/(e2e|webkit)\/|^scripts\/smoke\.cjs$/, ['web', 'browser']],
  [/^\.github\/workflows\/desktop\.yml$/, ['app']],
];

/** The groups a list of changed paths needs. */
export function scope(files) {
  const need = new Set();
  for (const file of files) {
    const rule = RULES.find(([re]) => re.test(file));
    for (const g of rule ? rule[1] : ALL) need.add(g);
  }
  return Object.fromEntries(GROUPS.map((g) => [g, need.has(g)]));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const base = process.argv[2];
  if (!base) throw new Error('usage: node scripts/ci-scope.mjs <base-ref>');
  const files = execFileSync('git', ['diff', '--name-only', `${base}...HEAD`], { encoding: 'utf8' }).split('\n').filter(Boolean);
  const out = scope(files);
  console.error(`${files.length} files changed: ${GROUPS.map((g) => `${g} ${out[g] ? 'runs' : 'skipped'}`).join(', ')}`);
  for (const g of GROUPS) console.log(`${g}=${out[g]}`);
}
