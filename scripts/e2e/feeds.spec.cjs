// Events on the table, phase 1 (#819): a data feed from Sources, its fields matched in the editor,
// fetched by the host and kept for offline use (#820, #821, #822).
const { test, assert, until, phoneJoined } = require('./studio.cjs');
const http = require('node:http');

/** Brings a file of the table folder into its library as Add data does, as the dataset `name`. */
async function importData(studio, name, file) {
  const fs = require('node:fs');
  const path = require('node:path');
  const response = await fetch(`${studio.base}/api/data/import?target=${encodeURIComponent(`data:${name}`)}`, {
    method: 'POST',
    headers: { 'X-Filename': encodeURIComponent(path.basename(file)) },
    body: fs.readFileSync(path.join(studio.site, file)),
  });
  if (response.status !== 200) throw new Error(`${file} was not taken: ${await response.text()}`);
}

test.use({ setup: 'editor' });

/** A feed in Göteborg & Co's shape: two pages of two and one events, with pictures that must not travel. */
function feedServer(extra = {}) {
  const events = [
    { id: 1, title: { rendered: 'Julkonsert &#8211; Symfonikerna' }, link: 'https://example.org/1', featured_image: { url: 'https://example.org/1.jpg' },
      information: { place: 'Konserthuset', dates: [{ start: '2026-12-05 19:00', end: '2026-12-05 21:00' }], contact: { location: { lat: 57.6967, lng: 11.9792, address: 'Götaplatsen 8' } } }, pricing: { free: false } },
    { id: 2, title: { rendered: 'Lucia' }, link: 'https://example.org/2',
      information: { place: 'Domkyrkan', dates: [{ start: '2026-12-13 18:00', end: '2026-12-13 19:00' }], contact: { location: { lat: 57.7045, lng: 11.9637, address: 'Kungsgatan 20' } } }, pricing: { free: true } },
    { id: 3, title: { rendered: 'Julmarknad' }, link: 'https://example.org/3',
      information: { place: 'Liseberg', dates: [{ start: '2026-11-20', end: '2026-12-30' }], contact: { location: { lat: 57.6953, lng: 11.9918, address: 'Örgrytevägen 5' } } }, pricing: { free: false } },
  ];
  for (const [id, more] of Object.entries(extra)) Object.assign(events.find((e) => String(e.id) === id), more);
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    const page = Number(url.searchParams.get('page') ?? 1);
    const size = Number(url.searchParams.get('per_page') ?? 2);
    const slice = events.slice((page - 1) * size, page * size);
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ events: slice, paging: { page, total: events.length } }));
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

test('a data feed is added from Sources, its fields matched with pickers, and fetched by the host (#820, #822)', async ({ studio }) => {
  const server = await feedServer();
  try {
    const at = `http://127.0.0.1:${server.address().port}`;
    const added = await fetch(`${studio.base}/api/sources`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'feed', name: 'City events', url: at }) });
    assert.ok(added.ok, await added.text());
    const editor = await studio.open('/edit', { width: 1440, height: 900 });
    await editor.locator('.ed-tab[data-tab="data"]').click();
    // Add data, From a web address (#841): one way to bring data in.
    await editor.locator('.ed-ribbon [data-command="data.add"]').click();
    const dialog = editor.locator('dialog.is-add-data');
    await dialog.getByRole('tab', { name: 'From a web address' }).click();
    await dialog.getByLabel('Address').fill('/v1/events?lang=en');
    await studio.shot(dialog, 'feeds/841-add-data-web');
    await dialog.getByLabel('Pages').selectOption('page');
    await dialog.getByLabel('Size parameter').fill('per_page');
    await dialog.getByLabel('Items per page').fill('2');
    await dialog.getByLabel('Name on the table').fill('events');
    await dialog.getByRole('button', { name: 'Fetch a sample' }).click();
    const map = dialog.locator('table.ed-feed-map');
    await map.waitFor();
    // Guessed: the title from title.rendered, a list of dates, the place, and where it is.
    const picked = (role) => map.locator('tr', { has: editor.locator('th', { hasText: new RegExp(`^${role}$`) }) }).locator('select');
    assert.equal(await picked('Title').inputValue(), 'title.rendered');
    assert.equal(await picked('Dates').inputValue(), 'information.dates');
    assert.equal(await picked('Latitude').inputValue(), 'information.contact.location.lat');
    assert.equal(await map.locator('select option[value^="featured_image"]').count(), 0, 'pictures are never offered');
    await dialog.locator('.ed-hint', { hasText: '2 of 2 have a place on the map' }).waitFor();
    await map.locator('td', { hasText: 'Julkonsert – Symfonikerna' }).waitFor();
    await map.locator('td', { hasText: 'Sat 5 Dec 2026, 19:00, Stockholm time to 21:00' }).waitFor();
    // Change one by hand: the link comes from the address field instead.
    await picked('Link').selectOption('information.contact.location.address');
    await picked('Link').selectOption('link');
    await map.scrollIntoViewIfNeeded();
    await studio.shot(dialog, 'feeds/822-match-fields');
    await dialog.getByRole('button', { name: 'Add the feed' }).click();
    await until(() => studio.saved().data?.events?.feed?.mapping?.title === 'title.rendered', 'the feed saved in site.json');
    const feed = studio.saved().data.events.feed;
    assert.deepEqual([feed.list, feed.pages.by, feed.pages.size], ['events', 'page', 2]);
    // The host fetched every page and keeps the joined answer.
    await until(async () => (await fetch(`${studio.base}/api/feeds/events`)).ok, 'the feed fetched');
    const kept = await (await fetch(`${studio.base}/api/feeds/events`)).json();
    assert.deepEqual(kept.events.map((e) => e.id), [1, 2, 3]);
    const status = (await (await fetch(`${studio.base}/api/feeds`)).json()).feeds[0];
    assert.deepEqual([status.ok, status.items, status.pages], [true, 3, 2]);
    await dialog.locator('.ed-feed-row', { hasText: '3 items' }).waitFor();
  } finally {
    server.close();
  }
});

