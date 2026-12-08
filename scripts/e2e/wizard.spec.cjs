// The setup guide (#390, #382, #512): a new table opens in it. Here it runs on the sample, whose
// name and place are already set.
const fs = require('node:fs');
const path = require('node:path');
const { test, assert, root, controller, until } = require('./studio.cjs');

/** The guide, at its Data step: a table just made starts there. */
async function guidePage(studio) {
  const guide = await studio.open('/edit?welcome=1', { width: 1440, height: 900 });
  await guide.locator('.wz h2', { hasText: 'Data' }).waitFor();
  return guide;
}

test.describe('setup guide', () => {
  test('the guide has three steps, and Back reaches the table\'s name and place (#390)', async ({ studio }) => {
    const guide = await guidePage(studio);
    assert.deepEqual(await guide.locator('.wz-step span:not(.wz-dot)').allInnerTexts(), ['Name and place', 'Data', 'Start from…']);
    await guide.getByRole('button', { name: 'Close guide' }).waitFor();
    await guide.getByRole('button', { name: 'Back' }).click();
    await guide.locator('.wz h2', { hasText: 'Name and place' }).waitFor();
    assert.equal(await guide.getByRole('button', { name: 'Back' }).isDisabled(), true);
    assert.equal(await guide.getByLabel('Name').inputValue(), 'Sample district');
    await guide.getByRole('button', { name: 'Next' }).click();
    await guide.locator('.wz h2', { hasText: 'Data' }).waitFor();
  });

  test('a move the ground cannot follow is refused and writes nothing; a new name alone moves the table', async ({ studio }) => {
    const { tv } = await controller(studio);
    const guide = await guidePage(studio);
    await guide.locator('.wz-step button', { hasText: 'Name and place' }).click();
    await guide.getByLabel('Name').fill('Sample square');
    // The sample's ground is a raw height grid made for its extent, so it cannot move; the guide says why and stays.
    // A new scale changes the ground, never the table (change 1 of the editor redesign).
    await guide.getByRole('button', { name: '1 : 2 000' }).click();
    await guide.locator('.wz-scale-words', { hasText: 'Shows 2 000 × 1 200 m' }).waitFor();
    await guide.getByRole('button', { name: 'Move the table' }).click();
    await guide.getByRole('alert').getByText(/GeoTIFF/).waitFor();
    assert.equal(studio.saved().name, 'Sample district', 'a refused move writes nothing');
    await guide.getByRole('button', { name: '1 : 1 000' }).click();
    await guide.getByRole('button', { name: 'Move the table' }).click();
    await guide.waitForFunction(() => document.querySelector('.wz h2')?.textContent === 'Data' && document.querySelector('.ed-name strong')?.textContent === 'Sample square');
    assert.equal(studio.saved().name, 'Sample square');
    // Every surface starts again. The controller has no header in its rails; it carries the name in its title.
    await tv.waitForFunction(() => document.title.endsWith('· Sample square'));
  });

  test('a scale typed digit by digit keeps the table its size (#1071)', async ({ studio }) => {
    const guide = await guidePage(studio);
    await guide.locator('.wz-step button', { hasText: 'Name and place' }).click();
    await guide.getByRole('radio', { name: '100 × 60 cm' }).click();
    const scale = guide.getByRole('spinbutton', { name: 'Scale 1 :' });
    await scale.fill('');
    // 1 : 1, 1 : 12 and 1 : 125 pass on the way; 1 : 12 used to round the table to 100 × 58.4 cm.
    await scale.pressSequentially('1250', { delay: 60 });
    await guide.locator('.wz-scale-words', { hasText: 'Shows 1 250 × 750 m' }).waitFor();
    assert.equal(await guide.getByRole('radio', { name: '100 × 60 cm' }).getAttribute('aria-checked'), 'true');
    assert.equal(await guide.getByRole('radio', { name: 'Other size…' }).getAttribute('aria-checked'), 'false');
  });

  test('Data takes every file in one drop and sorts each by what it holds (redesign change 1)', async ({ studio }) => {
    const guide = await guidePage(studio);
    const kit = path.join(root, 'samples', 'kit');
    await guide.getByLabel('Files for the table').setInputFiles(['buildings.geojson', 'trees.csv', 'streets.geojson', 'zones.geojson', 'overlay.png', 'sounds/robin.wav'].map((f) => path.join(kit, f)));
    const row = (file) => guide.locator(`.wz-sort tr[data-file="${file}"]`);
    await guide.getByRole('button', { name: 'Bring in 6 files' }).waitFor();
    const kind = (file) => row(file).getByRole('combobox').inputValue();
    // Areas with heights, points with a species column, lines by their road type; the rest by name.
    assert.deepEqual(await Promise.all(['buildings.geojson', 'trees.csv', 'zones.geojson', 'overlay.png', 'robin.wav'].map(kind)), ['Buildings', 'Trees', 'Other data', 'Picture or video', 'Sound']);
    assert.match(await row('buildings.geojson').locator('.wz-sort-words').innerText(), /heights in height/);
    assert.match(await kind('streets.geojson'), /^Streets/);
    await studio.shot(guide.locator('.wz-drop'), 'wizard-drop-sorted');
    // A wrong guess is one pick away: the zones are left out.
    await row('zones.geojson').getByRole('combobox').click();
    await guide.getByRole('option', { name: 'Leave it out' }).click();
    await guide.getByRole('button', { name: 'Bring in 5 files' }).click();
    // One reload after the last file; the guide comes back at Data and says what came in.
    await guide.locator('.wz-drop-done', { hasText: 'Brought in 5 files' }).waitFor({ timeout: 60_000 });
    await guide.locator('.wz-place[data-target="trees"] .wz-state', { hasText: 'On the table' }).waitFor();
    const saved = studio.saved();
    assert.ok(!JSON.stringify(saved.data).includes('zones'), 'a file left out is not brought in');
    assert.ok(fs.existsSync(path.join(studio.site, 'data', 'media', 'overlay.png')), 'the picture is in the library');
    assert.ok(fs.existsSync(path.join(studio.site, 'data', 'sounds', 'robin.wav')), 'the sound is in the library');
  });

  test('a model dropped after the others joins the list instead of leaving it (#1079)', async ({ studio }) => {
    const guide = await guidePage(studio);
    const kit = path.join(root, 'samples', 'kit');
    await guide.getByLabel('Files for the table').setInputFiles(['trees.csv', 'overlay.png'].map((f) => path.join(kit, f)));
    await guide.getByRole('button', { name: 'Bring in 2 files' }).waitFor();
    // A second drop, of the model alone: it waits in the list, so Bring in keeps it for after the reload.
    const stl = path.join(fs.mkdtempSync(path.join(require('os').tmpdir(), 'mrs-stl-')), 'mesh.stl');
    fs.writeFileSync(stl, 'solid m\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 10 0 0\nvertex 0 10 0\nendloop\nendfacet\nendsolid m\n');
    await guide.getByLabel('Files for the table').setInputFiles(stl);
    await guide.getByRole('button', { name: 'Bring in 3 files' }).waitFor();
    assert.equal(await guide.locator('.wz-sort tr[data-file="mesh.stl"]').getByRole('combobox').inputValue(), '3D model');
    assert.equal(await guide.locator('.wz-sort tr[data-file="trees.csv"]').getByRole('combobox').inputValue(), 'Trees');
    await studio.shot(guide.locator('.wz-drop'), '1079-drop-adds-model');
  });

  test('Data adds a file beside the earlier one, so Undo can bring it back (#512)', async ({ studio }) => {
    const guide = await guidePage(studio);
    assert.equal(await guide.locator('.wz-place[data-target="buildings"] .wz-state').textContent(), 'On the table');
    await guide.getByLabel('File for Trees').setInputFiles(path.join(studio.site, 'data', 'trees.geojson'));
    await guide.locator('.wz-place[data-target="trees"] .wz-summary', { hasText: /trees/ }).waitFor();
    await studio.shot(guide, 'wizard-place');
    await guide.getByRole('button', { name: 'Add to the library' }).click();
    // Every surface starts again with the new data, and the guide comes back where it was.
    await guide.waitForFunction(() => !document.querySelector('.wz-report') && document.querySelector('.wz h2')?.textContent === 'Data');
    await guide.locator('.wz-place[data-target="trees"] .wz-state', { hasText: 'On the table' }).waitFor();
    // The table names the trees it now uses, and that file is there. Data that differs from what
    // was there is saved beside it (trees.v2.geojson).
    const treesFile = JSON.stringify(studio.saved()).match(/"(data\/trees(?:\.v\d+)?\.geojson)"/)?.[1];
    assert.ok(treesFile && fs.existsSync(path.join(studio.site, treesFile)), 'the file is written into the table');
    assert.ok(fs.existsSync(path.join(studio.site, 'data', 'trees.geojson')), 'the earlier trees are kept');
  });

  test('Data refuses a file that is not what was asked for, with a reason', async ({ studio }) => {
    const guide = await guidePage(studio);
    await guide.getByLabel('File for Buildings', { exact: true }).setInputFiles(path.join(studio.site, 'data', 'trees.geojson'));
    const buildings = guide.locator('.wz-place[data-target="buildings"]');
    await buildings.locator('.wz-issue.is-blocker').waitFor();
    assert.equal(await buildings.getByRole('button', { name: 'Add to the library' }).isDisabled(), true);
    await buildings.getByRole('button', { name: 'Cancel' }).click();
  });

  test('a ground file that does not say where it is is read again in the system the author names', async ({ studio }) => {
    const guide = await guidePage(studio);
    const ground = guide.locator('.wz-place[data-target="terrain"]');
    await guide.getByLabel('File for Ground').setInputFiles(path.join(root, 'crates', 'mrs-site', 'tests', 'fixtures', 'campus-terrain.tif'));
    await guide.getByLabel('EPSG code of the file').fill('3006');
    await ground.getByRole('button', { name: 'Read it again' }).click();
    // Read as that system it lies far from this table, and the host says so.
    await ground.locator('.wz-issue.is-blocker', { hasText: /table/ }).waitFor();
    // The code stays in reach, to try another.
    assert.equal(await guide.getByLabel('EPSG code of the file').inputValue(), '3006');
    assert.equal(await ground.getByRole('button', { name: 'Add to the library' }).isDisabled(), true);
    await ground.getByRole('button', { name: 'Cancel' }).click();
  });

  test('a starter sets the layers, the map life and the theme, and another takes it back (#390)', async ({ studio }) => {
    const guide = await guidePage(studio);
    await guide.getByRole('button', { name: 'Next' }).click();
    await guide.locator('.wz h2', { hasText: 'Start from…' }).waitFor();
    assert.deepEqual(await guide.locator('.wz-starter').evaluateAll((cards) => cards.map((c) => c.dataset.starter)), ['climate', 'story', 'blank']);
    const savedTv = () => studio.saved().tv;
    // The sample has most layers already; Story adds its slides, in one slideshow.
    await guide.locator('.wz-starter[data-starter="story"]').click();
    await guide.locator('.wz-starter[data-starter="story"][aria-checked="true"]').waitFor();
    await until(() => studio.savedLayers().some((l) => l.package === 'media') && savedTv().theme_name === 'paper', 'Story adding its slides and setting its theme');
    // Another pick takes back what the first added, and keeps the table's own layers.
    await guide.locator('.wz-starter[data-starter="climate"]').click();
    await guide.locator('.wz-starter[data-starter="climate"][aria-checked="true"]').waitFor();
    await until(() => !studio.savedLayers().some((l) => l.package === 'media') && savedTv().theme_name === 'forest', 'Climate taking the slides back and setting its theme');
    assert.ok(studio.savedLayers().some((l) => l.package === 'wind'), 'the table keeps its own layers');
    await studio.shot(guide, 'wizard');
    await guide.locator('.wz-starter[data-starter="blank"]').click();
    await guide.locator('.wz-starter[data-starter="blank"][aria-checked="true"]').waitFor();
    // Blank keeps the default look, which leaves no tv settings of its own behind.
    await until(() => !savedTv().theme_name, 'Blank going back to the default theme');
    assert.deepEqual(savedTv(), { attract_s: 2, idle_reset_s: 0 }, 'the default look leaves no tv settings behind');
  });

  test('a closed guide stops listening: an edit keeps the open layer (#1066)', async ({ studio }) => {
    const guide = await guidePage(studio);
    await guide.getByRole('button', { name: 'Close guide' }).click();
    await guide.locator('.ed-left-panel .tt').waitFor();
    const wind = guide.locator('.tt-row[data-ref="wind"]').first();
    await wind.click();
    await wind.and(guide.locator('[aria-current="true"]')).waitFor();
    // Any change to the arrangement redrew the closed guide, whose Data step cleared the open layer.
    await guide.locator('.ed-tab[data-tab="home"]').click();
    await guide.locator('.ed-ribbon').getByText('Move down').click();
    await until(() => studio.saved().top.findIndex((t) => t.ref === 'wind') > 0, 'wind moved down');
    await guide.waitForTimeout(1500);
    assert.equal(await wind.getAttribute('aria-current'), 'true', 'the open layer stays open');
  });

  test('the last step hands over to the editor, which does not offer the guide again (#382)', async ({ studio }) => {
    const guide = await guidePage(studio);
    await guide.getByRole('button', { name: 'Next' }).click();
    await guide.getByRole('button', { name: 'Open the editor' }).click();
    await guide.locator('.ed-left-panel .tt').waitFor();
    assert.equal(await guide.locator('.wz').count(), 0);
    // A reload stays in the editor.
    assert.equal(await guide.evaluate(() => location.search.includes('welcome')), false);
    // The guide only starts a table (#382): once in the editor, it does not come back as a second editor.
    assert.equal(await guide.getByRole('button', { name: 'Setup guide' }).count(), 0);
    // A table with its place, its map at rest and its layers has nothing left to ask for.
    assert.equal(await guide.locator('.ed-next').isVisible(), false);
    // Its first step is the table's Place tab (#382, redesign change 6), which Design › Place picks.
    await guide.locator('.ed-tab[data-tab="design"]').click();
    await guide.locator('[data-command="table.place"]').click();
    await guide.locator('.ed-inspector [data-setting="table.name"]').waitFor();
    assert.equal(await guide.locator('.ed-inspector [data-setting="table.timezone"]').count(), 1);
    assert.equal(await guide.locator('.tt-table[aria-current="true"]').count(), 1);
  });
});
