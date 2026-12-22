// The editor's flows (#67, #426): the flows that broke by hand before (#47). Navigation, the list,
// the Format pane, dialogs, the tour, two authors, the drawing frame and controller pages.
const path = require('node:path');
const { test, assert, kit, mod, until } = require('./studio.cjs');

// The editor's own checks watch for thrown errors only: a missing picture is not its concern here.
test.use({ setup: 'editor', consoleErrors: false });

/** The editor at `hash`, and the ways these cases read it. */
async function editorAt(studio, hash = '') {
  const page = await studio.open(`/edit${hash}`, { width: 1440, height: 900 });
  const inspector = () => page.locator('.ed-inspector-head strong').first().innerText();
  // A row of the Table tree: the item's place on the controller's list, else its first place.
  const row = (id) => page.locator(`.tt-row[data-ref="${id}"]`).first();
  await page.locator('.tt-row:visible, .lib-data:visible').first().waitFor();
  return { page, inspector, row };
}

/** Types into the control `label` of the Format pane as it shows now, as a number or a clock. */
async function typeControl(page, label, text) {
  await page.locator('.ed-inspector .control', { hasText: label }).locator('.control-value').click();
  await page.keyboard.press(`${mod}+a`);
  await page.keyboard.type(text);
  await page.keyboard.press('Enter');
}