test('places a feed only names are placed once by pasting a position (#825)', async ({ studio }) => {
  const events = [
    { id: 'a', title: 'Derby', start: '2026-12-05T15:00:00+01:00', venue: 'Ullevi' },
    { id: 'b', title: 'Final', start: '2026-12-06T15:00:00+01:00', venue: 'Ullevi' },
    { id: 'c', title: 'Julkonsert', start: '2026-12-05T19:00:00+01:00', venue: 'Konserthuset' },
  ];
  const server = http.createServer((_, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(events));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const at = `http://127.0.0.1:${server.address().port}`;
    const added = await fetch(`${studio.base}/api/sources`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'feed', name: 'Matches', url: at }) });
    assert.ok(added.ok, await added.text());
    const editor = await studio.open('/edit', { width: 1440, height: 900 });
    await editor.locator('.ed-tab[data-tab="data"]').click();
    // Add data, From a web address (#841): one way to bring data in.
    await editor.locator('.ed-ribbon [data-command="data.add"]').click();
    const dialog = editor.locator('dialog.is-add-data');
    await dialog.getByRole('tab', { name: 'From a web address' }).click();
    await dialog.getByLabel('Name on the table').fill('matches');
    await dialog.getByRole('button', { name: 'Fetch a sample' }).click();
    await dialog.locator('.ed-hint', { hasText: '0 of 3 have a place on the map' }).waitFor();
    await dialog.getByRole('button', { name: 'Add the feed' }).click();
    await until(() => Boolean(studio.saved().data?.matches?.feed), 'the feed saved');
    const places = dialog.locator('table.ed-feed-places');
    const row = (place) => places.locator('tr', { has: editor.locator('th', { hasText: place }) });
    await row('Ullevi').locator('td', { hasText: '2' }).first().waitFor();
    await row('Ullevi').locator('input').fill('57.7058, 11.9866');
    await row('Konserthuset').locator('input').fill('https://www.openstreetmap.org/#map=18/57.69670/11.97920');
    await row('Konserthuset').locator('input').blur();
    await places.scrollIntoViewIfNeeded();
    await studio.shot(dialog, 'feeds/825-places');
    await dialog.getByRole('button', { name: 'Save the places' }).click();
    await dialog.locator('.ed-hint', { hasText: 'Every place is on the map' }).waitFor();
    await dialog.locator('.ed-hint', { hasText: '3 of 3 have a place on the map' }).waitFor();
    assert.equal(studio.saved().data.matches.feed.venues, 'data/matches-venues.csv');
  } finally {
    server.close();
  }
});

test("a feed's categories fold into coloured groups, a seasonal one first (#826)", async ({ studio }) => {
  const events = [
    { id: 'a', title: 'Derby', start: '2026-12-05T15:00:00+01:00', category: 'Sport', lat: 57.7058, lon: 11.9866 },
    { id: 'b', title: 'Julkonsert', start: '2026-12-05T19:00:00+01:00', category: ['Konsert', 'Jul'], lat: 57.6967, lon: 11.9792 },
    { id: 'c', title: 'Vårkonsert', start: '2027-03-05T19:00:00+01:00', category: 'Konsert', lat: 57.6967, lon: 11.9792 },
    { id: 'd', title: 'Julmarknad', start: '2026-12-01T11:00:00+01:00', category: 'Jul', lat: 57.6953, lon: 11.9918 },
  ];
  const server = http.createServer((_, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(events));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const at = `http://127.0.0.1:${server.address().port}`;
    const added = await fetch(`${studio.base}/api/sources`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'feed', name: 'Events', url: at }) });
    assert.ok(added.ok, await added.text());
    const editor = await studio.open('/edit', { width: 1440, height: 900 });
    await editor.locator('.ed-tab[data-tab="data"]').click();
    // Add data, From a web address (#841): one way to bring data in.
    await editor.locator('.ed-ribbon [data-command="data.add"]').click();
    const dialog = editor.locator('dialog.is-add-data');
    await dialog.getByRole('tab', { name: 'From a web address' }).click();
    await dialog.getByLabel('Name on the table').fill('events');
    await dialog.getByRole('button', { name: 'Fetch a sample' }).click();
    const groups = dialog.locator('.ed-feed-groups');
    await groups.waitFor();
    for (let n = 0; n < 3; n++) await groups.getByRole('button', { name: 'Add a group' }).click();
    const names = groups.getByLabel('Group name');
    await names.nth(0).fill('Christmas');
    await names.nth(0).blur();
    await names.nth(1).fill('Music & stage');
    await names.nth(1).blur();
    await names.nth(2).fill('Sport & outdoors');
    await names.nth(2).blur();
    await groups.getByLabel('Christmas season').selectOption('11-15/01-06');
    await groups.getByLabel('Jul group').selectOption('Christmas');
    await groups.getByLabel('Konsert group').selectOption('Music & stage');
    await groups.getByLabel('Sport group').selectOption('Sport & outdoors');
    await groups.scrollIntoViewIfNeeded();
    await studio.shot(dialog, 'feeds/826-groups');
    await dialog.getByRole('button', { name: 'Add the feed' }).click();
    await until(() => studio.saved().data?.events?.feed?.groups?.length === 3, 'the groups saved');
    const saved = studio.saved().data.events.feed.groups;
    assert.deepEqual(saved.map((g) => [g.name, g.match, g.season ?? null]), [['Christmas', ['Jul'], '11-15/01-06'], ['Music & stage', ['Konsert'], null], ['Sport & outdoors', ['Sport'], null]]);
  } finally {
    server.close();
  }
});

