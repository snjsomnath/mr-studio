// Pictures for the Help pages (#1082): the port's editor as the guide describes it. With E2E_SHOTS set
// they are kept (scripts/docs-pictures.mjs copies them into docs/screenshots); without, the steps
// still check that each place the Help pages show opens.
const { test, assert } = require('./studio.cjs');

test.use({ setup: 'card' });

test('the places the Help pages show: New layer, and a layer of your data in the Format pane (#1082)', async ({ studio }) => {
  const editor = await studio.open('/edit', { width: 1440, height: 900 });
  await editor.locator('.tt-row').first().waitFor();
  // New layer: your data and the questions the table can answer.
  await editor.locator('.ed-tab[data-tab="insert"]').click();
  await editor.locator('.ed-ribbon [data-command="layer.new"]').click();
  await editor.locator('.lg-gallery .lg-card').first().waitFor();
  await editor.waitForTimeout(800);
  await studio.shot(editor, 'docs/new-layer');
  await editor.locator('dialog.lg-gallery .im-dialog-head button[aria-label="Close"]').click();
  // A layer of the table's own data: its settings in four parts, the Look gallery open.
  await editor.locator('.ed-tab[data-tab="home"]').click();
  await editor.locator('.tt-row[data-ref="epc"]').first().click();
  await editor.locator('.ed-inspector').getByRole('tab', { name: /Look/ }).click();
  await editor.waitForTimeout(800);
  // Its legend fits; a card at rest shown alongside is not the legend's doing (#1082).
  assert.doesNotMatch(await editor.locator('.ed-status').innerText().catch(() => ''), /legend does not fit/);
  await studio.shot(editor, 'docs/data-layer');
  await editor.locator('.ed-inspector').getByRole('tab', { name: /Interaction/ }).click();
  await editor.waitForTimeout(500);
  await studio.shot(editor, 'docs/tap-to-read');
});

test('Help draws a guide’s tables as tables and lists the work a layer is built on', async ({ studio }) => {
  const help = await studio.open('/help#starter-packs', { width: 1280, height: 900 });
  const table = help.locator('.hp-table table');
  await table.waitFor();
  assert.ok((await table.locator('th').count()) >= 3, 'the table has its head');
  assert.equal(await help.locator('.hp-body p', { hasText: '| --- |' }).count(), 0, 'no raw Markdown pipes');
  await help.evaluate(() => (location.hash = '#layer-coolpaths'));
  await help.locator('h1', { hasText: 'Cool paths' }).waitFor();
  await help.locator('.hp-body h2, .hp-body h3', { hasText: 'Built on' }).first().waitFor();
  await help.locator('.hp-body a[href="https://doi.org/10.1016/j.cacint.2026.100349"]').waitFor();
});
