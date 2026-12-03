// The game's rules on their own (#948): node --test samples/plugins/weather-the-city/test
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CARDS, districtAt, gameLength, newGame, phaseAt, play, ranking, resolve, restore, schedule, seeded, splitDistricts, summary } from '../rules.js';

/** A made-up town: buildings scattered over a 1000 x 600 m table, with traits as shares. */
function town(seed, count = 160) {
  const random = seeded(seed);
  const buildings = [];
  for (let i = 0; i < count; i++) {
    buildings.push({ id: i, centre: [random() * 1000, random() * 600], area: 200 + random() * 2000, flood: 0, heat: 0, roof: 0 });
  }
  // Traits as ranks, the way the plugin makes them from the table's data.
  for (const trait of ['flood', 'heat', 'roof']) {
    const order = buildings.map((b, i) => [random() + (trait === 'flood' ? b.centre[1] / 1200 : 0), i]).sort((a, b) => a[0] - b[0]);
    order.forEach(([, i], rank) => (buildings[i][trait] = rank / (count - 1)));
  }
  return buildings;
}

const joined = (n) => Array.from({ length: n }, (_, i) => ({ slot: i + 1, colour: '#fff', name: null, avatar: null }));

test('the years open gently, meet every event and end with rain and heat together', () => {
  for (let seed = 1; seed < 200; seed++) {
    const years = schedule(6, seed);
    assert.equal(years.length, 6);
    assert.ok(['rain', 'sun'].includes(years[0].events[0]));
    assert.deepEqual(years[5].events, ['rain', 'heat']);
    const seen = new Set(years.flatMap((y) => y.events));
    for (const kind of ['rain', 'heat', 'price', 'sun']) assert.ok(seen.has(kind), `seed ${seed} never has ${kind}`);
    for (let i = 1; i < 5; i++) assert.ok(years[i].severity > years[i - 1].severity);
  }
  assert.deepEqual(schedule(6, 42), schedule(6, 42), 'the same start time gives the same weather');
});

test('phases follow each other and the game ends', () => {
  assert.equal(phaseAt(-1, 6).phase, 'lobby');
  assert.equal(phaseAt(0, 6).phase, 'intro');
  assert.equal(phaseAt(5, 6).phase, 'forecast');
  assert.equal(phaseAt(5, 6).round, 0);
  assert.equal(phaseAt(10.5, 6).phase, 'plan');
  assert.equal(phaseAt(33, 6).phase, 'hit');
  assert.equal(phaseAt(40, 6).phase, 'payoff');
  assert.equal(phaseAt(44, 6).round, 1);
  const end = gameLength(6);
  assert.equal(phaseAt(end - 1, 6).phase, 'finale');
  assert.equal(phaseAt(end + 1, 6).phase, 'over');
  assert.ok(end > 200 && end < 300, `a normal game takes about 4 minutes, not ${end} s`);
});

test('districts split the buildings fairly and cover the table', () => {
  const buildings = town(7).map((b) => ({ ...b, weight: 1 + b.flood + b.heat + b.roof }));
  for (const n of [1, 2, 3, 4]) {
    const districts = splitDistricts(buildings, 1000, 600, n);
    assert.equal(districts.length, n);
    const weights = districts.map((d) => buildings.filter((b) => districtAt(b.centre, [d]) === 0).reduce((s, b) => s + b.weight, 0));
    const total = weights.reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(total - buildings.reduce((s, b) => s + b.weight, 0)) < 1e-6, 'every building is in one district');
    for (const w of weights) assert.ok(Math.abs(w - total / n) < total * 0.06, `district weights ${weights} are not even`);
  }
});