test('a plain CSV of events with start and end comes up, starts, is on and winds down over a period (#828)', async ({ studio }) => {
  const fs = require('node:fs');
  const path = require('node:path');
  // Three evening events and a long exhibition, around the sample table, on 5 Dec 2026.
  fs.writeFileSync(path.join(studio.site, 'data', 'evening.csv'), [
    'name,start,end,lon,lat,group,group_colour',
    'Julkonsert,2026-12-05 19:00,2026-12-05 21:00,11.9686,57.7008,Music & stage,@cat2',
    'Jazz,2026-12-05 19:00,2026-12-05 22:30,11.9686,57.7008,Music & stage,@cat2',
    'Lucia,2026-12-05 20:00,2026-12-05 20:45,11.9724,57.6992,Christmas,@cat1',
    'Late show,2026-12-05 23:00,2026-12-06 00:30,11.9668,57.6987,Music & stage,@cat2',
    'Exhibition,2026-11-01 11:00,2027-01-31 17:00,11.9712,57.7015,Art,@cat4',
  ].join('\n'));
  const remote = await studio.join('dev');
  await importData(studio, 'evening', 'data/evening.csv');
  await remote.request('layer.create', {
    id: 'evening',
    layer: {
      card: { name: 'Evening' },
      draws: ['evening'],
      look: [{ id: 'look', block: 'points', data: 'evening', props: { color: { by: 'group', kind: 'category' }, radius_mm: 6, glow: 0.6, spread: true } }],
      motion: [{ id: 'look-time', block: 'timeline', on: 'look', props: { column: 'start', end_column: 'end', period: 'custom', from: '2026-12-05T17:00', to: '2026-12-06T01:00', lead_min: 60, tail_min: 20 } }],
    },
  });
  await remote.request('group.move', { ref: 'evening', to: { in: 'top' } });
  await remote.request('layer.activate', { layer: 'evening', active: true });
  const table = await studio.open('/table?intro=0', { width: 1200, height: 720 });
  const tv = await studio.open('/tv?idle=0', { width: 1600, height: 900 });
  // 19:24: the two concerts on (spaced out), Lucia coming up, the late show not yet, the exhibition calmer.
  await remote.request('layer.set', { layer: 'evening', params: { time_play: false, time_at: 30 } });
  const open = tv.locator('.layer-open[data-layer="evening"]');
  await open.locator('.control', { hasText: 'When' }).locator('.control-value', { hasText: 'Sat 19:24' }).waitFor({ timeout: 15000 });
  await table.waitForTimeout(1500);
  await studio.shot(table, 'feeds/828-evening');
  await studio.shot(tv, 'feeds/828-evening-tv');
  // The same play head gives the same picture, after going forward and back.
  const at1930 = await table.screenshot();
  await remote.request('layer.set', { layer: 'evening', params: { time_at: 80 } });
  await open.locator('.control', { hasText: 'When' }).locator('.control-value', { hasText: 'Sat 23:24' }).waitFor({ timeout: 15000 });
  await remote.request('layer.set', { layer: 'evening', params: { time_at: 30 } });
  await open.locator('.control', { hasText: 'When' }).locator('.control-value', { hasText: 'Sat 19:24' }).waitFor({ timeout: 15000 });
  await table.waitForTimeout(1500);
  assert.ok((await table.screenshot()).equals(at1930), 'back at 19:24 the table looks as it did');
  remote.close();
});

test('the controller scrubs a period on a strip of events per hour, and Next start jumps to the next (#829)', async ({ studio }) => {
  const fs = require('node:fs');
  const path = require('node:path');
  fs.writeFileSync(path.join(studio.site, 'data', 'weekend.csv'), [
    'name,start,end,lon,lat,group,group_colour',
    'Friday jazz,2026-12-04 19:00,2026-12-04 22:00,11.9686,57.7008,Music & stage,@cat2',
    'Christmas market,2026-12-05 11:00,2026-12-05 18:00,11.9724,57.6992,Christmas,@cat1',
    'Julkonsert,2026-12-05 19:00,2026-12-05 21:00,11.9686,57.7008,Music & stage,@cat2',
    'Lucia,2026-12-05 20:00,2026-12-05 20:45,11.9724,57.6992,Christmas,@cat1',
    'Derby,2026-12-06 15:00,2026-12-06 17:00,11.9668,57.6987,Sport,@cat3',
  ].join('\n'));
  const remote = await studio.join('dev');
  await importData(studio, 'weekend', 'data/weekend.csv');
  await remote.request('layer.create', {
    id: 'weekend',
    layer: {
      card: { name: 'Weekend' },
      draws: ['weekend'],
      look: [{ id: 'look', block: 'points', data: 'weekend', props: { color: { by: 'group', kind: 'category' }, radius_mm: 6, spread: true } }],
      motion: [{ id: 'look-time', block: 'timeline', on: 'look', props: { column: 'start', end_column: 'end', period: 'custom', from: '2026-12-04T17:00', to: '2026-12-07T00:00' } }],
    },
  });
  await remote.request('group.move', { ref: 'weekend', to: { in: 'top' } });
  await remote.request('layer.activate', { layer: 'weekend', active: true });
  await remote.request('layer.set', { layer: 'weekend', params: { time_play: false, time_at: 0 } });
  await studio.open('/table?intro=0', { width: 1200, height: 720 });
  const tv = await studio.open('/tv?idle=0', { width: 1600, height: 900 });
  const open = tv.locator('.layer-open[data-layer="weekend"]');
  const strip = open.locator('.control-strip');
  await strip.waitFor();
  const when = open.locator('.control', { hasText: 'When' }).locator('.control-value');
  await when.filter({ hasText: 'Fri 17:00' }).waitFor({ timeout: 15000 });
  // Next start: Friday jazz just before 19:00, then the Christmas market on Saturday morning.
  await open.getByRole('button', { name: 'Next start' }).click();
  await when.filter({ hasText: /Fri 18:5\d/ }).waitFor({ timeout: 15000 });
  await open.getByRole('button', { name: 'Next start' }).click();
  await when.filter({ hasText: /Sat 10:5\d/ }).waitFor({ timeout: 15000 });
  // A tap on the strip jumps: three quarters of the 55 hours is Sunday about 10:15.
  const box = await strip.boundingBox();
  await tv.mouse.click(box.x + box.width * 0.75, box.y + box.height / 2);
  await when.filter({ hasText: /Sun 10:[0-2]\d/ }).waitFor({ timeout: 15000 });
  await open.locator('.control-strip-next').scrollIntoViewIfNeeded();
  await studio.shot(open, 'feeds/829-strip');
  remote.close();
});

