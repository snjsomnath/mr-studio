// The scenes of a scripted run (scripts/mac-run/README.md). Each scene is recorded on its own
// stage and returns what the report shows. A step that fails is written down with a screenshot
// and the scene goes on: one missing selector must not cost the rest of the run.
const fs = require('node:fs');
const path = require('node:path');
const { Host, openStage, sleep } = require('./stage.cjs');

const slug = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'x';
const mod = process.platform === 'darwin' ? 'Meta' : 'Control';
const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

/**
 * The names of the buttons that show data under licence (the SGU underground data, `ug-*`): any
 * layer, group or button whose definition names such data, or names one that does. Their pictures
 * and video are kept apart (PRIVATE in the name) and never leave the Mac.
 */
function privateNames(json, pattern) {
  const re = new RegExp(pattern);
  const entries = [];
  const visit = (coll) => {
    if (Array.isArray(coll)) coll.forEach((v, i) => entries.push([v?.id ?? `#${i}`, v]));
    else if (coll && typeof coll === 'object') for (const [k, v] of Object.entries(coll)) entries.push([k, v]);
  };
  visit(json.layers);
  visit(json.groups);
  visit(json.buttons);
  visit(json.top);
  const hidden = new Set(entries.filter(([id, v]) => re.test(id) || re.test(JSON.stringify(v))).map(([id]) => id));
  for (let grew = true; grew; ) {
    grew = false;
    for (const [id, v] of entries) {
      if (hidden.has(id)) continue;
      const text = JSON.stringify(v);
      if ([...hidden].some((p) => text.includes(`"${p}"`))) {
        hidden.add(id);
        grew = true;
      }
    }
  }
  const names = new Set();
  for (const [id, v] of entries) if (hidden.has(id)) for (const n of [v?.card?.name, v?.button?.name, v?.name, v?.title, v?.label, id]) if (typeof n === 'string') names.add(n.trim());
  return { names, ids: hidden };
}

/** Runs `fn` as one step of a scene; a failure is kept with a screenshot and the scene goes on. */
async function attempt(stage, result, what, fn) {
  try {
    return await fn();
  } catch (error) {
    const file = await stage.shot(path.join(stage.out, 'shots', 'failures', `${slug(stage.name)}-${slug(what)}.png`));
    result.failures.push({ what, error: String(error.message ?? error).split('\n')[0].slice(0, 400), shot: file });
    await stage.say(`Could not: ${what}`, String(error.message ?? error).split('\n')[0].slice(0, 140));
    return undefined;
  }
}

/** The table window's frame rate, worst frame and costliest layers, from the running host (#262). */
async function performance(host) {
  try {
    const { windows } = await host.json('/api/performance');
    return windows.map((w) => ({ role: w.role, fps: Math.round(w.fps * 10) / 10, worst_ms: Math.round(w.budget?.worst_ms ?? 0), layers: (w.budget?.layers ?? []).slice(0, 4).map((l) => `${l.id} ${l.ms.toFixed(1)} ms`) }));
  } catch {
    return [];
  }
}

// ---- Compare: the Chalmers table on main and on the port, button by button -------------------

async function buttonNames(tv) {
  await tv.locator('.layer-button').first().waitFor({ timeout: 60_000 });
  // A button hidden on purpose (Ribbon, until two layers with ribbons are open) is not one to press.
  return tv.locator('.layer-button').evaluateAll((all) =>
    all
      .filter((b) => b.getClientRects().length > 0 && getComputedStyle(b).visibility !== 'hidden')
      .map((b) => (b.querySelector('.layer-button-name')?.textContent ?? b.textContent ?? '').trim())
      .filter(Boolean),
  );
}

/**
 * Which buttons show licensed data, found by pressing each (unrecorded) and asking the host
 * which layers and groups are then on, at every step. Button names and ids differ between site
 * formats, so names alone are not enough (on main the ids never matched the names).
 */
