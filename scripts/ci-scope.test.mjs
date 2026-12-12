import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scope } from './ci-scope.mjs';

const none = { rust: false, web: false, mcp: false, browser: false, app: false };
const all = { rust: true, web: true, mcp: true, browser: true, app: true };

test('release notes, read-me pages and dependabot.yml need no build', () => {
  assert.deepEqual(scope(['changes/x.md', 'README.md', '.github/dependabot.yml', 'docs/screenshots/a.png']), none);
});

test('a guide page rebuilds Help only; a contract runs everything', () => {
  assert.deepEqual(scope(['docs/guide/01-start.md']), { ...none, web: true });
  assert.deepEqual(scope(['docs/contracts/site.schema.json']), all);
});

test('The host and engine skip the MCP server; the desktop shell skips the browsers', () => {
  assert.deepEqual(scope(['crates/mrs-host/src/lib.rs']), { ...none, rust: true, browser: true, app: true });
  // The MCP server edits tables through the command line, so the table's rules and the CLI test it too (#1143).
  assert.deepEqual(scope(['crates/mrs-site/src/model/edit.rs']), { ...none, rust: true, mcp: true, browser: true, app: true });
  assert.deepEqual(scope(['crates/mrs-cli/src/table.rs']), { ...none, rust: true, mcp: true, browser: true, app: true });
  assert.deepEqual(scope(['apps/studio/src-tauri/src/main.rs']), { ...none, rust: true, app: true });
});

test('a dependency update runs what it can break', () => {
  assert.deepEqual(scope(['pnpm-lock.yaml', 'package.json']), { ...none, web: true, mcp: true, browser: true, app: true });
  assert.deepEqual(scope(['Cargo.lock']), { ...none, rust: true, browser: true, app: true });
});

test('the MCP server alone skips Rust, browsers and installers', () => {
  assert.deepEqual(scope(['packages/mcp/src/core.ts']), { ...none, web: true, mcp: true });
});

test('a file no rule names, or a change to the checks themselves, runs everything', () => {
  assert.deepEqual(scope(['samples/kit/x.geojson']), all);
  assert.deepEqual(scope(['.github/workflows/ci.yml']), all);
  assert.deepEqual(scope([]), none);
});