test('events on the controller: one Show choice, the strip as the scrubber, no busy map, and Close (#917, #918, #941)', async ({ studio }) => {
  const fs = require('node:fs');
  const path = require('node:path');
  fs.writeFileSync(path.join(studio.site, 'data', 'show.csv'), [
    'name,start,end,lon,lat,group,group_colour',
    'Friday jazz,2026-12-04 19:00,2026-12-04 22:00,11.9686,57.7008,Music & stage,@cat2',
    'Christmas market,2026-12-05 11:00,2026-12-05 18:00,11.9724,57.6992,Christmas,@cat1',
    'Derby,2026-12-06 15:00,2026-12-06 17:00,11.9668,57.6987,Sport,@cat3',
  ].join('\n'));
  const remote = await studio.join('dev');
  await importData(studio, 'show', 'data/show.csv');
  await remote.request('layer.create', {
    id: 'show',
    layer: {
      card: { name: 'Show' },
      draws: ['show'],
      look: [{ id: 'look', block: 'points', data: 'show', props: { color: { by: 'group', kind: 'category' }, radius_mm: 6 } }],
      motion: [{ id: 'look-time', block: 'timeline', on: 'look', props: { column: 'start', end_column: 'end', period: 'custom', from: '2026-12-04T17:00', to: '2026-12-07T00:00' } }],
    },
  });
  await remote.request('group.move', { ref: 'show', to: { in: 'top' } });
  await remote.request('layer.activate', { layer: 'show', active: true });
  await remote.request('layer.set', { layer: 'show', params: { time_play: false, time_at: 50 } });
  await studio.open('/table?intro=0', { width: 1200, height: 720 });
  const tv = await studio.open('/tv?idle=0', { width: 1600, height: 900 });
  const open = tv.locator('.layer-open[data-layer="show"]');
  await open.locator('.control-strip').waitFor();
  // One choice, Now first; Pace is not on the controller and no map of every event sits on top.
  const show = open.getByRole('radiogroup', { name: 'Show' });
  assert.deepEqual(await show.getByRole('radio').allTextContents(), ['Now', 'Tonight', 'This weekend', 'Next 7 days', 'Its dates']);
  assert.equal(await open.getByRole('radiogroup', { name: 'Pace' }).count(), 0);
  assert.equal(await open.locator('.recipe-hero-map').count(), 0);
  // The plain slider steps aside: the strip is the scrubber, and a drag moves the play head.
  assert.equal(await open.locator('.control-range.has-strip > input[type="range"]').isVisible(), false);
  const when = open.locator('.control', { hasText: 'When' }).locator('.control-value');
  const strip = open.locator('.control-strip');
  const box = await strip.boundingBox();
  await tv.mouse.move(box.x + box.width * 0.1, box.y + box.height / 2);
  await tv.mouse.down();
  await tv.mouse.move(box.x + box.width * 0.75, box.y + box.height / 2, { steps: 8 });
  await tv.mouse.up();
  await when.filter({ hasText: /Sun 10:[0-2]\d/ }).waitFor({ timeout: 15000 });
  await studio.shot(open, 'feeds/917-show');
  // What's on belongs to the Events card only, not to the Sketch row kept beside it (#941).
  const lists = tv.locator('.whats-on:visible');
  assert.equal(await lists.count(), 1);
  assert.equal(await open.locator('.whats-on:visible').count(), 1);
  // Close turns the layer off, and no other layer shows an empty What's on (#941).
  await open.getByRole('button', { name: 'Close' }).click();
  await open.waitFor({ state: 'hidden' });
  await tv.locator('.layer-button', { hasText: 'Sunlight' }).click();
  await tv.locator('.layer-open[data-layer="sunlight"]').waitFor();
  assert.equal(await lists.count(), 0);
  await studio.shot(tv, 'feeds/941-other-layer');
  remote.close();
});