async function classify(browser, host, ids, opts) {
  const found = new Set();
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  try {
    const tv = await context.newPage();
    await tv.goto(`${host.base}/tv`);
    const onNow = async () => {
      const j = await host.join('dev');
      const on = Object.entries(j.state.layers ?? {})
        .filter(([, l]) => l.active && !l.rest)
        .flatMap(([id, l]) => [id, l.by, l.layer, ...(Array.isArray(l.draws) ? l.draws : [])]);
      j.close();
      return on.filter(Boolean);
    };
    for (const name of await buttonNames(tv)) {
      if (opts.skip.test(name)) continue;
      const b = tv.locator('.layer-button', { hasText: name }).first();
      if (await b.evaluate((e) => e.classList.contains('action-button')).catch(() => true)) continue;
      await b.click({ force: true }).catch(() => {});
      await sleep(2000);
      const next = tv.locator('.step-button[aria-label="Next step"], .step-button[aria-label="Nästa steg"]').filter({ visible: true }).first();
      for (let i = 0; i < opts.maxSteps; i++) {
        if ((await onNow()).some((id) => ids.has(id))) {
          found.add(name);
          break;
        }
        if (!(await next.isVisible().catch(() => false))) break;
        await next.click({ force: true }).catch(() => {});
        await sleep(900);
      }
      const open = tv.locator('.layer-button[aria-pressed="true"]', { hasText: name }).first();
      if (await open.isVisible().catch(() => false)) await open.click({ force: true }).catch(() => {});
      await sleep(800);
    }
  } finally {
    await context.close();
  }
  return found;
}

/** The open layer's card on the controller. */
const openCard = (tv) => tv.locator('.layer-card.layer-open').filter({ visible: true }).first();

/** Every control inside the open layer's card, tried once each (a few per layer). */
async function tryControls(stage, tv, name, dir, record, max) {
  const card = openCard(tv);
  if (!(await card.isVisible().catch(() => false))) return;
  // Every closed "More settings" in the card (a set has one per member), opened first.
  const more = card.locator('details:not([open]) > summary').filter({ visible: true });
  for (let i = 0, n = await more.count(); i < n && i < 4; i++) {
    const m = card.locator('details:not([open]) > summary').filter({ visible: true }).first();
    if (!(await m.isVisible().catch(() => false))) break;
    await stage.act(m, `${name}: ${((await m.textContent()) ?? 'More settings').trim().slice(0, 40)}`, { how: 'tap' });
  }
  const controls = card
    .locator(':is([role="radio"],[role="switch"],[role="checkbox"],[role="slider"],input[type="range"],select,button):not(.step-button):not(.layer-close):not([disabled])')
    .filter({ visible: true });
  const n = Math.min(await controls.count(), max);
  for (let i = 0; i < n; i++) {
    const c = controls.nth(i);
    if (!(await c.isVisible().catch(() => false))) continue;
    const info = await c.evaluate((e) => ({
      tag: e.tagName.toLowerCase(),
      role: e.getAttribute('role') ?? '',
      type: e.getAttribute('type') ?? '',
      label: (e.getAttribute('aria-label') || e.textContent || e.getAttribute('title') || '').trim().replace(/\s+/g, ' ').slice(0, 60),
      checked: e.getAttribute('aria-checked') ?? e.getAttribute('aria-pressed'),
    }));
    if (/close|stäng|reset|full ?screen|quit/i.test(info.label)) continue;
    const label = info.label || `${info.tag} ${i + 1}`;
    const t0 = Date.now();
    try {
      if (info.type === 'range' || info.role === 'slider') {
        await stage.act(c, `${name}: ${label} to one end and back`, { how: 'tap' });
        await c.press('End');
        await sleep(900);
        await c.press('Home');
      } else if (info.tag === 'select') {
        const values = await c.locator('option').evaluateAll((o) => o.map((x) => x.value));
        if (values.length > 1) await stage.act(c, `${name}: ${label}`, { how: 'select', value: values[1] });
      } else if (info.role === 'radio' && info.checked === 'true') {
        continue;
      } else {
        await stage.act(c, `${name}: ${label}`, { how: 'tap', wait: 1200 });
      }
      record.controls.push({ label, ok: true, errors: stage.errorsSince(t0) });
    } catch (error) {
      record.controls.push({ label, ok: false, errors: [String(error.message).split('\n')[0]] });
    }
  }
  await stage.shot(path.join(dir, 'controls-table.png'), 'table');
  await stage.shot(path.join(dir, 'controls-tv.png'), 'tv');
}

