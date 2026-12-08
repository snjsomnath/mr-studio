// The editor's Table tree (#182, #183, #368, #382, #385, #1029): Base and At rest, the rails with
// their buttons, sets, reveals and slideshows, and the live controller beside the map.
const fs = require('node:fs');
const path = require('node:path');
const { test, assert, controller, layerCard, until } = require('./studio.cjs');

/** A row of the Table tree, by the item it shows; `where` narrows it to one list (top, base, at_rest or a group id). */
const rowOf = (page, ref, where) => page.locator(`.tt-row[data-ref="${ref}"]${where ? `[data-in="${where}"]` : ''}`);

/**
 * The editor, with Insert › New layer (#460, #1031); the rest of these steps work from Home. Map
 * life stays open after a pick, so several go in one visit: `asks` leaves it open for the question
 * a second one of a kind asks, and closeNewLayer closes it after.
 */
async function editorPage(studio) {
  const editor = await studio.open('/edit', { width: 1440, height: 900 });
  await editor.locator('.tt-row').first().waitFor();
  const closeNewLayer = async () => {
    await editor.locator('dialog.lg-gallery .im-dialog-head button[aria-label="Close"]').click();
    await editor.locator('.lg-gallery').waitFor({ state: 'detached' });
  };
  const newLayer = async (pick, back = true, asks = false) => {
    await editor.locator('.ed-tab[data-tab="insert"]').click();
    await editor.locator('.ed-ribbon [data-command="layer.new"]').click();
    await editor.locator(`.lg-gallery .lg-card[data-layer="${pick}"] .lg-pick`).click();
    if (asks) return;
    await editor.locator(`.lg-gallery .lg-card[data-layer="${pick}"].is-added`).waitFor();
    await closeNewLayer();
    if (back) await editor.locator('.ed-tab[data-tab="home"]').click();
  };
  return { editor, newLayer, closeNewLayer };
}