test("phones, the controller and the TV follow what is on as the guide scrubs (#832)", async ({ studio }) => {
  const fs = require('node:fs');
  const path = require('node:path');
  fs.writeFileSync(path.join(studio.site, 'data', 'whatson.csv'), [
    'name,start,end,lon,lat,group,group_colour,place,free,link',
    'Friday jazz,2026-12-04 19:00,2026-12-04 22:00,11.9686,57.7008,Music & stage,@cat2,Nefertiti,false,https://example.org/jazz',
    'Christmas market,2026-12-05 11:00,2026-12-05 18:00,11.9724,57.6992,Christmas,@cat1,Gustaf Adolfs torg,true,',
    'Julkonsert,2026-12-05 19:00,2026-12-05 21:00,11.9686,57.7008,Music & stage,@cat2,Nefertiti,false,',
    'Lucia,2026-12-05 20:00,2026-12-05 20:45,11.9724,57.6992,Christmas,@cat1,Gustaf Adolfs torg,true,',
    'Derby,2026-12-06 15:00,2026-12-06 17:00,11.9668,57.6987,Sport,@cat3,Ullevi,false,',
  ].join('\n'));
  const remote = await studio.join('dev');
  await importData(studio, 'whatson', 'data/whatson.csv');
  await remote.request('layer.create', {
    id: 'whatson',
    layer: {
      card: { name: 'Whats on' },
      draws: ['whatson'],
      look: [{ id: 'look', block: 'points', data: 'whatson', props: { color: { by: 'group', kind: 'category' }, radius_mm: 6, spread: true } }],
      motion: [{ id: 'look-time', block: 'timeline', on: 'look', props: { column: 'start', end_column: 'end', period: 'custom', from: '2026-12-04T17:00', to: '2026-12-07T00:00' } }],
    },
  });
  await remote.request('group.move', { ref: 'whatson', to: { in: 'top' } });
  await remote.request('layer.activate', { layer: 'whatson', active: true });
  // Saturday 20:15 is 51.25 h into the 55 h period: 27.3 %.
  await remote.request('layer.set', { layer: 'whatson', params: { time_play: false, time_at: 49.5 } });
  await studio.open('/table?intro=0', { width: 1200, height: 720 });
  const tv = await studio.open('/tv?idle=0', { width: 1600, height: 900 });
  const open = tv.locator('.layer-open[data-layer="whatson"]');
  const count = open.locator('.whats-on-count');
  await count.filter({ hasText: /Sat 20:\d\d · 2 on/ }).waitFor({ timeout: 15000 });
  await open.locator('.whats-on-item', { hasText: 'Lucia' }).waitFor();
  // The TV's count and its split by kind.
  await tv.locator('[data-panel="whatson/on-now"]', { hasText: '2' }).waitFor({ timeout: 15000 });
  await tv.locator('[data-panel="whatson/on-by-kind"]', { hasText: 'Christmas' }).waitFor();
  // A visitor's phone lists the same, filters by kind, and opens the details.
  const { phone, openApp } = await phoneJoined(studio);
  await openApp('Whats on');
  const list = phone.locator('.layer-card.is-open .whats-on');
  await list.locator('.whats-on-item', { hasText: 'Julkonsert' }).waitFor({ timeout: 15000 });
  await list.getByRole('button', { name: /^Christmas/ }).click();
  await list.locator('.whats-on-item', { hasText: 'Julkonsert' }).waitFor({ state: 'detached' });
  await list.locator('.whats-on-row', { hasText: 'Lucia' }).click();
  await list.locator('.whats-on-details', { hasText: 'Gustaf Adolfs torg' }).waitFor();
  await studio.shot(list, 'feeds/832-phone');
  // The guide scrubs to Sunday afternoon: phones and the TV follow.
  await remote.request('layer.set', { layer: 'whatson', params: { time_at: 85 } });
  await list.getByRole('button', { name: 'All' }).click();
  await list.locator('.whats-on-item', { hasText: 'Derby' }).waitFor({ timeout: 15000 });
  await count.filter({ hasText: /Sun 1\d:\d\d · 1 on/ }).waitFor({ timeout: 15000 });
  await tv.locator('[data-panel="whatson/on-by-kind"]', { hasText: 'Sport' }).waitFor({ timeout: 15000 });
  await studio.shot(tv, 'feeds/832-tv');
  remote.close();
});

test("a visitor's phone lists the next 7 days on its own, the table keeps its time, and items inside a layer stay off the list (#921)", async ({ studio }) => {
  const fs = require('node:fs');
  const path = require('node:path');
  // Times from now, so the next 7 days always hold them: the table reads them in its own time zone.
  const at = (hours) => new Date(Date.now() + hours * 3600000).toISOString().slice(0, 16);
  fs.writeFileSync(path.join(studio.site, 'data', 'soon.csv'), [
    'name,start,end,lon,lat,group,place',
    `A concert with a very long name that would push a phone page sideways if it could,${at(3)},${at(5)},11.9686,57.7008,Music & stage,Nefertiti jazz club at Hvitfeldtsplatsen`,
    `Market,${at(27)},${at(33)},11.9724,57.6992,Markets,Gustaf Adolfs torg`,
    `Derby,${at(75)},${at(77)},11.9668,57.6987,Sport,Ullevi`,
  ].join('\n'));
  const remote = await studio.join('dev');
  await importData(studio, 'soon', 'data/soon.csv');
  await remote.request('layer.create', {
    id: 'soon',
    layer: {
      card: { name: 'Coming up' },
      draws: ['soon'],
      look: [{ id: 'look', block: 'points', data: 'soon', props: { color: { by: 'group', kind: 'category' }, radius_mm: 6 } }],
      motion: [{ id: 'look-time', block: 'timeline', on: 'look', props: { column: 'start', end_column: 'end', period: 'next7' } }],
    },
  });
  await remote.request('group.move', { ref: 'soon', to: { in: 'top' } });
  // A layer that is not on the controller's list (here in Base) has no row of its own on a phone.
  await remote.request('layer.create', { id: 'soon-grid', layer: { package: 'grid' }, at: { in: 'base' } });
  await remote.request('layer.activate', { layer: 'soon', active: true });
  // The guide holds the table at the start of the week.
  await remote.request('layer.set', { layer: 'soon', params: { time_play: false, time_at: 0 } });
  await studio.open('/table?intro=0', { width: 1200, height: 720 });
  const { phone, openApp } = await phoneJoined(studio);
  assert.equal(await phone.getByRole('button', { name: /^Open Grid/ }).count(), 0, 'a layer off the controller\'s list has no row');
  await openApp('Coming up');
  const card = phone.locator('.layer-card.is-open');
  // The time strip is the guide's: no Play or When on the phone.
  assert.equal(await card.getByRole('checkbox', { name: /Play/ }).count(), 0, 'no Play on the phone');
  const list = card.locator('.whats-on');
  await list.getByRole('button', { name: 'Next 7 days' }).click({ timeout: 15000 });
  await list.locator('.whats-on-count', { hasText: 'Next 7 days · 3 listed' }).waitFor({ timeout: 15000 });
  await list.locator('.whats-on-item', { hasText: 'Derby' }).waitFor();
  await list.locator('.whats-on-own').waitFor();
  // Nothing on the page is wider than the phone.
  const wide = await phone.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  assert.ok(wide <= 0, `the page scrolls sideways by ${wide} px`);
  await studio.shot(phone, 'feeds/921-phone-own-list');
  // The table did not move: the phone's own list is the phone's alone, and At the table follows the guide again.
  await list.getByRole('button', { name: 'At the table' }).click();
  await list.locator('.whats-on-own').waitFor({ state: 'hidden' });
  remote.close();
});

