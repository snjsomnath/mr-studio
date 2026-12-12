import { test } from 'node:test';
import assert from 'node:assert/strict';
import { categoryCounts, groupOf, inSeason } from '../src/feeds/feed-groups.ts';
import { itemsToGeojson, mapRows } from '../src/feeds/feed-map.ts';
import { paintScale } from '../src/recipe/recipe.ts';
import { resolvePalette } from '../src/draw/palette.ts';

const groups = [
  { name: 'Christmas', colour: '@cat3', match: ['Jul', 'Christmas markets'], season: '11-15/01-06' },
  { name: 'Music & stage', colour: '#d04a7a', match: ['Konsert', 'Teater'] },
  { name: 'Markets', match: ['Marknad', 'Christmas markets'] },
];
const zone = 'Europe/Stockholm';

test('a season may wrap the new year', () => {
  assert.equal(inSeason('11-15/01-06', Date.UTC(2026, 11, 24), zone), true);
  assert.equal(inSeason('11-15/01-06', Date.UTC(2027, 0, 6, 12), zone), true);
  assert.equal(inSeason('11-15/01-06', Date.UTC(2027, 1, 1), zone), false);
  assert.equal(inSeason('06-01/08-31', Date.UTC(2027, 6, 1), zone), true);
  assert.equal(inSeason(undefined, Date.UTC(2027, 1, 1), zone), true);
});

test('the first group that takes a category wins; out of season it falls to the next', () => {
  assert.equal(groupOf(['konsert', 'JUL'], groups, Date.UTC(2026, 11, 5), zone)?.name, 'Christmas');
  assert.equal(groupOf(['Konsert', 'Jul'], groups, Date.UTC(2027, 2, 5), zone)?.name, 'Music & stage');
  assert.equal(groupOf(['Christmas markets'], groups, Date.UTC(2027, 2, 5), zone)?.name, 'Markets');
  assert.equal(groupOf(['Föreläsning'], groups, Date.UTC(2026, 11, 5), zone), null);
});

test('points carry their group and its colour, by their own date', () => {
  const rows = [
    { id: 'a', title: 'Julkonsert', category: ['Konsert', 'Jul'], lat: 57.7, lon: 11.9, dates: [{ start: '2026-12-05 19:00' }, { start: '2027-02-05 19:00' }] },
    { id: 'b', title: 'Föredrag', category: 'Föreläsning', lat: 57.7, lon: 11.9, start: '2026-12-06 18:00' },
  ];
  const items = mapRows(rows as never, { id: 'id', title: 'title', category: 'category', lat: 'lat', lon: 'lon', dates: 'dates', start: 'start' }, { zone });
  const out = itemsToGeojson(items, { from: Date.UTC(2026, 10, 1), to: Date.UTC(2027, 2, 1), zone }, { groups, other_group: 'Other' });
  const props = out.features.map((f) => (f as { properties: Record<string, unknown> }).properties);
  assert.deepEqual(props.map((p) => [p.group, p.group_colour]), [['Christmas', '@cat3'], ['Music & stage', '#d04a7a'], ['Other', '@neutral']]);
  // A category paint by group uses the carried colours.
  const scale = paintScale({ by: 'group', kind: 'category' }, props, resolvePalette(undefined));
  assert.equal(scale.legend.find((l) => l.label === 'Music & stage')?.color, '#d04a7a');
  assert.deepEqual(categoryCounts(items), [{ category: 'Föreläsning', count: 1 }, { category: 'Jul', count: 1 }, { category: 'Konsert', count: 1 }]);
});

test('without groups nothing is added', () => {
  const items = mapRows([{ id: 'a', title: 'x', lat: 1, lon: 1 }] as never, { id: 'id', title: 'title', lat: 'lat', lon: 'lon' });
  assert.equal('group' in (itemsToGeojson(items).features[0] as { properties: object }).properties, false);
});

test("a layer's feed credits come with no setup (#831)", async () => {
  const { feedCredits } = await import('../src/feeds/feed-map.ts');
  const feeds = { events: { source: 'gbg', credit: 'Source: goteborg.com/Göteborg & Co' }, open: { source: 'x', credit: 'Malmö stad', licence: 'CC BY 4.0' }, bare: { source: 'y' } };
  assert.deepEqual(feedCredits({ data: [{ dataset: 'events' }, { dataset: 'open' }, { dataset: 'bare' }, { dataset: 'buildings' }, { dataset: 'events' }] }, feeds), ['Source: goteborg.com/Göteborg & Co', 'Malmö stad (CC BY 4.0)']);
  assert.deepEqual(feedCredits(undefined, feeds), []);
});
