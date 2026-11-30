// Events on the table, phase 1 (#819): a data feed from Sources, its fields matched in the editor,
// fetched by the host and kept for offline use (#820, #821, #822).
const { test, assert, until } = require('./studio.cjs');
const http = require('node:http');

test.use({ setup: 'editor' });

/** A feed in Göteborg & Co's shape: two pages of two and one events, with pictures that must not travel. */
function feedServer() {
  const events = [
    { id: 1, title: { rendered: 'Julkonsert &#8211; Symfonikerna' }, link: 'https://example.org/1', featured_image: { url: 'https://example.org/1.jpg' },
      information: { place: 'Konserthuset', dates: [{ start: '2026-12-05 19:00', end: '2026-12-05 21:00' }], contact: { location: { lat: 57.6967, lng: 11.9792, address: 'Götaplatsen 8' } } }, pricing: { free: false } },
    { id: 2, title: { rendered: 'Lucia' }, link: 'https://example.org/2',
      information: { place: 'Domkyrkan', dates: [{ start: '2026-12-13 18:00', end: '2026-12-13 19:00' }], contact: { location: { lat: 57.7045, lng: 11.9637, address: 'Kungsgatan 20' } } }, pricing: { free: true } },
    { id: 3, title: { rendered: 'Julmarknad' }, link: 'https://example.org/3',
      information: { place: 'Liseberg', dates: [{ start: '2026-11-20', end: '2026-12-30' }], contact: { location: { lat: 57.6953, lng: 11.9918, address: 'Örgrytevägen 5' } } }, pricing: { free: false } },
  ];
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
    await editor.locator('.ed-tab[data-tab="insert"]').click();
    await editor.locator('.ed-ribbon [data-command="data.feed"]').click();
    const dialog = editor.locator('dialog.is-feed');
    await dialog.getByLabel('Address').fill('/v1/events?lang=en');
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
    await until(() => studio.saved().feeds?.events?.mapping?.title === 'title.rendered', 'the feed saved in site.json');
    const feed = studio.saved().feeds.events;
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
    await editor.locator('.ed-tab[data-tab="insert"]').click();
    await editor.locator('.ed-ribbon [data-command="data.feed"]').click();
    const dialog = editor.locator('dialog.is-feed');
    await dialog.getByLabel('Name on the table').fill('matches');
    await dialog.getByRole('button', { name: 'Fetch a sample' }).click();
    await dialog.locator('.ed-hint', { hasText: '0 of 3 have a place on the map' }).waitFor();
    await dialog.getByRole('button', { name: 'Add the feed' }).click();
    await until(() => Boolean(studio.saved().feeds?.matches), 'the feed saved');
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
    assert.equal(studio.saved().feeds.matches.venues, 'data/matches-venues.csv');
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
    await editor.locator('.ed-tab[data-tab="insert"]').click();
    await editor.locator('.ed-ribbon [data-command="data.feed"]').click();
    const dialog = editor.locator('dialog.is-feed');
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
    await until(() => studio.saved().feeds?.events?.groups?.length === 3, 'the groups saved');
    const saved = studio.saved().feeds.events.groups;
    assert.deepEqual(saved.map((g) => [g.name, g.match, g.season ?? null]), [['Christmas', ['Jul'], '11-15/01-06'], ['Music & stage', ['Konsert'], null], ['Sport & outdoors', ['Sport'], null]]);
  } finally {
    server.close();
  }
});