test('scrubbing events moves Sunlight to the same moment: one table time (#836)', async ({ studio }) => {
  const fs = require('node:fs');
  const path = require('node:path');
  fs.writeFileSync(path.join(studio.site, 'data', 'weekend.csv'), [
    'name,start,end,lon,lat,group,group_colour',
    'Friday jazz,2026-12-04 19:00,2026-12-04 22:00,11.9686,57.7008,Music & stage,@cat2',
    'Christmas market,2026-12-05 11:00,2026-12-05 18:00,11.9724,57.6992,Christmas,@cat1',
    'Derby,2026-12-06 15:00,2026-12-06 17:00,11.9668,57.6987,Sport,@cat3',
  ].join('\n'));
  const remote = await studio.join('dev');
  await importData(studio, 'weekend', 'data/weekend.csv');
  await remote.request('layer.create', {
    id: 'weekend',
    layer: {
      card: { name: 'Weekend' },
      draws: ['weekend'],
      look: [{ id: 'look', block: 'points', data: 'weekend', props: { color: { by: 'group', kind: 'category' }, radius_mm: 6, spread: true } }],
      motion: [{ id: 'look-time', block: 'timeline', on: 'look', props: { column: 'start', end_column: 'end', period: 'custom', from: '2026-12-04T17:00', to: '2026-12-07T00:00' } }],
    },
  });
  await remote.request('group.move', { ref: 'weekend', to: { in: 'top' } });
  await remote.request('layer.activate', { layer: 'sunlight', active: true });
  // Sunlight playing its own midsummer day: the events take it over.
  await remote.request('layer.set', { layer: 'sunlight', params: { mode: 'instant', date: '2026-06-21', hour: 12, play: true } });
  await remote.request('layer.activate', { layer: 'weekend', active: true });
  await remote.request('layer.set', { layer: 'weekend', params: { time_play: false, time_at: 0 } });
  const table = await studio.open('/table?intro=0', { width: 1200, height: 720 });
  const sun = async () => {
    const look = await studio.join('dev');
    look.close();
    return look.state.layers.sunlight.params;
  };
  // Friday 17:00, where the period starts.
  await until(async () => {
    const p = await sun();
    return p.date === '2026-12-04' && Math.abs(p.hour - 17) < 0.1 && p.play === false;
  }, 'Sunlight at Friday 17:00, its own play stopped', 45000);
  // The guide scrubs to Saturday about 13:00 (20 of the 55 hours): Sunlight follows, day and hour.
  // Sunlight works out its shadows in software on the CI runner, which can hold the table for seconds.
  await remote.request('layer.set', { layer: 'weekend', params: { time_at: 36.4 } });
  await until(async () => {
    const p = await sun();
    return p.date === '2026-12-05' && Math.abs(p.hour - 13) < 0.2;
  }, 'Sunlight at Saturday 13:00', 45000);
  // A guide's own change to Sunlight stays while the events stand still.
  await remote.request('layer.set', { layer: 'sunlight', params: { hour: 9 } });
  await new Promise((done) => setTimeout(done, 1500));
  assert.equal((await sun()).hour, 9, 'the hour set by hand stays');
  await remote.request('layer.set', { layer: 'sunlight', params: { hour: 13 } });
  await new Promise((done) => setTimeout(done, 1000));
  await studio.shot(table, 'feeds/836-one-table-time');
  remote.close();
});

test('Göteborg & Co events: the source, the ready-made feed, then its layer from New layer (#833)', async ({ studio }) => {
  const server = await feedServer({ 1: { categories: ['Music & concerts', 'Julmys'] }, 2: { categories: ['Julmys'] }, 3: { categories: ['Markets', 'Julmys'] } });
  try {
    // As Sources adds it, but at a stand-in server.
    const added = await fetch(`${studio.base}/api/sources`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: 'goteborg-co', kind: 'feed', name: 'Göteborg & Co events', url: `http://127.0.0.1:${server.address().port}` }) });
    assert.ok(added.ok, await added.text());
    const editor = await studio.open('/edit', { width: 1440, height: 900 });
    await editor.locator('.ed-tab[data-tab="data"]').click();
    // Add data, From a web address (#841): one way to bring data in.
    await editor.locator('.ed-ribbon [data-command="data.add"]').click();
    const dialog = editor.locator('dialog.is-add-data');
    await dialog.getByRole('tab', { name: 'From a web address' }).click();
    // Everything is filled in: address, pages, name, credit.
    await dialog.locator('.ed-hint', { hasText: 'Ready-made for Göteborg & Co events' }).waitFor();
    assert.equal(await dialog.getByLabel('Address').inputValue(), '/v1/events?lang=en&order_by=eventdate');
    assert.equal(await dialog.getByLabel('Name on the table').inputValue(), 'goteborg-events');
    assert.equal(await dialog.getByLabel('Credit').inputValue(), 'Source: goteborg.com/Göteborg & Co');
    await dialog.getByRole('button', { name: 'Fetch a sample' }).click();
    await dialog.locator('table.ed-feed-map').first().waitFor();
    await studio.shot(dialog, 'feeds/833-ready-made');
    await dialog.getByRole('button', { name: 'Add the feed' }).click();
    await until(() => studio.saved().data?.['goteborg-events']?.feed?.preset === 'goteborg-co', 'the feed saved');
    assert.ok(studio.saved().data['goteborg-events'].feed.groups.some((g) => g.name === 'Christmas'));
    await until(async () => (await fetch(`${studio.base}/api/feeds/goteborg-events`)).ok, 'the feed fetched');
    await editor.keyboard.press('Escape');
    // Step two: New layer, Show your data: the feed is in the library.
    await editor.locator('.ed-tab[data-tab="insert"]').click();
    await editor.locator('.ed-ribbon [data-command="layer.new"]').click();
    const pick = editor.locator('dialog.lg-gallery');
    await pick.locator('.lg-card[data-data="goteborg-events"] .lg-pick').click();
    await until(() => studio.savedLayers().some((l) => (l.draws ?? []).includes('goteborg-events')), 'the Events layer saved');
    const recipe = studio.savedLayers().find((l) => (l.draws ?? []).includes('goteborg-events'));
    const place = recipe.motion.find((m) => m.block === 'place');
    assert.deepEqual([place.props.motion, place.props.effects['Markets & festivals']], ['event-mix', 'festoon']);
    await until(() => (studio.saved().top ?? []).some((t) => (studio.savedLayer(t.ref)?.draws ?? []).length > 0), 'on the table');
  } finally {
    server.close();
  }
});

