import assert from 'node:assert/strict';
import { test } from 'node:test';

import { fillTemplate, isIconFile } from '../src/draw/icon-files.ts';
import { fillIcon } from '../src/draw/marks.ts';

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

test('a marker template fills each point in as text only (#674)', () => {
  const template = '<svg viewBox="0 0 24 24"><circle r="10" fill="{{color}}"/><text>{{name}}</text></svg>';
  assert.equal(fillTemplate(template, { name: 'Bänk 4' }, 'rgb(1, 2, 3)'), '<svg viewBox="0 0 24 24"><circle r="10" fill="rgb(1, 2, 3)"/><text>Bänk 4</text></svg>');
  const hostile = fillTemplate(template, { name: '</text><script>x()</script>"' }, '#fff');
  assert.ok(!hostile.includes('<script'), hostile);
  assert.ok(hostile.includes('&lt;/text&gt;&lt;script&gt;'));
  assert.equal(fillTemplate('{{n}}', { n: 3.14159 }, ''), '3.14');
  assert.equal(fillTemplate('{{missing}}', {}, ''), '');
  assert.equal([...fillTemplate('{{long}}', { long: 'x'.repeat(100) }, '')].length, 40);
});