test.describe('editor scene', () => {
  test('the tree holds Base and At rest, then the buttons down each rail, a slideshow opening onto its slides (#382, #1029)', async ({ studio }) => {
    const { editor } = await editorPage(studio);
    const labels = (section) => editor.locator(`.tt-group[data-section="${section}"] .tt-row[data-in="${section === 'left' || section === 'right' ? 'top' : section}"] .ed-row-label`).allTextContents();
    assert.deepEqual([...(await labels('left')), ...(await labels('right'))].sort(), ['Building uses', 'Cool paths', 'Isovist', 'Mobility', 'Slideshow', 'Sunlight', 'Wind'].sort());
    assert.deepEqual(await labels('base'), ['Base map']);
    // The top row draws last, as in Photoshop: Sketch runs over everything at rest.
    assert.deepEqual(await labels('at_rest'), ['Sketch', 'Trees', 'Public transport', 'Traffic', 'Building lights']);
    // The slideshow's slides sit under it; Wind is the same layer as on the controller, used twice.
    assert.deepEqual(await editor.locator('.tt-row[data-in="slideshow"] .ed-row-label').allTextContents(), ['Morning shadows', 'Wind']);
    await rowOf(editor, 'wind', 'slideshow').locator('.tt-uses', { hasText: 'used 2×' }).waitFor();
    await rowOf(editor, 'slideshow').locator('.tt-kind', { hasText: 'Slideshow' }).waitFor();
  });

  test('a second Trees asks first, and map life is hidden, moved and removed from the ribbon (#183, #182)', async ({ studio }) => {
    const { editor, newLayer, closeNewLayer } = await editorPage(studio);
    await newLayer('trees', false, true);
    // Trees are already at rest, so the editor asks before adding a second one (#183).
    await editor.locator('.ed-ask h2', { hasText: 'Trees is already on the map at rest' }).waitFor();
    await editor.locator('.ed-ask [data-choice="add"]').click();
    await editor.locator('.lg-gallery .lg-card[data-layer="trees"].is-added').waitFor();
    await closeNewLayer();
    await rowOf(editor, 'trees-2').and(editor.locator('[aria-current="true"]')).waitFor();
    await editor.locator('.ed-tab[data-tab="home"]').click();
    // Ambient life joins the home screen, under the layers: a second layer At rest.
    assert.ok(studio.saved().at_rest.some((r) => r.ref === 'trees-2'));
    // Its eye hides it, and that is saved.
    await rowOf(editor, 'trees-2').locator('[data-setting="place.on"]').click();
    await editor.waitForFunction(() => document.querySelector('.tt-row[data-ref="trees-2"]')?.classList.contains('is-off'));
    assert.equal(studio.saved().at_rest.find((r) => r.ref === 'trees-2').place.on, false);
    // The ribbon's tools act on what is selected.
    await editor.locator('.ed-ribbon').getByText('Move down').click();
    await editor.waitForFunction(() => document.querySelectorAll('.tt-row[data-in="at_rest"]')[1]?.getAttribute('data-ref') === 'trees-2');
    // Moving a row down in At rest draws it earlier, under the one it passed.
    const rest = studio.saved().at_rest.map((r) => r.ref);
    assert.equal(rest.indexOf('trees-2'), rest.indexOf('sketch') - 1, JSON.stringify(rest));
    await editor.locator('.ed-ribbon [data-command="layer.remove"]').click();
    await rowOf(editor, 'trees-2').waitFor({ state: 'detached' });
    // The ribbon stays the same whatever is selected (#182): nothing selected greys the selection tools out.
    assert.equal(await editor.locator('.ed-ribbon [data-command="layer.remove"]').isDisabled(), true);
  });

  test('New layer search hides what does not match; Add data takes files dropped on it (#1074)', async ({ studio }) => {
    const { editor, closeNewLayer } = await editorPage(studio);
    await editor.locator('.ed-tab[data-tab="insert"]').click();
    await editor.locator('.ed-ribbon [data-command="layer.new"]').click();
    const trees = editor.locator('.lg-gallery .lg-card[data-layer="trees"]');
    await trees.waitFor();
    await editor.locator('.lg-gallery .lg-search').fill('isovist');
    await trees.waitFor({ state: 'hidden' });
    await editor.locator('.lg-gallery .lg-card[data-layer="isovist"]').waitFor({ state: 'visible' });
    await closeNewLayer();
    // A file from the desktop dropped on Add data comes in as if chosen.
    await editor.locator('.ed-tab[data-tab="data"]').click();
    await editor.locator('.ed-ribbon [data-command="data.add"]').click();
    const dialog = editor.locator('dialog.is-add-data');
    await dialog.waitFor();
    const drop = await editor.evaluateHandle(() => {
      const data = new DataTransfer();
      data.items.add(new File([JSON.stringify({ type: 'FeatureCollection', features: [] })], 'dropped-spots.geojson', { type: 'application/geo+json' }));
      return data;
    });
    await dialog.dispatchEvent('dragover', { dataTransfer: drop });
    await dialog.dispatchEvent('drop', { dataTransfer: drop });
    // The file's name becomes the dataset's name. ("Reading dropped-spots.geojson…" is too brief to wait for.)
    await editor.waitForFunction(() => [...document.querySelectorAll('dialog.is-add-data input')].some((i) => i.value === 'dropped-spots'));
    await editor.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    // A picture dropped anywhere else in the editor goes into the library, no dialog needed (#1079).
    const picture = await editor.evaluateHandle(() => {
      const data = new DataTransfer();
      data.items.add(new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], 'dropped-picture.png', { type: 'image/png' }));
      return data;
    });
    const body = editor.locator('.ed-canvas, .ed-body').first();
    await body.dispatchEvent('dragover', { dataTransfer: picture });
    await body.dispatchEvent('drop', { dataTransfer: picture });
    await until(() => fs.existsSync(path.join(studio.site, 'data', 'media', 'dropped-picture.png')), 'the dropped picture is in the library');
  });

  test('opening a tab changes the ribbon only, not the selection (#385)', async ({ studio }) => {
    const { editor } = await editorPage(studio);
    await rowOf(editor, 'mobility').click();
    for (const tab of ['insert', 'data', 'design', 'present', 'view', 'help', 'home']) {
      await editor.locator(`.ed-tab[data-tab="${tab}"]`).click();
      await rowOf(editor, 'mobility').and(editor.locator('[aria-current="true"]')).waitFor();
      assert.equal(await editor.locator('.ed-inspector-head strong').textContent(), 'Mobility');
    }
  });

  test('map life taken out comes back from New layer, the base map at the bottom (#368)', async ({ studio }) => {
    const { editor, newLayer } = await editorPage(studio);
    const restRow = (id) => editor.locator(`.tt-row[data-ref="${id}"]:is([data-in="base"], [data-in="at_rest"])`);
    for (const id of ['basemap', 'trees']) {
      await restRow(id).click();
      await editor.locator('.ed-ribbon [data-command="layer.remove"]').click();
      await restRow(id).waitFor({ state: 'detached' });
      await newLayer(id);
      await restRow(id).waitFor();
      const saved = studio.saved();
      assert.deepEqual(saved.base, [{ ref: 'basemap' }], 'the base map goes back to the bottom, in Base');
      if (id === 'trees') assert.ok(saved.at_rest.some((r) => r.ref === 'trees'), 'map life goes back At rest');
    }
    assert.deepEqual(studio.layerIds().sort(), ['basemap', 'building-lights', 'cars', 'coolpaths', 'isovist', 'mobility', 'morning-sun', 'sketch', 'sunlight', 'transit', 'trees', 'uses', 'wind']);
  });

  test('picked rows become a set, a reveal or a slideshow, and Ungroup puts them back (#1029)', async ({ studio }) => {
    const { editor } = await editorPage(studio);
    const mod = process.platform === 'darwin' ? 'Meta' : 'Control';
    // Two picked make a reveal, in the order picked.
    await rowOf(editor, 'sunlight', 'top').click();
    await rowOf(editor, 'uses', 'top').click({ modifiers: [mod] });
    await editor.locator('.ed-inspector').getByText('2 picked').waitFor();
    await editor.locator('.ed-ribbon [data-command="group.arrange"]').click();
    await editor.locator('.tt-row[data-kind="reveal"][aria-current="true"]').waitFor();
    let saved = studio.saved();
    const reveal = Object.entries(saved.groups).find(([, g]) => g.kind === 'reveal');
    assert.ok(reveal, JSON.stringify(saved.groups));
    assert.deepEqual(reveal[1].members.map((m) => m.ref), ['sunlight', 'uses']);
    assert.ok(saved.top.some((t) => t.ref === reveal[0]) && !saved.top.some((t) => t.ref === 'sunlight' || t.ref === 'uses'));
    // Selecting the reveal shows the reveal's own settings.
    await editor.locator('.ed-inspector [data-setting="group.settings"]').first().waitFor();
    // Change to a slideshow, then Ungroup: the two are buttons again.
    await editor.locator('.ed-ribbon [data-command="group.change"]').click();
    await editor.locator('.ed-context').getByText('Slideshow').click();
    await editor.waitForFunction((id) => document.querySelector(`.tt-row[data-ref="${id}"]`)?.getAttribute('data-kind') === 'slideshow', reveal[0]);
    assert.equal(studio.saved().groups[reveal[0]].kind, 'slideshow');
    await editor.keyboard.press(`${mod}+Shift+G`);
    await rowOf(editor, reveal[0]).waitFor({ state: 'detached' });
    saved = studio.saved();
    assert.equal(saved.groups[reveal[0]], undefined);
    assert.ok(saved.top.some((t) => t.ref === 'sunlight') && saved.top.some((t) => t.ref === 'uses'));
  });

  test('a reused slide asks only here or everywhere, and Make separate gives it a layer of its own (#1029)', async ({ studio }) => {
    const { editor } = await editorPage(studio);
    await rowOf(editor, 'wind', 'slideshow').click();
    // The slide's own place settings sit in the Format pane: seconds and transition.
    await editor.locator('.ed-inspector [data-setting="place.settings"]').first().waitFor();
    await editor.locator('.ed-ribbon [data-command="layer.remove"]').click();
    await editor.locator('.ed-ask [data-choice="here"]').click();
    await rowOf(editor, 'wind', 'slideshow').waitFor({ state: 'detached' });
    let saved = studio.saved();
    assert.deepEqual(saved.groups.slideshow.members.map((m) => m.ref), ['morning-sun']);
    assert.ok(saved.top.some((t) => t.ref === 'wind'), 'the Wind stays on the controller');
    // Undo puts the slide back; Make separate splits it off.
    await editor.keyboard.press(process.platform === 'darwin' ? 'Meta+Z' : 'Control+Z');
    await rowOf(editor, 'wind', 'slideshow').click();
    await editor.locator('.ed-ribbon [data-command="group.separate"]').click();
    await editor.waitForFunction(() => !document.querySelector('.tt-row[data-in="slideshow"][data-ref="wind"]'));
    saved = studio.saved();
    const own = saved.groups.slideshow.members[1].ref;
    assert.notEqual(own, 'wind');
    assert.equal(saved.layers[own].package, 'wind');
  });

  test('the eye beside a setting takes that control off the controller, and is saved', async ({ studio }) => {
    const { editor } = await editorPage(studio);
    const { tv, press } = await controller(studio);
    await rowOf(editor, 'mobility').click();
    await editor.locator('.ed-inspector').getByText('Show trips').waitFor();
    await editor.getByRole('switch', { name: 'Show Show trips on the controller' }).click();
    await editor.waitForFunction(() => document.querySelector('.ed-eye[aria-label="Show Show trips on the controller"]')?.getAttribute('aria-checked') === 'false');
    assert.deepEqual(studio.savedLayer('mobility').hide_controls, ['trips']);
    await press('Mobility', true);
    const card = layerCard(tv, 'Mobility');
    assert.equal(await card.getByText('Show trips').isVisible(), false);
    assert.equal(await card.getByRole('radiogroup', { name: 'Speed' }).isVisible(), true);
    await editor.getByRole('switch', { name: 'Show Show trips on the controller' }).click();
    await card.getByText('Show trips').waitFor();
    assert.equal(studio.savedLayer('mobility').hide_controls, undefined);
  });

  test('a layer\'s button (name, description, side, icon, group) is saved and the controller goes by it', async ({ studio }) => {
    const { editor } = await editorPage(studio);
    const { tv, press } = await controller(studio);
    await rowOf(editor, 'mobility').click();
    await editor.locator('.ed-inspector .fp-tab[data-tab="card"]').click();
    await editor.getByLabel('Name').fill('Getting here');
    await editor.getByLabel('Name').blur();
    await rowOf(editor, 'mobility').locator('.ed-row-label', { hasText: 'Getting here' }).waitFor();
    await editor.getByLabel('Description').fill('How people reach the square');
    await editor.getByLabel('Description').blur();
    await editor.locator('[data-setting="place.top"] [data-field="side"] select').selectOption('right');
    await editor.getByRole('radiogroup', { name: 'Icon' }).getByLabel('tram').click();
    await editor.locator('.tt-group[data-section="right"] .tt-row[data-ref="mobility"]').waitFor();
    await editor.locator('.ed-canvas-head strong', { hasText: 'Getting here' }).waitFor();
    await editor.waitForFunction(() => document.querySelector('.ed-icon-choice[aria-label="tram"]')?.getAttribute('aria-checked') === 'true');
    assert.deepEqual(studio.savedLayer('mobility').card, { name: 'Getting here', description: 'How people reach the square', icon: 'tram' });
    assert.deepEqual(studio.saved().top.find((t) => t.ref === 'mobility'), { ref: 'mobility', side: 'right' });
    // The controller goes by the same words.
    await tv.locator('.controller-right .layer-button', { hasText: 'Getting here' }).waitFor();
    // A label puts the button under the label's name on its rail, in the tree as on the controller.
    await editor.locator('[data-setting="place.top"] [data-field="labels"] select').selectOption({ label: 'New label…' });
    await editor.getByPlaceholder('Name it, such as Simulations').fill('Movement');
    await editor.getByPlaceholder('Name it, such as Simulations').blur();
    await editor.locator('.tt-group[data-section="right"] .tt-label', { hasText: 'Movement' }).waitFor();
    await tv.locator('.controller-right .rail-group', { hasText: 'Movement' }).waitFor();
    assert.deepEqual(studio.saved().top.find((t) => t.ref === 'mobility').labels, ['Movement']);
    await press('Getting here', true);
    await tv.getByText('How people reach the square').waitFor();
    await studio.shot(tv, 'tv-buttons');
    await press('Getting here', false);
    await rowOf(editor, 'mobility').click();
    await studio.shot(editor, 'editor');
    // Each field saves when it loses the focus; the Format pane is drawn again with the new words, so the
    // focus is let go from the page rather than from a field that may already have been replaced.
    const clear = async (label) => {
      await editor.getByLabel(label).fill('');
      await editor.evaluate(() => document.activeElement?.blur());
    };
    await clear('Name');
    await editor.waitForFunction(() => document.querySelector('.ed-inspector-head strong')?.textContent === 'Mobility');
    await clear('Description');
    await editor.locator('[data-setting="place.top"] [data-field="labels"] select').selectOption('');
    // The operator's own rail headings (Map controls, About) stay; the layer group heading goes.
    await tv.locator('.rail-group', { hasNotText: /^(Map controls|About)$/ }).first().waitFor({ state: 'detached' });
    await rowOf(editor, 'mobility').locator('.ed-row-label', { hasText: 'Mobility' }).waitFor();
    await tv.locator('.controller-right .layer-button', { hasText: 'Mobility' }).waitFor();
  });

  test('the editor follows presses on the live controller; pressing the open layer again goes back to the map at rest', async ({ studio }) => {
    const { editor } = await editorPage(studio);
    const { tv, press } = await controller(studio);
    // Opening a layer closes the one that was open.
    await press('Sunlight', true);
    // The editor shows the live controller beside the map, and follows a press on it.
    await rowOf(editor, 'sunlight').and(editor.locator('[aria-current="true"]')).waitFor();
    await editor.frameLocator('.ed-preview iframe').locator('.layer-open-name', { hasText: 'Sunlight' }).waitFor();
    await press('Mobility', true);
    await rowOf(editor, 'mobility').and(editor.locator('[aria-current="true"]')).waitFor();
    await tv.locator('.layer-button[aria-pressed="false"]', { hasText: 'Sunlight' }).waitFor();
    // There is no Home button: pressing the open layer again closes it, and the editor goes back to the map at rest.
    assert.equal(await tv.getByRole('button', { name: 'Home', exact: true }).count(), 0);
    await tv.locator('.layer-button', { hasText: 'Mobility' }).click();
    await tv.locator('.layer-button[aria-pressed="false"]', { hasText: 'Mobility' }).waitFor();
    await editor.locator('.tt-row[aria-current="true"]').waitFor({ state: 'detached' });
    await editor.locator('.ed-inspector-head', { hasText: 'At rest' }).waitFor();
  });

  test('the old scene composer\'s address opens the editor (#87)', async ({ studio }) => {
    const compose = await studio.open('/compose', { width: 1440, height: 900 });
    await compose.waitForURL(/\/edit/);
    await compose.locator('.ed-ribbon').waitFor();
  });

  test('a click on the map pins a reveal’s glass and stays in the reveal (#1088)', async ({ studio }) => {
    const { editor } = await editorPage(studio);
    const mod = process.platform === 'darwin' ? 'Meta' : 'Control';
    await rowOf(editor, 'sunlight', 'top').click();
    await rowOf(editor, 'uses', 'top').click({ modifiers: [mod] });
    await editor.locator('.ed-ribbon [data-command="group.reveal"]').click();
    const row = editor.locator('.tt-row[data-kind="reveal"][aria-current="true"]');
    await row.waitFor();
    const id = await row.getAttribute('data-ref');
    await editor.waitForTimeout(1500);
    const map = await editor.locator('.ed-canvas .table-surface').first().boundingBox();
    await editor.mouse.click(map.x + map.width * 0.45, map.y + map.height * 0.5);
    await editor.waitForTimeout(1200);
    assert.equal(await editor.locator(`.tt-row[data-ref="${id}"][aria-current="true"]`).count(), 1, 'the reveal is still picked');
    const glass = Object.entries((await studio.join('dev')).state.layers ?? {}).find(([, s]) => s.shape_of === id);
    assert.ok(glass, 'the reveal has its glass');
    assert.equal(glass[1].params?.pinned, true, 'the click pinned the glass');
  });

  test('a dragged slider follows the pointer and keeps its value once let go (#1085)', async ({ studio }) => {
    const { editor } = await editorPage(studio);
    await rowOf(editor, 'sunlight', 'top').click();
    await editor.locator('.fp-tab[data-tab="look"]').click();
    const row = editor.locator('.ed-inspector [data-control="opacity"]');
    const range = row.locator('input[type=range]');
    const box = await range.boundingBox();
    await editor.mouse.move(box.x + box.width - 4, box.y + box.height / 2);
    await editor.mouse.down();
    for (let i = 1; i <= 8; i++) await editor.mouse.move(box.x + box.width * (1 - i * 0.06), box.y + box.height / 2, { steps: 2 });
    await editor.mouse.up();
    const dev = await studio.join('dev');
    await until(async () => {
      const kept = (await studio.join('dev')).state.layers.sunlight?.params?.opacity;
      return typeof kept === 'number' && kept < 0.7;
    }, 'the drag reached the table');
    dev.close();
    // The redrawn pane shows the value it saved, beside the slider.
    await until(async () => Number(await row.locator('input[type=range]').inputValue()) < 0.7, 'the slider stays where it was let go');
    assert.match(await row.locator('.control-value').innerText(), /\d/);
  });

  test('Turn off says Turn on once the layer is off, and back after Undo (#1094)', async ({ studio }) => {
    const { editor } = await editorPage(studio);
    await rowOf(editor, 'sunlight', 'top').click();
    const toggle = editor.locator('.ed-ribbon [data-command="place.toggle"]');
    await toggle.filter({ hasText: 'Turn off' }).click();
    await toggle.filter({ hasText: 'Turn on' }).waitFor();
    await editor.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z');
    await toggle.filter({ hasText: 'Turn off' }).waitFor();
  });
});
