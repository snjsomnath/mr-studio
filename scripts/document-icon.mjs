// Draws the .mrstable document icon (#700): a page with a folded corner and the MR Studio mark
// (the amber sun on the dark table, as the app icon) on it, with the table's blue band.
// The 16 and 32 px sizes are drawn on their own, snapped to whole pixels with fewer details, so
// they stay crisp in Explorer's lists, Finder's list view and the taskbar.
// Writes apps/studio/src-tauri/icons/mrstable.ico (16 to 256 px) and mrstable.icns (16 to 1024 px).
// Needs Playwright's Chromium.
//   node scripts/document-icon.mjs            the two icon files
//   node scripts/document-icon.mjs --preview  also a contact sheet in target/document-icon
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'apps/studio/src-tauri/icons');
const preview = process.argv.includes('--preview');

// The app icon's colours and the editor's accent (apps/studio/ui/tokens.css).
const C = { night: '#0b0f1a', ground: '#16203a', sun: '#ffc857', sunEdge: '#f3ad3d', accent: '#3557d4', paper: '#ffffff', paper2: '#e9edf5', edge: '#b9c3d4', fold: '#d5dcea' };

/** The full drawing, for 48 px and up, on a 256 grid. */
function large() {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">
  <defs>
    <linearGradient id="paper" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${C.paper}"/><stop offset="1" stop-color="${C.paper2}"/></linearGradient>
    <linearGradient id="table" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${C.ground}"/><stop offset="1" stop-color="${C.night}"/></linearGradient>
    <radialGradient id="sun" cx=".4" cy=".35" r=".7"><stop offset="0" stop-color="#ffe09a"/><stop offset=".6" stop-color="${C.sun}"/><stop offset="1" stop-color="${C.sunEdge}"/></radialGradient>
    <filter id="shadow" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="4" stdDeviation="5" flood-color="#0b0f1a" flood-opacity=".28"/></filter>
  </defs>
  <path filter="url(#shadow)" d="M52 12h108l52 52v170a10 10 0 0 1-10 10H52a10 10 0 0 1-10-10V22a10 10 0 0 1 10-10Z" fill="url(#paper)" stroke="${C.edge}" stroke-width="2"/>
  <path d="M160 12v40a12 12 0 0 0 12 12h40" fill="${C.fold}" stroke="${C.edge}" stroke-width="2" stroke-linejoin="round"/>
  <rect x="64" y="86" width="128" height="104" rx="14" fill="url(#table)"/>
  <circle cx="128" cy="138" r="32" fill="url(#sun)"/>
  <rect x="64" y="204" width="128" height="16" rx="8" fill="${C.accent}"/>
</svg>`;
}

/** The small drawing: whole-pixel edges on a grid of `size`, no shadow or gradient. */
function small(size) {
  // On 16 px: a 12 x 15 page; on 32: 22 x 29. The fold, the table and the sun snap to pixels.
  const L = size === 16 ? 2.5 : 4.5;
  const R = size === 16 ? 13.5 : 27.5;
  const T = 0.5;
  const B = size - 0.5;
  const fold = size === 16 ? 4 : 8;
  const table = size === 16 ? { x: 4, y: 6, w: 8, h: 6 } : { x: 8, y: 11, w: 16, h: 13 };
  const sunR = size === 16 ? 2 : 4.5;
  const band = size === 16 ? null : { x: 8, y: 26, w: 16, h: 2 };
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="${size === 16 ? 'crispEdges' : 'geometricPrecision'}">
  <path d="M${L} ${T}H${R - fold}L${R} ${T + fold}V${B}H${L}Z" fill="${C.paper}" stroke="#8792a8" stroke-width="1"/>
  <path d="M${R - fold} ${T}V${T + fold}H${R}" fill="${C.fold}" stroke="#8792a8" stroke-width="1"/>
  <rect x="${table.x}" y="${table.y}" width="${table.w}" height="${table.h}" rx="${size === 16 ? 0 : 2}" fill="${C.night}"/>
  <circle cx="${table.x + table.w / 2}" cy="${table.y + table.h / 2}" r="${sunR}" fill="${C.sun}" shape-rendering="geometricPrecision"/>
  ${band ? `<rect x="${band.x}" y="${band.y}" width="${band.w}" height="${band.h}" rx="1" fill="${C.accent}"/>` : ''}
</svg>`;
}

const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
const page = await browser.newPage({ deviceScaleFactor: 1 });