test('a weekend of Göteborg & Co events scrubbed on the Events layer: effects by group, and one just off the table at its edge (#834)', async ({ studio }) => {
  const fs = require('node:fs');
  const path = require('node:path');
  // As the Göteborg & Co preset groups them, around the sample table (its east edge is about 11.9784).
  fs.writeFileSync(path.join(studio.site, 'data', 'gbg-weekend.csv'), [
    'name,start,end,lon,lat,group,group_colour,place,free',
    'Jazz night,2026-12-04 19:00,2026-12-04 23:00,11.9660,57.7010,Music & stage,@cat2,Nefertiti,false',
    'Light art walk,2026-12-04 16:00,2026-12-06 22:00,11.9720,57.6985,Art & exhibitions,@cat3,Röhsska,true',
    'Christmas market,2026-12-05 11:00,2026-12-05 19:00,11.9745,57.7020,Christmas,@warning,Liseberg,false',
    'Lucia concert,2026-12-05 19:30,2026-12-05 21:00,11.9660,57.7010,Christmas,@warning,Nefertiti,false',
    'Derby,2026-12-06 15:00,2026-12-06 17:00,11.9640,57.6975,Sport & outdoors,@cat1,Ullevi,false',
    'Food market,2026-12-05 12:00,2026-12-05 22:00,11.9700,57.7030,Markets & festivals,@cat7,Magasinsgatan,true',
    'City tour,2026-12-06 11:00,2026-12-06 14:00,11.9680,57.6990,Sights & tours,@cat4,Gustaf Adolfs torg,false',
    'Draken Live,2026-12-05 20:00,2026-12-05 23:30,11.9834,57.7000,Music & stage,@cat2,Draken,false',
    'Far away gig,2026-12-05 20:00,2026-12-05 23:30,11.9935,57.7000,Music & stage,@cat2,Elsewhere,false',
  ].join('\n'));
  const remote = await studio.join('dev');
  // The Events layer as eventsLayer() makes it, over this weekend.
  const effects = { Christmas: 'snow', 'Music & stage': 'light-cones', 'Art & exhibitions': 'paint', 'Sport & outdoors': 'crowd-wave', 'Markets & festivals': 'festoon', 'Sights & tours': 'tours', Other: 'festoon' };
  await importData(studio, 'gbg-weekend', 'data/gbg-weekend.csv');
  await remote.request('layer.create', {
    id: 'gbg',
    layer: {
      card: { name: 'Göteborg & Co events', icon: 'sparkle' },
      draws: ['gbg-weekend'],
      enter: 'fade',
      look: [{ id: 'look', block: 'points', data: 'gbg-weekend', props: { color: { by: 'group', kind: 'category' }, radius_mm: 5, glow: 0.5, spread: true, edge_m: 500 } }],
      motion: [
        { id: 'look-time', block: 'timeline', on: 'look', props: { column: 'start', end_column: 'end', period: 'custom', from: '2026-12-04T17:00', to: '2026-12-07T00:00' } },
        { id: 'look-place', block: 'place', on: 'look', props: { motion: 'event-mix', effects, effects_by: 'group', colours: 'category', streets: 'streets', buildings: 'buildings' } },
      ],
    },
  });
  await remote.request('group.move', { ref: 'gbg', to: { in: 'top' } });
  await remote.request('layer.activate', { layer: 'gbg', active: true });
  // Friday 17:00 to Monday 00:00 is 55 h: Friday 20:00 is 5.5 %, Saturday 20:30 is 50 %, Sunday 16:30 is 86.4 %.
  await remote.request('layer.set', { layer: 'gbg', params: { time_play: false, time_at: 5.5 } });
  const table = await studio.open('/table?intro=0', { width: 1200, height: 720 });
  const tv = await studio.open('/tv?idle=0', { width: 1600, height: 900 });
  const open = tv.locator('.layer-open[data-layer="gbg"]');
  const count = open.locator('.whats-on-count');
  await count.filter({ hasText: /Fri 20:\d\d · 2 on/ }).waitFor({ timeout: 15000 });
  await table.waitForTimeout(1500);
  const friday = await table.screenshot();
  await remote.request('layer.set', { layer: 'gbg', params: { time_at: 50 } });
  // Saturday night: the Lucia concert, the food market, the light walk, and Draken Live 300 m off the table, at its edge.
  await count.filter({ hasText: /Sat 20:\d\d · 4 on/ }).waitFor({ timeout: 15000 });
  await open.locator('.whats-on-item', { hasText: 'Draken Live' }).filter({ hasText: 'off the table' }).waitFor();
  assert.equal(await open.locator('.whats-on-item', { hasText: 'Far away gig' }).count(), 0, 'beyond 500 m it stays off');
  await table.waitForTimeout(1500);
  await studio.shot(table, 'feeds/834-saturday');
  const saturday = await table.screenshot();
  assert.ok(!saturday.equals(friday), 'the table changes as the guide scrubs');
  await remote.request('layer.set', { layer: 'gbg', params: { time_at: 86.4 } });
  await count.filter({ hasText: /Sun 16:\d\d · 2 on/ }).waitFor({ timeout: 15000 });
  remote.close();
});

