// The Chalmers campus table from nothing, as a recorded tutorial (#1068): each file shown as it is
// before it comes in, then the New table form, one drop of every file, the 3D model fitted to the
// footprints, a starter, and the layers a visitor meets: energy classes, a slideshow of pictures,
// Field Walk, Isovist and the table's sounds. Runs on a scratch table; the folder of files is
// --data (the Chalmers table's data/ folder). Files that must stay on this computer (--private,
// default ug-) are never read.

const fs = require('node:fs');
const path = require('node:path');
const { Host, openStage, sleep } = require('./stage.cjs');
const { tauriShim, SHIM, attempt } = require('./scenes.cjs');

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

/** What a file holds, for its "before" card: a drawing, its size and its first rows. */
function beforeSpec(file, kind, lines = []) {
  const name = path.basename(file);
  const bytes = fs.statSync(file).size;
  const size = bytes > 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : `${Math.round(bytes / 1e3)} kB`;
  const ext = path.extname(file).toLowerCase();
  if (ext === '.geojson' || ext === '.json') {
    const json = readJson(file);
    const features = (json.features ?? []).filter((f) => f?.geometry);
    const types = [...new Set(features.map((f) => f.geometry.type))].join(', ');
    const columns = [...new Set(features.slice(0, 50).flatMap((f) => Object.keys(f.properties ?? {})))];
    const rows = features.slice(0, 5).map((f) => Object.fromEntries(Object.entries(f.properties ?? {}).slice(0, 6).map(([k, v]) => [k, typeof v === 'object' && v ? JSON.stringify(v) : v])));
    return { name, kind, features: features.map((f) => ({ geometry: f.geometry })), rows, lines: [`GeoJSON, ${size}: ${features.length.toLocaleString('en')} ${types}`, `${columns.length} columns: ${columns.slice(0, 8).join(', ')}${columns.length > 8 ? '…' : ''}`, ...lines] };
  }
  if (['.png', '.jpg', '.jpeg'].includes(ext)) return { name, kind, image: `data:image/${ext === '.png' ? 'png' : 'jpeg'};base64,${fs.readFileSync(file).toString('base64')}`, lines: [`Picture, ${size}`, ...lines] };
  if (ext === '.mp4') return { name, kind, video: `data:video/mp4;base64,${fs.readFileSync(file).toString('base64')}`, lines: [`Video, ${size}`, ...lines] };
  const facts = [`${ext.slice(1).toUpperCase()} file, ${size}`, ...lines];
  if (['.stl', '.tif', '.tiff'].includes(ext)) {
    // A top-down drawing from preview.py (numpy + Pillow); without them the card shows facts only.
    try {
      const png = require('node:child_process').execFileSync('python3', [path.join(__dirname, 'preview.py'), file], { maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'ignore'] });
      return { name, kind, image: `data:image/png;base64,${png.toString('base64')}`, lines: facts };
    } catch { /* no python preview here */ }
  }
  return { name, kind, lines: facts };
}