test.describe('editor', () => {
  test('the editor opens at the layer in the address, in its rail', async ({ studio }) => {
    const { page, inspector } = await editorAt(studio, '#layer=wind');
    await page.locator('.tt-group[data-section="left"] .tt-row[data-ref="wind"][aria-current="true"]').waitFor();
    assert.equal(await inspector(), 'Wind');
    await studio.shot(page, 'editor/editor');
  });

  test('the status bar says phones and simulations in plain words, with a Fix that opens the phones setting (#713)', async ({ studio }) => {
    const page = await studio.open('/edit', { width: 1440, height: 900 }, {
      init: () => {
        window.calls = [];
        window.__TAURI__ = { core: { invoke: async (command, args) => (window.calls.push([command, args]), {}) } };
      },
    });
    const bar = page.locator('footer.ed-status');
    await bar.locator('.ed-engine svg').waitFor();
    const text = await bar.innerText();
    for (const word of ['Engine:', 'llvmpipe', 'Vulkan', 'cannot join']) assert.ok(!text.includes(word), `the status bar says "${word}"`);
    assert.match(await bar.locator('.ed-engine').innerText(), /^(Fast|Slower) simulations$/);
    const phones = bar.locator('.ed-phones');
    if (await phones.evaluate((p) => p.classList.contains('is-off'))) {
      await phones.getByRole('button', { name: 'Fix' }).click();
      assert.deepEqual(await page.evaluate(() => window.calls.find(([c]) => c === 'open_settings')), ['open_settings', { page: 'startup' }]);
    } else assert.match(await phones.innerText(), /^Phones: /);
    await studio.shot(bar, 'editor/713-status-bar');
  });

  test('a share reads as a percentage, typed as one too, and labels keep to one line (#710)', async ({ studio }) => {
    const { page } = await editorAt(studio, '#layer=wind');
    await page.locator('.ed-inspector .fp-tab[data-tab="look"]').click();
    const opacity = page.locator('.ed-inspector .control').filter({ has: page.getByRole('slider', { name: 'Opacity', exact: true }) }).locator('.control-value');
    await opacity.filter({ hasText: /^\d+\s%$/ }).waitFor();
    await opacity.click();
    // Type into the field the click opened, not wherever the focus is: on a busy machine the keys
    // could land before the field had the focus, and the value never changed.
    const field = page.locator('.ed-inspector .control').filter({ has: page.getByRole('slider', { name: 'Opacity', exact: true }) }).locator('input.control-exact');
    await field.waitFor();
    await field.fill('40');
    await field.press('Enter');
    await opacity.filter({ hasText: /^40\s%$/ }).waitFor();
    for (const label of await page.locator('.ed-inspector .control-label').all()) {
      if (!(await label.isVisible())) continue;
      const box = await label.boundingBox();
      assert.ok(box && box.height < 24, `"${await label.innerText()}" wraps`);
    }
    await studio.shot(page.locator('.ed-inspector'), 'editor/710-inspector');
  });

  test('Back returns to the layer before (#47)', async ({ studio }) => {
    const { page, inspector, row } = await editorAt(studio, '#layer=wind');
    await until(async () => (await inspector()) === 'Wind', 'Wind in the inspector');
    await row('mobility').click();
    await until(async () => (await inspector()) === 'Mobility', 'Mobility in the inspector');
    await page.goBack();
    await until(async () => (await inspector()) === 'Wind', 'Wind again after Back');
    assert.equal(await page.evaluate(() => location.hash), '#layer=wind');
  });

  test('command search goes to a layer (#65)', async ({ studio }) => {
    const { page, inspector } = await editorAt(studio);
    await page.keyboard.press(`${mod}+k`);
    await page.locator('.ed-commands[open]').waitFor();
    await page.keyboard.type('isovist');
    await page.keyboard.press('Enter');
    await until(async () => (await inspector()) === 'Isovist', 'Isovist from the command search');
  });

  test('Duplicate adds a selected copy, Delete removes it, Undo brings it back, and F2 renames it (#58)', async ({ studio }) => {
    const { page, row } = await editorAt(studio);
    const before = studio.layerIds().length;
    await row('isovist').click();
    await page.keyboard.press(`${mod}+d`);
    await until(() => studio.layerIds().length === before + 1, 'the copy in site.json');
    const copy = studio.layerIds().find((id) => id.startsWith('isovist') && id !== 'isovist');
    await row(copy).waitFor();
    await row(copy).click();
    await page.keyboard.press('Delete');
    await until(() => studio.layerIds().length === before, 'the copy gone from site.json');
    await page.keyboard.press(`${mod}+z`);
    await until(() => studio.layerIds().includes(copy), 'the copy back after Undo');
    await row(copy).click();
    await page.keyboard.press('F2');
    const field = page.locator('.tt-row .ed-rename');
    await field.fill('Viewshed');
    await field.press('Enter');
    await until(() => studio.savedLayer(copy)?.card?.name === 'Viewshed', 'the new name in site.json');
  });

  test('a button changes side in its Format pane, the one place for it (#58)', async ({ studio }) => {
    const { page, row } = await editorAt(studio, '#layer=wind');
    await row('wind').waitFor();
    await page.locator('[data-setting="place.top"] [data-field="side"] select').selectOption('right');
    await until(() => studio.saved().top?.find((t) => t.ref === 'wind')?.side === 'right', 'Wind on the right in site.json');
    await page.locator('.tt-group[data-section="right"] .tt-row[data-ref="wind"]').waitFor();
    await studio.shot(page, 'editor/58-side-format');
  });

  test('a time is typed as a clock and kept apart from the saved start (#64, #61)', async ({ studio }) => {
    // Sunlight's hour is its analysis's, kept on the data it draws (#1030): its Settings tab in the Library.
    const { page, row } = await editorAt(studio, '#data=sunlight');
    const hour = () => studio.saved().data?.sunlight?.analysis?.settings?.hour;
    assert.notEqual(hour(), 13.5);
    await page.locator('.ed-inspector .fp-tab[data-tab="settings"][aria-selected="true"]').waitFor();
    await typeControl(page, 'Time of day', '13:30');
    await page.locator('.ed-inspector .control-value', { hasText: '13:30' }).waitFor();
    await until(() => hour() === 13.5, 'the typed time saved as 13.5');
    // The time bar previews another hour without changing the saved start.
    await page.locator('.ed-left-tab[data-tab="table"]').click();
    await row('sunlight').click();
    await page.locator('.ed-time-track').focus();
    for (let i = 0; i < 8; i++) await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(500);
    assert.equal(hour(), 13.5, 'previewing a time does not change what is saved');
  });

  test('the table is the top row: its Room, Opening and Sound tabs save (#62, #382, redesign change 6)', async ({ studio }) => {
    const { page } = await editorAt(studio);
    // The table's own row heads the tree; picking it shows its tabs in the Format pane.
    await page.locator('.tt-table[data-context="table"]').click();
    const pane = page.locator('.ed-inspector');
    await pane.locator('.fp-tab[data-tab="place"][aria-selected="true"]').waitFor();
    await pane.locator('[data-setting="table.name"]').waitFor();
    assert.equal(await pane.locator('[data-setting="table.timezone"]').count(), 1);
    await studio.shot(page, 'editor/table-place');
    await pane.locator('.fp-tab[data-tab="room"]').click();
    await pane.locator('[data-setting="table.front"]').selectOption('left');
    await until(() => studio.saved().table?.front === 'left', 'table.front in site.json');
    await pane.getByLabel('Left ribbon').selectOption('12');
    await until(() => studio.saved().table?.ribbons?.left?.cm === 12, 'the left ribbon in site.json');
    await studio.shot(page, 'editor/table-room');
    await pane.locator('.fp-tab[data-tab="opening"]').click();
    await pane.getByLabel('Opening music').selectOption('none');
    await until(() => studio.saved().table?.sound?.intro === 'none', 'no opening music in site.json');
    await studio.shot(page, 'editor/table-opening');
    await pane.locator('.fp-tab[data-tab="sound"]').click();
    await pane.getByLabel('Quiet when nobody uses the table').check();
    await until(() => studio.saved().table?.sound?.quiet_when_idle === true, 'quiet when idle in site.json');
    assert.equal(studio.saved().table?.sound?.intro, 'none', 'the mix keeps the opening music');
    await studio.shot(page, 'editor/table-sound');
    // Design's commands only pick the row at a tab; there is no dialog.
    await page.locator('.ed-tab[data-tab="design"]').click();
    await page.locator('[data-command="table.opening"]').click();
    await pane.locator('.fp-tab[data-tab="opening"][aria-selected="true"]').waitFor();
    assert.equal(await page.locator('dialog.is-place').count(), 0);
  });

  test('the Checks button lists what is left (#63)', async ({ studio }) => {
    const { page } = await editorAt(studio);
    const checks = page.locator('.ed-checks');
    await checks.waitFor();
    await checks.click();
    await page.locator('.ed-checks-list').waitFor();
    await studio.shot(page, 'editor/checks');
    await page.locator('.ed-checks-list .ed-icon-button').click();
  });

  test('Rehearse shows a controller and a phone, and puts the layers back (#97)', async ({ studio }) => {
    const { page } = await editorAt(studio, '#layer=sunlight');
    await page.locator('.ed-tab[data-tab="present"]').click();
    await page.locator('.ed-ribbon [data-command="present.rehearse"]').click();
    const tv = page.frameLocator('.ed-rehearse-controller iframe');
    await tv.locator('button', { hasText: 'Mobility' }).first().click();
    await page.locator('.ed-rehearse-phone iframe').waitFor();
    await studio.shot(page, 'editor/rehearse');
    await page.locator('.ed-rehearse-bar').getByRole('button', { name: 'Finish rehearsal' }).click();
    await page.locator('.ed-rehearse-summary', { hasText: /You opened \d+ of \d+ layers/ }).waitFor();
    await page.locator('.ed-rehearse-summary .is-primary').click();
    assert.equal(await page.locator('.ed.is-rehearse').count(), 0);
  });

  test('Finish rehearsal takes back the field walk spots marked during it (#961)', async ({ studio }) => {
    const { page } = await editorAt(studio);
    const remote = await studio.join('dev');
    const spot = (id) => ({ id, kind: 'mark', label: 'Bench', lon: 11.97, lat: 57.7, at: Date.now(), walker: { id: 'walker-0001', name: 'Ada', colour: '#ff0000' } });
    const spots = async () => (await page.evaluate(() => fetch('/api/field').then((r) => r.json()))).spots.map((s) => s.id);
    await remote.request('field.add', spot('spot-before'));
    await page.locator('.ed-tab[data-tab="present"]').click();
    await page.locator('.ed-ribbon [data-command="present.rehearse"]').click();
    await page.locator('.ed-rehearse-phone iframe').waitFor();
    await remote.request('field.add', spot('spot-rehearsed'));
    assert.deepEqual(await spots(), ['spot-before', 'spot-rehearsed']);
    await page.locator('.ed-rehearse-bar').getByRole('button', { name: 'Finish rehearsal' }).click();
    await page.locator('.ed-rehearse-summary').waitFor();
    await until(async () => (await spots()).join() === 'spot-before', 'the rehearsed spot is gone, the one before stays');
    remote.close();
  });

  test('Guide’s phone opens over the map with nothing of the map showing through (#959)', async ({ studio }) => {
    const { page } = await editorAt(studio);
    await page.locator('.ed-tab[data-tab="present"]').click();
    await page.locator('.ed-ribbon [data-command="dialog.guide"]').click();
    const dialog = page.locator('dialog.ed-dialog.is-guide[open]');
    await dialog.waitFor();
    // Whatever is at the dialog's middle is the dialog's own, not the map's glow or its canvases,
    // which are found here as they are drawn, though they take no clicks.
    await page.addStyleTag({ content: '.ed-surfaces * { pointer-events: auto !important; }' });
    const own = await dialog.evaluate((box) => {
      const r = box.getBoundingClientRect();
      return [0.3, 0.5, 0.7].every((x) => box.contains(document.elementFromPoint(r.left + r.width * x, r.top + r.height * 0.6)));
    });
    assert.ok(own, 'the dialog is on top of the map');
    await studio.shot(page, 'editor/959-guide-dialog');
  });

  test('View › Phone fits its column beside the map (#960)', async ({ studio }) => {
    const { page } = await editorAt(studio);
    await page.locator('.ed-tab[data-tab="view"]').click();
    await page.locator('.ed-ribbon [data-command="view.phone"]').click();
    const column = page.locator('.ed-surface.is-phone');
    await column.locator('.ed-phone-screen iframe').waitFor();
    const [outer, inner] = await Promise.all([column.boundingBox(), column.locator('.ed-phone-screen').boundingBox()]);
    assert.ok(inner.x >= outer.x && inner.x + inner.width <= outer.x + outer.width + 1, 'the phone stays in its column');
    await studio.shot(page, 'editor/960-phone-column');
  });

  for (const [width, height] of [[1280, 800], [1440, 900]]) {
    test(`every tab of the ribbon fits ${width} px without running off the edge (#66, #382)`, async ({ studio }) => {
      const { page } = await editorAt(studio, '#layer=sunlight');
      await page.setViewportSize({ width, height });
      await page.locator('.ed-ribbon .ed-group').first().waitFor();
      for (const tab of await page.locator('.ed-tab').evaluateAll((tabs) => tabs.map((t) => t.dataset.tab))) {
        await page.locator(`.ed-tab[data-tab="${tab}"]`).click();
        await page.waitForTimeout(200);
        const [scroll, inside] = await page.locator('.ed-ribbon').evaluate((r) => [r.scrollWidth, r.clientWidth]);
        assert.ok(scroll <= inside + 1, `${tab} is ${scroll} px wide in ${inside} at ${width} px`);
        // Opening a tab leaves the selection as it was (#385).
        await page.locator('.tt-row[data-ref="sunlight"][aria-current="true"]').waitFor();
      }
      await studio.shot(page, `editor/ribbon-${width}`);
    });
  }

  // Each file of the sample data kit's broken/ folder says what is wrong with it (samples/kit/README.md).
  const broken = [
    ['buildings-3km-away.geojson', 'Buildings', /none on the table[\s\S]*3\.\d km/i],
    ['buildings-lat-lon-swapped.geojson', 'Buildings', /swapped/i],
    ['buildings-no-heights.geojson', 'Buildings', /no height/i],
    ['buildings-half-off.geojson', 'Buildings', /outside the table/i],
    ['walkways-are-points.geojson', 'Walking paths', /need lines/i],
    ['trees-no-position.csv', 'Trees', /No position columns/i],
  ];
  for (const [file, kind, says] of broken) {
    test(`Add data explains what is wrong with ${file}`, async ({ studio }) => {
      const { page } = await editorAt(studio);
      await page.keyboard.press(`${mod}+k`);
      await page.locator('.ed-commands[open]').waitFor();
      await page.keyboard.type('data file');
      await page.keyboard.press('Enter');
      const dialog = page.locator('dialog[open]');
      // The editor's own list (#712): open it, then pick.
      await dialog.getByRole('combobox', { name: 'What the file holds' }).click();
      await dialog.getByRole('option', { name: kind, exact: true }).click();
      await page.locator(`input[type=file][aria-label="File for ${kind}"]`).setInputFiles(path.join(kit, 'broken', file));
      await until(async () => says.test(await dialog.innerText()), `the message for ${file}`, 15000);
      if (file === 'buildings-3km-away.geojson') await studio.shot(page, 'editor/import-3km');
    });
  }

  test('the tour points at the parts of the window, and Help replays it (#451)', async ({ studio }) => {
    // Under automation the tour does not open by itself; Help › Tour of the editor runs it.
    const { page } = await editorAt(studio);
    await page.locator('.ed-tab[data-tab="help"]').click();
    await page.locator('.ed-ribbon [data-command="help.tour"]').click();
    const card = page.locator('.ed-tour-card');
    await card.locator('strong', { hasText: 'The ribbon' }).waitFor();
    await studio.shot(page, 'editor/451-tour');
    assert.equal(await card.getByLabel('Show this tour when the editor opens').isChecked(), true);
    // Its tick box is the one home of the startup choice: off, it stays off.
    await card.getByLabel('Show this tour when the editor opens').uncheck();
    assert.equal(await page.evaluate(() => localStorage.getItem('mrs-editor-tour')), 'off');
    for (let i = 0; i < 10 && (await card.getByRole('button', { name: 'Next' }).count()); i++) await card.getByRole('button', { name: 'Next' }).click();
    await card.locator('strong', { hasText: 'Help, and this tour again' }).waitFor();
    await card.getByRole('button', { name: 'Done' }).click();
    await page.locator('.ed-tour').waitFor({ state: 'detached' });
  });

  test('a layer dragged onto a group goes inside it, and Alt-drag shows the same layer there too (#1029)', async ({ studio }) => {
    const { page, row } = await editorAt(studio);
    // Two picked make a reveal: the lens shows the second through the first.
    await row('wind').click();
    await row('isovist').click({ modifiers: [mod] });
    await page.locator('.ed-ribbon [data-command="group.reveal"]').click();
    const reveal = page.locator('.tt-row[data-kind="reveal"]').first();
    await reveal.waitFor();
    const id = await reveal.getAttribute('data-ref');
    await studio.shot(page, 'editor/1029-reveal');
    // Mobility dragged onto the empty middle of a slideshow goes inside it.
    await page.locator('.ed-ribbon [data-command="group.ungroup"]').click();
    await row(id).waitFor({ state: 'detached' });
    await row('sunlight').click();
    await row('mobility').click({ modifiers: [mod] });
    await page.locator('.ed-ribbon [data-command="group.slideshow"]').click();
    const show = page.locator('.tt-row[data-kind="slideshow"][aria-current="true"]');
    await show.waitFor();
    const slides = await show.getAttribute('data-ref');
    await row('coolpaths').dragTo(show);
    await until(() => (studio.saved().groups?.[slides]?.members ?? []).some((m) => m.ref === 'coolpaths'), 'cool paths in the slideshow');
    assert.ok(!studio.saved().top.some((t) => t.ref === 'coolpaths'), 'a drag moves it');
  });

  test('File › Version history… says what a version changed (#395)', async ({ studio }) => {
    const { page } = await editorAt(studio, '#data=wind');
    // A change to remember: the wind's speed, a setting of the Wind analysis (#1030).
    const saved = () => studio.saved().data?.wind?.analysis?.settings?.speed ?? 5;
    const speed = saved();
    await typeControl(page, 'Wind speed', String(speed + 3));
    await until(async () => saved() === speed + 3, 'the new speed saved');
    await page.locator('.ed-file-button, [data-file-menu]').first().click();
    await page.getByRole('menuitem', { name: 'Version history…' }).click();
    const panel = page.locator('.ed-history[aria-label="Version history"]');
    await panel.waitFor();
    await panel.locator('.ed-history-row').first().locator('.ed-history-what').click();
    await panel.locator('.ed-history-detail li', { hasText: `wind speed ${speed} → ${speed + 3} m/s` }).waitFor();
    await studio.shot(page, 'editor/395-version-history');
    await page.keyboard.press('Escape');
  });

  test('a change from another editor updates in place and never overwrites what is being typed (#396)', async ({ studio }) => {
    const { page, row } = await editorAt(studio, '#layer=wind');
    await row('wind').waitFor();
    // The other author has a window of their own, so this one keeps its focus.
    const other = await studio.open('/edit#layer=wind', { width: 1280, height: 800 });
    const fields = (p) => p.locator('.ed-inspector');
    for (const p of [page, other]) await p.locator('.ed-inspector .fp-tab[data-tab="card"]').click();
    await fields(other).getByLabel('Description').waitFor();
    // The other editor changes the description: here it updates in place.
    await fields(other).getByLabel('Description').fill('Air between the houses');
    await fields(other).getByLabel('Description').press('Tab');
    await until(async () => (await fields(page).getByLabel('Description').inputValue()) === 'Air between the houses', 'the description updated in place');
    // Typing a name here while the other editor renames: what is typed stays, theirs is offered.
    await fields(page).getByLabel('Name').fill('Our wind');
    await fields(other).getByLabel('Name').fill('Their wind');
    await fields(other).getByLabel('Name').press('Tab');
    await page.locator('.ed-toast', { hasText: 'while you were typing' }).getByRole('button', { name: 'Use theirs' }).waitFor();
    assert.equal(await fields(page).getByLabel('Name').inputValue(), 'Our wind');
    await studio.shot(page, 'editor/396-two-authors');
    await fields(page).getByLabel('Name').press('Tab');
    await until(async () => studio.savedLayer('wind')?.card?.name === 'Our wind', 'the name being typed winning when it is finished');
  });

  test('the controller docks small and enlarges again (#388)', async ({ studio }) => {
    const { page, row } = await editorAt(studio, '#layer=wind');
    await row('wind').waitFor();
    const area = (b) => Math.round(b.width * b.height);
    const half = area(await page.locator('.ed-surface.is-map').boundingBox());
    await page.locator('.ed-surface-shrink').click();
    await page.locator('.ed-surfaces.is-controller-small').waitFor();
    const map = await page.locator('.ed-surface.is-map').boundingBox();
    assert.ok(area(map) > half * 1.5, `the map has the canvas (${half}px², now ${area(map)}px²)`);
    assert.equal(await page.evaluate(() => localStorage.getItem('mrs-controller-small')), '1');
    await studio.shot(page, 'editor/388-controller-small');
    await page.locator('.ed-surface-enlarge').click();
    await page.locator('.ed-surfaces:not(.is-controller-small)').waitFor();
  });

  test('View › Phone shows a live phone beside the map (#389)', async ({ studio }) => {
    const { page } = await editorAt(studio, '#layer=wind');
    await page.locator('.ed-tab[data-tab="view"]').click();
    await page.locator('.ed-ribbon [data-command="view.phone"]').click();
    await page.locator('.ed-surfaces.has-phone .ed-phone-screen iframe').waitFor();
    await page.waitForTimeout(1500);
    await studio.shot(page, 'editor/389-phone');
    await page.locator('.ed-ribbon [data-command="view.phone"]').click();
    await page.locator('.ed-surfaces:not(.has-phone)').waitFor();
  });

  test('Ctrl or ⌘ click selects several rows, and Delete removes them together (#399)', async ({ studio }) => {
    const { page, row } = await editorAt(studio, '#layer=wind');
    await row('wind').waitFor();
    await row('wind').click();
    await row('isovist').click({ modifiers: [mod] });
    await page.locator('.tt-row[data-ref="isovist"][aria-selected="true"][aria-current="false"]').waitFor();
    await studio.shot(page, 'editor/399-multi');
    const before = studio.layerIds().length;
    await page.locator('.ed-ribbon [data-command="layer.remove"]').click();
    await until(async () => !studio.layerIds().includes('wind') && !studio.layerIds().includes('isovist'), 'both rows removed');
    assert.equal(studio.layerIds().length, before - 2);
  });

  test('the drawing follows its frame while it moves, and arrow keys nudge it (#405)', async ({ studio }) => {
    const { page } = await editorAt(studio);
    // New layer › Show your data: the table's drawing becomes a Masterplan.
    await page.locator('.ed-tab[data-tab="insert"]').click();
    await page.locator('.ed-ribbon [data-command="layer.new"]').click();
    await page.locator('dialog.lg-gallery .lg-card[data-data="masterplan"] .lg-pick').click();
    const body = page.locator('.ed-drawing-frame .ed-df-body');
    await body.waitFor();
    const plan = () => studio.savedLayers().find((l) => l.package === 'plan');
    await until(async () => Boolean(plan()), 'a Masterplan');
    // Mid-drag the drawing itself is shown in the frame.
    const box = await body.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 - 60, box.y + box.height / 2 - 30, { steps: 6 });
    const ghost = page.locator('.ed-drawing-frame.is-dragging .ed-df-ghost image[href^="blob:"]');
    await ghost.waitFor();
    await ghost.evaluate((image) => image.decode?.().catch(() => {}));
    await page.mouse.move(box.x + box.width / 2 - 64, box.y + box.height / 2 - 32);
    await page.waitForTimeout(300);
    await studio.shot(page, 'editor/405-drawing-drag');
    await page.mouse.up();
    await until(async () => Boolean(plan()?.settings?.corners), 'the dragged frame saved');
    const dragged = JSON.stringify(plan().settings.corners);
    await body.focus();
    for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+ArrowRight');
    await until(async () => JSON.stringify(plan()?.settings?.corners) !== dragged, 'the nudged frame saved');
  });

  test('a click on the map selects the layer that drew there, a drag does not, and Sunlight keeps its clicks (#425)', async ({ studio }) => {
    const { page } = await editorAt(studio, '#rest');
    const surface = page.locator('.ed-canvas .table-surface');
    const clickAt = async (fx, fy) => {
      const box = await surface.boundingBox();
      await page.mouse.click(box.x + box.width * fx, box.y + box.height * fy);
      await page.waitForTimeout(300);
      return page.evaluate(() => location.hash);
    };
    // At rest the map life under the pointer is picked: the lit buildings in one place, the base map in another.
    await surface.waitFor();
    await page.waitForTimeout(2500);
    // Map life draws a moment after the page opens, so the click is tried again until it lands.
    await until(async () => (await clickAt(0.2, 0.8)) === '#layer=building-lights', 'the lit buildings picked', 10000);
    await page.locator('.tt-row[data-ref="building-lights"][aria-current="true"]').waitFor();
    await studio.shot(page, 'editor/425-map-pick');
    // Lit windows come and go, so a few places are tried until one has only the base map under it.
    const spots = [[0.7, 0.6], [0.55, 0.15], [0.85, 0.35], [0.4, 0.9], [0.62, 0.72]];
    let tries = 0;
    await until(async () => {
      const [fx, fy] = spots[tries++ % spots.length];
      return (await clickAt(fx, fy)) === '#layer=basemap';
    }, 'the base map picked', 15000);
    // A drag is not a pick.
    const box = await surface.boundingBox();
    await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.8);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.7, { steps: 4 });
    await page.mouse.up();
    assert.equal(await page.evaluate(() => location.hash), '#layer=basemap');
    // Sunlight reads clicks itself (its spot), so they stay with it while it is open.
    await page.goto(`${studio.base}/edit#layer=sunlight`);
    await surface.waitFor();
    await page.waitForTimeout(2500);
    assert.equal(await clickAt(0.2, 0.8), '#layer=sunlight');
  });

  test('Insert › Starter tables… opens the guide at Start from…, and a dialog opened over it keeps it (#469, #1084)', async ({ studio }) => {
    const { page } = await editorAt(studio);
    await page.locator('.ed-tab[data-tab="insert"]').click();
    await page.locator('.ed-ribbon [data-command="dialog.starters"]').click();
    await page.locator('.wz h2', { hasText: 'Start from' }).waitFor();
    await page.locator('.wz-starter[data-starter]').first().waitFor();
    await studio.shot(page, 'editor/469-starters');
    // A fix such as Write a welcome opens its dialog over the guide; closing it comes back.
    await page.keyboard.press(`${mod}+k`);
    await page.locator('.ed-commands-field').fill('welcome and languages');
    await page.keyboard.press('Enter');
    const dialog = page.locator('dialog.ed-dialog.is-welcome');
    await dialog.waitFor();
    await dialog.getByRole('button', { name: 'Close' }).click();
    await dialog.waitFor({ state: 'detached' });
    await page.locator('.wz h2', { hasText: 'Start from' }).waitFor();
  });

  test('a Through time slider reads the year on show and snaps to each column (#408)', async ({ studio }) => {
    // The editor's map is the table that runs the layer.
    await editorAt(studio);
    const remote = await studio.join('dev');
    const series = [2000, 2005, 2010, 2015, 2020].map((y) => `pop_${y}`);
    await remote.request('layer.create', {
      id: 'growth',
      layer: {
        card: { name: 'Growth' },
        draws: ['growth'],
        look: [{ id: 'look', block: 'fill', data: 'growth', props: { colour: { by: 'pop_2000', kind: 'number' } } }],
        motion: [{ id: 'look-time', block: 'timeline', on: 'look', props: { series } }],
      },
    });
    // With a button, so it is a layer of the controller rather than map life at rest.
    await remote.request('group.move', { ref: 'growth', to: { in: 'top', index: 0 } });
    await remote.request('place.set', { at: { in: 'top', index: 0 }, patch: { side: 'left' } });
    remote.close();
    const tv = await studio.open('/tv?idle=0', { width: 1600, height: 900 });
    await tv.locator('.layer-button', { hasText: 'Growth' }).click();
    const open = tv.locator('.layer-open[data-layer="growth"]');
    await open.getByRole('checkbox', { name: 'Play' }).uncheck();
    const when = open.getByRole('slider', { name: 'When' });
    await when.waitFor();
    assert.equal(await when.getAttribute('step'), '25', 'one step per column');
    // Paused, the year stops moving; on a slow runner a last play tick can still land after the
    // pause, so wait until it has held still before stepping.
    const year = open.locator('.control', { hasText: 'When' }).locator('.control-value');
    let last = '';
    let still = 0;
    await until(async () => {
      const now = await year.textContent();
      still = now === last ? still + 1 : 0;
      last = now;
      return still >= 5;
    }, 'the year to hold still once paused', 15000);
    // Home, then two steps right: one column each.
    await until(async () => {
      await when.focus();
      await tv.keyboard.press('Home');
      for (let i = 0; i < 2; i++) await tv.keyboard.press('ArrowRight');
      for (let i = 0; i < 10; i++) {
        if ((await year.textContent())?.includes('2010')) return true;
        await tv.waitForTimeout(100);
      }
      return false;
    }, 'the When readout to show 2010', 15000);
    await tv.waitForTimeout(400);
    await studio.shot(tv, 'editor/408-when-year');
  });

  test('Add data says what each column holds (#52)', async ({ studio }) => {
    const { page } = await editorAt(studio);
    await page.locator('.ed-tab[data-tab="data"]').click();
    await page.locator('.ed-ribbon [data-command="data.add"]').click();
    const dialog = page.locator('dialog.im-dialog');
    await dialog.getByRole('combobox', { name: 'What the file holds' }).click();
    await dialog.getByRole('option', { name: /^Something else/ }).click();
    await dialog.getByLabel('Name of the dataset').fill('districts');
    const chooser = page.waitForEvent('filechooser');
    await dialog.getByRole('button', { name: 'Choose files' }).first().click();
    await (await chooser).setFiles(path.join(kit, 'zones.geojson'));
    const columns = page.locator('.im-columns');
    await columns.locator('.im-column[data-column="zone"][data-role="id"]').waitFor();
    await columns.locator('.im-column[data-column="population"][data-role="value"]').waitFor();
    await studio.shot(page, 'editor/52-columns');
    await page.keyboard.press('Escape');
  });

  test('a picture goes into the library, and New layer places it by the edges its side file gives (#52, #1031)', async ({ studio }) => {
    const { page } = await editorAt(studio);
    await page.locator('.ed-tab[data-tab="data"]').click();
    await page.locator('.ed-ribbon [data-command="data.add"]').click();
    const files = page.waitForEvent('filechooser');
    await page.locator('dialog.is-add-data').getByRole('button', { name: 'Choose files' }).click();
    await (await files).setFiles(path.join(kit, 'overlay.png'));
    // The picture waits with its name until it is added (#1200).
    await page.getByLabel('Its name in the library').waitFor();
    await page.locator('dialog.is-add-data').getByRole('button', { name: 'Add to the library' }).click();
    await page.waitForFunction(() => !document.querySelector('dialog.is-add-data'));
    assert.ok(!studio.savedLayers().some((l) => l.package === 'media'), 'adding a picture makes no layer');
    await page.locator('.ed-tab[data-tab="insert"]').click();
    await page.locator('.ed-ribbon [data-command="layer.new"]').click();
    const card = page.locator('dialog.lg-gallery .lg-card[data-data$="overlay.png"]');
    const side = page.waitForEvent('filechooser');
    await card.locator('.lg-also').click();
    await (await side).setFiles(path.join(kit, 'overlay.json'));
    await until(() => studio.savedLayers().some((l) => l.package === 'media' && /^11\.96/.test(String(l.settings?.bounds ?? ''))), 'a placed Picture layer', 15000);
    await page.waitForTimeout(1500);
    await studio.shot(page, 'editor/52-placed-picture');
  });

  test('controller pages are made in the editor, placed by clicking, within the budget (#155)', async ({ studio }) => {
    const { page } = await editorAt(studio);
    await page.locator('.ed-tab[data-tab="design"]').click();
    await page.locator('.ed-ribbon [data-command="dialog.pages"]').click();
    const dialog = page.locator('dialog.ed-dialog.is-pages');
    await dialog.locator('.pe-start').first().waitFor();
    await dialog.locator('[data-command="pages.add"]').click();
    const pick = dialog.locator('.pe-add select');
    const add = dialog.locator('[data-command="pages.panel"]');
    for (const widget of ['stat', 'bars', 'list']) {
      await pick.selectOption(widget);
      await add.click();
      await dialog.locator(`.pe-panel[data-panel="${widget}"]`).waitFor();
    }
    // The stat goes on the left, the bars next to it; the list takes the first free place.
    await until(() => (studio.saved().tv?.pages?.[0]?.panels ?? []).length === 3, 'three panels saved');
    const at = (id) => studio.saved().tv.pages[0].panels.find((p) => p.id === id).at;
    assert.deepEqual(at('stat'), { col: 1, row: 1 });
    // Selected, the list moves a cell with the arrow keys, or to a highlighted cell when clicked.
    await dialog.locator('.pe-panel[data-panel="list"]').click();
    const before = at('list');
    await page.keyboard.press('ArrowDown');
    await until(() => at('list').row === before.row + 1, 'the list moved down');
    await dialog.locator('.pe-cell.can-take[data-cell="7,4"]').click();
    await until(() => at('list').col === 7 && at('list').row === 4, 'the list put at 7,4');
    // Its title and a value bound to a layer.
    await dialog.locator('.pe-inspector').getByLabel('Title').fill('Busiest roofs');
    await dialog.locator('.pe-inspector').getByLabel('Title').press('Tab');
    await until(() => studio.saved().tv.pages[0].panels.find((p) => p.id === 'list').title === 'Busiest roofs', 'the title saved');
    assert.match(await dialog.locator('.pe-budget').textContent(), /of 24 reads/);
    assert.equal(await dialog.locator('.pe-problems li').count(), 0, 'the page passes the rules');
    await studio.shot(dialog, 'editor/155-pages-editor');
    // The controller shows the page.
    const tv = await studio.open('/tv?idle=0', { width: 1600, height: 900 });
    await tv.locator('[data-panel="page/stat"], [data-panel$="/stat"]').first().waitFor();
    await tv.waitForTimeout(800);
    await studio.shot(tv, 'editor/155-controller-page');
    await tv.close();
    // Removing the page gives the controller back to the layers' own panels.
    await dialog.locator('[data-command="pages.remove"]').click();
    await until(() => !studio.saved().tv?.pages, 'no pages left');
    await dialog.getByRole('button', { name: 'Close' }).click();
  });

  test('a + beside the point marks adds a pictogram, and a + in the Drawing panel adds a drawing, both checked first (#763)', async ({ studio }) => {
    const fs = require('node:fs');
    const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'mrs-763-'));
    const write = (name, text) => (fs.writeFileSync(path.join(dir, name), text), path.join(dir, name));
    const bench = write('Bench.svg', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M3 10h18v3H3zM5 13v6h2v-6zM17 13v6h2v-6zM4 6h16v3H4z"/></svg>');
    const dial = write('Dial.svg', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 120"><path d="M20 110a80 80 0 0 1 160 0" fill="none" stroke="var(--mrs-accent)" stroke-width="14"/><text x="100" y="100" text-anchor="middle" data-bind="shared.share">0</text></svg>');
    const glow = write('Glow.svg', '<svg xmlns="http://www.w3.org/2000/svg"><circle r="4" style="filter: blur(3px)"/><script>alert(1)</script></svg>');
    const remote = await studio.join('dev');
    await remote.request('layer.create', {
      id: 'stops',
      layer: {
        card: { name: 'Stops' },
        draws: ['transit'],
        look: [{ id: 'look', block: 'points', data: 'transit', props: { shape: 'circle' } }],
      },
    });
    await remote.request('group.move', { ref: 'stops', to: { in: 'top', index: 0 } });
    await remote.request('place.set', { at: { in: 'top', index: 0 }, patch: { side: 'left' } });
    remote.close();
    const { page } = await editorAt(studio, '#layer=stops');
    const marks = page.locator('.lb-swatches[aria-label="Mark"]');
    await marks.waitFor();

    const choose = async (button, file) => {
      const [chooser] = await Promise.all([page.waitForEvent('filechooser'), button.click()]);
      await chooser.setFiles(file);
    };
    // A refused file says why and is not copied.
    await choose(marks.locator('.ed-add-drawing'), glow);
    await page.locator('.lb-refused:not([hidden])', { hasText: 'Glow.svg cannot be used' }).waitFor();
    assert.ok(!fs.existsSync(path.join(studio.site, 'data/media/icons')), 'nothing was copied');
    // A good one is kept in the icons folder and picked as the mark.
    await choose(marks.locator('.ed-add-drawing'), bench);
    await until(() => fs.existsSync(path.join(studio.site, 'data/media/icons/bench.svg')), 'the pictogram kept');
    await page.locator('.lb-swatches[aria-label="Pictogram"] img[src$="icons/bench.svg"]').waitFor();
    assert.equal(await page.locator('.lb-swatches[aria-label="Pictogram"] button[aria-pressed="true"]').getAttribute('aria-label'), 'bench');
    await studio.shot(page.locator('.ed-inspector'), 'editor/763-pictogram-plus');

    // The Drawing panel's file: chosen from the table's drawings, with a + that adds one.
    await page.locator('.ed-tab[data-tab="design"]').click();
    await page.locator('.ed-ribbon [data-command="dialog.pages"]').click();
    const dialog = page.locator('dialog.ed-dialog.is-pages');
    await dialog.locator('[data-command="pages.add"]').click();
    await dialog.locator('.pe-add select').selectOption('svg');
    await dialog.locator('[data-command="pages.panel"]').click();
    await dialog.locator('.pe-panel[data-panel="svg"]').click();
    const file = dialog.locator('.pe-prop[data-prop="path"]');
    await choose(file.locator('.ed-add-drawing'), glow);
    await file.locator('.lb-refused:not([hidden])').waitFor();
    await choose(file.locator('.ed-add-drawing'), dial);
    await until(() => studio.saved().tv?.pages?.[0]?.panels?.find((p) => p.widget === 'svg')?.props?.path === 'data/media/dial.svg', 'the drawing chosen');
    // The inspector is drawn again after the save, and its list of drawings fills in when the library answers.
    await until(async () => (await file.locator('select').inputValue()) === 'data/media/dial.svg', 'the drawing shown as chosen');
    // Pictograms are not offered as panel drawings.
    assert.equal(await file.locator('option[value$="bench.svg"]').count(), 0);
    await studio.shot(dialog, 'editor/763-drawing-plus');
  });

  test('the controller carries no operator text (#50)', async ({ studio }) => {
    const tv = await studio.open('/tv', { width: 1600, height: 900 });
    await tv.locator('body').waitFor();
    await tv.waitForTimeout(1500);
    const text = await tv.locator('body').innerText();
    for (const word of ['Engine:', 'Phones join with', 'site.json', 'localhost', '127.0.0.1']) assert.ok(!text.includes(word), `the controller says "${word}"`);
  });
  test('AutoSave off keeps the saved version: Not saved, Save, and Discard goes back (#931)', async ({ studio }) => {
    const { page, row } = await editorAt(studio, '#layer=wind');
    const pill = page.locator('.ed-autosave');
    const status = page.locator('.ed-saved');
    await pill.waitFor();
    assert.equal(await pill.getAttribute('aria-checked'), 'true');
    assert.ok(await page.locator('.ed-save-button').isHidden(), 'no Save button while AutoSave is on');
    await pill.click();
    await until(async () => (await pill.getAttribute('aria-checked')) === 'false', 'AutoSave off');
    await page.locator('.ed-save-button').waitFor();
    // A change: the table follows it, and the status says it is not saved. The speed is the Wind analysis's.
    const saved = () => studio.saved().data?.wind?.analysis?.settings?.speed ?? 5;
    const speed = saved();
    await row('wind').click();
    await page.locator('.ed-inspector .fp-tab[data-tab="data"]').click();
    await page.locator('.ed-inspector .fp-data[data-data="wind"] .ed-button').click();
    await typeControl(page, 'Wind speed', String(speed + 3));
    await until(async () => saved() === speed + 3, 'the change on the table');
    await until(async () => (await status.innerText()).includes('Not saved'), 'Not saved');
    assert.ok(await page.locator('.ed-save-button').isEnabled());
    await studio.shot(page.locator('header.ed-title'), 'editor/931-autosave-off');
    // Discard, after asking: back to the saved speed.
    await page.locator('.ed-file-button').click();
    await page.getByRole('menuitem', { name: 'Discard unsaved changes…' }).click();
    await page.getByRole('button', { name: 'Discard changes' }).click();
    await until(async () => saved() === speed, 'the saved speed back');
    await until(async () => /^Saved \d\d:\d\d$/.test((await status.innerText()).trim()), 'Saved again');
    // Undo brings the change back, and Save keeps it.
    await page.keyboard.press(`${mod}+z`);
    await until(async () => saved() === speed + 3, 'Undo brings the change back');
    await until(async () => (await status.innerText()).includes('Not saved'), 'Not saved after Undo');
    await page.keyboard.press(`${mod}+s`);
    await until(async () => !(await status.innerText()).includes('Not saved'), 'Saved with Ctrl+S');
    // Version history marks the saved version.
    await status.click();
    await page.locator('.ed-history .ed-history-saved').first().waitFor();
    await studio.shot(page, 'editor/931-history-saved');
    await page.keyboard.press('Escape');
    // Turning AutoSave on saves, as in Word.
    await pill.click();
    await until(async () => (await pill.getAttribute('aria-checked')) === 'true', 'AutoSave on');
  });
});
