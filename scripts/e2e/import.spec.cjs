// Getting a table going: Add data, Your place's rows, the new-table page, and the editor inside the
// desktop app, where it drives the shell (#51, #63, #128, #129, #393, #580).
const { test, assert, kit } = require('./studio.cjs');
const path = require('node:path');

test.describe('import and new tables', () => {
  test('Add data draws what was read against the table before anything is written', async ({ studio }) => {
    const adder = await studio.open('/edit', { width: 1440, height: 900 });
    await adder.locator('.ed-tab[data-tab="data"]').click();
    await adder.locator('.ed-ribbon [data-command="data.add"]').click();
    const dialog = adder.locator('dialog.im-dialog');
    // Each file's kind is worked out from its name until one is picked (#1031); each kind explains
    // what its file should look like, folded away behind "Show the file format" (#712).
    await dialog.getByRole('combobox', { name: 'What the file holds' }).click();
    await studio.shot(dialog, 'import/712-picker');
    await dialog.getByRole('option', { name: 'Buildings', exact: true }).click();
    await studio.shot(dialog, 'import/712-format-folded');
    await dialog.locator('.im-format summary', { hasText: 'Show the file format' }).click();
    await dialog.locator('.im-example', { hasText: 'GeoJSON polygons' }).waitFor();
    await dialog.getByRole('combobox', { name: 'What the file holds' }).click();
    await dialog.getByRole('option', { name: /^Something else/ }).click();
    await dialog.getByLabel('Name of the dataset').fill('Places');
    await dialog.getByLabel('File for the dataset').setInputFiles(path.join(kit, 'places.geojson'));
    await dialog.locator('.im-map .im-map-table').waitFor();
    assert.equal(await dialog.locator('.im-map-data circle').count(), 6);
    await dialog.getByRole('button', { name: 'Add to the library' }).click();
    await adder.waitForFunction(() => !document.querySelector('dialog.im-dialog'));
    await adder.locator('.ed-left-panel .tt').waitFor();
    assert.deepEqual(studio.saved().data.places, { source: 'file', path: 'data/places.geojson' });
  });

  test('in Your place each row explains its file, and offers OpenStreetMap where it has the data', async ({ studio }) => {
    const adder = await studio.open('/edit?setup=1', { width: 1440, height: 900 });
    await adder.locator('.wz-step button', { hasText: 'Data' }).click();
    const streets = adder.locator('.wz-place[data-target="streets"]');
    await streets.getByRole('button', { name: 'What a streets file looks like' }).click();
    await streets.locator('.im-example', { hasText: 'LineString' }).waitFor();
    assert.equal(await streets.getByRole('button', { name: 'From OpenStreetMap' }).count(), 1);
    assert.equal(await adder.locator('.wz-place[data-target="trips"]').getByRole('button', { name: 'From OpenStreetMap' }).count(), 0);
  });

  test('the new-table page starts from the physical table, finds the place, and asks the app to create it (#128, #129, #580, redesign change 1)', async ({ studio }) => {
    // The page is for a table that does not exist yet; the app creates the table, and knows the
    // sizes of the author's own tables, which come first.
    const fresh = await studio.open('/new', { width: 1440, height: 900 }, {
      init: () => {
        window.shellCalls = [];
        window.__TAURI__ = {
          core: {
            invoke: async (command, args) => {
              if (command === 'table_sizes') return [{ width_cm: 80, height_cm: 80 }];
              window.shellCalls.push([command, args]);
              return '/sites/harbour';
            },
          },
        };
      },
    });
    await fresh.route('**/api/places?**', (route) =>
      route.fulfill({ json: { places: [{ name: 'Järntorget, Haga, Göteborg', short: 'Järntorget', lat: 57.6994, lon: 11.9529 }, { name: 'Järntorget, Stockholm', short: 'Järntorget', lat: 59.3236, lon: 18.0715 }] } }),
    );
    const words = () => fresh.locator('.wz-scale-words').innerText();
    const chip = (name) => fresh.getByRole('radio', { name, exact: true });
    // Your table: the author's own size first, then the usual ones.
    await chip('80 × 80 cm').waitFor();
    assert.deepEqual(await fresh.locator('.wz-table-chip').allInnerTexts(), ['80 × 80 cm', '100 × 60 cm', '120 × 80 cm', '150 × 100 cm', 'Other size…', 'No table yet']);
    assert.equal(await chip('100 × 60 cm').getAttribute('aria-checked'), 'true');
    await fresh.getByRole('button', { name: 'Create the table' }).click();
    await fresh.getByRole('alert').getByText('Give the table a name.').waitFor();
    // A place found by its name: two by that name, one picked, its name offered for the table.
    await fresh.getByLabel('Place').fill('Järntorget');
    await fresh.getByLabel('Place').press('Enter');
    await fresh.getByRole('option', { name: 'Järntorget, Haga, Göteborg' }).click();
    assert.equal(await fresh.getByLabel('Place').inputValue(), '57.69940, 11.95290');
    assert.equal(await fresh.getByLabel('Name').inputValue(), 'Järntorget');
    await fresh.getByLabel('Name').fill('Harbour');
    await fresh.getByLabel('Place').fill('');
    await fresh.getByRole('button', { name: 'Create the table' }).click();
    await fresh.getByRole('alert').getByText(/find the place by its name/i).waitFor();
    await fresh.getByLabel('Place').fill('https://www.openstreetmap.org/#map=16/57.7069/11.9386');
    await fresh.locator('.pm-handle.is-corner').waitFor();
    assert.match(await words(), /^Shows 1 250 × 750 m of ground at 1 : 1 250/);
    await studio.shot(fresh, 'new-table-first');
    // A scale picked keeps the table: only the ground changes, never the table as a side effect (P3).
    await fresh.getByRole('button', { name: '1 : 2 000' }).click();
    assert.match(await words(), /^Shows 2 000 × 1 200 m of ground at 1 : 2 000.*the table stays 100 × 60 cm/);
    await fresh.locator('input[name="scale"]').fill('1250');
    await fresh.locator('.wz-scale-words', { hasText: 'Shows 1 250 × 750 m of ground at 1 : 1 250' }).waitFor();
    assert.equal(await chip('100 × 60 cm').getAttribute('aria-checked'), 'true');
    // A table picked keeps the scale: a square table shows a square of ground.
    await chip('80 × 80 cm').click();
    await fresh.locator('.wz-scale-words', { hasText: 'Shows 1 000 × 1 000 m of ground at 1 : 1 250' }).waitFor();
    await chip('Other size…').click();
    await fresh.getByLabel('Table width, cm').fill('120');
    await fresh.getByLabel('Table height, cm').fill('60');
    await fresh.locator('.wz-scale-words', { hasText: 'Shows 1 500 × 750 m of ground at 1 : 1 250' }).waitFor();
    await chip('100 × 60 cm').click();
    await fresh.getByRole('button', { name: '1 : 1 000' }).click();
    // The table shows on the map, upright as it stands in the room. Turning turns the map under it.
    const centreOf = async (selector) => {
      const box = await fresh.locator(selector).boundingBox();
      return [box.x + box.width / 2, box.y + box.height / 2];
    };
    for (let i = 0; i < 2; i++) await fresh.getByRole('button', { name: 'Turn the map right' }).click();
    assert.equal(await fresh.getByLabel('Turned').inputValue(), '10');
    const [mx, my] = await centreOf('.pm-handle.is-centre');
    const [kx, ky] = await centreOf('.pm-handle.is-corner');
    assert.ok(kx > mx && ky < my && Math.abs((kx - mx) / (my - ky) - 1000 / 600) < 0.05, `the table stays upright: ${[mx, my, kx, ky]}`);
    // 3D-printing tiles, folded away with the turn: a grid on the map, and a clear problem when they do not fit (#129).
    await fresh.locator('.wz-more summary').click();
    await fresh.getByLabel('Show 3D-printing tiles').check();
    await fresh.getByLabel('Tile size, cm').fill('20');
    await fresh.locator('.wz-tiles', { hasText: '5 × 3 tiles, 15 to print.' }).waitFor();
    await fresh.getByLabel('Tile size, cm').fill('15');
    await fresh.locator('.wz-tiles .wz-problem', { hasText: 'not a whole number' }).waitFor();
    await fresh.getByRole('button', { name: 'Create the table' }).click();
    await fresh.locator('.wz-foot > .wz-problem', { hasText: 'not a whole number' }).waitFor();
    await fresh.getByLabel('Tile size, cm').fill('20');
    await studio.shot(fresh, 'new-table-tiles');
    // Dragging the frame's corner in covers less ground: the scale follows, the table stays.
    await fresh.waitForTimeout(200);
    const [nx, ny] = await centreOf('.pm-handle.is-centre');
    const [cx, cy] = await centreOf('.pm-handle.is-corner');
    await fresh.mouse.move(cx, cy);
    await fresh.mouse.down();
    await fresh.mouse.move(nx + (cx - nx) * 0.7, ny + (cy - ny) * 0.7, { steps: 8 });
    await fresh.mouse.up();
    const [, width, scale] = /^Shows ([\d ]+) ×.*at 1 : ([\d ]+)/.exec(await words()).map((n) => Number(String(n).replace(/ /g, '')));
    assert.ok(width > 600 && width < 800 && Math.abs(scale - width) < 2, `the corner takes the ground to 70% at the same table, got ${width} m at 1 : ${scale}`);
    assert.equal(await chip('100 × 60 cm').getAttribute('aria-checked'), 'true');
    await studio.shot(fresh, 'new-table-map');
    // No table yet: the ground is the choice, and a table to show it is suggested.
    await chip('No table yet').click();
    await fresh.getByLabel('Width, metres').fill('1600');
    await fresh.getByLabel('Height, metres').fill('1000');
    await fresh.locator('.wz-scale-words', { hasText: 'A table of 100 × 62.5 cm would show it at 1 : 1 600' }).waitFor();
    // Picking the table afterwards keeps that ground's width.
    await chip('100 × 60 cm').click();
    await fresh.locator('.wz-scale-words', { hasText: 'Shows 1 600 × 960 m of ground at 1 : 1 600' }).waitFor();
    await fresh.getByRole('button', { name: '1 : 1 000' }).click();
    await fresh.getByRole('button', { name: 'Create the table' }).click();
    await fresh.waitForFunction(() => window.shellCalls.length === 2);
    assert.deepEqual(await fresh.evaluate(() => window.shellCalls), [
      ['create_site', { site: { name: 'Harbour', lat: 57.7069, lon: 11.9386, width_m: 1000, height_m: 600, rotation_deg: 10, table_width_cm: 100, tile_cm: 20, detail: 'normal' } }],
      ['open_site', { path: '/sites/harbour', welcome: true }],
    ]);
    assert.deepEqual(await (await fetch(studio.base + '/features.json')).json(), { new_table_wizard: true });
  });

  test('inside the desktop app the editor drives the shell: Present, windows, Settings and File › Open (#51, #63, #393)', async ({ studio }) => {
    const shelled = await studio.open('/edit', { width: 1440, height: 900 }, {
      init: () => {
        window.shellCalls = [];
        let presenting = false;
        window.__TAURI__ = {
          core: {
            invoke: async (command, args) => {
              window.shellCalls.push(command === 'open_view' ? `open_view ${args.role}` : command === 'file_action' ? `file_action ${args.action}` : command);
              if (command === 'present') presenting = true;
              if (command === 'stop_presenting') presenting = false;
              if (command === 'colour_state') return { displays: [{ display: 0, name: 'Projector', role: null, colour: { saturation: 1.4, contrast: 1, brightness: 1, gamma: 1.2, temperature: 0.3, tint: 0 } }], presets: [], layers: [] };
              return { presenting };
            },
          },
        };
      },
    });
    await shelled.getByRole('button', { name: 'Present', exact: true }).click();
    // The sample's projector is not calibrated on this computer: Present asks first (#63).
    await shelled.locator('.ed-ask', { hasText: 'before presenting' }).getByRole('button', { name: 'Present anyway' }).click();
    await shelled.getByRole('button', { name: 'Stop presenting' }).click();
    await shelled.getByRole('button', { name: 'Present', exact: true }).waitFor();
    // Preview and "Open in a window" ask the app for a window, rather than window.open, which macOS drops (#51).
    let popups = 0;
    shelled.on('popup', () => popups++);
    await shelled.getByRole('tab', { name: 'View' }).click();
    for (const id of ['table', 'tv', 'dev']) await shelled.locator(`.ed-ribbon [data-command="window.${id}"]`).click();
    // In the app this computer's screens and colour have one home, File › Settings (#382, #393), and
    // Present › Screens and colour goes straight there (#935). The dialog keeps quality and sounds.
    await shelled.getByRole('tab', { name: 'Present' }).click();
    await shelled.locator('.ed-ribbon [data-command="dialog.screens"]', { hasText: 'Quality and sounds' }).click();
    await shelled.locator('dialog.is-screens [data-setting="computer.quality"]').waitFor();
    assert.equal(await shelled.locator('dialog.is-screens [data-setting="computer.colour"]').count(), 0, 'colour is set in Settings only');
    await studio.shot(shelled, 'screens-dialog-app');
    await shelled.locator('dialog.is-screens').getByRole('button', { name: 'Close' }).click();
    await shelled.locator('.ed-ribbon [data-command="dialog.computer"]').click();
    await shelled.waitForFunction(() => window.shellCalls.includes('open_settings'));
    // The logo is File › Open (#393): it keeps a picture of the map first, then asks the app for the list of tables.
    assert.equal(await shelled.getByRole('button', { name: 'All tables', exact: true }).count(), 0);
    await shelled.locator('button.ed-brand').click();
    assert.equal(await shelled.evaluate(() => window.mrsShellControls), true);
    await shelled.waitForFunction(() => window.shellCalls.includes('file_action open'));
    assert.deepEqual(await shelled.evaluate(() => window.shellCalls.filter((c) => c !== 'presenting_state' && c !== 'calibration_state')), [
      'present', 'stop_presenting', 'open_view table', 'open_view tv', 'open_view dev', 'open_settings', 'file_action open',
    ]);
    assert.equal(popups, 0, 'no browser window is opened inside the app');
  });
});