test('a ready-made feed and its layer in one click from New layer (#840)', async ({ studio }) => {
  const server = await feedServer({ 1: { categories: ['Music & concerts'] }, 2: { categories: ['Julmys'] }, 3: { categories: ['Markets'] } });
  try {
    // The ready-made source, at a stand-in server so the test stays offline.
    const added = await fetch(`${studio.base}/api/sources`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: 'goteborg-co', kind: 'feed', name: 'Göteborg & Co events', url: `http://127.0.0.1:${server.address().port}` }) });
    assert.ok(added.ok, await added.text());
    assert.ok(!Object.values(studio.saved().data ?? {}).some((d) => d.source === 'feed'), 'no feed on the table yet');
    const editor = await studio.open('/edit', { width: 1440, height: 900 });
    await editor.locator('.ed-tab[data-tab="insert"]').click();
    await editor.locator('.ed-ribbon [data-command="layer.new"]').click();
    const pick = editor.locator('dialog.lg-gallery');
    const card = pick.locator('.lg-card', { hasText: 'Ready-made' }).locator('.lg-pick');
    await card.waitFor();
    await studio.shot(pick, 'feeds/840-one-click');
    await card.click();
    await until(() => studio.saved().data?.['goteborg-events']?.feed?.preset === 'goteborg-co', 'the feed added');
    await until(() => studio.savedLayers().some((l) => (l.draws ?? []).includes('goteborg-events')), 'the Events layer saved');
    const recipe = studio.savedLayers().find((l) => (l.draws ?? []).includes('goteborg-events'));
    assert.equal(recipe.motion.find((m) => m.block === 'place').props.motion, 'event-mix');
    assert.equal(recipe.motion.find((m) => m.block === 'timeline').props.end_column, 'end');
    await until(() => (studio.saved().top ?? []).some((t) => (studio.savedLayer(t.ref)?.draws ?? []).length > 0), 'on the table');
    // Through time's fine-tuning waits behind More (#843), closed at its defaults.
    await editor.locator('.ed-inspector .fp-tab[data-tab="motion"]').click();
    const more = editor.locator('.fp-blocks details.ed-more', { has: editor.locator('summary', { hasText: /^More$/ }) });
    await more.waitFor();
    assert.equal(await more.evaluate((d) => d.open), false);
    await editor.locator('.fp-blocks').getByText('Shows').first().waitFor();
    await studio.shot(editor.locator('.ed-inspector'), 'feeds/843-more');
    // Again: the table's feed is reused, not added twice.
    await editor.locator('.ed-ribbon [data-command="layer.new"]').click();
    await pick.locator('.lg-card[data-data="goteborg-events"]').waitFor();
    assert.equal(await pick.locator('.lg-card', { hasText: 'Ready-made' }).count(), 0);
  } finally {
    server.close();
  }
});

test.describe('a feed without times', () => {
  // Its source is not on this computer, so the table's request for it answers 503.
  test.use({ consoleErrors: false });

  test('a feed without times becomes a plain layer of points, not an Events layer (#842)', async ({ studio }) => {
    const remote = await studio.join('dev');
    await remote.request('feed.set', { name: 'sensors', feed: { source: 'city-sensors', name: 'Air sensors', mapping: { title: 'name', lon: 'lon', lat: 'lat', keep: ['pm25'] } } });
    const editor = await studio.open('/edit', { width: 1440, height: 900 });
    await editor.locator('.ed-tab[data-tab="insert"]').click();
    await editor.locator('.ed-ribbon [data-command="layer.new"]').click();
    const pick = editor.locator('dialog.lg-gallery');
    await pick.locator('.lg-card[data-data="sensors"] .lg-pick').click();
    await until(() => studio.savedLayers().some((l) => (l.draws ?? []).includes('sensors')), 'the layer saved');
    const recipe = studio.savedLayers().find((l) => (l.draws ?? []).includes('sensors'));
    assert.equal(recipe.look[0].block, 'points');
    assert.ok(!(recipe.motion ?? []).some((m) => m.block === 'timeline' || m.block === 'place'), 'no event time or effects');
    remote.close();
  });
});

test.describe('a feed not fetched yet', () => {
  // The feed has no server here, so the table's request for it answers 503, as before a first fetch.
  test.use({ consoleErrors: false });

  test("a layer reading a feed shows the feed's credit on the controller, with no setup (#831)", async ({ studio }) => {
    const remote = await studio.join('dev');
    await remote.request('feed.set', { name: 'events', feed: { source: 'goteborg-co', credit: 'Source: goteborg.com/Göteborg & Co' } });
    await remote.request('layer.create', {
      id: 'events',
      layer: {
        card: { name: 'Events' },
        draws: ['events'],
        look: [{ id: 'look', block: 'points', data: 'events' }],
      },
    });
    await remote.request('group.move', { ref: 'events', to: { in: 'top' } });
    await remote.request('layer.activate', { layer: 'events', active: true });
    await studio.open('/table?intro=0', { width: 1200, height: 720 });
    const tv = await studio.open('/tv?idle=0', { width: 1600, height: 900 });
    const credit = tv.locator('.layer-open[data-layer="events"] .layer-credit');
    await credit.filter({ hasText: 'Source: goteborg.com/Göteborg & Co' }).waitFor();
    await studio.shot(tv.locator('.layer-open[data-layer="events"] .layer-open-head'), 'feeds/831-credit');
    remote.close();
  });
});