test('cards cost coins, stay in their district and need a building for solar', () => {
  const buildings = town(3);
  const game = newGame({ startedAt: 1, rounds: 6, pace: 'normal', buildings, width: 1000, height: 600, joined: joined(2) });
  const [a, b] = game.districts;
  const inA = [(a.x0 + a.x1) / 2, (a.y0 + a.y1) / 2];
  const inB = [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2];
  assert.equal(play(game, buildings, 1, 'tree', inB, 0).why, 'outside');
  assert.ok(play(game, buildings, 1, 'tree', inA, 0).ok);
  assert.equal(game.players[0].coins, 100 - CARDS.tree.cost);
  const home = buildings.findIndex((_, i) => game.homes[i] === 0);
  assert.ok(play(game, buildings, 1, 'solar', buildings[home].centre, 0).ok);
  assert.equal(play(game, buildings, 1, 'solar', buildings[home].centre, 0).why, 'done-already');
  assert.ok(play(game, buildings, 1, 'renovate', buildings[home].centre, 0).ok);
  assert.equal(play(game, buildings, 9, 'tree', inA, 0).why, 'not-playing');
});

test('protection works: a district that prepares for the forecast loses less', () => {
  const buildings = town(11);
  const make = () => newGame({ startedAt: 99, rounds: 6, pace: 'normal', buildings, width: 1000, height: 600, joined: joined(1) });
  const idle = make();
  const ready = make();
  const flooding = buildings.map((b, i) => ({ b, i })).filter(({ b }) => b.flood > 0.8);
  for (const { b } of flooding.slice(0, 5)) play(ready, buildings, 1, 'garden', b.centre, 0);
  idle.years[0] = ready.years[0] = { events: ['rain'], severity: 1 };
  const lost = resolve(idle, buildings, 0).players[0].health;
  const kept = resolve(ready, buildings, 0).players[0].health;
  assert.ok(kept > lost + 2, `rain gardens should help: ${kept} vs ${lost}`);
});

/** A simple player: answers the forecast with the cheapest card that helps, near its worst building. */
function bot(game, buildings, slot, round, random) {
  const player = game.players.find((p) => p.slot === slot);
  const events = game.years[round].events;
  const mine = buildings.map((b, i) => ({ b, i })).filter(({ i }) => game.homes[i] === player.index);
  for (let tries = 0; tries < 4; tries++) {
    const event = events[Math.floor(random() * events.length)];
    const kind = event === 'rain' ? (random() < 0.6 ? 'garden' : 'tree') : event === 'heat' ? 'tree' : event === 'price' ? 'renovate' : 'solar';
    const trait = event === 'rain' ? 'flood' : event === 'heat' ? 'heat' : event === 'sun' ? 'roof' : 'area';
    const target = [...mine].sort((x, y) => y.b[trait] - x.b[trait])[Math.floor(random() * Math.min(6, mine.length))];
    if (target) play(game, buildings, slot, kind, target.b.centre, round);
  }
}

test('with equal players no district wins much more often than the others', () => {
  const wins = [0, 0, 0, 0];
  const games = 300;
  for (let seed = 1; seed <= games; seed++) {
    const buildings = town(seed);
    const game = newGame({ startedAt: seed * 7919, rounds: 6, pace: 'normal', buildings, width: 1000, height: 600, joined: joined(4) });
    const random = seeded(seed);
    for (let round = 0; round < 6; round++) {
      for (const p of game.players) bot(game, buildings, p.slot, round, random);
      resolve(game, buildings, round);
    }
    wins[ranking(game)[0].index]++;
  }
  for (const w of wins) assert.ok(w > games * 0.15 && w < games * 0.35, `wins by district ${wins}`);
});

test('a view that opens mid-game puts the same game back together', () => {
  const buildings = town(5);
  const game = newGame({ startedAt: 1234, rounds: 6, pace: 'quick', buildings, width: 1000, height: 600, joined: joined(3) });
  play(game, buildings, 2, 'tree', buildings.find((_, i) => game.homes[i] === 1).centre, 0);
  resolve(game, buildings, 0);
  const shared = JSON.parse(JSON.stringify(summary(game, phaseAt(30, 6, 'quick'))));
  const again = restore(shared, buildings, 1000, 600);
  assert.deepEqual(again.districts, game.districts);
  assert.deepEqual(again.players.map((p) => [p.coins, Math.round(p.health)]), game.players.map((p) => [p.coins, Math.round(p.health)]));
  assert.equal(again.cards.length, 1);
  assert.equal(again.resolved, 0);
});