/** Presses where a locator is now, again later: a button that renames itself (a language) is still there. */
async function pressAt(stage, locator, title) {
  await stage.say(title);
  const at = await stage.pointAt(locator);
  if (!at) throw new Error(`${title}: not on screen`);
  await stage.page.evaluate(([x, y]) => window.__stage.ring(x, y), [at.x, at.y]);
  await stage.page.mouse.click(at.x, at.y);
  await stage.count();
  await sleep(1200);
  return async (again) => {
    await stage.say(again);
    await stage.page.evaluate(([x, y]) => (window.__stage.point(x, y), window.__stage.ring(x, y)), [at.x, at.y]);
    await stage.page.mouse.click(at.x, at.y);
    await stage.count();
    await sleep(1000);
  };
}

/** One build's run through the table: the opening, the map at rest, then every button. */
async function compareSide(browser, opts, side) {
  const { out, video, scale, settle, maxSteps, maxControls } = opts;
  const site = side.site;
  const json = readJson(path.join(site, 'site.json'));
  const declared = privateNames(json, opts.privatePattern);
  const host = new Host(side.build, { out, label: side.label, backend: opts.backend });
  await host.start(site);
  // Licensed data stays apart: by name, and by what each button turns on when pressed. If that
  // check fails, the run stops rather than record licensed data unmarked.
  const pressed = declared.ids.size ? await classify(browser, host, declared.ids, opts) : new Set();
  const hidden = new Set([...declared.names, ...pressed, ...opts.privateButtons]);
  const result = { side: side.label, site, buttons: [], chrome: [], failures: [], atRest: {}, perf: {}, private: [...hidden] };
  const shots = (name, isPrivate) => path.join(out, 'shots', side.label, `${isPrivate ? 'PRIVATE-' : ''}${slug(name)}`);

  // Two recordings: the public one, and the buttons that show licensed data, kept apart.
  for (const part of ['public', 'private']) {
    // No button shows licensed data: no second recording.
    if (part === 'private' && result.names && !result.names.some((n) => hidden.has(n))) continue;
    const stage = await openStage(browser, host, { name: `compare-${side.label}${part === 'private' ? '-PRIVATE' : ''}`, layout: 'pair', out, video, scale });
    stage.scene = `${side.label === 'main' ? 'Main' : 'Authoring model'}`;
    stage.result = result;
    const tvFrame = () => stage.frame('tv');
    if (part === 'public') {
      await stage.titleCard(`The Chalmers table on ${side.title}`, 'The opening, the map at rest, then every button on the controller.');
      await stage.say('The opening', 'The table opens as it does when presented');
      await stage.load('tv', '/tv');
      await stage.load('table', '/table');
      await sleep(opts.openingS * 1000);
      await stage.load('table', '/table?intro=0');
      await stage.say('The map at rest', 'Nothing pressed: what visitors see when they walk up');
      await sleep(settle * 2);
      result.atRest = { table: await stage.shot(path.join(shots('at-rest'), 'table.png'), 'table'), tv: await stage.shot(path.join(shots('at-rest'), 'tv.png'), 'tv') };
    } else {
      await stage.load('tv', '/tv');
      await stage.load('table', '/table?intro=0');
    }
    const names = await attempt(stage, result, 'read the controller buttons', () => buttonNames(tvFrame()));
    if (!names) {
      result.video ??= [];
      result.video.push(await stage.close());
      continue;
    }
    if (part === 'public') result.names = names;
    for (const name of names) {
      const isPrivate = hidden.has(name);
      if ((part === 'private') !== isPrivate) continue;
      if (opts.only && !opts.only.test(name)) continue;
      if (opts.skip.test(name)) continue;
      const dir = shots(name, isPrivate);
      const record = { name, private: isPrivate, shots: [], steps: 0, controls: [], errors: [] };
      result.buttons.push(record);
      const t0 = Date.now();
      const button = tvFrame().locator('.layer-button', { hasText: name }).first();
      // A map control (Reset view, Sound, Ribbon): pressed once, pictured, and put back.
      if (await button.evaluate((b) => b.classList.contains('action-button')).catch(() => false)) {
        record.action = true;
        await attempt(stage, result, `press ${name}`, async () => {
          const back = await pressAt(stage, button, `Map control: ${name}`);
          await sleep(settle / 2);
          record.shots.push({ step: 1, table: await stage.shot(path.join(dir, '01-table.png'), 'table'), tv: await stage.shot(path.join(dir, '01-tv.png'), 'tv') });
          if (!/reset|återställ/i.test(name)) await back(`${name} again, back as it was`);
        });
        record.errors = stage.errorsSince(t0);
        continue;
      }
      await attempt(stage, result, `open ${name}`, async () => {
        await stage.act(button, `Open ${name}`, { how: 'tap', sub: `On ${side.title}` });
        await tvFrame().locator('.layer-button[aria-pressed="true"]', { hasText: name }).first().waitFor({ timeout: 10_000 }).catch(() => {});
        await sleep(settle);
        record.shots.push({ step: 1, table: await stage.shot(path.join(dir, '01-table.png'), 'table'), tv: await stage.shot(path.join(dir, '01-tv.png'), 'tv') });
        // A layer with steps (a slideshow, a reveal): every step, with Next step.
        const strip = tvFrame().locator('.step-strip .step-count').filter({ visible: true }).first();
        if (await strip.isVisible().catch(() => false)) {
          const total = Number(/(\d+)\D+(\d+)/.exec(await strip.textContent())?.[2] ?? 1);
          record.steps = total;
          for (let i = 2; i <= Math.min(total, maxSteps); i++) {
            await stage.act(tvFrame().locator('.step-button[aria-label="Next step"], .step-button[aria-label="Nästa steg"]').filter({ visible: true }).first(), `${name}: step ${i} of ${total}`, {});
            await sleep(settle);
            const n = String(i).padStart(2, '0');
            record.shots.push({ step: i, table: await stage.shot(path.join(dir, `${n}-table.png`), 'table'), tv: await stage.shot(path.join(dir, `${n}-tv.png`), 'tv') });
          }
        }
      });
      await attempt(stage, result, `try the controls of ${name}`, () => tryControls(stage, tvFrame(), name, dir, record, maxControls));
      await attempt(stage, result, `close ${name}`, async () => {
        const open = tvFrame().locator('.layer-button[aria-pressed="true"]', { hasText: name }).first();
        const close = openCard(tvFrame()).locator('.layer-close:not(.layer-how-button)').first();
        try {
          if (await close.isVisible().catch(() => false)) await stage.act(close, `Close ${name}`, { how: 'tap' });
          else if (await open.isVisible().catch(() => false)) await stage.act(open, `Close ${name}`, { how: 'tap' });
        } catch (error) {
          // Already closing (a control may close it): only a layer still open is a failure.
          await sleep(1500);
          if (await open.isVisible().catch(() => false)) throw error;
        }
        await sleep(600);
      });
      record.errors = stage.errorsSince(t0);
    }
    if (part === 'public') {
      // The controller's own buttons outside the rails (language, about…): each pressed, pictured, put back.
      await attempt(stage, result, "press the controller's own buttons", async () => {
        const own = tvFrame().locator('button:not(.layer-button):not(.step-button)').filter({ visible: true });
        const labels = await own.evaluateAll((all) =>
          all.filter((b) => !b.closest('.layer-card, .layer-button-card')).map((b) => (b.getAttribute('aria-label') || b.textContent || '').trim()).filter(Boolean),
        );
        const startLang = await tvFrame().locator('html').getAttribute('lang').catch(() => null);
        const langButton = startLang === 'sv' ? /^(Svenska|SV)$/ : /^(English|EN)$/;
        for (const label of [...new Set(labels)].filter((l) => !opts.skip.test(l) && !/quit|exit|operator|pin/i.test(l))) {
          const t0 = Date.now();
          const target = own.filter({ hasText: label }).first();
          try {
            const back = await pressAt(stage, (await target.count()) ? target : tvFrame().getByRole('button', { name: label }).first(), `Controller: ${label}`);
            const file = await stage.shot(path.join(shots('controller'), `${slug(label)}.png`), 'tv');
            const lang = await tvFrame().locator('html').getAttribute('lang').catch(() => null);
            const changed = await tvFrame().locator('dialog[open], [role="dialog"]').filter({ visible: true }).count();
            if (changed) await tvFrame().locator('body').press('Escape').catch(() => {});
            else if (lang === startLang) await back(`${label} again, back as it was`);
            // A language switch is two buttons: the first one's language puts it back.
            else await pressAt(stage, tvFrame().getByRole('button', { name: langButton }).first(), 'Back to the first language');
            result.chrome.push({ label, shot: file, errors: stage.errorsSince(t0) });
          } catch (error) {
            result.chrome.push({ label, shot: null, errors: [String(error.message).split('\n')[0]] });
          }
        }
      });
    }
    result.video ??= [];
    result.video.push(await stage.close());
  }
  // Frame rates: the table and controller as top-level pages (a page in a frame does not report),
  // each button pressed in turn, read from the host as the editor's slow-table warning reads it.
  if (opts.perf) {
    const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
    try {
      const table = await context.newPage();
      await table.goto(`${host.base}/table?intro=0`);
      const tv = await context.newPage();
      await tv.goto(`${host.base}/tv`);
      await sleep(6000);
      result.perf['at rest'] = await performance(host);
      for (const record of result.buttons) {
        if (record.action) continue;
        const b = tv.locator('.layer-button', { hasText: record.name }).first();
        if (!(await b.waitFor({ timeout: 10_000 }).then(() => true, () => false))) {
          const shot = path.join(out, 'shots', 'failures', `perf-${side.label}-${slug(record.name)}.png`);
          await tv.screenshot({ path: shot }).catch(() => {});
          result.failures.push({ what: `measure ${record.name}`, error: 'its button is not on the controller page', shot });
          continue;
        }
        await b.click({ force: true }).catch(() => {});
        await sleep(Math.max(5000, settle));
        record.perf = await performance(host);
        await b.click({ force: true }).catch(() => {});
        await sleep(1500);
      }
    } catch (error) {
      result.failures.push({ what: 'measure frame rates', error: String(error.message).split('\n')[0] });
    }
    await context.close();
  }
  result.hostErrors = (host.log.match(/^.*(ERROR|panicked).*$/gm) ?? []).slice(0, 40);
  await host.stop();
  return result;
}

