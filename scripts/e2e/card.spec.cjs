// A picked feature's card on the controller (#1045): Tap to read with a headline and a comparison.
const { test, assert, until, controller } = require('./studio.cjs');

test.use({ setup: 'card' });

test('a tapped building opens a short card: its class big in its colour, its energy use on a strip (#1045)', async ({ studio }) => {
  const { tv, press } = await controller(studio);
  await press('Energy classes', true);
  const card = tv.locator('.entity-set[data-set="tap"]');
  await card.locator('.entity-hint').waitFor();
  // Nothing picked: no badge and no strip, only the hint and the list.
  assert.equal(await card.locator('.entity-badge').isVisible(), false);

  // Read only, it is picked on the table alone: no list beside it (#1045).
  assert.equal(await card.locator('.entity-list').count(), 0);
  // A tap on the table picks for every surface; here the pick is sent as the table sends it.
  const table = await studio.join('dev');
  const pick = (id) => table.request('layer.select', { layer: 'epc', set: 'tap', id });
  await pick('1');
  await card.locator('.entity-badge').waitFor();
  assert.equal(await card.locator('.entity-name').textContent(), 'Sample street 1');
  assert.equal(await card.locator('.entity-badge-value').textContent(), 'A');
  assert.equal(await card.locator('.entity-badge-label').textContent(), 'Energy class');
  // The badge has the class's colour on the table, not the accent.
  const colour = await card.locator('.entity-badge').evaluate((b) => getComputedStyle(b).backgroundColor);
  assert.notEqual(colour, 'rgba(0, 0, 0, 0)');
  // The energy use is set against the others; the headline and the compared number are not repeated as facts.
  const compare = card.locator('.entity-compare');
  assert.equal(await compare.count(), 1);
  assert.match(await compare.locator('.entity-compare-value').textContent(), /kWh\/m²/);
  assert.match(await compare.locator('.entity-compare-words').textContent(), /on the table/);
  const terms = await card.locator('.entity-facts dt').allTextContents();
  assert.deepEqual(terms, ['Built', 'Heated area', 'Type']);
  // A year reads as a year.
  assert.match(await card.locator('.entity-facts dd').first().textContent(), /^\d{4}$/);

  // Another pick changes the card: a worse class, further along the strip.
  const firstAt = await compare.locator('.entity-strip-dot').evaluate((d) => d.style.getPropertyValue('--at'));
  await pick('2');
  await until(async () => (await card.locator('.entity-badge-value').textContent()) !== 'A', 'the card follows the pick');
  const secondAt = await compare.locator('.entity-strip-dot').evaluate((d) => d.style.getPropertyValue('--at'));
  assert.ok(parseFloat(secondAt) > parseFloat(firstAt), `${secondAt} is further along than ${firstAt}`);
  await tv.waitForTimeout(800);
  await studio.shot(card, '1045-epc-card');
  await studio.shot(tv, '1045-epc-controller');
});

test('a mouse click on the projected table picks the building under it (#1079)', async ({ studio }) => {
  const { tv, press } = await controller(studio);
  const table = await studio.open('/table?intro=0', { width: 1500, height: 800 });
  await press('Energy classes', true);
  const card = tv.locator('.entity-set[data-set="tap"]');
  await card.locator('.entity-hint').waitFor();
  // Somewhere on the table is a building with a certificate; a plain click finds one.
  let hit = false;
  for (let y = 150; y < 700 && !hit; y += 60) {
    for (let x = 150; x < 1400 && !hit; x += 60) {
      await table.mouse.click(x, y);
      hit = await card.locator('.entity-badge').isVisible();
    }
  }
  assert.ok(hit, 'a click on the table should pick a building');
  await card.locator('.entity-name').waitFor();
});

test('a reveal is one card on the controller, its layers short rows inside it (#1088)', async ({ studio }) => {
  const dev = await studio.join('dev');
  const { id } = await dev.request('group.make', { kind: 'reveal', members: ['epc', 'wind'] });
  await dev.request('group.activate', { group: id, active: true });
  const tv = await studio.open('/tv', { width: 1920, height: 1080 });
  const rows = tv.locator('.layer-card.in-reveal');
  await until(async () => (await rows.count()) === 2, 'the reveal holds its two layers');
  // One card on its own: the reveal's. The welcome steps aside, as for any open layer.
  const cards = tv.locator('.open-layers > .layer-card:not([hidden]):not(.is-alongside)');
  assert.equal(await cards.count(), 1);
  assert.equal(await tv.locator('.layer-welcome').isVisible(), false, 'the welcome is hidden while the reveal is open');
  // The layers inside have no Close, picture or legend of their own.
  for (const part of ['.layer-close', '.layer-hero', '.stage-legend']) assert.equal(await rows.locator(part).filter({ visible: true }).count(), 0, `${part} stays away inside the reveal`);
  await studio.shot(tv, 'controller/1088-reveal-card');
});

test('Sunlight fits the controller without a scroll (#1089)', async ({ studio }) => {
  const dev = await studio.join('dev');
  await dev.request('layer.activate', { layer: 'sketch', active: false });
  await dev.request('layer.activate', { layer: 'sunlight', active: true });
  const tv = await studio.open('/tv', { width: 1920, height: 1080 });
  await tv.locator('.sun-hero').waitFor();
  const box = tv.locator('.open-layers');
  await until(async () => box.evaluate((b) => b.scrollHeight <= b.clientHeight + 1), 'Sunlight’s card fits');
  await studio.shot(tv, 'controller/1089-sunlight-fits');
});
