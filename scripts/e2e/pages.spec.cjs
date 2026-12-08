// A controller panel's own rules in Design › Controller pages… (#788): colour by rule, show only
// when, hide when empty and linked with the table, set in the dialog and saved in site.json.
const { test, assert, until } = require('./studio.cjs');

test.use({ setup: 'pages', consoleErrors: false });

test.describe('controller pages', () => {
  test('a panel’s colour, show only when, hide when empty and link are set in the dialog (#788)', async ({ studio }) => {
    const page = await studio.open('/edit', { width: 1440, height: 1240 });
    await page.locator('.ed-tab[data-tab="design"]').click();
    await page.locator('.ed-ribbon [data-command="dialog.pages"]').click();
    const dialog = page.locator('dialog.ed-dialog.is-pages');
    await dialog.locator('[data-command="pages.add"]').click();
    await dialog.locator('.pe-add select').selectOption('bars');
    await dialog.locator('[data-command="pages.panel"]').click();
    await dialog.locator('.pe-panel[data-panel="bars"]').waitFor();
    const panel = () => studio.saved().tv?.pages?.[0]?.panels?.find((p) => p.id === 'bars') ?? {};
    const inspector = dialog.locator('.pe-inspector');
    await inspector.getByLabel('Title').fill('Homes planned');
    await inspector.getByLabel('Title').press('Tab');
    await inspector.locator('select').filter({ has: page.locator('option[value="building-uses"]') }).selectOption('building-uses');
    await until(() => panel().layer === 'building-uses', 'the layer saved');

    // Linked with the table: only offered once the layer has a set of buildings.
    await inspector.locator('[data-setting="controller.panel.link"]').selectOption('buildings');
    await until(() => panel().link === 'buildings', 'the link saved');

    // Colour by rule: three steps on the homes goal.
    await inspector.locator('[data-setting="controller.panel.tone"]').selectOption('steps');
    await until(() => panel().tone?.expr?.[0] === 'step', 'a step rule saved');
    assert.deepEqual(panel().tone, { expr: ['step', ['bind', 'params.target'], 'good', 0.8, 'warn', 1, 'bad'] });
    const steps = inspector.locator('.pe-steps');
    // The top step first: steps are kept lowest first, so a step typed above the next one swaps places.
    await steps.locator('[data-step="1"] input').fill('80');
    await steps.locator('[data-step="1"] input').press('Tab');
    await until(() => panel().tone.expr[5] === 80, 'the second step moved');
    await steps.locator('[data-step="0"] input').fill('40');
    await steps.locator('[data-step="0"] input').press('Tab');
    await until(() => panel().tone.expr[3] === 40, 'the first step moved');
    await steps.getByLabel('Colour below the first step').selectOption('bad');
    await steps.getByLabel('Colour from step 2').selectOption('good');
    await until(() => JSON.stringify(panel().tone.expr) === JSON.stringify(['step', ['bind', 'params.target'], 'bad', 40, 'warn', 80, 'good']), 'the colours saved');

    // Show only when the goal is above zero, and hide when empty.
    await inspector.locator('[data-setting="controller.panel.show"]').selectOption('compare');
    await until(() => panel().showIf?.expr?.[0] === '>', 'a show rule saved');
    assert.deepEqual(panel().showIf, { expr: ['>', ['bind', 'params.target'], 0] });
    await inspector.locator('[data-setting="controller.panel.empty"]').check();
    await until(() => panel().hideWhenEmpty === true, 'hide when empty saved');
    assert.equal(await dialog.locator('.pe-problems li').count(), 0, 'the page passes the rules');
    await studio.shot(inspector.locator('.pe-rule-group'), 'editor/788-panel-rules');

    // Back to none: nothing is left on the panel.
    await inspector.locator('[data-setting="controller.panel.tone"]').selectOption('none');
    await inspector.locator('[data-setting="controller.panel.show"]').selectOption('always');
    await inspector.locator('[data-setting="controller.panel.empty"]').uncheck();
    await inspector.locator('[data-setting="controller.panel.link"]').selectOption('');
    await until(() => !('tone' in panel()) && !('showIf' in panel()) && !('hideWhenEmpty' in panel()) && !('link' in panel()), 'the rules cleared');
  });

  test('a page’s Layer buttons open a layer on the table, and Control is offered (#1087)', async ({ studio }) => {
    const page = await studio.open('/edit', { width: 1440, height: 1240 });
    await page.locator('.ed-tab[data-tab="design"]').click();
    await page.locator('.ed-ribbon [data-command="dialog.pages"]').click();
    const dialog = page.locator('dialog.ed-dialog.is-pages');
    await dialog.locator('[data-command="pages.add"]').click();
    // A layer's own controls can go on a page too.
    assert.ok((await dialog.locator('.pe-add select option').allTextContents()).includes('Control'), 'Control is offered');
    await dialog.locator('.pe-add select').selectOption('buttons');
    await dialog.locator('[data-command="pages.panel"]').click();
    const panel = () => studio.saved().tv?.pages?.[0]?.panels?.find((p) => p.widget === 'buttons') ?? {};
    await until(() => panel().widget === 'buttons', 'the panel saved');
    const rows = dialog.locator('.pe-buttons .pe-button-row');
    // Its example's two rows, each to be given a layer by name.
    await rows.nth(0).locator('select').selectOption('wind');
    await rows.nth(0).locator('input').fill('Wind now');
    await rows.nth(0).locator('input').press('Tab');
    await rows.nth(1).locator('select').selectOption('building-uses');
    await until(() => JSON.stringify(panel().props?.items) === JSON.stringify([{ layer: 'wind', label: 'Wind now' }, { layer: 'building-uses', label: '2050' }]), 'the buttons saved');
    assert.equal(await dialog.locator('.pe-problems li').count(), 0, 'the page passes the rules');
    await studio.shot(dialog, 'editor/1087-layer-buttons');

    // On the controller the page's button opens the layer, lit while it is open; again, it closes.
    const tv = await studio.open('/tv', { width: 1920, height: 1080 });
    const wind = tv.locator('.mrs-layer-button', { hasText: 'Wind now' });
    await wind.waitFor();
    await wind.click();
    await until(async () => (await wind.getAttribute('aria-pressed')) === 'true', 'the button is lit');
    await tv.locator('.layer-open[data-layer="wind"]').waitFor({ state: 'attached' });
    await wind.click();
    await until(async () => (await wind.getAttribute('aria-pressed')) === 'false', 'pressed again, it closes');
  });

  test('the Controller pages guide, a picture for each step (#1087)', async ({ studio }) => {
    const page = await studio.open('/edit', { width: 1440, height: 1000 });
    await page.locator('.ed-tab[data-tab="design"]').click();
    await page.locator('.ed-ribbon [data-command="dialog.pages"]').click();
    const dialog = page.locator('dialog.ed-dialog.is-pages');
    await dialog.waitFor();
    await studio.shot(dialog, 'docs/pages-1-empty');
    // 1. A page, named, that comes up while its layer is on.
    await dialog.locator('[data-command="pages.add"]').click();
    const title = dialog.locator('.pe-pages').getByLabel('Page title');
    await title.fill('Homes planned');
    await title.press('Tab');
    const follows = dialog.locator('[data-setting="controller.follows"]');
    const choice = (await follows.locator('option').allTextContents()).find((t) => /building/i.test(t));
    if (choice) await follows.selectOption({ label: choice });
    await studio.shot(dialog, 'docs/pages-2-page');
    // 2. Add panel: the widgets.
    await dialog.locator('.pe-add select').selectOption('stat');
    await studio.shot(dialog.locator('.pe-add'), 'docs/pages-3-add-panel');
    await dialog.locator('[data-command="pages.panel"]').click();
    // 3. The panel's layer, and a value from it.
    const inspector = dialog.locator('.pe-inspector');
    await inspector.getByLabel('Title').fill('Homes');
    await inspector.getByLabel('Title').press('Tab');
    await inspector.locator('select').filter({ has: page.locator('option[value="building-uses"]') }).selectOption('building-uses');
    const value = inspector.locator('.pe-prop[data-prop="value"]');
    await value.locator('.pe-bind input').check();
    await page.waitForTimeout(400);
    await studio.shot(dialog, 'docs/pages-4-from-layer');
    // 4. Its rules: colour by rule.
    await inspector.locator('[data-setting="controller.panel.tone"]').selectOption('steps');
    await page.waitForTimeout(300);
    await studio.shot(inspector.locator('.pe-rule-group'), 'docs/pages-5-rules');
    // 5. Layer buttons: one button per scenario.
    await dialog.locator('.pe-add select').selectOption('buttons');
    await dialog.locator('[data-command="pages.panel"]').click();
    await dialog.locator('.pe-buttons .pe-button-row').first().waitFor();
    await page.waitForTimeout(300);
    await studio.shot(dialog, 'docs/pages-6-buttons');
    // 6. The page on the controller.
    const tv = await studio.open('/tv', { width: 1920, height: 1080 });
    await tv.locator('.mrs-layer-button').first().waitFor();
    await tv.waitForTimeout(800);
    await studio.shot(tv, 'docs/pages-7-controller');
  });
});
