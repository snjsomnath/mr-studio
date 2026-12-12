// The MCP server shares rules and lists with the app through the SDK's source and the command
// line, never by reaching into the runtime, whose files are free to move and to need a browser
// (#1143).
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

test('the MCP server imports nothing from the runtime, the dashboard or the layers', () => {
  const src = join(import.meta.dirname, '..', 'src');
  const reached: string[] = [];
  for (const file of readdirSync(src).filter((f) => f.endsWith('.ts'))) {
    const text = readFileSync(join(src, file), 'utf8');
    for (const [, from] of text.matchAll(/^\s*(?:import|export)\b[^'"\n]*['"]([^'"]+)['"]/gm)) {
      if (from && /(^|\/)(runtime|dashboard|layers)\/src\/|@mrstudio\/(runtime|dashboard)/.test(from)) reached.push(`${file}: ${from}`);
    }
  }
  assert.deepEqual(reached, []);
});