// ---- The EPC card: a building picked on the table opens its short card on the controller ------

/** The layer with a Tap to read that reads a headline (#1045): its id, its set and its button. */
function tapLayer(json) {
  for (const [id, layer] of Object.entries(json.layers ?? {})) {
    for (const block of layer.interaction ?? []) {
      if (block.block === 'tap-info' && block.props?.headline) return { id, set: block.id, name: layer.card?.name ?? id, data: block.data };
    }
  }
  return null;
}

async function epcCard(browser, opts, side) {
  const { out, video, scale, settle } = opts;
  const json = readJson(path.join(side.site, 'site.json'));
  const tap = tapLayer(json);
  const result = { failures: [], picks: [], layer: tap };
  if (!tap) {
    result.failures.push({ what: 'find the EPC layer', error: 'no layer has a Tap to read with a headline (#1045)' });
    return result;
  }
  const host = new Host(side.build, { out, label: `${side.label}-epc`, backend: opts.backend });
  await host.start(side.site);
  const stage = await openStage(browser, host, { name: 'epc-card', layout: 'pair', out, video, scale });
  stage.scene = 'EPC card';
  await stage.titleCard('A building’s energy card', 'Pick a building on the table: its card opens on the controller.');
  await stage.load('tv', '/tv');
  await stage.load('table', '/table?intro=0');
  const tv = stage.frame('tv');
  const card = tv.locator(`.entity-set[data-set="${tap.set}"]`);
  await attempt(stage, result, `open ${tap.name}`, async () => {
    await stage.act(tv.locator('.layer-button', { hasText: tap.name }).first(), `Open ${tap.name}`);
    await card.locator('.entity-hint').waitFor({ timeout: 20_000 });
    await sleep(settle);
    result.before = await stage.shot(path.join(out, 'shots', 'epc', '00-tv.png'), 'tv');
  });
  // Clicks across the table, as a visitor's pointer would, until three buildings were read.
  await attempt(stage, result, 'pick buildings on the table', async () => {
    const box = await stage.page.locator('#table').boundingBox();
    const seen = new Set();
    const points = [];
    for (let gy = 1; gy <= 7; gy++) for (let gx = 1; gx <= 11; gx++) points.push([box.x + (box.width * gx) / 12, box.y + (box.height * gy) / 8]);
    // From the middle out: the buildings sit mostly there.
    points.sort((a, b) => Math.hypot(a[0] - box.x - box.width / 2, a[1] - box.y - box.height / 2) - Math.hypot(b[0] - box.x - box.width / 2, b[1] - box.y - box.height / 2));
    for (const [x, y] of points) {
      if (result.picks.length >= 3) break;
      await stage.page.evaluate(([px, py]) => window.__stage.point(px, py), [x, y]);
      await sleep(350);
      await stage.page.evaluate(([px, py]) => window.__stage.ring(px, py), [x, y]);
      await stage.page.mouse.click(x, y);
      await stage.count();
      await sleep(900);
      const name = await card.locator('.entity-name').textContent({ timeout: 500 }).catch(() => null);
      if (!name || seen.has(name) || !(await card.locator('.entity-badge').isVisible().catch(() => false))) continue;
      seen.add(name);
      await stage.say(`Picked ${name}`, 'Its class big in its colour, its energy use against the others');
      await sleep(settle);
      const n = result.picks.length + 1;
      result.picks.push({
        name,
        badge: await card.locator('.entity-badge-value').textContent().catch(() => ''),
        compare: await card.locator('.entity-compare-words').textContent().catch(() => ''),
        facts: await card.locator('.entity-facts dt').allTextContents().catch(() => []),
        tv: await stage.shot(path.join(out, 'shots', 'epc', `${n}-tv.png`), 'tv'),
        card: await card.screenshot({ path: path.join(out, 'shots', 'epc', `${n}-card.png`) }).then(() => path.join(out, 'shots', 'epc', `${n}-card.png`)).catch(() => null),
        table: await stage.shot(path.join(out, 'shots', 'epc', `${n}-table.png`), 'table'),
      });
    }
    if (!result.picks.length) throw new Error('no click on the table opened a card with a badge');
  });
  result.errors = stage.errorsSince(0);
  result.video = await stage.close();
  await host.stop();
  return result;
}

