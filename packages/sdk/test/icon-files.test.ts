import assert from 'node:assert/strict';
import { test } from 'node:test';

import { isIconFile } from '../src/icon-files.ts';
import { fillIcon } from '../src/marks.ts';

test("a table's own pictogram is an .svg path inside its folder (#674)", () => {
  assert.equal(isIconFile('data/media/icons/bench.svg'), true);
  assert.equal(isIconFile('icons/Bench.SVG'), true);
  assert.equal(isIconFile('star'), false);
  assert.equal(isIconFile('../secret.svg'), false);
  assert.equal(isIconFile('/etc/x.svg'), false);
  assert.equal(isIconFile('https://example.com/x.svg'), false);
  assert.equal(isIconFile('data/media/icons/bench.png'), false);
});

test('a pictogram file that cannot be drawn yet falls back to a plain mark (#674)', () => {
  const calls: string[] = [];
  const pen = new Proxy({}, { get: (_t, key) => (key === 'fillStyle' ? '#fff' : (..._args: unknown[]) => calls.push(String(key))), set: () => true }) as never;
  const warn = console.warn;
  console.warn = () => {};
  try {
    fillIcon(pen, 'data/media/icons/bench.svg', 10, 10, 5);
  } finally {
    console.warn = warn;
  }
  assert.deepEqual(calls, ['beginPath', 'arc', 'fill']);
});
