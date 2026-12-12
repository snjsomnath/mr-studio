// The table and the core layers: the moving scene, the 3D model and a projector, CoolPaths, Mobility,
// the slideshow, a legend that reveals, and the wind.
const { test, assert, controller, devSurface, layerCard, phoneJoined, scrub, until } = require('./studio.cjs');

// The 3 x 4 matrix of a test projector for a 1500 x 800 image (see docs/contracts/model.md).
const PROJECTOR = [1242.805279, 295.385556, -503.172347, 720252.706881, -99.105566, -449.278568, -1134.560204, 408103.300056, 0.159737, 0.724142, -0.670896, 966.942839];

test.describe('table and layers', () => {
  test('the dev surface draws the scene in site.json, and its map life moves', async ({ studio }) => {
    const { dev, table } = await devSurface(studio);
    const unmoved = async () => {
      const first = await table.screenshot();
      await dev.waitForTimeout(400);
      return first.equals(await table.screenshot());
    };
    // The layers load their data first, so the scene is given a few seconds to start moving.
    let ambient = false;
    for (let i = 0; i < 20 && !ambient; i++) ambient = !(await unmoved());
    assert.ok(ambient, 'the ambient scene should be moving');
    await studio.shot(dev, 'dev-ambient');
  });

  test('the flat map is draped over the lit 3D model, and the lighting switch changes the table', async ({ studio }) => {
    const { dev, table } = await devSurface(studio);
    const { tv, press } = await controller(studio);
    await press('Sunlight', true);
    // The sample site lights the twin, so the flat map is laid over it rather than shown on its own.
    await dev.locator('.table-surface.is-draped canvas.table-model').waitFor();
    await scrub(tv, 15);
    await tv.locator('.sun-hero-clock b', { hasText: '15:00' }).waitFor();
    await dev.waitForTimeout(800);
    const relit = await table.screenshot();
    await studio.shot(dev, 'dev-relit');
    // The lighting switch is one of Sunlight's finer settings. With it off the table is the flat map again.
    await layerCard(tv, 'Sunlight').locator('summary', { hasText: 'More settings' }).click();
    await tv.getByLabel('Light the 3D model').uncheck();
    await dev.locator('.table-surface:not(.is-draped)').waitFor();
    await dev.waitForTimeout(800);
    assert.notDeepEqual(await table.screenshot(), relit, 'relighting should change the table');
  });

  test('a calibrated projector shows the twin, and the controller runs the calibration tool (#594)', async ({ studio }) => {
    const { dev } = await devSurface(studio);
    const { tv } = await controller(studio);
    // The projected table takes up a projector calibration the moment the host has one.
    const projected = await studio.open('/table?intro=0', { width: 1500, height: 800 });
    await projected.locator('canvas.table-model').waitFor();
    await projected.waitForTimeout(1500);
    const flat = await projected.screenshot();
    const remote = await studio.join('dev');
    // A projector above and to the south of the model, looking down at it at an angle.
    const projector = { version: 1, matrix: PROJECTOR, image: { width: 1500, height: 800 }, pairs: [], error_px: 0, camera: {} };
    await remote.request('calibration.set', { projector });
    await projected.locator('.table-surface.is-projector').waitFor();
    await projected.waitForTimeout(1500);
    assert.notDeepEqual(await projected.screenshot(), flat, 'the calibrated table should show the twin through the projector');
    await studio.shot(projected, 'table-projector');
    // The dev surface stays a flat preview.
    assert.equal(await dev.locator('.table-surface.is-projector').count(), 0);

    // Any controller can open the calibration tool on the table. It starts from a dark surface and counts corners.
    // The table shows only the cross; the corner to find and the buttons are on the controller (#594).
    await remote.request('calibration.mode', { active: true });
    const panel = tv.locator('.open-layers .calibration-remote');
    await panel.getByText(/^Point 1 of \d+$/).waitFor();
    assert.equal(await projected.locator('.calibration-remote').count(), 0, 'the table should show no calibration panel');
    await projected.mouse.click(300, 200);
    await panel.getByText('1 of at least 6 points placed.').waitFor();
    // The controller's arrows nudge the cross on the table.
    const cross = () => projected.locator('.calibration-marker').evaluate((node) => node.style.transform);
    const placedAt = await cross();
    await panel.getByTitle('Right 10 px').click();
    await projected.waitForFunction((was) => document.querySelector('.calibration-marker').style.transform !== was, placedAt);
    assert.match(await cross(), /translate\(310px, 200px\)/);
    await panel.getByRole('button', { name: 'Next', exact: true }).click();
    await panel.getByText(/^Point 2 of \d+$/).waitFor();
    // A tap on the plan away from the listed points adds one of your own, and goes to it (#934).
    const count = Number((await panel.locator('.cp-title').textContent()).match(/of (\d+)$/)[1]);
    const plan = panel.locator('.cp-plan');
    const box = await plan.boundingBox();
    for (const [u, v] of [[0.3, 0.35], [0.62, 0.62], [0.45, 0.2], [0.2, 0.7]]) {
      await plan.click({ position: { x: box.width * u, y: box.height * v } });
      await projected.waitForTimeout(300);
      if ((await panel.locator('.cp-title').textContent()) === `Point ${count + 1} of ${count + 1}`) break;
    }
    await panel.getByText(`Point ${count + 1} of ${count + 1}`).waitFor();
    await panel.getByText(/^Your point/).waitFor();
    await studio.shot(tv, 'controller-own-point');
    await panel.getByRole('button', { name: '2', exact: true }).click();
    await panel.getByText(/^Point 2 of \d+$/).waitFor();
    await studio.shot(projected, 'table-calibrating');
    await studio.shot(tv, 'controller-calibrating');
    await projected.keyboard.press('Escape');
    await panel.waitFor({ state: 'hidden' });
    await projected.locator('.table-surface.is-projector:not(.is-calibrating)').waitFor({ timeout: 90_000 });
    assert.equal(await projected.locator('.calibration').count(), 0);
    // The dev surface opened its preview of the tool too.
    await remote.request('calibration.mode', { active: false });
    await dev.locator('.calibration').waitFor({ state: 'detached' });

    // Clearing the calibration brings the flat table back.
    await remote.request('calibration.set', { projector: null });
    await projected.locator('.table-surface:not(.is-projector)').waitFor();
    remote.close();
  });

  test('a fit that cannot be a projector is shown but not kept, and Save is off (#1135)', async ({ studio }) => {
    const projected = await studio.open('/table?intro=0', { width: 1500, height: 800 });
    await projected.locator('canvas.table-model').waitFor();
    const remote = await studio.join('dev');
    const { tv } = await controller(studio);
    await remote.request('calibration.mode', { active: true });
    const panel = tv.locator('.open-layers .calibration-remote');
    await panel.getByText(/^Point 1 of \d+$/).waitFor();
    // Each point placed where the flat, straight-down view puts it: the fit is a camera infinitely
    // far away, as when the twin's heights do not match the model (Lindholmen, 2026-12-10).
    for (let i = 0; i < 8; i++) {
      await remote.request('calibration.command', { action: 'nudge', dx: 0, dy: 0 });
      await remote.request('calibration.command', { action: 'next' });
      await projected.waitForTimeout(150);
    }
    await panel.locator('.cp-status.is-problem').getByText(/cannot be right, so it is not kept or saved/).waitFor();
    const status = await panel.locator('.cp-status').textContent();
    assert.match(status, /different heights/, status);
    assert.equal(await panel.getByRole('button', { name: 'Save', exact: true }).isDisabled(), true, 'Save should be off');
    await studio.shot(tv, 'controller-calibration-refused');
    await projected.waitForTimeout(2500);
    assert.equal((await remote.request('calibration.get')).projector, null, 'a refused fit should not keep itself');
    await remote.request('calibration.mode', { active: false });
    await projected.locator('.calibration').waitFor({ state: 'detached', timeout: 90_000 });
    assert.equal((await remote.request('calibration.get')).projector, null, 'closing should not keep it either');
    remote.close();
  });

  test('a changed calibration keeps itself without Save, and closing keeps it too (#1133)', async ({ studio }) => {
    const projected = await studio.open('/table?intro=0', { width: 1500, height: 800 });
    // What the table page said and how often it loaded, for the report when Stop leaves the tool open (#1153).
    const tableSaid = [];
    let tableLoads = 0;
    projected.on('console', (message) => tableSaid.push(`${message.type()}: ${message.text().slice(0, 200)}`));
    projected.on('pageerror', (error) => tableSaid.push(`error: ${error.message.slice(0, 200)}`));
    projected.on('load', () => tableLoads++);
    await projected.locator('canvas.table-model').waitFor();
    const remote = await studio.join('dev');
    // A saved calibration with seven points, each where the test projector puts it.
    const project = ([x, y, z]) => {
      const p = PROJECTOR;
      const w = p[8] * x + p[9] * y + p[10] * z + p[11];
      return [(p[0] * x + p[1] * y + p[2] * z + p[3]) / w, (p[4] * x + p[5] * y + p[6] * z + p[7]) / w];
    };
    const points = [[-200, -150, 0], [200, -150, 10], [200, 150, 0], [-200, 150, 25], [0, 0, 40], [100, -50, 5], [-120, 60, 15]];
    const pairs = points.map((model, i) => ({ model, image: project(model), label: `Test point ${i + 1}` }));
    const saved_at = '2026-01-01T00:00:00.000Z';
    await remote.request('calibration.set', { projector: { version: 1, matrix: PROJECTOR, image: { width: 1500, height: 800 }, pairs, error_px: 0, camera: {}, saved_at } });
    await projected.locator('.table-surface.is-projector').waitFor();
    const kept = async () => (await remote.request('calibration.get')).projector;

    // Opening and closing without moving a point writes nothing.
    await remote.request('calibration.mode', { active: true });
    await projected.locator('.table-surface.is-calibrating').waitFor({ timeout: 90_000 });
    await projected.waitForTimeout(2500);
    assert.equal((await kept()).saved_at, saved_at, 'only looking should not save');

    // A nudge is kept a moment later, with no Save.
    const { tv } = await controller(studio);
    const panel = tv.locator('.open-layers .calibration-remote');
    await panel.getByText(/^Point \d+ of \d+$/).waitFor();
    await panel.getByTitle('Right 10 px').click();
    await until(async () => (await kept()).saved_at !== saved_at, 'the nudged calibration kept itself', 15_000);
    const first = (await kept()).saved_at;
    await studio.shot(tv, 'controller-calibration-kept');

    // Closing straight after another nudge keeps that one too, as Stop calibrating does on the controller.
    await panel.getByTitle('Right 10 px').click();
    await panel.getByRole('button', { name: 'Stop calibrating' }).click();
    // When Stop does not close the tool, say what both screens show (#1153).
    // The table draws in software here, and bringing the whole scene back after the tool can
    // take it more than half a minute on CI's runner: the same allowance as for opening it.
    await projected
      .locator('.calibration')
      .waitFor({ state: 'detached', timeout: 90_000 })
      .catch(async (error) => {
        const seen = {
          panelHidden: await panel.isHidden(),
          status: await panel.locator('.cp-status').textContent().catch(() => null),
          centre: await tv.locator('.open-layers').getAttribute('class').catch(() => null),
          table: await projected.locator('.table-surface').getAttribute('class').catch(() => null),
          tableUrl: projected.url(),
          tools: await projected.locator('.calibration').evaluateAll((nodes) => nodes.map((n) => `${n.parentElement?.className} > ${n.className} [${[...n.children].map((c) => c.className).join(', ')}] connected=${n.isConnected}`)),
          surfaces: await projected.locator('.table-surface').count(),
          loads: tableLoads,
          said: tableSaid.slice(-12),
        };
        throw new Error(`${error.message}\nStop calibrating left the tool open: ${JSON.stringify(seen)}`);
      });
    await until(async () => (await kept()).saved_at !== first, 'closing kept the last nudge', 15_000);
    assert.ok((await kept()).pairs.length >= 6);

    // Calibrate pressed again straight after Stop stays open: the close is not announced twice (#1153).
    for (let round = 0; round < 3; round++) {
      await remote.request('calibration.mode', { active: true });
      await projected.locator('.calibration').waitFor({ timeout: 90_000 });
      await panel.getByText(/^Point \d+ of \d+$/).waitFor();
      await projected.waitForTimeout(500);
      assert.equal(await projected.locator('.calibration').count(), 1, 'the tool reopened and stayed open');
      await panel.getByRole('button', { name: 'Stop calibrating' }).click();
      await projected.locator('.calibration').waitFor({ state: 'detached', timeout: 90_000 });
    }
    await remote.request('calibration.set', { projector: null });
    remote.close();
  });

  test('a table whose graphics are dropped loads itself again instead of staying blank (#1136)', async ({ studio }) => {
    const projected = await studio.open('/table?intro=0', { width: 1280, height: 720 });
    // Attached, not visible: on a busy runner the map can still be behind the curtain, and its
    // context is there to lose either way.
    const map = projected.locator('canvas.maplibregl-canvas');
    await map.waitFor({ state: 'attached', timeout: 60_000 });
    await projected.waitForTimeout(1000);
    // What the graphics card does when it gives up: every WebGL context of the window is lost.
    const reloaded = projected.waitForEvent('load', { timeout: 15_000 });
    await projected.evaluate(() => {
      for (const canvas of document.querySelectorAll('canvas')) (canvas.getContext('webgl2') ?? canvas.getContext('webgl'))?.getExtension('WEBGL_lose_context')?.loseContext();
    });
    await reloaded;
    await map.waitFor({ state: 'attached', timeout: 60_000 });
    assert.equal(await projected.evaluate(() => !document.querySelector('canvas.maplibregl-canvas').getContext('webgl2')?.isContextLost()), true, 'the map draws again');
  });

  test('Present › Calibrate starts calibrating on the table in one click, and stops it again (#935)', async ({ studio }) => {
    const projected = await studio.open('/table?intro=0', { width: 1500, height: 800 });
    await projected.locator('canvas.table-model').waitFor();
    const editor = await studio.open('/edit', { width: 1440, height: 900 });
    await editor.locator('.tt-row').first().waitFor();
    await editor.getByRole('tab', { name: 'Present' }).click();
    const calibrate = editor.locator('.ed-ribbon [data-command="present.calibrate"]');
    await calibrate.click();
    await projected.locator('.table-surface.is-calibrating').waitFor({ timeout: 90_000 });
    await editor.locator('.dt-guide .calibration-remote').getByText(/^Point 1 of \d+$/).waitFor({ timeout: 90_000 });
    // The editor draws its map and the guide in software here, so it is given time to follow.
    await calibrate
      .filter({ hasText: 'Stop calibrating' })
      .waitFor({ timeout: 90_000 })
      .catch(async (error) => {
        // Only CI has shown this, so say what both screens held when it gave up.
        const seen = {
          button: await calibrate.textContent().catch((e) => String(e)),
          guide: await editor.locator('.dt-guide').textContent().catch((e) => String(e)),
          table: await projected.locator('.table-surface').getAttribute('class').catch((e) => String(e)),
          tool: await projected.locator('.calibration').count().catch((e) => String(e)),
        };
        throw new Error(`${error.message}\nThe Calibrate button never said Stop calibrating: ${JSON.stringify(seen)}`);
      });
    // Stopped on the table (Esc), the button follows.
    await projected.keyboard.press('Escape');
    await projected.locator('.table-surface:not(.is-calibrating)').waitFor({ timeout: 90_000 });
    await calibrate.filter({ hasText: /^Calibrate$/ }).waitFor({ timeout: 90_000 });
  });

  test('Cool paths draws the walks, compares their heat, and a phone asks for another walk (#196, #76)', async ({ studio }) => {
    const { dev, table } = await devSurface(studio);
    const { tv, press } = await controller(studio);
    const { phone, openApp } = await phoneJoined(studio);
    await dev.waitForTimeout(500);
    const off = await table.screenshot();
    await press('Cool paths', true);
    const cool = layerCard(tv, 'Cool paths');
    // A layer's own panel sits on the dashboard canvas; its controls stay in its card.
    const coolPanel = tv.locator('[data-panel="coolpaths/walks"]');
    await coolPanel.getByText(/less heat|already the coolest/).waitFor();
    // Its drawing starts under its title, never over it (#137).
    const [coolTitle, coolBody] = await Promise.all([coolPanel.locator('.mrs-panel-title').boundingBox(), coolPanel.locator('.coolpaths-verdict').boundingBox()]);
    assert.ok(coolBody.y >= coolTitle.y + coolTitle.height, 'the walks sit under the panel title');
    await dev.waitForTimeout(500);
    const walk = await table.screenshot();
    assert.notDeepEqual(walk, off, 'the network and routes should be drawn');
    assert.match(await coolPanel.locator('[data-route="shortest"][data-fact="length"]').textContent(), /^\d+\sm$/);
    // The demo's comparison: mean PET and heat exposure for each walk.
    assert.match(await coolPanel.locator('[data-route="shortest"][data-fact="pet"]').textContent(), /^\d+\.\d\s°C PET$/);
    assert.match(await coolPanel.locator('[data-route="shortest"][data-fact="heat"]').textContent(), /^\d+\.\dk °C·m heat$/);
    await studio.shot(dev, 'dev-coolpaths');
    // Its hero is the time of day, and says what the coolest walk saves (#76).
    await cool.locator('.mrs-hero-fact', { hasText: /% less heat|is the shortest/ }).waitFor();
    // Its main action is one large button at the top of its stage (#76).
    assert.equal(await cool.locator('.controls-primary button.action', { hasText: 'Try another walk' }).count(), 1);
    await studio.shot(tv, 'tv-coolpaths');
    // A phone may ask for another walk, and the table answers with a different one.
    // Its button sits under the map, beside the walk it changes.
    await openApp('Cool paths');
    await phone.getByRole('tab', { name: 'Map' }).click();
    await phone.getByRole('button', { name: 'Try another walk' }).click();
    await dev.waitForTimeout(800);
    assert.notDeepEqual(await table.screenshot(), walk, 'another walk should be drawn');
  });

  test('Cool paths: with no detour the shortest walk is the coolest, and at night there is no sun to avoid', async ({ studio }) => {
    // The table draws the layer and works out what the controller shows.
    await devSurface(studio);
    const { tv, press } = await controller(studio);
    await press('Cool paths', true);
    const cool = layerCard(tv, 'Cool paths');
    const coolPanel = tv.locator('[data-panel="coolpaths/walks"]');
    await coolPanel.getByText(/less heat|already the coolest/).waitFor();
    await cool.getByLabel('Longest detour').fill('0');
    await coolPanel.getByText('the shortest walk is already the coolest').waitFor();
    // The time is set on the hero (#76): Home is midnight, and → moves a quarter of an hour.
    await cool.getByRole('slider', { name: 'Time of day' }).focus();
    await tv.keyboard.press('Home');
    for (let i = 0; i < 4; i++) await tv.keyboard.press('ArrowRight');
    await cool.locator('.mrs-hero-readout b', { hasText: '01:00' }).waitFor();
    await cool.locator('.mrs-hero-fact', { hasText: 'is down' }).waitFor();
    await coolPanel.getByText(/the sun is down/).waitFor();
    await coolPanel.getByText(/estimated PET/).waitFor();
  });

  test('Mobility plays the trips over time, paused and scrubbed on its hero (#76)', async ({ studio }) => {
    const { dev, table } = await devSurface(studio);
    const { tv, press } = await controller(studio);
    await press('Mobility', true);
    const moving = layerCard(tv, 'Mobility');
    const movingPanel = tv.locator('[data-panel="mobility/panel"]');
    await movingPanel.getByText(/of 60 arrived/).first().waitFor();
    await moving.getByRole('button', { name: 'Pause' }).click();
    await moving.getByRole('button', { name: 'Play' }).waitFor();
    const tripsClock = moving.getByRole('slider', { name: 'Time of the trips' });
    await tripsClock.focus();
    await tv.keyboard.press('Home');
    await movingPanel.getByText('0 of 60 arrived').first().waitFor();
    await moving.locator('.mrs-hero-readout b', { hasText: /^0:00min$/ }).waitFor();
    await dev.waitForTimeout(500);
    const start = await table.screenshot();
    await studio.shot(dev, 'dev-mobility');
    await tripsClock.focus();
    await tv.keyboard.press('End');
    await moving.locator('.mrs-hero-fact', { hasText: '60 of 60' }).first().waitFor();
    await studio.shot(tv, 'tv-mobility');
    await movingPanel.getByText('60 of 60 arrived').nth(1).waitFor();
    await dev.waitForTimeout(500);
    assert.notDeepEqual(await table.screenshot(), start, 'travellers should move with the time');
  });

  test('a slideshow steps through layers with ◀ ▶ and the arrow keys, and loops (#43, #76)', async ({ studio }) => {
    const { tv, press } = await controller(studio);
    await press('Slideshow', true);
    const strip = tv.locator('.layer-open[data-layer="slideshow"] .step-strip');
    await strip.locator('.step-count', { hasText: '1 of 2' }).waitFor();
    await strip.locator('.step-title', { hasText: 'Morning shadows' }).waitFor();
    await strip.locator('.step-source', { hasText: 'NOAA' }).waitFor();
    // The slide's sun study is the slideshow's own: it is not a second open layer.
    assert.equal(await tv.locator('.layer-open:not([hidden])', { hasText: 'Shadows at any moment' }).count(), 0);
    await studio.shot(tv, 'tv-slideshow');
    await strip.getByRole('button', { name: 'Next step' }).click();
    await strip.locator('.step-count', { hasText: '2 of 2' }).waitFor();
    await strip.locator('.step-title', { hasText: 'Wind' }).waitFor();
    await tv.keyboard.press('ArrowLeft');
    await strip.locator('.step-count', { hasText: '1 of 2' }).waitFor();
    await tv.keyboard.press('ArrowRight');
    await strip.locator('.step-count', { hasText: '2 of 2' }).waitFor();
    // It loops: Next on the last step is the first again.
    await tv.keyboard.press('ArrowRight');
    await strip.locator('.step-count', { hasText: '1 of 2' }).waitFor();
    // The Wind is also on the controller (one layer, reused): while its slide is on show its button is
    // marked, and opening it from there takes it out of the slideshow, which closes (#1028).
    await tv.keyboard.press('ArrowRight');
    await strip.locator('.step-count', { hasText: '2 of 2' }).waitFor();
    await tv.locator('.layer-button.is-shown', { hasText: 'Wind' }).waitFor();
    await tv.locator('.layer-button.is-shown', { hasText: 'Wind' }).click();
    await tv.locator('.layer-button[aria-pressed="true"]', { hasText: 'Wind' }).waitFor();
    await tv.locator('.layer-button[aria-pressed="false"]', { hasText: 'Slideshow' }).waitFor();
  });

  test('the legend zone reveals one use at a time, the rest faint (#76)', async ({ studio }) => {
    // The table draws the layer and works out what the controller shows.
    await devSurface(studio);
    const { tv, press } = await controller(studio);
    await press('Building uses', true);
    const uses = tv.locator('.layer-open[data-layer="uses"]');
    const legendRows = uses.locator('.stage-legend .legend-row');
    await legendRows.nth(3).waitFor();
    assert.equal(await legendRows.count(), 4);
    assert.equal(await uses.locator('.legend-row.is-waiting, .legend-row.is-current').count(), 0, 'the overview shows every use');
    await uses.locator('.step-count', { hasText: '0 of 4 shown' }).waitFor();
    await uses.getByRole('button', { name: 'Next step' }).click();
    await uses.locator('.legend-row.is-current').waitFor();
    assert.equal(await uses.locator('.legend-row.is-waiting').count(), 3);
    // The legend names the reveal, so the strip's row of names steps aside.
    assert.equal(await uses.locator('.step-subs').isVisible(), false);
    // The map's settings are the author's, behind More settings: the stage is the legend and the steps.
    assert.equal(await uses.getByLabel('Colour by', { exact: true }).isVisible(), false);
    await uses.getByRole('button', { name: 'Next step' }).click();
    await uses.locator('.step-count', { hasText: '2 of 4 shown' }).waitFor();
    assert.equal(await uses.locator('.legend-row.is-waiting').count(), 2);
    await studio.shot(tv, 'tv-legend');
  });

  test('the wind settles while it streams, its tracers move, and its hero sets speed and direction (#590)', async ({ studio }) => {
    const { dev, table } = await devSurface(studio);
    const { tv, press } = await controller(studio);
    await dev.waitForTimeout(500);
    const calm = await table.screenshot();
    await press('Wind', true);
    await tv.getByText(/Settling, \d+%|Steady/).waitFor({ timeout: 60_000 });
    await dev.getByText(/Fastest spot [\d.]+ m\/s/).waitFor({ timeout: 120_000 });
    const windy = await table.screenshot();
    assert.notDeepEqual(windy, calm, 'wind should draw on the table');
    await dev.waitForTimeout(300);
    assert.notDeepEqual(await table.screenshot(), windy, 'tracers should keep moving');
    // On the controller the wind is set on its hero (#76): the band at its foot is the speed, the dial the direction.
    const windHero = tv.locator('.wind-hero');
    await windHero.getByRole('slider', { name: 'Speed of the wind' }).focus();
    await tv.keyboard.press('PageUp');
    // The dev page draws the wind, the traffic and the lights in software here, and runs well behind:
    // its checks wait longer. "10 m/s" alone also names a colour range, so the dashboard's reading is the one.
    const slow = { timeout: 120_000 };
    await dev.locator('.mrs-dash').getByText('10 m/s', { exact: true }).waitFor(slow);
    await windHero.locator('.wind-hero-readout', { hasText: 'Fresh breeze, from the west' }).waitFor();
    await windHero.getByRole('slider', { name: 'Direction the wind comes from' }).focus();
    await tv.keyboard.press('PageDown');
    await tv.keyboard.press('PageDown');
    await dev.getByText('from the south').waitFor(slow);
    // A tap on the dial turns it there: tapped at the dial's top, the wind comes from the table's top.
    // The dial is drawn anew on every update, so a ring found in one step can be gone by the next and
    // measure 0 × 0, sending the tap to the dial's corner (#590). Where its top is comes from the ring
    // on the page in one go; the place stays the same however often the dial is redrawn.
    const top = await windHero.evaluate((hero) => {
      const box = hero.querySelector('.wind-hero-ring').getBoundingClientRect();
      return { x: box.left + box.width / 2, y: box.top + 2 };
    });
    await tv.mouse.click(top.x, top.y);
    await windHero.locator('.wind-hero-dial[aria-valuenow="0"]').waitFor();
    await dev.getByText('from the north').waitFor(slow);
    await studio.shot(tv, 'tv-wind');
  });

  test('the wind\'s speed map holds still, and ribbons come back', async ({ studio }) => {
    const { dev, table } = await devSurface(studio);
    const { tv, press } = await controller(studio);
    await press('Wind', true);
    await dev.getByText(/Fastest spot [\d.]+ m\/s/).waitFor({ timeout: 120_000 });
    await tv.getByRole('radio', { name: 'Speed map' }).click();
    await dev.waitForTimeout(500);
    const still = await table.screenshot();
    await dev.waitForTimeout(100);
    await studio.shot(dev, 'dev-wind');
    await tv.getByRole('radio', { name: 'Ribbons' }).click();
    await dev.waitForTimeout(1500);
    assert.notDeepEqual(await table.screenshot(), still, 'ribbons should come back');
    await studio.shot(dev, 'dev-wind-ribbons');
  });
});