// ---- The redesign flows, on scratch tables made from the sample kit ----------------------------

/** What the app's own commands do, for the pages that call them (New table): a stand-in for Tauri. */
function tauriShim(host, stage, flows) {
  return async (_source, name, args) => {
    switch (name) {
      case 'table_sizes':
        return [];
      case 'create_site': {
        const s = args.site;
        const dir = path.join(flows.sites, slug(s.name));
        fs.rmSync(dir, { recursive: true, force: true });
        const { execFileSync } = require('node:child_process');
        execFileSync(host.build.cli, ['new-site', dir, '--name', s.name, '--lon', String(s.lon), '--lat', String(s.lat), '--width-m', String(s.width_m), '--height-m', String(s.height_m), '--rotation-deg', String(s.rotation_deg ?? 0)], { cwd: host.build.root });
        flows.created = { dir, site: s };
        return dir;
      }
      case 'open_site':
        // The app opens the new table in the editor: here the host starts again on it, at the same address.
        setTimeout(async () => {
          try {
            await host.start(args.path);
            const s = flows.created?.site;
            if (s?.table_width_cm) {
              await host.json('/api/site/place', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ origin: { lon: s.lon, lat: s.lat }, extent: { width_m: s.width_m, height_m: s.height_m, rotation_deg: s.rotation_deg ?? 0 }, table_width_cm: s.table_width_cm, tile_cm: s.tile_cm || undefined, detail: s.detail }),
              });
            }
            await stage.load('main', `/edit${args.welcome ? '?welcome=1' : ''}`);
            flows.opened = true;
          } catch (error) {
            flows.openError = String(error.message ?? error);
          }
        }, 100);
        return null;
      default:
        return null;
    }
  };
}

