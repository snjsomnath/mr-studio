// TEMPORARY (#1194, removed before merge): shows every built-in WMS that the Chalmers table uses
// on a scratch table around Chalmers, presses it on the controller and keeps what the legend
// lists, with pictures of the controller and the table. Run on a computer that reaches the
// services (the cloud does not):
//
//   node scripts/web-maps/legend-shots.cjs --cli target/debug/mrstudio --out /tmp/legend-shots
//
// Needs `pnpm build` (packages/runtime/dist) and `cargo build -p mrs-cli` first. Uses port 4199.
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const arg = (name, fallback) => {
  const at = process.argv.indexOf(`--${name}`);
  return at > 0 ? process.argv[at + 1] : fallback;
};
const root = path.resolve(__dirname, '../..');
const cli = path.resolve(arg('cli', path.join(root, 'target/debug/mrstudio')));
const out = path.resolve(arg('out', '/tmp/legend-shots'));
const port = 4199;
const MAPS = process.env.LEGEND_MAPS ? process.env.LEGEND_MAPS.split(',') : ['sgu-soil', 'sgu-soil-depth', 'sgu-permeability', 'sgu-landslide', 'sgu-groundwater-vulnerability', 'nv-land-cover', 'nv-road-noise', 'scb-deso', 'scb-green-areas', 'sks-flow', 'slu-topowebb', 'slu-property', 'slu-hillshade', 'slu-water'];
const SGU_SOIL = 'https://maps3.sgu.se/geoserver/ows?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetLegendGraphic&LAYER=jord:SE.GOV.SGU.JORD.GRUNDLAGER.25K&STYLE=&FORMAT=application/json';

function site() {
  return {
    format: 4,
    id: 'legend-shots',
    name: 'Legend shots',
    origin: { lon: 11.977771061, lat: 57.688384301 },
    extent: { width_m: 1250, height_m: 750, rotation_deg: -92.555 },
    timezone: 'Europe/Stockholm',
    table: { width_cm: 100, height_cm: 60, tile_cm: 20, front: 'bottom' },
    scene: { cell_m: 1 },
    data: {},
    basemap: { background: '#0b0e14', style: null },
    layers: Object.fromEntries(MAPS.map((map) => [map, { package: 'wms', settings: { map }, card: { name: map } }])),
    groups: {},
    top: MAPS.map((map) => ({ ref: map, labels: ['Maps'] })),
    labels: [{ name: 'Maps', side: 'right' }],
  };
}

(async () => {
  fs.mkdirSync(path.join(out, 'site'), { recursive: true });
  fs.writeFileSync(path.join(out, 'site', 'site.json'), JSON.stringify(site(), null, 1));
  fs.copyFileSync(path.join(root, 'package.json'), path.join(out, 'version.json'));
  const report = { maps: {}, sguSoilAllRules: null };
  try {
    const all = await (await fetch(SGU_SOIL)).json();
    report.sguSoilAllRules = (all.Legend ?? []).flatMap((l) => l.rules ?? []).map((r) => ({ title: r.title, name: r.name, filter: r.filter, symbolizers: r.symbolizers }));
  } catch (e) {
    report.sguSoilAllRules = { error: String(e) };
  }
  const host = spawn(cli, ['dev', '--site', path.join(out, 'site'), '--web', path.join(root, 'packages/runtime/dist'), '--layers', path.join(root, 'packages/layers'), '--port', String(port)], { stdio: ['ignore', 'pipe', 'pipe'] });
  host.stderr.on('data', (d) => fs.appendFileSync(path.join(out, 'host.log'), d));
  host.stdout.on('data', (d) => fs.appendFileSync(path.join(out, 'host.log'), d));
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(`${base}/api/info`)).ok) break;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  const { chromium } = require(process.env.MRS_PLAYWRIGHT || 'playwright');
  const browser = await chromium.launch().catch((e) => {
    host.kill();
    throw e;
  });
  try {
    const context = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
    const table = await context.newPage();
    await table.goto(`${base}/table?intro=0`);
    const tv = await context.newPage();
    await tv.goto(`${base}/tv`);
    await tv.waitForTimeout(3000);
    for (const map of MAPS) {
      const entry = {};
      await tv.getByRole('button', { name: new RegExp(`^${map}$`) }).last().click();
      const started = Date.now();
      let rows = [];
      while (Date.now() - started < 20000) {
        await tv.waitForTimeout(1000);
        rows = await tv.locator('.stage-legend:not([hidden]) .legend-row').evaluateAll((els) => els.map((el) => ({ label: el.textContent.trim(), color: el.querySelector('.legend-swatch')?.style.getPropertyValue('--swatch') })));
        if (rows.length > 0 && Date.now() - started > 6000) break;
      }
      entry.controllerRows = rows;
      // What the host answered the table for this map's legend: the rules the service kept for the box.
      const asked = await table.evaluate(() => performance.getEntriesByType('resource').map((e) => e.name).filter((n) => n.includes('/api/wms/legend')).pop() ?? null);
      if (asked) {
        const answer = await fetch(asked);
        const text = await answer.text();
        let rules = null;
        try {
          rules = (JSON.parse(text).Legend ?? []).flatMap((l) => (l.rules ?? []).map((r) => r.title ?? r.name));
        } catch {}
        entry.host = { url: asked.replace(base, ''), status: answer.status, rules, said: rules ? undefined : text.slice(0, 300) };
      }
      entry.note = await tv.locator('.layer-note, .stage-note').allTextContents().catch(() => []);
      await tv.screenshot({ path: path.join(out, `${map}-controller.jpg`), type: 'jpeg', quality: 85 });
      await table.screenshot({ path: path.join(out, `${map}-table.jpg`), type: 'jpeg', quality: 80 });
      report.maps[map] = entry;
      // Close it again before the next.
      await tv.getByRole('button', { name: new RegExp(`^${map}$`) }).last().click();
      await tv.waitForTimeout(1500);
    }
  } finally {
    await browser.close();
    host.kill();
  }
  fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 1));
  console.log(`report: ${path.join(out, 'report.json')}`);
})();

