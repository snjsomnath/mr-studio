// Every button on the controller's rail, pressed twice and one after another (#1109): a layer, a
// layer set, a reveal and a slideshow each open on the first press and close on the second, stop
// running on the table when closed, and close when another one opens.
const { test, assert, controller, until } = require('./studio.cjs');

// Isovist asks for a street view once and hears there is no key here: a 404 the browser logs.
test.use({ setup: 'buttons', consoleErrors: false });

test('every rail button opens on one press and closes on the next, and opening another closes it (#1109)', async ({ studio }) => {
  test.setTimeout(600_000);
  const projected = await studio.open('/table?intro=0', { width: 1500, height: 800 });
  await projected.locator('canvas').first().waitFor();
  const { tv } = await controller(studio);
  const rail = tv.locator('.layer-button:not(.action-button)');
  await until(async () => (await rail.count()) >= 6, 'the rail has its buttons');
  const names = await rail.evaluateAll((buttons) => buttons.map((b) => b.querySelector('.layer-button-name')?.textContent.trim() ?? ''));
  for (const kind of ['Drawing', 'Compare', 'Slideshow', 'Wind']) assert.ok(names.includes(kind), `${kind} is on the rail: ${names}`);
  const button = (name) => tv.locator('.layer-button:not(.action-button)', { has: tv.locator('.layer-button-name', { hasText: new RegExp(`^${name}$`) }) });
  const pressed = async (name) => (await button(name).getAttribute('aria-pressed')) === 'true';
  // What the table is drawing: the layers its frames spend time on, as /api/performance has them.
  const running = async () => {
    const report = await (await fetch(`${studio.base}/api/performance`)).json();
    const table = report.windows.find((w) => w.role === 'table');
    return (table?.budget.layers ?? []).filter((layer) => layer.ms >= 0.05).map((layer) => layer.id);
  };
  // Tools that stay beside whatever is open (the sketch pad) are on from the start and left alone.
  const kept = [];
  for (const name of names) if (await pressed(name)) kept.push(name);
  const buttons = names.filter((name) => !kept.includes(name));
  // The map life and the base draw all the time; a button's own layers are the rest.
  const resting = [...(studio.saved().at_rest ?? []), ...(studio.saved().base ?? [])].map((item) => item.ref);

  // Twice: open, then closed and no longer drawn.
  for (const name of buttons) {
    await button(name).click();
    await until(() => pressed(name), `${name} opens on the first press`);
    await tv.waitForTimeout(3000);
    const drawn = (await running()).filter((id) => !resting.includes(id));
    await button(name).click();
    await until(async () => !(await pressed(name)), `${name} closes on the second press`);
    await until(async () => !(await running()).some((id) => drawn.includes(id)), `${name} stops drawing on the table (${drawn})`, 20_000);
  }

  // One after another: the one before closes.
  let before = null;
  for (const name of [...buttons, buttons[0]]) {
    await button(name).click();
    await until(() => pressed(name), `${name} opens`);
    if (before) await until(async () => !(await pressed(before)), `${before} closes when ${name} opens`);
    before = name;
  }
  // The colour of the button before fades out.
  await tv.waitForTimeout(800);
  await studio.shot(tv, 'controller/1109-buttons');
  await button(before).click();
  await until(async () => !(await pressed(before)), 'the last one closes');
});