const SHIM = () => {
  if (location.pathname !== '/new') return;
  window.__TAURI__ = { core: { invoke: (c, a) => window.__mrsInvoke(c, a ?? {}) }, event: { listen: async () => () => {} } };
};

async function flows(browser, opts, side, repoRoot) {
  const { out, video, scale } = opts;
  const kit = path.join(repoRoot, 'samples', 'kit');
  const sites = path.join(out, 'tmp', 'flow-tables');
  fs.mkdirSync(sites, { recursive: true });
  // The New table page needs a host to serve it: one on a copy of the sample.
  const start = path.join(sites, 'start');
  fs.cpSync(path.join(repoRoot, 'sites', 'sample'), start, { recursive: true });
  const host = new Host(side.build, { out, label: 'flows', backend: opts.backend });
  await host.start(start);
  const state = { sites };
  const result = { failures: [], counts: {}, shots: {}, checks: [] };
  const stage = await openStage(browser, host, { name: 'redesign-flows', layout: 'single', out, video, scale, init: { script: SHIM } });
  await stage.context.exposeBinding('__mrsInvoke', tauriShim(host, stage, state));
  const ed = () => stage.frame('main');
  const site = () => readJson(path.join(host.site, 'site.json'));
  const shot = async (name) => (result.shots[name] = await stage.shot(path.join(out, 'shots', 'flows', `${name}.png`), 'main'));
  const counted = async (flow, fn) => {
    const from = stage.clicks;
    stage.scene = flow;
    await attempt(stage, result, flow, fn);
    result.counts[flow] = stage.clicks - from;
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

  await stage.titleCard('Making a new table', 'The redesigned editor: table first, one drop of data, then layers, looks and the table’s own row.');

  await counted('New table', async () => {
    await stage.say('Home › New table', 'One click on Home opens this form (counted, not shown)');
    await stage.count();
    await stage.load('main', '/new');
    const f = ed();
    await f.getByLabel('Name').waitFor({ timeout: 30_000 });
    const chip = f.locator('.wz-table-chip', { hasText: /100\s*×\s*60/ }).first();
    if ((await chip.isVisible().catch(() => false)) && (await chip.getAttribute('aria-checked')) !== 'true') await stage.act(chip, 'Your table: 100 × 60 cm', { sub: 'Start from the physical table; the place is fitted to it' });
    else await stage.say('Your table: 100 × 60 cm, already picked', 'Start from the physical table; the place is fitted to it');
    await stage.act(f.getByLabel('Place', { exact: true }), 'The place: Chalmers, as coordinates', { how: 'fill', value: opts.place });
    await sleep(1200);
    const scaleChip = f.locator('.wz-chip', { hasText: /1\s*:\s*1\s*250/ }).first();
    if (await scaleChip.isVisible().catch(() => false)) await stage.act(scaleChip, 'Scale 1 : 1 250', { sub: 'The table shows 1 250 × 750 m' });
    else await stage.act(f.getByLabel(/^Scale/).first(), 'Scale 1 : 1 250', { how: 'fill', value: '1250', sub: 'The table shows 1 250 × 750 m' });
    await stage.act(f.getByLabel('Name'), 'Name the table', { how: 'fill', value: 'Mac run table' });
    await shot('01-new-table');
    await stage.act(f.getByRole('button', { name: 'Create the table' }), 'Create the table');
    await until(async () => state.opened || state.openError, 'the new table to open', 90_000);
    if (state.openError) throw new Error(state.openError);
    const json = site();
    check('New table: 100 × 60 cm table showing 1 250 × 750 m', json.table?.width_cm === 100 && Math.round(json.extent?.width_m) === 1250, JSON.stringify({ table: json.table, extent: json.extent }).slice(0, 200));
  });

  await counted('One-drop data', async () => {
    const f = ed();
    await f.locator('.wz h2', { hasText: 'Data' }).waitFor({ timeout: 60_000 });
    const files = ['buildings.geojson', 'trees.csv', 'streets.geojson', 'overlay.png', 'sounds/robin.wav'].map((n) => path.join(kit, n)).filter((p) => fs.existsSync(p));
    await stage.act(f.getByLabel('Files for the table'), `Drop ${files.length} files at once`, { how: 'files', value: files, sub: files.map((p) => path.basename(p)).join(', ') });
    const bring = f.getByRole('button', { name: /^Bring in \d+ files?$/ });
    await bring.waitFor({ timeout: 60_000 });
    await shot('02-drop-sorted');
    check('One drop: every file sorted', (await f.locator('.wz-sort tr[data-file]').count()) === files.length);
    await stage.act(bring, 'Bring them all in', { sub: 'Each file goes to its slot: buildings, trees, streets, a picture, a sound' });
    await f.locator('.wz-drop-done').waitFor({ timeout: 180_000 });
    await shot('03-drop-done');
    await stage.act(f.getByRole('button', { name: 'Next' }), 'Next: Start from…');
    const starter = f.locator('.wz-starter[data-starter="climate"]');
    await stage.act(starter, 'Start from Climate');
    await f.locator('.wz-starter[data-starter="climate"][aria-checked="true"]').waitFor({ timeout: 30_000 });
    await stage.act(f.getByRole('button', { name: 'Open the editor' }), 'Open the editor');
    await f.locator('.ed-left-panel .tt').waitFor({ timeout: 60_000 });
    await shot('04-editor');
  });

  let added = [];
  await counted('New layer, several at once', async () => {
    const f = ed();
    const before = Object.keys(site().layers ?? {});
    await stage.act(f.locator('.ed-tab[data-tab="insert"]'), 'Insert');
    await stage.act(f.locator('.ed-ribbon [data-command="layer.new"]'), 'New layer');
    const ticks = f.locator('dialog.lg-gallery .lg-card:not(.is-disabled):not(:has(.is-added)) .lg-tick');
    await ticks.first().waitFor({ timeout: 30_000 });
    const names = [];
    for (let i = 0; i < 3 && i < (await ticks.count()); i++) {
      const card = ticks.nth(i).locator('xpath=..');
      const title = (await card.locator('.lg-name').first().textContent().catch(() => '')).trim();
      names.push(title);
      await stage.act(ticks.nth(i), `Tick ${title}`, { sub: 'Tick several, then add them in one go, in the order ticked' });
    }
    await shot('05-new-layer-ticked');
    await stage.act(f.locator('.lg-add-ticked'), `Add ${names.length} layers`);
    await until(async () => Object.keys(site().layers ?? {}).length >= before.length + names.length, 'the new layers in site.json');
    added = Object.keys(site().layers ?? {}).filter((id) => !before.includes(id));
    check('New layer: one Add made every ticked layer', added.length === names.length, `${added.join(', ')} for ${names.join(', ')}`);
    await sleep(1500);
    await shot('06-new-layers-added');
  });

  await counted('Several layers, one Format pane', async () => {
    const f = ed();
    const [a, b] = added.length >= 2 ? added : Object.keys(site().layers ?? {}).slice(-2);
    await stage.act(f.locator(`.tt-row[data-ref="${a}"]`).first(), 'Pick one layer');
    await stage.act(f.locator(`.tt-row[data-ref="${b}"]`).first(), 'and another, with ⌘', { modifiers: [mod] });
    await f.locator(`.tt-row[data-ref="${b}"][aria-selected="true"]`).first().waitFor({ timeout: 10_000 });
    await shot('07-two-picked');
    const credit = f.locator('.ed-inspector').getByLabel('Credit').first();
    await stage.act(credit, 'Credit both at once', { how: 'fill', value: 'Mac run test', sub: 'A field they differ in says Mixed; a change sets every one' });
    await until(async () => [a, b].every((id) => site().layers?.[id]?.card?.credit === 'Mac run test'), 'the credit on both layers');
    check('Format: one change set both layers', true, `${a}, ${b}`);
    await shot('08-two-credited');
  });

  await counted('Table styles', async () => {
    const f = ed();
    await stage.act(f.locator('.ed-tab[data-tab="design"]'), 'Design');
    const styles = f.locator('.ed-style[data-style]');
    await styles.first().waitFor({ timeout: 15_000 });
    const ids = await styles.evaluateAll((all) => all.map((s) => s.dataset.style));
    if (ids.length > 1) await stage.act(styles.nth(1), `Hover ${ids[1]}: the map previews it`, { how: 'hover' });
    await sleep(1200);
    await shot('09-style-preview');
    const pick = ids[Math.min(2, ids.length - 1)];
    await stage.act(styles.nth(ids.indexOf(pick)), `Pick the ${pick} style`, { sub: 'Every look follows the table style unless changed by hand' });
    await until(async () => site().palette?.set === pick, `palette.set ${pick} in site.json`, 15_000);
    const glow = f.locator('select.ed-variant[data-variant="glow"]');
    if (await glow.isVisible().catch(() => false)) {
      const values = await glow.locator('option').evaluateAll((o) => o.map((x) => x.value));
      await stage.act(glow, 'Variant: more glow', { how: 'select', value: values[values.length - 1] });
    }
    check('Table styles: the style is saved', site().palette?.set === pick, pick);
    await sleep(1200);
    await shot('10-style-picked');
  });

  await counted('The table row', async () => {
    const f = ed();
    await stage.act(f.locator('.tt-table[data-context="table"]'), 'The table is the top row', { sub: 'Its place, room, opening and sound, in the Format pane' });
    for (const tab of ['place', 'room', 'opening', 'sound']) {
      await stage.act(f.locator(`.ed-inspector .fp-tab[data-tab="${tab}"]`), `The ${tab[0].toUpperCase()}${tab.slice(1)} tab`);
      await sleep(600);
      await shot(`11-table-${tab}`);
    }
    check('Table row: no Table size and place dialog', (await f.locator('dialog.is-place').count()) === 0);
  });

  result.errors = stage.errorsSince(0);
  result.video = await stage.close();
  await host.stop();
  return result;
}

module.exports = { compareSide, epcCard, flows, privateNames, slug, tauriShim, SHIM, attempt };
