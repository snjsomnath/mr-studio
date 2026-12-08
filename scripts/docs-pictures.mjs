#!/usr/bin/env node
// Copies the e2e pictures the Help pages use into docs/screenshots (#1082), so the pages show the
// editor as it is. Run the e2e suite with E2E_SHOTS=<folder> first, then:
//   node scripts/docs-pictures.mjs <folder>
// Each picture keeps the name the Help pages link to; a .jpg is written as JPEG (needs Python's PIL).
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

const from = process.argv[2];
if (!from) throw new Error('usage: node scripts/docs-pictures.mjs <E2E_SHOTS folder>');
const root = path.resolve(import.meta.dirname, '..');

/** The e2e picture (without .png) → the file the Help pages link to. */
const PICTURES = {
  'new-table-first': 'new-table.jpg',
  'wizard-drop-sorted': 'data-drop.jpg',
  'editor/469-starters': '390-start-from.png',
  'editor/table-room': 'table-row.jpg',
  'docs/new-layer': 'new-layer.jpg',
  'docs/data-layer': '161-builder.png',
  'docs/tap-to-read': 'tap-to-read.jpg',
  '1045-epc-card': '1045-epc-card.jpg',
  'editor/395-version-history': '57-history.png',
  'screens-dialog-app': '382-screens-and-calibration.png',
  'recording/526-playback-room': '526-playback-room.png',
  'recording/527-events-notes': '527-events-notes.png',
  'docs/pages-1-empty': 'pages-1-empty.jpg',
  'docs/pages-2-page': 'pages-2-page.jpg',
  'docs/pages-3-add-panel': 'pages-3-add-panel.png',
  'docs/pages-4-from-layer': 'pages-4-from-layer.jpg',
  'docs/pages-5-rules': 'pages-5-rules.png',
  'docs/pages-6-buttons': 'pages-6-buttons.jpg',
  'docs/pages-7-controller': 'pages-7-controller.jpg',
};

const script = `
import sys
from PIL import Image
src, dst = sys.argv[1], sys.argv[2]
im = Image.open(src)
if dst.endswith('.jpg'): im.convert('RGB').save(dst, quality=82)
else: im.save(dst, optimize=True)
`;
let missing = 0;
for (const [shot, file] of Object.entries(PICTURES)) {
  const src = path.join(from, `${shot}.png`);
  if (!existsSync(src)) {
    console.log(`missing ${shot}`);
    missing++;
    continue;
  }
  execFileSync('python3', ['-c', script, src, path.join(root, 'docs', 'screenshots', file)]);
  console.log(`${shot} → docs/screenshots/${file}`);
}
process.exitCode = missing ? 1 : 0;
