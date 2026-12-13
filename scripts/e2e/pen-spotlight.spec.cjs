// An Apple Pencil on the phones' map (#1016) and the Spotlight (#1018): a pen draws with its
// pressure while fingers only move the map, and one light goes where a phone or the controller points.
const { test, assert, controller, devSurface, layerCard, phoneJoined, until } = require('./studio.cjs');

test.use({ setup: 'spotlight' });

/** Every tool input a page sends to the host, read off its WebSocket. */
async function toolInputs(page) {
  const sent = [];
  await page.routeWebSocket(/\/ws/, (ws) => {
    const server = ws.connectToServer();
    ws.onMessage((message) => {
      if (typeof message === 'string') {
        const parsed = JSON.parse(message);
        if (parsed.m === 'tool.input') sent.push(parsed.p);
      }
      server.send(message);
    });
    server.onMessage((message) => ws.send(message));
  });
  return sent;
}

/** A layer's settings as the host has them now. */
async function paramsOf(studio, layer) {
  const surface = await studio.join('tv');
  const state = surface.state;
  surface.close();
  return state.layers[layer]?.params ?? {};
}

test.describe('pen and spotlight', () => {
  test('a pen draws with its pressure and fingers only move the map (#1016)', async ({ studio }) => {
    await controller(studio);
    const phone = await studio.open('about:blank', { width: 820, height: 1180 }, { goto: false });
    const sent = await toolInputs(phone);
    await phone.goto(`${studio.base}/phone?c=${studio.code}`);
    await phone.locator('.phone-badge').waitFor();
    await phone.getByRole('button', { name: 'Open Sketch' }).click();
    const card = phone.locator('.layer-card.is-open', { hasText: 'Sketch' });
    await card.getByRole('radio', { name: 'Pen' }).click();
    const pad = card.locator('.tool-map');
    await pad.scrollIntoViewIfNeeded();
    const box = await pad.boundingBox();
    const at = (u, v) => ({ x: box.x + u * box.width, y: box.y + v * box.height });
    // A pen as Safari on an iPad reports it: pointerType "pen" with a pressure (CDP's force).
    const cdp = await phone.context().newCDPSession(phone);
    const pen = (type, u, v, force) => cdp.send('Input.dispatchMouseEvent', { type, ...at(u, v), button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1, pointerType: 'pen', force });
    await pen('mousePressed', 0.2, 0.5, 0.1);
    for (let i = 1; i <= 12; i++) await pen('mouseMoved', 0.2 + i * 0.05, 0.5 + Math.sin(i / 2) * 0.1, Math.min(1, 0.1 + i * 0.08));
    // Before it lifts, the phone shows the line thin to thick.
    const widths = await card.locator('.tool-map polyline').evaluateAll((lines) => lines.map((l) => Number(l.getAttribute('stroke-width'))));
    assert.ok(widths.length > 1 && Math.max(...widths) > Math.min(...widths) * 1.5, `the preview grows thicker: ${widths}`);
    await studio.shot(phone, 'pen-preview');
    await pen('mouseReleased', 0.8, 0.5, 0);
    await until(() => sent.length === 1, 'the pen stroke to reach the host');
    // The host takes the pressure with the line.
    await card.getByText('Sent to the table.').waitFor();
    const stroke = sent[0];
    assert.equal(stroke.tool, 'pen');
    assert.equal(stroke.pressure?.length, stroke.geometry.coordinates.length, 'one pressure per position');
    assert.ok(stroke.pressure.at(-1) > stroke.pressure[0], `pressed harder towards the end: ${stroke.pressure}`);

    // A pen has been seen: a finger now moves the map and draws nothing, so a palm leaves no marks.
    const viewBox = () => pad.getAttribute('viewBox');
    await phone.getByRole('button', { name: 'Fit table' }).click();
    const before = await viewBox();
    const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([u, v], id) => ({ ...at(u, v), id })) });
    await touch('touchStart', [[0.5, 0.5]]);
    for (let i = 1; i <= 6; i++) await touch('touchMove', [[0.5 + i * 0.03, 0.5]]);
    await touch('touchEnd', []);
    await until(async () => (await viewBox()) !== before, 'one finger to pan the map');
    await phone.waitForTimeout(300);
    assert.equal(sent.length, 1, 'the finger drew nothing');
    await card.getByText('Draw with the pen').waitFor();
  });

  test('a phone and the controller move one spotlight over the open layer (#1018)', async ({ studio }) => {
    const { tv, press } = await controller(studio);
    const { dev, table } = await devSurface(studio);
    await press('Wind', true);
    const { phone, openApp } = await phoneJoined(studio);
    await openApp('Spotlight');
    const card = layerCard(phone, 'Spotlight');
    // It is on at rest, so the phone goes straight to its map.
    const pad = card.locator('.tool-map');
    await pad.waitFor();
    await dev.waitForTimeout(800);
    const dark = await table.screenshot();
    await pad.scrollIntoViewIfNeeded();
    const box = await pad.boundingBox();
    await phone.mouse.click(box.x + 0.3 * box.width, box.y + 0.4 * box.height);
    await until(async () => Math.abs(((await paramsOf(studio, 'spotlight')).x ?? 0.5) - 0.3) < 0.05, 'the light to go where the phone pointed');
    await dev.waitForTimeout(800);
    assert.notDeepEqual(await table.screenshot(), dark, 'the table dims around the light');
    await studio.shot(phone, 'spotlight-phone');
    // Wind stays open on the controller: the spotlight runs alongside it.
    await tv.locator('.layer-button[aria-pressed="true"]', { hasText: 'Wind' }).waitFor();

    // The controller drags the light on its small pad, under the open Wind.
    const hero = tv.locator('.layer-open', { hasText: 'Spotlight' }).locator('.mrs-pad canvas');
    await hero.waitFor();
    const h = await hero.boundingBox();
    await tv.mouse.move(h.x + h.width * 0.5, h.y + h.height * 0.5);
    await tv.mouse.down();
    await tv.mouse.move(h.x + h.width * 0.7, h.y + h.height * 0.45, { steps: 5 });
    await tv.mouse.up();
    await until(async () => ((await paramsOf(studio, 'spotlight')).x ?? 0) > 0.5, 'the controller to move the light');
    await studio.shot(tv, 'spotlight-controller');
    if (studio.shots) {
      // The table as the projector shows it, for the docs: the sun study under a light a phone just moved.
      await press('Sunlight', true);
      const projector = await studio.open('/table?intro=0', { width: 1600, height: 960 });
      await projector.locator('canvas').first().waitFor();
      await projector.waitForTimeout(5000);
      await phone.mouse.click(box.x + 0.45 * box.width, box.y + 0.5 * box.height);
      await projector.waitForTimeout(1500);
      await studio.shot(projector, 'spotlight-table');
    }
  });

  test('every control of a tall open column can be reached above the dashboard (#1181)', async ({ studio }) => {
    const { tv, press } = await controller(studio);
    await press('Wind', true);
    // Open every alongside card's settings, so the column is far taller than its share of the screen.
    for (const more of await tv.locator('.layer-open.is-alongside .controls-more > summary').all()) await more.click();
    const dash = await tv.locator('.dash.mrs-dash').boundingBox();
    const sliders = tv.locator('.open-layers .layer-open.is-alongside input[type="range"]');
    assert.ok((await sliders.count()) >= 3, 'the alongside cards show their sliders');
    for (const slider of await sliders.all()) {
      await slider.scrollIntoViewIfNeeded();
      const box = await slider.boundingBox();
      assert.ok(box && box.y + box.height <= dash.y, `a slider at ${box?.y} sits under the dashboard at ${dash.y}`);
    }
    await studio.shot(tv, 'controller/1181-tall-column');
  });

  test("Wind's panel fits the developer surface's small dashboard (#1182)", async ({ studio }) => {
    const { press } = await controller(studio);
    const { dev } = await devSurface(studio);
    await press('Wind', true);
    const panel = dev.locator('.dash .mrs-panel', { hasText: 'm/s' }).first();
    await panel.waitFor();
    await dev.waitForTimeout(1000);
    assert.equal(await dev.locator('.mrs-issues', { hasText: 'wind/panel' }).count(), 0, 'the panel check reports Wind');
    const fits = await panel.locator('.mrs-panel-body').evaluate((body) => body.scrollWidth <= body.clientWidth + 1 && body.scrollHeight <= body.clientHeight + 1);
    assert.ok(fits, "Wind's panel cuts off what it holds");
    await studio.shot(panel, 'dev/1182-wind-panel');
  });
});