async function chalmersTutorial(browser, opts, side, repoRoot) {
  const { out, video, scale } = opts;
  const data = path.resolve(opts.data);
  const isPrivate = (name) => new RegExp(opts.privatePattern ?? '(^|[^a-z])ug-', 'i').test(name);
  const file = (name) => {
    const p = path.join(data, name);
    if (isPrivate(name)) throw new Error(`${name} must stay on this computer`);
    if (!fs.existsSync(p)) throw new Error(`${name} is not in ${data}`);
    return p;
  };
  const sites = path.join(out, 'tmp', 'tutorial-tables');
  fs.mkdirSync(sites, { recursive: true });
  const start = path.join(sites, 'start');
  fs.cpSync(path.join(repoRoot, 'sites', 'sample'), start, { recursive: true });
  const host = new Host(side.build, { out, label: 'tutorial', backend: opts.backend });
  await host.start(start);
  const state = { sites };
  const result = { failures: [], counts: {}, shots: {}, checks: [] };
  const stage = await openStage(browser, host, { name: 'chalmers-tutorial', layout: 'single', out, video, scale, init: { script: SHIM } });
  stage.glide = true;
  await stage.context.exposeBinding('__mrsInvoke', tauriShim(host, stage, state));
  const ed = () => stage.frame('main');
  const site = () => readJson(path.join(host.site, 'site.json'));
  const shot = async (name) => (result.shots[name] = await stage.shot(path.join(out, 'shots', 'tutorial', `${name}.png`), 'main'));
  const part = async (name, fn) => {
    const from = stage.clicks;
    stage.scene = name;
    await attempt(stage, result, name, fn);
    result.counts[name] = stage.clicks - from;
  };
  const check = (what, ok, detail = '') => result.checks.push({ what, ok: Boolean(ok), detail });
  const until = async (fn, what, ms = 60_000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (await fn().catch(() => false)) return true;
      await sleep(250);
    }
    throw new Error(`timed out: ${what}`);
  };

  await stage.titleCard('Setting up the Chalmers campus table', 'From an empty table to what visitors use: the data, the model, the layers and the sounds.', 4000);

  // ---- 1. The data as it is, before anything comes in ----
  const files = {
    buildings: 'buildings.geojson',
    epc: 'building-footprints-epc.geojson',
    streets: 'street-network.geojson',
    trees: 'trees.geojson',
    terrain: 'terrain.tif',
    model: 'mesh.stl',
  };
  const media = ['media/satellite_current.png', 'media/satellite_historic.png', 'media/wind_simulation.png', 'media/sunstudy.mp4'].filter((n) => fs.existsSync(path.join(data, n)));
  await part('The data before', async () => {
    await stage.titleCard('1. The data, before it comes in', 'Each file as it is on disk: what it draws and what its rows say.', 3000);
    stage.scene = 'The data before';
    await stage.say('Building footprints', 'From Lantmäteriet: shapes and building type, but no heights');
    await stage.before(beforeSpec(file(files.buildings), 'Buildings', ['No height column: the 3D model gives the heights.']), 6000);
    await stage.say('The same footprints with energy certificates', 'Joined to Boverket’s energy declarations: energy_class A to G');
    await stage.before(beforeSpec(file(files.epc), 'Energy performance', ['455 of the 788 buildings have a certificate.']), 6000);
    await stage.say('Streets', 'From OpenStreetMap, with the kind of road in "highway"');
    await stage.before(beforeSpec(file(files.streets), 'Streets'), 5000);
    await stage.say('Trees', 'The city’s tree register: species and height for each tree');
    await stage.before(beforeSpec(file(files.trees), 'Trees'), 5000);
    await stage.say('Ground heights', 'A GeoTIFF of the land’s height, in metres');
    await stage.before(beforeSpec(file(files.terrain), 'Ground', ['A raster of heights, drawn here as shaded relief.']), 3500);
    await stage.say('The 3D model of the campus', 'The printed model on the table, as an STL mesh');
    await stage.before(beforeSpec(file(files.model), '3D model', ['78 616 triangles, in metres at 1 : 1 250.']), 3500);
    for (const m of media) {
      await stage.say('A picture for the slideshow', path.basename(m));
      await stage.before(beforeSpec(file(m), 'Picture or video'), 3500);
    }
  });

  // ---- 2. A new table ----
  await part('New table', async () => {
    await stage.titleCard('2. A new table', 'Start from the physical table: its size, then the place it shows.', 3000);
    stage.scene = 'New table';
    await stage.say('Home › New table', 'One click on Home opens this form');
    await stage.count();
    await stage.load('main', '/new');
    const f = ed();
    await f.getByLabel('Name').waitFor({ timeout: 30_000 });
    const chip = f.locator('.wz-table-chip', { hasText: /100\s*×\s*60/ }).first();
    if ((await chip.isVisible().catch(() => false)) && (await chip.getAttribute('aria-checked')) !== 'true') await stage.act(chip, 'The table: 100 × 60 cm', { sub: 'The physical model is 1000 × 600 mm' });
    else await stage.say('The table: 100 × 60 cm, already picked', 'The physical model is 1000 × 600 mm');
    await sleep(800);
    await stage.act(f.getByLabel('Place', { exact: true }), 'The place: the middle of the Johanneberg campus', { how: 'type', value: opts.place });
    await sleep(1500);
    const scaleChip = f.locator('.wz-chip', { hasText: /1\s*:\s*1\s*250/ }).first();
    if (await scaleChip.isVisible().catch(() => false)) await stage.act(scaleChip, 'Scale 1 : 1 250', { sub: 'So the table shows 1 250 × 750 m' });
    else await stage.act(f.getByLabel(/^Scale/).first(), 'Scale 1 : 1 250', { how: 'type', value: '1250', sub: 'So the table shows 1 250 × 750 m' });
    await stage.act(f.getByLabel('Name'), 'Name the table', { how: 'type', value: 'Chalmers campus' });
    await sleep(1000);
    await shot('01-new-table');
    await stage.act(f.getByRole('button', { name: 'Create the table' }), 'Create the table');
    await until(async () => state.opened || state.openError, 'the new table to open', 90_000);
    if (state.openError) throw new Error(state.openError);
  });

  // ---- 3. Every file in one drop ----
  await part('Bring in the data', async () => {
    const f = ed();
    await f.locator('.wz h2', { hasText: 'Data' }).waitFor({ timeout: 60_000 });
    await stage.titleCard('3. Bring in the data', 'Every file in one drop. Each is sorted by what it holds, and you can change any guess.', 3000);
    stage.scene = 'Bring in the data';
    const dropped = Object.values(files).map(file);
    await stage.act(f.getByLabel('Files for the table'), `Drop all ${dropped.length} files at once`, { how: 'files', value: dropped, sub: dropped.map((p) => path.basename(p)).join(', ') });
    const bring = f.getByRole('button', { name: /^Bring in \d+ files?$/ });
    await bring.waitFor({ timeout: 90_000 });
    await stage.pointAt(f.locator('.wz-sort').first());
    await stage.say('Each file sorted by what it holds', 'Buildings without heights, streets by road type, trees with heights, ground from 35 to 83 m');
    await sleep(5000);
    await shot('02-sorted');
    await stage.act(bring, 'Bring them in', { sub: 'Each file is copied into the table and stays on this computer' });
    await f.locator('.wz-drop-done').waitFor({ timeout: 240_000 });
    await sleep(2500);
    await shot('03-brought');
    // The model: fitted onto the footprints, then added.
    const model = f.locator('.wz-place').filter({ hasText: '3D model' }).first();
    await stage.pointAt(model);
    await stage.say('The 3D model opens by itself', 'Its size is read from the file: metres on the model, at 1 : 1 250');
    await sleep(3500);
    await stage.act(f.getByRole('button', { name: 'Snap to buildings' }), 'Snap it to the footprints', { sub: 'The model moves and turns until its buildings sit on the footprints' });
    await sleep(3500);
    await shot('04-model-snapped');
    await stage.act(f.getByRole('button', { name: 'Add to the table' }), 'Add the model', { sub: 'Its heights now cast the shadows and shape the wind' });
    await sleep(4000);
    check('Model added', Boolean(site().scene?.mesh || site().data?.model || JSON.stringify(site()).includes('mesh')), '');
    await shot('05-model-added');
  });

  // ---- 4. A starter, then the editor ----
  await part('Start from Climate', async () => {
    const f = ed();
    await stage.act(f.getByRole('button', { name: 'Next' }), 'Next: Start from…');
    await stage.act(f.locator('.wz-starter[data-starter="climate"]'), 'Start from Climate', { sub: 'Sunlight, Wind and Cool paths as buttons, trees on the map at rest' });
    await f.locator('.wz-starter[data-starter="climate"][aria-checked="true"]').waitFor({ timeout: 60_000 });
    await sleep(4000);
    await shot('06-climate');
    await stage.act(f.getByRole('button', { name: 'Open the editor' }), 'Open the editor');
    await f.locator('.ed-left-panel .tt').waitFor({ timeout: 60_000 });
    await sleep(3000);
    await shot('07-editor');
  });

  // ---- 5. The table turned as the model stands in the room ----
  await part('Turn the table', async () => {
    const f = ed();
    await stage.titleCard('4. Fit the table to the model', 'The Chalmers model stands turned on its table: the map turns with it.', 3000);
    stage.scene = 'Turn the table';
    await stage.act(f.locator('.tt-table[data-context="table"]'), 'The table is the top row', { sub: 'Its place, room, opening and sound' });
    const turned = f.locator('.ed-inspector').getByLabel(/^Turned/).first();
    await stage.act(turned, 'Turned −92.6°', { how: 'type', value: String(opts.rotation ?? -92.555), sub: 'Degrees clockwise from north, as the printed model lies' });
    const move = f.getByRole('button', { name: 'Move the table' });
    if (await move.isVisible({ timeout: 3000 }).catch(() => false)) await stage.act(move, 'Move the table', { sub: 'The data stays; layers that depend on the place are worked out again' });
    // The host keeps turns from 0 to 360: −92.555° is saved as 267.445°.
    const want = (((opts.rotation ?? -92.555) % 360) + 360) % 360;
    await until(async () => Math.abs((((site().extent?.rotation_deg ?? 0) % 360) + 360) % 360 - want) < 0.1, 'the turn in site.json', 60_000);
    await f.locator('.ed-left-panel .tt').waitFor({ timeout: 60_000 });
    await sleep(3500);
    await shot('08-turned');
  });

  // ---- 6. Energy classes, from the certificates file ----
  await part('Energy classes', async () => {
    const f = ed();
    await stage.titleCard('5. Energy classes', 'A layer from the certificates file: coloured by class, and a tap shows a building on the controller.', 3000);
    stage.scene = 'Energy classes';
    await stage.act(f.locator('.ed-tab[data-tab="insert"]'), 'Insert');
    await stage.act(f.locator('.ed-ribbon [data-command="layer.new"]'), 'New layer', { sub: 'Show your data: every dataset in the table’s library' });
    await stage.act(f.locator('dialog.lg-gallery .lg-card').filter({ hasText: 'Building footprints epc' }).first().locator('.lg-tick'), 'Tick the certificates file');
    await stage.act(f.locator('.lg-add-ticked'), 'Add 1 layer');
    await until(async () => Boolean(site().layers?.['building-footprints-epc']), 'the EPC layer', 30_000);
    await sleep(2500);
    const ins = f.locator('.ed-inspector');
    await stage.act(ins.getByText('By data', { exact: true }).first(), 'Colour by data', { sub: 'It picks energy_class, and the standard A to G colours' });
    await sleep(3500);
    await shot('09-epc-colours');
    await stage.act(ins.locator('button').filter({ hasText: /^Interaction/ }).first(), 'Interaction');
    await stage.act(ins.getByLabel('A tap on one shows it on the controller'), 'Tap to read', { how: 'check', sub: 'A tap on a building shows its certificate on the controller' });
    await stage.act(ins.locator('button').filter({ hasText: /^Card/ }).first(), 'Card: its button');
    await stage.act(ins.getByLabel('Name', { exact: true }), 'Name it', { how: 'type', value: 'EPC Building Energy Classes' });
    await until(async () => site().layers?.['building-footprints-epc']?.card?.name === 'EPC Building Energy Classes', 'the name', 20_000);
    await sleep(2000);
    await shot('10-epc-named');
  });

  // ---- 7. Pictures, a video and two layers for visitors, in one go ----
  const sounds = ['sounds/city.mp3', 'sounds/wind.mp3'].filter((n) => fs.existsSync(path.join(data, n)));
  await part('Pictures and sounds in', async () => {
    const f = ed();
    await stage.titleCard('6. Pictures, a video and sounds', 'Into the library first, then layers from them.', 3000);
    stage.scene = 'Pictures and sounds in';
    await stage.act(f.locator('.ed-tab[data-tab="data"]'), 'Data');
    await stage.act(f.locator('.ed-ribbon [data-command="data.add"]'), 'Add data');
    const chosen = [...media, ...sounds].map(file);
    await stage.act(f.locator('dialog.is-add-data input[type=file]').first(), `Choose ${chosen.length} files`, { how: 'files', value: chosen, sub: chosen.map((p) => path.basename(p)).join(', ') });
    await until(async () => !(await f.locator('dialog.is-add-data').isVisible()), 'the files in', 120_000);
    await sleep(2000);
    await stage.act(f.locator('.ed-tab[data-tab="insert"]'), 'Insert');
    await stage.act(f.locator('.ed-ribbon [data-command="layer.new"]'), 'New layer');
    const ticks = [...media.map((m) => path.basename(m)), 'What can a person standing here see?', 'Field walk'];
    for (const name of ticks) await stage.act(f.locator('dialog.lg-gallery .lg-card').filter({ hasText: name }).first().locator('.lg-tick'), `Tick ${name}`, { sub: 'Tick several, then add them in one go', wait: 400 });
    await shot('11-ticked');
    await stage.act(f.locator('.lg-add-ticked'), `Add ${ticks.length} layers`);
    await until(async () => Object.values(site().layers ?? {}).filter((l) => l.package === 'media').length >= media.length, 'the pictures', 30_000);
    await sleep(2500);
  });

  await part('Slideshow', async () => {
    const f = ed();
    const pics = Object.entries(site().layers ?? {}).filter(([, l]) => l.package === 'media').map(([id]) => id);
    await stage.act(f.locator(`.tt-row[data-ref="${pics[0]}"]`).first(), 'Pick the first picture');
    await stage.act(f.locator(`.tt-row[data-ref="${pics.at(-1)}"]`).first(), 'Shift-click the last', { modifiers: ['Shift'] });
    await stage.act(f.locator('.ed-tab[data-tab="home"]'), 'Home');
    await stage.act(f.locator('.ed-ribbon [data-command="group.slideshow"]'), 'Make slideshow', { sub: 'One button: Next moves through the pictures and the video' });
    await until(async () => Object.values(site().groups ?? {}).some((g) => g.kind === 'slideshow' && g.members.length >= pics.length), 'the slideshow', 20_000);
    await sleep(2500);
    const ins = f.locator('.ed-inspector');
    await stage.act(ins.locator('button').filter({ hasText: /^Card/ }).first(), 'Card');
    await stage.act(ins.getByLabel('Name', { exact: true }), 'Name it', { how: 'type', value: 'Slideshow' });
    await sleep(2000);
    await shot('12-slideshow');
  });

  await part('Sounds', async () => {
    const f = ed();
    if (!sounds.length) return;
    stage.scene = 'Sounds';
    const ins = f.locator('.ed-inspector');
    await stage.act(f.locator('.tt-row[data-ref="wind"]').first(), 'Wind');
    await stage.act(ins.locator('button').filter({ hasText: /^Sound/ }).first(), 'Its Sound tab');
    await stage.act(ins.locator('.fp-sound select').first(), 'Plays a sound file', { how: 'select', value: 'file' });
    await sleep(800);
    await stage.act(ins.locator('.fp-sound select').nth(1), 'wind.mp3', { how: 'select', value: 'data/sounds/wind.mp3' });
    await stage.act(ins.locator('.fp-sound select').nth(2), 'As loud as the wind blows', { how: 'select', value: 'value', sub: 'Stronger wind, louder gusts' });
    await sleep(1500);
    await stage.act(f.locator('.tt-row[data-ref="isovist"]').first(), 'Isovist');
    await stage.act(ins.locator('button').filter({ hasText: /^Sound/ }).first(), 'Its Sound tab', { sub: 'Birdsong rises as more green comes into view, city sound as streets fill it' });
    await stage.act(ins.getByRole('button', { name: 'Show the choices for City sound' }), 'City sound');
    await stage.act(f.getByRole('option', { name: /city\.mp3/ }).first(), 'city.mp3: the campus street recording');
    await sleep(2000);
    await shot('13-sounds');
  });

  // ---- 8. What visitors get ----
  await part('Try it', async () => {
    const f = ed();
    await stage.titleCard('7. Try it as a visitor', 'Picking a layer opens it on the map and on the controller.', 3000);
    stage.scene = 'Try it';
    for (const [ref, words] of [
      ['building-footprints-epc', 'Energy classes'],
      ['wind', 'Wind'],
      ['sunlight', 'Sunlight'],
      ['isovist', 'Isovist'],
    ]) {
      await stage.act(f.locator(`.tt-row[data-ref="${ref}"]`).first(), words, { sub: 'Open on the table and the controller' });
      await sleep(4500);
    }
    await shot('14-try');
  });

  await stage.titleCard('The Chalmers campus table', 'Data, model and ground in; Sunlight, Wind, Cool paths, energy classes, a slideshow, Isovist and Field Walk on the controller.', 4000);
  const file_ = await stage.close();
  if (file_) result.video = file_;
  await host.stop?.();
  result.steps = stage.steps;
  return result;
}

module.exports = { chalmersTutorial, beforeSpec };