/** A PNG of the icon at `size` pixels. */
async function render(size) {
  const svg = size <= 32 ? small(size) : large();
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<html><body style="margin:0;background:transparent">${svg.replace('<svg ', `<svg width="${size}" height="${size}" `)}</body></html>`);
  return page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
}

const sizes = [16, 24, 32, 48, 64, 128, 256, 512, 1024];
const png = new Map();
for (const size of sizes) png.set(size, await render(size));
// 24 px (Windows at 150 %) takes the small drawing's 32 px shape scaled; 64 px (32@2x) the large one.
png.set(24, await (async () => {
  await page.setViewportSize({ width: 24, height: 24 });
  await page.setContent(`<html><body style="margin:0;background:transparent">${small(32).replace('<svg ', '<svg width="24" height="24" ')}</body></html>`);
  return page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: 24, height: 24 } });
})());

if (preview) {
  const dir = join(ROOT, 'target/document-icon');
  mkdirSync(dir, { recursive: true });
  const cells = sizes.map((s) => `<figure style="margin:0 16px;text-align:center"><img src="data:image/png;base64,${png.get(s).toString('base64')}" width="${Math.min(s, 256)}" style="image-rendering:${s <= 32 ? 'pixelated' : 'auto'}"><figcaption style="font:12px system-ui;color:#667085">${s} px</figcaption></figure>`);
  const zoomed = [16, 32].map((s) => `<figure style="margin:0 16px;text-align:center"><img src="data:image/png;base64,${png.get(s).toString('base64')}" width="${s * 6}" style="image-rendering:pixelated"><figcaption style="font:12px system-ui;color:#667085">${s} px, 6×</figcaption></figure>`);
  for (const [name, bg] of [['light', '#f6f7f9'], ['dark', '#1e1e1e']]) {
    await page.setViewportSize({ width: 1400, height: 420 });
    await page.setContent(`<html><body style="margin:24px;background:${bg};display:flex;align-items:flex-end;flex-wrap:wrap;gap:12px">${[...cells.filter((_, i) => sizes[i] <= 256), ...zoomed].join('')}</body></html>`);
    await page.screenshot({ path: join(dir, `sheet-${name}.png`) });
  }
  for (const s of sizes) writeFileSync(join(dir, `${s}.png`), png.get(s));
}
await browser.close();

/** Windows .ico with PNG entries (Vista and later read them at every size). */
function ico(list) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(list.length, 4);
  const entries = [];
  let offset = 6 + 16 * list.length;
  for (const size of list) {
    const data = png.get(size);
    const e = Buffer.alloc(16);
    e.writeUInt8(size >= 256 ? 0 : size, 0);
    e.writeUInt8(size >= 256 ? 0 : size, 1);
    e.writeUInt8(0, 2);
    e.writeUInt8(0, 3);
    e.writeUInt16LE(1, 4);
    e.writeUInt16LE(32, 6);
    e.writeUInt32LE(data.length, 8);
    e.writeUInt32LE(offset, 12);
    offset += data.length;
    entries.push(e);
  }
  return Buffer.concat([header, ...entries, ...list.map((s) => png.get(s))]);
}

/** macOS .icns with PNG entries, by OSType: each names a size (and @2x). */
function icns(list) {
  const parts = list.map(([type, size]) => {
    const data = png.get(size);
    const head = Buffer.alloc(8);
    head.write(type, 0, 'ascii');
    head.writeUInt32BE(data.length + 8, 4);
    return Buffer.concat([head, data]);
  });
  const total = 8 + parts.reduce((n, p) => n + p.length, 0);
  const head = Buffer.alloc(8);
  head.write('icns', 0, 'ascii');
  head.writeUInt32BE(total, 4);
  return Buffer.concat([head, ...parts]);
}

writeFileSync(join(OUT, 'mrstable.ico'), ico([16, 24, 32, 48, 64, 128, 256]));
writeFileSync(
  join(OUT, 'mrstable.icns'),
  icns([
    ['icp4', 16],
    ['icp5', 32],
    ['ic11', 32],
    ['icp6', 64],
    ['ic12', 64],
    ['ic07', 128],
    ['ic08', 256],
    ['ic13', 256],
    ['ic09', 512],
    ['ic14', 512],
    ['ic10', 1024],
  ]),
);
console.log('Wrote mrstable.ico and mrstable.icns in apps/studio/src-tauri/icons');
