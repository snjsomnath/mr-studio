// Weather the city: the rules (#948). Plain data and functions, no drawing and no SDK, so the
// game is the same on every view of the table and can be tested and balanced on its own.
//
// Everything a round does is worked out from what every view has: the game's start time, the
// cards the phones played (in the order the host sent them) and a random series seeded by the
// start time. Two windows showing the table therefore play the same game.

/** The cards (the layer's tools). Costs in coins. */
export const CARDS = {
  tree: { cost: 10, label: 'Tree', helps: ['heat', 'rain'], icon: '🌳' },
  garden: { cost: 15, label: 'Rain garden', helps: ['rain'], icon: '💧' },
  solar: { cost: 40, label: 'Solar', helps: ['sun'], icon: '☀️' },
  renovate: { cost: 50, label: 'Renovate', helps: ['price'], icon: '🏠' },
};

/** The events. `gentle` ones may open a game. */
export const EVENTS = {
  rain: { label: 'Cloudburst', icon: '⛈', gentle: true },
  heat: { label: 'Heatwave', icon: '🔥', gentle: false },
  price: { label: 'Energy prices double', icon: '⚡', gentle: false },
  sun: { label: 'A sunny year', icon: '☀️', gentle: true },
};

/** Seconds of each part of a round, by pace. */
export const PACES = {
  relaxed: { intro: 6, forecast: 6, plan: 30, hit: 9, payoff: 5, finale: 14 },
  normal: { intro: 5, forecast: 5, plan: 22, hit: 8, payoff: 4, finale: 12 },
  quick: { intro: 4, forecast: 4, plan: 15, hit: 7, payoff: 3, finale: 10 },
};

/** The beat of silence before an event lands, seconds into the hit. Cards still arriving in it count. */
export const SILENCE = 1.2;

export const START_COINS = 100;
export const START_HEALTH = 100;
/** Coins every district gets each year (taxes and fees). */
export const INCOME = 20;
/** The most players; more phones watch. */
export const MOST_PLAYERS = 4;
/** Rounds a tree takes to reach its full size (reality check: trees grow slowly). */
export const TREE_GROWS = 2;

/** A random series from a seed (mulberry32), the same in every view. */
export function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The years' weather: a gentle first year, every kind of event once when there are four years
 * or more, and a last year that brings rain and heat together. `severity` rises year on year.
 */
export function schedule(rounds, seed) {
  const random = seeded(seed ^ 0x5eed);
  const kinds = Object.keys(EVENTS);
  const years = [];
  const gentle = kinds.filter((k) => EVENTS[k].gentle);
  years.push([gentle[Math.floor(random() * gentle.length)]]);
  // The middle years: each kind once (when there is room), the rest drawn, no kind twice in a row.
  const middle = Math.max(0, rounds - 2);
  const bag = [];
  const need = kinds.filter((k) => k !== years[0][0]);
  for (const kind of need) if (bag.length < middle) bag.push(kind);
  while (bag.length < middle) bag.push(kinds[Math.floor(random() * kinds.length)]);
  for (let i = bag.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [bag[i], bag[j]] = [bag[j], bag[i]];
  }
  for (let i = 1; i < bag.length; i++) {
    if (bag[i] === bag[i - 1]) {
      const swap = bag.findIndex((k, at) => at > i && k !== bag[i]);
      if (swap > 0) [bag[i], bag[swap]] = [bag[swap], bag[i]];
    }
  }
  if (bag[0] === years[0][0] && bag.length > 1) [bag[0], bag[1]] = [bag[1], bag[0]];
  for (const kind of bag) years.push([kind]);
  if (rounds >= 2) years.push(['rain', 'heat']);
  return years.slice(0, rounds).map((events, i) => ({ events, severity: rounds === 1 ? 1 : 0.6 + (0.8 * i) / (rounds - 1) }));
}

