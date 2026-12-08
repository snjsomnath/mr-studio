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
