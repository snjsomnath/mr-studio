// A layer set on the controller (#1126, #1127): its supporting layers are switches in its card, a
// magnifier that starts off comes on from there with its glass, and the card shows one legend.
const { test, assert, controller, devSurface } = require('./studio.cjs');

test.use({ setup: 'set' });

test.describe('layer set', () => {
  test('a magnifier in a set starts off and is switched on from the set\'s card (#1126)', async ({ studio }) => {
    await devSurface(studio);
    const { tv, press } = await controller(studio);
    // A slow controller, as CI's runner: there the drawing's legend was made small, and showed twice (#1126).
    const cdp = await tv.context().newCDPSession(tv);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 8 });
    await press('Drawing', true);
    const row = tv.locator('.set-member', { hasText: 'Magnifier' });
    await row.waitFor();
    const toggle = row.locator(':scope > .control input.switch');
    assert.equal(await toggle.isChecked(), false, 'the magnifier starts off');
    assert.equal(await row.locator('.layer-hero').isVisible(), false, 'no glass while it is off');
    // The drawing's picture shows, on black as the table shows it (#1127).
    await tv.locator('.set-main .mrs-plan.is-on-black').waitFor();
    // Back and Next only: the phases come one at a time, as a guide shows them (#1129).
    await tv.waitForFunction(() => getComputedStyle(document.querySelector('.set-main .step-button.is-play')).display === 'none');
    // Every phase in, for the picture.
    for (let i = 0; i < 6; i++) await tv.locator('.layer-open:not([hidden]) button[aria-label="Next step"]:visible:enabled').first().click({ timeout: 5000 }).catch(() => {});
    await toggle.click({ force: true });
    await row.locator('.layer-hero .mrs-lens-glass').waitFor();
    assert.equal(await toggle.isChecked(), true);
    // The glass takes the drawing's place on the controller, and the card shows its legend once.
    await tv.locator('.set-main .mrs-plan').waitFor({ state: 'hidden' });
    // One legend once the set's card is laid out: the drawing's own is nested in it, not beside it.
    await tv.waitForFunction(() => [...document.querySelectorAll('.stage-legend')].filter((e) => e.checkVisibility()).length <= 1, null, { timeout: 15000 }).catch(async (error) => {
      const shown = await tv.evaluate(() =>
        [...document.querySelectorAll('.stage-legend')].filter((e) => e.checkVisibility()).map((e) => {
          const chain = [];
          for (let n = e.parentElement; n && n !== document.body; n = n.parentElement) chain.push(`${n.tagName.toLowerCase()}.${[...n.classList].join('.')}${n.dataset.layer ? '#' + n.dataset.layer : ''}`);
          return `${getComputedStyle(e).display} ${e.className} hidden=${e.hidden} :: ${chain.join(' < ')}`;
        })
      );
      throw new Error(`${error.message}\nlegends shown: ${JSON.stringify(shown, null, 1)}`);
    });
    // The drawing's own legend stays away inside the set, even when it is small (#1126).
    assert.equal(await tv.evaluate(() => [...document.querySelectorAll('.set-main .stage-legend')].filter((e) => e.checkVisibility()).length), 0);
    await tv.locator('.set-member .mrs-lens-glass p').waitFor({ state: 'hidden' });
    await tv.waitForTimeout(1500);
    await studio.shot(tv, 'tv-set-magnifier');
    await toggle.click({ force: true });
    await row.locator('.layer-hero').waitFor({ state: 'hidden' });
    // Closed and opened again, the set starts as its places say: the magnifier off.
    await press('Drawing', false);
    await press('Drawing', true);
    await tv.locator('.set-member', { hasText: 'Magnifier' }).waitFor();
    assert.equal(await tv.locator('.set-member > .control input.switch').isChecked(), false);
  });

  test('a drawing with its magnifier is a gallery: one large picture, the glass dragged where it is (#1141)', async ({ studio }) => {
    await devSurface(studio);
    const { tv, press } = await controller(studio);
    await press('Drawing', true);
    const card = tv.locator('.open-layers > .layer-open.is-gallery');
    await card.waitFor();
    const centre = await tv.locator('.open-layers').boundingBox();
    // Off: the whole drawing, nearly as tall as the centre, and one slim row under it.
    const drawing = await card.locator('.set-main .mrs-plan').boundingBox();
    assert.ok(drawing.height > centre.height * 0.6, `the drawing fills the centre (${Math.round(drawing.height)} of ${Math.round(centre.height)} px)`);
    for (const away of ['.controls-more', '.stage-legend', '.layer-how-inline']) {
      assert.equal(await card.locator(away).evaluateAll((all) => all.filter((e) => e.checkVisibility()).length), 0, `${away} stays out of the gallery`);
    }
    const strip = await card.locator('.set-main .step-strip').boundingBox();
    const toggle = card.locator('.set-member > .control input.switch');
    const switchBox = await card.locator('.set-member > .control').boundingBox();
    assert.ok(Math.abs(strip.y + strip.height / 2 - (switchBox.y + switchBox.height / 2)) < 24, 'the steps and the Magnifier switch share one row');
    assert.ok(strip.y > drawing.y + drawing.height - 4, 'the row is under the picture');
    await studio.shot(tv, 'tv-gallery-drawing');
    // On: the glass alone, as large as the centre allows, with no navigator beside it.
    await toggle.click({ force: true });
    const glass = card.locator('.mrs-lens-glass');
    await glass.waitFor();
    await tv.locator('.set-member .mrs-lens-glass p').waitFor({ state: 'hidden' });
    const box = await glass.boundingBox();
    assert.ok(box.height > centre.height * 0.6, `the glass fills the centre (${Math.round(box.height)} of ${Math.round(centre.height)} px)`);
    assert.equal(await card.locator('.mrs-lens-nav').isVisible(), false, 'no navigator: the glass itself is dragged');
    await studio.shot(tv, 'tv-gallery-glass');
    // Dragged to the left, the glass travels right over the table, as a map is dragged.
    const before = (await studio.join('dev')).state.layers.magnifier.params.x;
    await tv.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await tv.mouse.down();
    await tv.mouse.move(box.x + box.width / 2 - box.width / 4, box.y + box.height / 2, { steps: 6 });
    await tv.mouse.up();
    let after = before;
    for (let i = 0; i < 50 && after === before; i++) {
      await tv.waitForTimeout(100);
      after = (await studio.join('dev')).state.layers.magnifier.params.x;
    }
    assert.ok(after > before, `the glass moved right (${before} to ${after})`);
  });

  test('a phase grows in without sending the whole drawing to the graphics card each frame (#1150)', async ({ studio }) => {
    const projected = await studio.open('/table?intro=0', { width: 1280, height: 720 });
    await projected.locator('canvas.maplibregl-canvas').waitFor({ state: 'attached', timeout: 60_000 });
    // Parts moving by role (the sample's routes) are drawn as they move, every frame, so they are still here.
    const remote = await studio.join('dev');
    await remote.request('layer.set', { layer: 'plan-main', params: { motion: 'none' } });
    const { tv, press } = await controller(studio);
    await press('Drawing', true);
    await tv.locator('.set-main .mrs-plan').waitFor();
    await projected.waitForTimeout(2500);
    // Every picture sent to the graphics card from now on, by its width.
    await projected.evaluate(() => {
      window.__uploads = [];
      for (const name of ['texImage2D', 'texSubImage2D']) {
        const original = WebGL2RenderingContext.prototype[name];
        WebGL2RenderingContext.prototype[name] = function (...args) {
          const source = args.find((a) => a && typeof a === 'object' && 'width' in a);
          window.__uploads.push(source ? source.width : 0);
          return original.apply(this, args);
        };
      }
    });
    const before = await projected.screenshot();
    for (let i = 0; i < 2; i++) {
      await tv.locator('.layer-open:not([hidden]) button[aria-label="Next step"]:visible:enabled').first().click({ timeout: 5000 });
      if (i === 1) {
        await projected.waitForTimeout(350);
        await studio.shot(projected, 'table-phase-growing');
      }
      await projected.waitForTimeout(1500);
    }
    const after = await projected.screenshot();
    assert.notDeepEqual(after, before, 'the phases came in on the table');
    // A drawing is 2560 pixels wide: before, each frame of a phase growing sent all of it again.
    const whole = await projected.evaluate(() => window.__uploads.filter((w) => w >= 2048).length);
    assert.ok(whole <= 2, `the whole drawing was sent ${whole} times while two phases grew`);
    remote.close();
  });
});