/** Where the game is at `t` seconds after it started: the phase, the year and the phase's span. */
export function phaseAt(t, rounds, pace = 'normal') {
  const p = PACES[pace] ?? PACES.normal;
  if (t < 0) return { phase: 'lobby', round: -1, from: -Infinity, until: 0 };
  if (t < p.intro) return { phase: 'intro', round: -1, from: 0, until: p.intro };
  const year = p.forecast + p.plan + p.hit + p.payoff;
  const into = t - p.intro;
  const round = Math.floor(into / year);
  if (round >= rounds) {
    const from = p.intro + rounds * year;
    return t < from + p.finale ? { phase: 'finale', round: rounds, from, until: from + p.finale } : { phase: 'over', round: rounds, from: from + p.finale, until: Infinity };
  }
  const start = p.intro + round * year;
  const at = into - round * year;
  if (at < p.forecast) return { phase: 'forecast', round, from: start, until: start + p.forecast };
  if (at < p.forecast + p.plan) return { phase: 'plan', round, from: start + p.forecast, until: start + p.forecast + p.plan };
  if (at < p.forecast + p.plan + p.hit) return { phase: 'hit', round, from: start + p.forecast + p.plan, until: start + p.forecast + p.plan + p.hit };
  return { phase: 'payoff', round, from: start + p.forecast + p.plan + p.hit, until: start + year };
}

/** Seconds a whole game takes. */
export function gameLength(rounds, pace = 'normal') {
  const p = PACES[pace] ?? PACES.normal;
  return p.intro + rounds * (p.forecast + p.plan + p.hit + p.payoff) + p.finale;
}

// ---- Districts --------------------------------------------------------------

/**
 * Splits the table (width by height metres) into `count` districts, each a rectangle, so that the
 * buildings' weights (their risks and roofs) are shared out about evenly. Two or three districts
 * are strips across the longer side; four are a strip split each way.
 */
export function splitDistricts(buildings, width, height, count) {
  const whole = { x0: 0, y0: 0, x1: width, y1: height };
  if (count <= 1) return [whole];
  const long = width >= height ? 'x' : 'y';
  const short = long === 'x' ? 'y' : 'x';
  const cut = (box, axis, parts) => {
    const inside = buildings.filter((b) => within(b.centre, box)).sort((a, b) => coord(a, axis) - coord(b, axis));
    const total = inside.reduce((sum, b) => sum + b.weight, 0);
    const boxes = [];
    let start = axis === 'x' ? box.x0 : box.y0;
    let acc = 0;
    let k = 1;
    for (let i = 0; i < inside.length && k < parts; i++) {
      acc += inside[i].weight;
      if (acc >= (total * k) / parts) {
        const next = inside[i + 1];
        const at = next ? (coord(inside[i], axis) + coord(next, axis)) / 2 : coord(inside[i], axis);
        boxes.push(axis === 'x' ? { ...box, x0: start, x1: at } : { ...box, y0: start, y1: at });
        start = at;
        k++;
      }
    }
    // Too few buildings to share: even strips.
    while (boxes.length < parts - 1) {
      const end = axis === 'x' ? box.x1 : box.y1;
      const step = (end - start) / (parts - boxes.length);
      const at = start + step;
      boxes.push(axis === 'x' ? { ...box, x0: start, x1: at } : { ...box, y0: start, y1: at });
      start = at;
    }
    boxes.push(axis === 'x' ? { ...box, x0: start } : { ...box, y0: start });
    return boxes;
  };
  if (count <= 3) return cut(whole, long, count);
  const halves = cut(whole, long, 2);
  return halves.flatMap((half) => cut(half, short, 2));
}

function coord(b, axis) {
  return axis === 'x' ? b.centre[0] : b.centre[1];
}

export function within([x, y], box) {
  return x >= box.x0 && x < box.x1 && y >= box.y0 && y < box.y1;
}

/** The district a point lies in, or -1. */
export function districtAt(point, districts) {
  return districts.findIndex((box) => within(point, box));
}

/** A building's weight for sharing out districts: what is at stake there. */
export function weightOf(b) {
  return 1 + b.flood + b.heat + b.roof;
}

// ---- Playing ----------------------------------------------------------------

/**
 * A new game. `buildings` carry `{ id, centre: [x, y], area, flood, heat, roof }` with the three
 * traits as shares from 0 (the least of the table) to 1 (the most). `scale` is the table's longer
 * side in metres, which sets how far a card reaches.
 */
export function newGame({ startedAt, rounds, pace, buildings, width, height, joined }) {
  const players = joined.slice(0, MOST_PLAYERS).map((p, i) => ({ ...p, index: i, coins: START_COINS, health: START_HEALTH, said: null }));
  const districts = splitDistricts(
    buildings.map((b) => ({ ...b, weight: weightOf(b) })),
    width,
    height,
    Math.max(1, players.length),
  );
  const homes = buildings.map((b) => districtAt(b.centre, districts));
  return {
    startedAt,
    rounds,
    pace,
    scale: Math.max(width, height),
    years: schedule(rounds, startedAt),
    players,
    districts,
    homes,
    cards: [],
    resolved: -1,
    results: [],
  };
}

/** How far a tree or rain garden reaches, metres. */
export function reach(game) {
  return game.scale * 0.06;
}

/** The nearest building to a point within `limit` metres, by index, or -1. */
export function nearestBuilding(buildings, point, limit) {
  let best = -1;
  let bestD = limit * limit;
  for (let i = 0; i < buildings.length; i++) {
    const [x, y] = buildings[i].centre;
    const d = (x - point[0]) ** 2 + (y - point[1]) ** 2;
    if (d <= bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

/**
 * A phone played a card at `point` (table metres) in `round`. Answers what happened, for the
 * phone: `{ ok, why?, card? }`. A card outside the player's district, one they cannot pay for,
 * or solar or renovation without a building of theirs there, is refused.
 */
export function play(game, buildings, slot, kind, point, round) {
  const player = game.players.find((p) => p.slot === slot);
  if (!player) return { ok: false, why: 'not-playing' };
  const card = CARDS[kind];
  if (!card) return { ok: false, why: 'unknown' };
  if (districtAt(point, game.districts) !== player.index) return { ok: false, why: 'outside' };
  if (player.coins < card.cost) return { ok: false, why: 'coins' };
  let building = -1;
  let at = point;
  if (kind === 'solar' || kind === 'renovate') {
    building = nearestBuilding(buildings, point, game.scale * 0.05);
    if (building < 0 || game.homes[building] !== player.index) return { ok: false, why: 'no-building' };
    if (game.cards.some((c) => c.kind === kind && c.building === building)) return { ok: false, why: 'done-already' };
    at = buildings[building].centre;
  }
  player.coins -= card.cost;
  const placed = { kind, slot, at, building, round };
  game.cards.push(placed);
  if (kind === 'renovate') {
    // Reality check: renovation pays back slowly in money but at once in comfort.
    player.health = Math.min(START_HEALTH, player.health + 2);
  }
  player.said = { kind: 'played', card: kind };
  return { ok: true, card: placed };
}

/** How grown a tree is in `round`: a sapling the year it is planted, full after TREE_GROWS years. */
export function growth(card, round) {
  if (card.kind !== 'tree') return 1;
  return Math.min(1, 0.35 + (0.65 * (round - card.round)) / TREE_GROWS);
}

/** How much the cards near a building protect it against an event, 0 to 1. */
export function protection(game, building, event, round) {
  const r = reach(game);
  let shield = 0;
  for (const card of game.cards) {
    if (card.round > round) continue;
    const d = Math.hypot(card.at[0] - building.centre[0], card.at[1] - building.centre[1]);
    if (d > r) continue;
    const near = 1 - d / r;
    if (event === 'rain' && card.kind === 'garden') shield += 0.7 + 0.3 * near;
    else if (event === 'rain' && card.kind === 'tree') shield += 0.3 * growth(card, round) * (0.5 + near);
    else if (event === 'heat' && card.kind === 'tree') shield += 0.55 * growth(card, round) * (0.5 + near);
  }
  return Math.min(1, shield);
}

/** Buildings counted as exposed to an event: the top share of the table by that trait. */
const EXPOSED = 0.6;
/** Health a district with nothing done loses to one rain or heat event of severity 1. */
const DAMAGE = 13;

/**
 * The year's events land: works out every district's losses and gains for `round` and applies
 * them. Answers the round's result, which the table shows: per player the change in coins and
 * health and the buildings hit or paid.
 */
export function resolve(game, buildings, round) {
  if (round <= game.resolved) return game.results[round];
  const year = game.years[round];
  const result = { round, events: year.events, severity: year.severity, players: [] };
  const lowest = Math.min(...game.players.map((p) => p.health));
  for (const player of game.players) {
    const mine = buildings.map((b, i) => ({ b, i })).filter(({ i }) => game.homes[i] === player.index);
    const change = { slot: player.slot, coins: INCOME, health: 0, hit: [], saved: [], paid: [], bill: 0 };
    const s = year.severity;
    for (const event of year.events) {
      if (event === 'rain' || event === 'heat') {
        // The district's risk sits mostly on its worst spots (exposure grows with the square of
        // the trait), so treating the worst few does the most good, as in a real plan.
        const trait = event === 'rain' ? 'flood' : 'heat';
        let total = 0;
        let left = 0;
        for (const { b, i } of mine) {
          if (b[trait] < EXPOSED) continue;
          const exposure = ((b[trait] - EXPOSED) / (1 - EXPOSED)) ** 2;
          const shield = protection(game, b, event, round);
          total += exposure;
          left += exposure * (1 - shield);
          if (shield >= 0.5) change.saved.push(i);
          if (exposure * (1 - shield) > 0.2) change.hit.push(i);
        }
        if (total > 0) change.health -= DAMAGE * s * (left / total);
      } else if (event === 'price') {
        // The bill falls on unrenovated floor area; renovation shields a building for good.
        const area = mine.reduce((sum, { b }) => sum + b.area, 0) || 1;
        const renovated = mine.filter(({ i }) => game.cards.some((c) => c.kind === 'renovate' && c.building === i && c.round <= round));
        const open = 1 - renovated.reduce((sum, { b }) => sum + b.area, 0) / area;
        change.bill = Math.round(45 * s * open);
        change.coins -= change.bill;
        for (const { i } of renovated) change.saved.push(i);
        for (const { b, i } of mine) if (!renovated.some((r) => r.i === i) && b.area > 0) change.hit.push(i);
      }
    }
    // Solar earns a little every year and a lot in a sunny one, more on sunnier roofs.
    const sunny = year.events.includes('sun');
    for (const card of game.cards.filter((c) => c.kind === 'solar' && c.slot === player.slot && c.round <= round)) {
      const roof = buildings[card.building]?.roof ?? 0.5;
      const earned = Math.round(sunny ? 14 + 22 * roof : 4 + 4 * roof);
      change.coins += earned;
      change.paid.push({ building: card.building, coins: earned });
    }
    // Grown trees and rain gardens are good to live with: a little health back each year.
    const green = game.cards.filter((c) => c.slot === player.slot && (c.kind === 'garden' || c.kind === 'tree') && c.round < round);
    change.health += Math.min(3, green.reduce((sum, c) => sum + 0.4 * growth(c, round), 0));
    // A small hand for the district furthest behind, so nobody is out of it.
    if (game.players.length > 1 && player.health === lowest) change.coins += 6;
    const before = player.coins;
    player.coins = Math.max(0, player.coins + change.coins);
    // A bill the district cannot pay costs health instead.
    if (before + change.coins < 0) change.health += (before + change.coins) / 3;
    change.health = Math.round(change.health * 10) / 10;
    player.health = Math.max(0, Math.min(START_HEALTH, Math.round((player.health + change.health) * 10) / 10));
    player.said = { kind: 'result', round, coins: change.coins, health: change.health };
    result.players.push(change);
  }
  game.resolved = round;
  game.results[round] = result;
  return result;
}

/** The players best first: by health, then coins. */
export function ranking(game) {
  return [...game.players].sort((a, b) => b.health - a.health || b.coins - a.coins);
}

/** What the views share: everything a phone or the controller shows, small and plain. */
export function summary(game, at) {
  const next = at.round >= 0 && at.round < game.rounds ? game.years[at.round] : null;
  return {
    startedAt: game.startedAt,
    phase: at.phase,
    round: at.round,
    rounds: game.rounds,
    pace: game.pace,
    forecast: next ? { events: next.events, severity: Math.round(next.severity * 100) / 100 } : null,
    players: game.players.map((p) => ({ slot: p.slot, colour: p.colour, name: p.name, avatar: p.avatar, index: p.index, coins: p.coins, health: Math.round(p.health), said: p.said })),
    ranking: ranking(game).map((p) => p.slot),
    cards: game.cards.map((c) => [c.kind, c.slot, Math.round(c.at[0] * 10) / 10, Math.round(c.at[1] * 10) / 10, c.building, c.round]),
    resolved: game.resolved,
  };
}

/** Puts a game back together from what the views shared, for a view that opened mid-game. */
export function restore(shared, buildings, width, height) {
  const game = newGame({
    startedAt: shared.startedAt,
    rounds: shared.rounds,
    pace: shared.pace,
    buildings,
    width,
    height,
    joined: shared.players.map((p) => ({ slot: p.slot, colour: p.colour, name: p.name, avatar: p.avatar })),
  });
  for (const p of game.players) {
    const was = shared.players.find((s) => s.slot === p.slot);
    if (was) Object.assign(p, { coins: was.coins, health: was.health, said: was.said });
  }
  game.cards = shared.cards.map(([kind, slot, x, y, building, round]) => ({ kind, slot, at: [x, y], building, round }));
  game.resolved = shared.resolved;
  return game;
}
