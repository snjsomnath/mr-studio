// Weather the city on the projected table (#948): the board is the real model. Districts glow in
// each player's colour, cards land on it with a pop, and each year's weather plays out on the
// buildings with the real kernels: rain runs and pools (stormwater), heat burns where the sun
// lies longest (sunlight), shadows sweep over solar roofs. No words or numbers on the map.

import * as R from './rules.js';
import { buildingTraits, inside as insideRing } from './traits.js';
import * as art from './art.js';
import { Sound } from './sound.js';

const sdk = () => globalThis.MRStudio.sdk;

/** Seconds a lobby waits after the first player joins before the game starts by itself. */
const LOBBY_WAIT = 30;
/** Seconds the results stay up before the table goes back to waiting for players. */
const OVER_WAIT = 40;

const EMBER = { stops: [[0, 0, 0, 0, 0], [0.55, 90, 20, 10, 0], [0.75, 230, 70, 20, 120], [0.9, 255, 150, 40, 185], [1, 255, 225, 120, 215]] };
const COOL = '#7fd8ff';

// The sprite pictures, by index. Player colours are added after these.
const I = { glow: 0, ring: 1, crown: 2, garden: 3, solar: 4, glint: 5, coin: 6, bird: 7, splash: 8, shimmer: 9, spark: 10, warm: 11, cool: 12, red: 13, gold: 14, module: 15, sheen: 16, window: 17, fly: 18, petal: 20, bed: 26, blossom: 32, streak: 33, puddle: 34, cloud: 35, rays: 36 };
const FLY_COLOURS = ['#c792ff', '#ffd36e'];
const PETAL_COLOURS = ['#ff8fc7', '#c792ff', '#ffd36e', '#fff1e6', '#ff9f7a', '#8fd3ff'];
/** Rain garden pictures: two beds, each as buds, opening and in full bloom. */
const BED = (variant, stage) => I.bed + variant * 3 + stage;
const BASE_COUNT = I.rays + 1;
const BASE_IMAGES = () => [
  art.glow('#ffffff'),
  art.ring('#ffffff'),
  art.crown(),
  art.garden(),
  art.solar(),
  art.glint(),
  art.coin(),
  art.bird(),
  art.splash(),
  art.shimmer(),
  art.spark(),
  art.glow('#ff9a3c', 0.5),
  art.glow(COOL, 0.45),
  art.glow('#ff3b3b', 0.4),
  art.glow('#ffd34d', 0.4),
  art.solarModule(),
  art.sheen(),
  art.windowLight(),
  ...FLY_COLOURS.map((c) => art.butterfly(c)),
  ...PETAL_COLOURS.map((c) => art.petal(c)),
  ...[0, 1].flatMap((v) => [0.15, 0.55, 1].map((b) => art.gardenBed(v + 1, b))),
  art.crown(true),
  art.streak(),
  art.puddle(),
  art.cloud(),
  art.rays(),
];
const PLAYER_GLOW = (k) => BASE_COUNT + k * 2;
const PLAYER_RING = (k) => BASE_COUNT + 1 + k * 2;

const ease = (x) => 1 - (1 - Math.min(1, Math.max(0, x))) ** 3;
const pulse = (t, hz = 1) => 0.5 + 0.5 * Math.sin(t * Math.PI * 2 * hz);

function mix(hex, toward, amount) {
  const a = hex.replace('#', '');
  const b = toward.replace('#', '');
  const ch = (s, i) => parseInt(s.slice(i, i + 2), 16);
  const out = [0, 2, 4].map((i) => Math.round(ch(a, i) + (ch(b, i) - ch(a, i)) * amount));
  return `#${out.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

/** Runs a kernel job until `enough(status)` or `seconds`, and answers its last frame of `field`. */
async function oneFrame(ctx, kernel, params, field, enough, seconds) {
  const stream = await ctx.engine.open(kernel, params, [field], { encoding: 'f32' });
  let frame = null;
  return new Promise((done) => {
    const finish = () => {
      clearTimeout(timer);
      stream.close();
      done(frame);
    };
    const timer = setTimeout(finish, seconds * 1000);
    stream.on(field, (f) => (frame = f));
    stream.onStatus((status) => {
      if (frame && (status.state === 'done' || enough(status))) finish();
    });
  });
}

export async function table(ctx) {
  const { tableSpace, readSiteGeometry, tableMm, zonedTimeToUtc, colormaps, SPRITE_FLOATS } = sdk();
  const space = tableSpace(ctx.site);
  const W = space.width;
  const H = space.height;
  const mm = (n) => tableMm(ctx.site, n);
  const sound = new Sound();
  sound.setOn(ctx.params.sound !== false);
  ctx.onCleanup(() => sound.stop());

  // ---- Overlays, in the order they draw ----
  const board = ctx.map.addDrawing('board', { opacity: 1 });
  const heatField = ctx.map.addField('heat', { colormap: EMBER, opacity: 0, glide: 0.4 });
  const shadowField = ctx.map.addField('shadow', { colormap: colormaps.daylight, opacity: 0, glide: 0.15 });
  const pools = ctx.map.addField('pools', { colormap: colormaps.water, opacity: 0, glide: 0.3 });
  let flow = null;
  const strokes = ctx.map.addStrokes('outlines');
  const things = ctx.map.addSprites('things', BASE_IMAGES(), { blend: 'over' });
  const light = ctx.map.addSprites('light', BASE_IMAGES(), { blend: 'add' });

  // ---- State ----
  let buildings = [];
  let ready = false;
  let sunFrame = null;
  let joined = [];
  let lobbyEnds = null;
  let game = null;
  let note = null;
  let last = { phase: null, round: null };
  let effects = [];
  let birds = [];
  let rainStream = null;
  let sunStream = null;
  let lastTick = -1;
  let nextChirp = 0;
  let result = null;

  const publish = () => {
    if (game) {
      const at = R.phaseAt((Date.now() - game.startedAt) / 1000, game.rounds, game.pace);
      ctx.publish({ game: { ...R.summary(game, at), endsIn: Math.max(0, at.until - (Date.now() - game.startedAt) / 1000), sentAt: Date.now() }, note });
    } else {
      ctx.publish({
        game: {
          phase: ready ? 'lobby' : 'preparing',
          players: joined.map((p, index) => ({ ...p, index, coins: R.START_COINS, health: R.START_HEALTH, said: null })),
          endsIn: lobbyEnds ? Math.max(0, (lobbyEnds - Date.now()) / 1000) : null,
          sentAt: Date.now(),
          most: R.MOST_PLAYERS,
          buildings: buildings.length,
        },
        note,
      });
    }
  };
  publish();

  // ---- The board's picture: a dark wash, and each district's buildings in its colour ----
  const drawBoard = () => {
    const g = board.ctx;
    board.clear();
    g.fillStyle = 'rgba(4,7,14,0.86)';
    g.fillRect(0, 0, W, H);
    // A faint drafting grid, so the dark table reads as a board.
    g.strokeStyle = 'rgba(255,255,255,0.03)';
    g.lineWidth = mm(0.2);
    g.beginPath();
    for (let x = 0; x < W; x += mm(12)) {
      g.moveTo(x, 0);
      g.lineTo(x, H);
    }
    for (let y = 0; y < H; y += mm(12)) {
      g.moveTo(0, y);
      g.lineTo(W, y);
    }
    g.stroke();
    const players = game?.players ?? [];
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      const owner = game ? players[game.homes[i]] : null;
      let colour = '#3a4a66';
      if (owner) {
        // A district fades towards grey as its health goes.
        colour = mix(owner.colour, '#555555', 1 - owner.health / R.START_HEALTH);
      }
      g.beginPath();
      b.ring.forEach(([x, y], k) => (k ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.closePath();
      g.fillStyle = art.rgba(colour, owner ? 0.34 : 0.2);
      g.fill();
      const renovated = game?.cards.some((c) => c.kind === 'renovate' && c.building === i);
      if (renovated) {
        // The new insulation: a faint warm hatch inside the walls.
        g.save();
        g.clip();
        g.strokeStyle = 'rgba(255,190,120,0.18)';
        g.lineWidth = mm(0.25);
        const [cx, cy] = b.centre;
        const reach = mm(60);
        for (let d = -reach; d < reach; d += mm(1.6)) {
          g.beginPath();
          g.moveTo(cx + d - reach, cy - reach);
          g.lineTo(cx + d + reach, cy + reach);
          g.stroke();
        }
        g.restore();
        g.beginPath();
        b.ring.forEach(([x, y], k) => (k ? g.lineTo(x, y) : g.moveTo(x, y)));
        g.closePath();
      }
      g.lineWidth = mm(renovated ? 0.9 : 0.4);
      g.strokeStyle = renovated ? 'rgba(255,170,90,0.95)' : art.rgba(colour, owner ? 0.9 : 0.5);
      g.stroke();
    }
    if (game) {
      // The district edges: a fine line in each colour.
      for (const p of players) {
        const d = game.districts[p.index];
        g.strokeStyle = art.rgba(p.colour, 0.35 + 0.5 * (p.health / R.START_HEALTH));
        g.lineWidth = mm(0.8);
        g.setLineDash([mm(3), mm(2)]);
        const inset = mm(1.2);
        g.strokeRect(d.x0 + inset, d.y0 + inset, d.x1 - d.x0 - 2 * inset, d.y1 - d.y0 - 2 * inset);
        g.setLineDash([]);
      }
    }
    board.commit();
  };

  // ---- Getting the city ready: the traits come from the kernels ----
  const prepare = async () => {
    const found = (await readSiteGeometry(ctx.site, 'buildings'))?.polygons ?? [];
    const rings = found.map((p) => p.geometry[0]).filter(Boolean);
    if (rings.length < 4) {
      note = 'This table has no buildings yet: add them to play.';
      publish();
      return;
    }
    const year = new Date().getFullYear();
    const summer = zonedTimeToUtc(`${year}-06-21`, 12, ctx.site.timezone);
    const [sun, depth] = await Promise.all([
      oneFrame(ctx, 'sunlight', { mode: 'day', time: summer, trees: true, step_minutes: 30 }, 'sun_hours', () => false, 25).catch(() => null),
      oneFrame(ctx, 'stormwater', { rain_mm_h: 60, speed: 600, pace: 'fast', resolution: 256 }, 'depth', (s) => (s.info?.minutes ?? 0) >= 40, 20).catch(() => null),
    ]);
    sunFrame = sun;
    buildings = buildingTraits(rings, { depth, sun }, W, H);
    looks.clear();
    if (sun) heatField.set(sun);
    if (!sun || !depth) note = 'Some of the weather could not be worked out on this computer, so it uses the buildings’ sizes instead.';
    ready = true;
    // A view that opened mid-game puts the game back together from what the table shared.
    const shared = ctx.shared.game;
    if (ctx.params.started_at > 0 && shared?.startedAt === ctx.params.started_at && shared.players?.length) {
      game = R.restore(shared, buildings, W, H);
      setPlayerImages();
    } else if (ctx.params.started_at > 0) {
      begin(ctx.params.started_at);
    }
    drawBoard();
    publish();
  };

  const setPlayerImages = () => {
    const players = game?.players ?? joined;
    const images = BASE_IMAGES();
    for (const p of players) images.push(art.glow(p.colour), art.ring(p.colour, 5));
    things.setImages(images);
    light.setImages(images);
  };

  const begin = (startedAt) => {
    if (!ready || joined.length === 0) {
      // Nobody joined (or the city is not ready): wait in the lobby.
      if (ready && joined.length === 0) ctx.setParams({ started_at: 0 });
      return;
    }
    game = R.newGame({ startedAt, rounds: ctx.params.rounds ?? 6, pace: ctx.params.pace ?? 'normal', buildings, width: W, height: H, joined });
    lobbyEnds = null;
    effects = [];
    birds = [];
    result = null;
    last = { phase: null, round: null };
    setPlayerImages();
    drawBoard();
    publish();
  };

  const endGame = () => {
    game = null;
    joined = [];
    lobbyEnds = null;
    effects = [];
    birds = [];
    result = null;
    closeRain();
    closeSun();
    heatField.setStyle({ opacity: 0 });
    shadowField.setStyle({ opacity: 0 });
    sound.setMood('silent');
    setPlayerImages();
    drawBoard();
    publish();
  };

  // ---- Effects: short-lived sprites ----
  const add = (e) => effects.push({ born: performance.now() / 1000, ...e });

  const bank = (p) => {
    const d = game.districts[p.index];
    return [(d.x0 + d.x1) / 2, d.y1 - mm(6)];
  };

  // ---- What each card looks like on its building, worked out once per building ----
  const looks = new Map();
  const lookOf = (i) => {
    if (looks.has(i)) return looks.get(i);
    const b = buildings[i];
    const ring = b.ring;
    // The building's direction: its longest edge.
    let best = 0;
    let angle = 0;
    for (let k = 0; k < ring.length; k++) {
      const [ax, ay] = ring[k];
      const [bx, by] = ring[(k + 1) % ring.length];
      const l = Math.hypot(bx - ax, by - ay);
      if (l > best) [best, angle] = [l, Math.atan2(by - ay, bx - ax)];
    }
    const [ux, uy, vx, vy] = [Math.cos(angle), Math.sin(angle), -Math.sin(angle), Math.cos(angle)];
    const [cx, cy] = b.centre;
    const us = ring.map(([x, y]) => (x - cx) * ux + (y - cy) * uy);
    const vs = ring.map(([x, y]) => (x - cx) * vx + (y - cy) * vy);
    const toWorld = (u, v) => [cx + u * ux + v * vx, cy + u * uy + v * vy];
    const within = (u, v) => insideRing(toWorld(u, v), ring);
    const [u0, u1, v0, v1] = [Math.min(...us), Math.max(...us), Math.min(...vs), Math.max(...vs)];
    // Solar modules fitted inside the roof, in rows along it.
    // Modules sized so a roof holds about forty of them, never smaller than a real one looks.
    const roofArea = (u1 - u0) * 0.86 * (v1 - v0) * 0.8;
    const scale = Math.max(1, Math.sqrt(roofArea / (40 * mm(5.3) * mm(3.8))));
    const mw = mm(4.6) * scale;
    const mh = mm(3.1) * scale;
    const gap = mm(0.7) * scale;
    const modules = [];
    const cols = Math.floor(((u1 - u0) * 0.86 + gap) / (mw + gap));
    const rows = Math.floor(((v1 - v0) * 0.8 + gap) / (mh + gap));
    const ou = (u0 + u1) / 2 - (cols * (mw + gap) - gap) / 2;
    const ov = (v0 + v1) / 2 - (rows * (mh + gap) - gap) / 2;
    for (let j = 0; j < rows; j++) {
      for (let k = 0; k < cols && modules.length < 80; k++) {
        const u = ou + k * (mw + gap) + mw / 2;
        const v = ov + j * (mh + gap) + mh / 2;
        const corners = [[0, 0], [-1, -1], [1, -1], [1, 1], [-1, 1]];
        if (corners.every(([a, c]) => within(u + (a * mw) / 2, v + (c * mh) / 2))) {
          modules.push({ at: toWorld(u, v), order: j + k, along: (u - u0) / Math.max(1e-6, u1 - u0) + (v - v0) / Math.max(1e-6, v1 - v0) });
        }
      }
    }
    if (modules.length === 0) modules.push({ at: [cx, cy], order: 0, along: 1 });
    // Windows on a grid inside the walls.
    const windows = [];
    // About fifty windows, however big the building.
    const step = Math.max(mm(3.4), Math.sqrt(((u1 - u0) * (v1 - v0)) / 50));
    for (let v = v0 + step * 0.7; v < v1 - step * 0.4 && windows.length < 60; v += step) {
      for (let u = u0 + step * 0.7; u < u1 - step * 0.4 && windows.length < 60; u += step) {
        if (within(u, v) && within(u + step * 0.45, v) && within(u - step * 0.45, v)) windows.push({ at: toWorld(u, v), twinkle: Math.random() * 6.28, far: Math.hypot(u, v) });
      }
    }
    // The walls, each with its outward side, for the renovation seam and for leaking heat.
    const edges = [];
    let around = 0;
    for (let k = 0; k < ring.length; k++) {
      const a = ring[k];
      const c = ring[(k + 1) % ring.length];
      const l = Math.hypot(c[0] - a[0], c[1] - a[1]);
      if (l === 0) continue;
      let [nx, ny] = [(c[1] - a[1]) / l, -(c[0] - a[0]) / l];
      const mid = [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2];
      if (insideRing([mid[0] + nx * mm(0.5), mid[1] + ny * mm(0.5)], ring)) [nx, ny] = [-nx, -ny];
      edges.push({ a, c, l, from: around, nx, ny });
      around += l;
    }
    const look = { angle, mw, mh, modules, windows, edges, around };
    looks.set(i, look);
    return look;
  };
  const alongWalls = (look, d) => {
    for (const e of look.edges) {
      if (d <= e.from + e.l) {
        const k = (d - e.from) / e.l;
        return [e.a[0] + (e.c[0] - e.a[0]) * k, e.a[1] + (e.c[1] - e.a[1]) * k];
      }
    }
    return look.edges[0]?.a ?? [0, 0];
  };
  const wallsUpTo = (look, d) => {
    const points = [];
    for (const e of look.edges) {
      if (e.from > d) break;
      points.push(e.a);
    }
    points.push(alongWalls(look, d));
    return points;
  };
  /** Butterflies over grown rain gardens, and petals drifting off them. */
  let petals = [];

  // ---- The weather ----
  const openRain = async (severity) => {
    closeRain();
    pools.setStyle({ opacity: 0.7 });
    try {
      rainStream = await ctx.engine.open('stormwater', { rain_mm_h: 35 + 55 * severity, speed: 420, storm: Date.now(), resolution: 256 }, ['depth', 'u', 'v'], { maxHz: 10 });
    } catch {
      rainStream = null;
      return;
    }
    let u = null;
    flow = ctx.map.addFlow('runoff', { mode: 'droplets', colormap: colormaps.runoff, max: 1.2, count: 1400, rate: 0.08, opacity: 0.95, still: 0.03 });
    rainStream.on('depth', (f) => pools.set(f));
    rainStream.on('u', (f) => (u = f));
    rainStream.on('v', (f) => {
      if (u && u.revision === f.revision) flow?.set(u, f);
    });
  };
  const drain = () => rainStream?.set({ rain_mm_h: 0 });
  const closeRain = () => {
    rainStream?.close();
    rainStream = null;
    flow?.remove();
    flow = null;
    pools.setStyle({ opacity: 0 });
  };

  const openSun = async () => {
    closeSun();
    const day = `${new Date().getFullYear()}-06-21`;
    try {
      sunStream = await ctx.engine.open('sunlight', { mode: 'instant', time: zonedTimeToUtc(day, 6, ctx.site.timezone), trees: true }, ['shadow'], { maxHz: 20 });
    } catch {
      sunStream = null;
      return;
    }
    sunStream.on('shadow', (f) => shadowField.set(f));
    sunStream.day = day;
  };
  const sunAt = (hour) => sunStream?.set({ mode: 'instant', time: zonedTimeToUtc(sunStream.day, hour, ctx.site.timezone), trees: true });
  const closeSun = () => {
    sunStream?.close();
    sunStream = null;
    shadowField.setStyle({ opacity: 0 });
  };

  // ---- Phases: what happens as each part of a year begins ----
  const enter = (at) => {
    const year = at.round >= 0 && at.round < game.rounds ? game.years[at.round] : null;
    if (at.phase === 'intro') {
      sound.start();
      sound.open();
      sound.setMood('calm');
      for (const p of game.players) {
        const d = game.districts[p.index];
        add({ kind: 'wave', x: (d.x0 + d.x1) / 2, y: (d.y0 + d.y1) / 2, img: PLAYER_RING(p.index), size: Math.max(d.x1 - d.x0, d.y1 - d.y0), life: 2.5 });
      }
    } else if (at.phase === 'forecast') {
      closeRain();
      closeSun();
      heatField.setStyle({ opacity: 0 });
      sound.setMood('calm');
      result = null;
    } else if (at.phase === 'plan') {
      sound.setMood('tense', 0);
      lastTick = -1;
    } else if (at.phase === 'hit') {
      sound.setMood('silent');
      if (year?.events.includes('rain')) void openRain(year.severity);
      if (year?.events.includes('sun')) void openSun();
    } else if (at.phase === 'payoff') {
      sound.setMood('calm');
      if (year?.events.includes('rain')) drain();
      heatField.setStyle({ opacity: 0 });
      shadowField.setStyle({ opacity: 0 });
      payoff();
    } else if (at.phase === 'finale') {
      closeRain();
      closeSun();
      sound.setMood('bright');
      sound.fanfare();
      const winner = game.players.find((p) => p.slot === R.ranking(game)[0].slot);
      const d = game.districts[winner.index];
      for (let k = 0; k < 24; k++) add({ kind: 'firework', x: d.x0 + Math.random() * (d.x1 - d.x0), y: d.y0 + Math.random() * (d.y1 - d.y0), img: k % 2 ? I.glint : I.gold, size: mm(24 + Math.random() * 36), life: 1.8, delay: k * 0.25 });
    } else if (at.phase === 'over') {
      sound.setMood('calm');
    }
  };

  // The event lands, after the beat of silence: the round is worked out and the table shows it.
  const land = (round) => {
    result = R.resolve(game, buildings, round);
    if (!result) return;
    const events = result.events;
    if (events.includes('rain')) {
      sound.thunder();
      sound.rain(6, result.severity);
      add({ kind: 'flash', life: 0.5 });
      add({ kind: 'flash', life: 0.4, delay: 1.4 });
    }
    if (events.includes('heat')) {
      sound.heat(6);
      heatField.setStyle({ opacity: 0.6 });
    }
    if (events.includes('price')) sound.crackle(4);
    if (events.includes('sun')) {
      sound.sunrise();
      shadowField.setStyle({ opacity: 0.4 });
    }
    // Each building that suffered flashes, and a thud for the worst; saved ones glow cool.
    let thuds = 0;
    for (const change of result.players) {
      for (const i of change.hit) {
        add({ kind: 'hit', building: i, life: 4, delay: 0.6 + Math.random() * 1.2, event: events.includes('price') ? 'price' : events[0] });
        if (thuds++ < 4) setTimeout(() => sound.thud(), 700 + thuds * 260);
      }
      for (const i of change.saved) add({ kind: 'saved', building: i, life: 3.5, delay: 0.8 + Math.random() });
      if (events.includes('price')) {
        const p = game.players.find((q) => q.slot === change.slot);
        for (const i of change.hit.slice(0, 10)) add({ kind: 'coin-out', from: buildings[i].centre, to: [buildings[i].centre[0] + (Math.random() - 0.5) * mm(40), H + mm(10)], life: 1.6, delay: 0.5 + Math.random() * 1.5, colour: p.colour });
      }
    }
    publish();
  };

  const payoff = () => {
    if (!result) return;
    let ping = 0;
    for (const change of result.players) {
      const p = game.players.find((q) => q.slot === change.slot);
      if (!p) continue;
      const to = bank(p);
      for (const paid of change.paid) {
        const from = buildings[paid.building]?.centre;
        if (!from) continue;
        const delay = 0.15 * ping++;
        add({ kind: 'glint', x: from[0], y: from[1], life: 0.8, delay });
        for (let k = 0; k < Math.min(4, Math.ceil(paid.coins / 8)); k++) add({ kind: 'coin', from, to, life: 1.2, delay: delay + k * 0.08 });
        setTimeout(() => sound.ping(buildings[paid.building]?.roof ?? 0.5), delay * 1000);
      }
      // Income from taxes, a few coins from the district's middle.
      const d = game.districts[p.index];
      for (let k = 0; k < 3; k++) add({ kind: 'coin', from: [(d.x0 + d.x1) / 2 + (Math.random() - 0.5) * mm(30), (d.y0 + d.y1) / 2], to, life: 1, delay: 0.3 + k * 0.1 });
      add({ kind: 'wave', x: to[0], y: to[1], img: change.health >= 0 ? PLAYER_RING(p.index) : I.ring, size: mm(30), life: 1.2, delay: 1 });
    }
    sound.coins(5);
    drawBoard();
    publish();
  };

  // ---- Inputs ----
  const toTable = (geometry) => (geometry?.type === 'Point' ? space.toTable(geometry.coordinates[0], geometry.coordinates[1]) : null);

  const handlers = {
    update(changed) {
      if (changed.includes('sound')) sound.setOn(ctx.params.sound !== false);
      if (changed.includes('started_at')) {
        const at = ctx.params.started_at;
        if (at > 0 && (!game || game.startedAt !== at)) begin(at);
        else if (!at && game) endGame();
      }
    },
    action(id) {
      if (id === 'start') {
        if (game) return;
        if (!ready) {
          note = 'The city is still getting ready.';
        } else if (joined.length === 0) {
          note = 'Join on a phone first: tap the map in Weather the city.';
        } else {
          ctx.setParams({ started_at: Date.now() });
          return;
        }
        publish();
      } else if (id === 'stop') {
        if (game) ctx.setParams({ started_at: 0 });
        else endGame();
      }
    },
    tool(input) {
      const point = toTable(input.geometry);
      const who = input.participant;
      if (!point || !who) return;
      sound.start();
      if (!game) {
        // In the lobby a tap anywhere joins.
        if (!ready || joined.some((p) => p.slot === who.slot)) return;
        if (joined.length >= R.MOST_PLAYERS) {
          note = 'The game is full: four players at a time.';
          publish();
          return;
        }
        joined.push({ slot: who.slot, colour: who.colour, name: who.name ?? null, avatar: who.avatar ?? null });
        if (lobbyEnds === null) lobbyEnds = Date.now() + LOBBY_WAIT * 1000;
        setPlayerImages();
        add({ kind: 'wave', x: point[0], y: point[1], img: PLAYER_RING(joined.length - 1), size: mm(40), life: 1.2 });
        sound.pop('tree');
        note = null;
        publish();
        return;
      }
      const t = (Date.now() - game.startedAt) / 1000;
      const at = R.phaseAt(t, game.rounds, game.pace);
      const player = game.players.find((p) => p.slot === who.slot);
      if (!player) return;
      const open = at.phase === 'plan' || (at.phase === 'hit' && t < at.from + R.SILENCE);
      if (!open) {
        player.said = { kind: 'refused', why: 'not-now' };
        publish();
        return;
      }
      const played = R.play(game, buildings, who.slot, input.tool, point, at.round);
      if (played.ok) {
        const c = played.card;
        add({ kind: 'pop', x: c.at[0], y: c.at[1], img: PLAYER_RING(player.index), size: mm(22), life: 0.7 });
        sound.pop(c.kind);
        if (c.kind === 'renovate') drawBoard();
      } else {
        player.said = { kind: 'refused', why: played.why, card: input.tool };
        add({ kind: 'pop', x: point[0], y: point[1], img: I.red, size: mm(10), life: 0.5 });
        sound.nope();
      }
      publish();
    },
  };

  // ---- Every frame ----
  let buffer = new Float32Array(2048 * SPRITE_FLOATS);
  let glowBuffer = new Float32Array(2048 * SPRITE_FLOATS);
  let n = 0;
  let g = 0;
  const put = (x, y, size, angle, img, alpha) => putWH(x, y, size, size, angle, img, alpha);
  const shine = (x, y, size, angle, img, alpha) => shineWH(x, y, size, size, angle, img, alpha);
  const putWH = (x, y, w, h, angle, img, alpha) => {
    if ((n + 1) * SPRITE_FLOATS > buffer.length) {
      const bigger = new Float32Array(buffer.length * 2);
      bigger.set(buffer);
      buffer = bigger;
    }
    buffer.set([x, y, w, h, angle, img, alpha], n++ * SPRITE_FLOATS);
  };
  const shineWH = (x, y, w, h, angle, img, alpha) => {
    if ((g + 1) * SPRITE_FLOATS > glowBuffer.length) {
      const bigger = new Float32Array(glowBuffer.length * 2);
      bigger.set(glowBuffer);
      glowBuffer = bigger;
    }
    glowBuffer.set([x, y, w, h, angle, img, alpha], g++ * SPRITE_FLOATS);
  };

  ctx.onFrame(() => {
    const now = performance.now() / 1000;
    n = 0;
    g = 0;
    const lines = [];
    let at = null;
    let year = null;
    let t = 0;

    if (game) {
      t = (Date.now() - game.startedAt) / 1000;
      at = R.phaseAt(t, game.rounds, game.pace);
      if (at.phase !== last.phase || at.round !== last.round) {
        last = { phase: at.phase, round: at.round };
        enter(at);
        publish();
      }
      // The event lands after the beat of silence; a view that slept catches up.
      const due = at.phase === 'hit' && t >= at.from + R.SILENCE ? at.round : at.phase === 'payoff' || at.phase === 'finale' || at.phase === 'over' ? Math.min(at.round, game.rounds - 1) : at.round - 1;
      while (game.resolved < due) land(game.resolved + 1);
      if (at.phase === 'over' && t > at.from + OVER_WAIT && !game.ending) {
        game.ending = true;
        ctx.setParams({ started_at: 0 });
      }
      year = at.round >= 0 && at.round < game.rounds ? game.years[at.round] : null;
      if (at.phase === 'plan') {
        const share = (t - at.from) / (at.until - at.from);
        sound.setMood('tense', share);
        const left = Math.ceil(at.until - t);
        if (left <= 5 && left !== lastTick) {
          lastTick = left;
          sound.tick(left <= 1);
        }
      }
    } else if (lobbyEnds && Date.now() > lobbyEnds && ready && joined.length > 0) {
      lobbyEnds = null;
      ctx.setParams({ started_at: Date.now() });
    }

    // Lobby: each joined player's colour breathes at the table's middle.
    if (!game) {
      joined.forEach((p, k) => {
        const a = (k / Math.max(1, joined.length)) * Math.PI * 2 + now * 0.3;
        shine(W / 2 + Math.cos(a) * mm(40), H / 2 + Math.sin(a) * mm(25), mm(34) * (0.8 + 0.2 * pulse(now, 0.5)), 0, PLAYER_GLOW(k), 0.8);
      });
    }

    if (game) {
      const round = Math.max(0, Math.min(at.round, game.rounds - 1));
      // The city is alive: a few windows glow in every home, dimmer as the district's health goes.
      const priceHit = at.phase === 'hit' && year?.events.includes('price') && t > at.from + R.SILENCE;
      for (let i = 0; i < buildings.length; i++) {
        const owner = game.players[game.homes[i]];
        if (!owner) continue;
        if (game.cards.some((q) => q.kind === 'renovate' && q.building === i)) continue;
        const look = lookOf(i);
        const life = 0.25 + 0.6 * (owner.health / R.START_HEALTH);
        const every = Math.max(1, Math.floor(look.windows.length / 7));
        for (let k = i % every; k < look.windows.length; k += every) {
          const w = look.windows[k];
          let a = life * (0.55 + 0.45 * Math.sin(now * 0.7 + w.twinkle * 3));
          // A price spike browns the old buildings out.
          if (priceHit) a *= Math.random() < 0.35 ? 1 : 0.1;
          if (a > 0.05) shine(w.at[0], w.at[1], mm(3), look.angle, I.window, a);
        }
      }
      // The time left to plan runs round the table's edge, and turns red at the end.
      if (at.phase === 'plan') {
        const left = (at.until - t) / (at.until - at.from);
        const m = mm(2.5);
        const corners = [[m, m], [W - m, m], [W - m, H - m], [m, H - m], [m, m]];
        const total = 2 * (W + H - 4 * m);
        let want = total * left;
        const points = [corners[0]];
        for (let k = 0; k < 4 && want > 0; k++) {
          const [a, c] = [corners[k], corners[k + 1]];
          const l = Math.hypot(c[0] - a[0], c[1] - a[1]);
          const f = Math.min(1, want / l);
          points.push([a[0] + (c[0] - a[0]) * f, a[1] + (c[1] - a[1]) * f]);
          want -= l;
        }
        const urgent = at.until - t < 5;
        lines.push({ points, colour: urgent ? '#ff5a36' : COOL, width: mm(urgent ? 1.6 : 1), alpha: urgent ? 0.6 + 0.4 * pulse(now, 2) : 0.7 });
        const head = points[points.length - 1];
        shine(head[0], head[1], mm(urgent ? 16 : 10), 0, urgent ? I.red : I.cool, 0.9);
      }
      // The forecast previews itself: a few drops, a shimmer, a flicker, a glint.
      const preview = at.phase === 'forecast' || at.phase === 'plan';
      if (preview && year) {
        const strength = at.phase === 'forecast' ? 1 : 0.35;
        const seed = Math.floor(now * 8);
        for (let k = 0; k < 10 * strength; k++) {
          const r = R.seeded(seed * 31 + k);
          const x = r() * W;
          const y = r() * H;
          const phase = (now * 8) % 1;
          if (year.events.includes('rain')) shine(x, y, mm(5 + 6 * phase), 0, I.splash, (1 - phase) * 0.8 * strength);
          if (year.events.includes('heat')) shine(x, y, mm(16), 0, I.shimmer, 0.35 * strength);
          if (year.events.includes('price') && k < 4) {
            const b = buildings[Math.floor(r() * buildings.length)];
            if (b) shine(b.centre[0], b.centre[1], mm(8), r() * 6, I.spark, 0.7 * strength * pulse(now, 6));
          }
          if (year.events.includes('sun') && k < 3) shine(x, y, mm(10), now, I.glint, 0.6 * strength * pulse(now + k, 1.5));
        }
      }
      // The cards on the table.
      for (const c of game.cards) {
        const p = game.players.find((q) => q.slot === c.slot);
        const age = c.placedAt === undefined ? 10 : now - c.placedAt;
        const popIn = age < 0.5 ? ease(age / 0.5) * (1 + 0.25 * Math.sin(age * 12)) : 1;
        if (c.kind === 'tree') {
          const grown = R.growth(c, round);
          const size = mm(16 + 20 * grown) * popIn;
          const turn = (c.at[0] * 13) % 6.28;
          const sway = Math.sin(now * 0.9 + c.at[0]) * 0.05;
          // A small grove: one big crown and two beside it, in blossom once grown.
          put(c.at[0] + Math.cos(turn) * size * 0.55, c.at[1] + Math.sin(turn) * size * 0.55, size * 0.7, turn + 2 + sway, I.crown, 1);
          put(c.at[0] + Math.cos(turn + 2.4) * size * 0.5, c.at[1] + Math.sin(turn + 2.4) * size * 0.5, size * 0.6, turn + 4 - sway, grown >= 1 ? I.blossom : I.crown, 1);
          put(c.at[0], c.at[1], size, turn + sway, I.crown, 1);
          if (p) shine(c.at[0], c.at[1], size * 2, 0, PLAYER_GLOW(p.index), 0.12);
          if (at.phase === 'hit' && year?.events.includes('heat')) shine(c.at[0], c.at[1], size * 2.6, 0, I.cool, 0.7);
        } else if (c.kind === 'garden') {
          // The bed opens, then the flowers come from buds to full heads.
          const variant = game.cards.indexOf(c) % 2;
          const stage = age < 0.8 ? 0 : age < 1.6 ? 1 : 2;
          const size = mm(66) * (age < 0.6 ? ease(age / 0.6) : 1);
          if (p) shine(c.at[0], c.at[1], size * 1.1, 0, PLAYER_GLOW(p.index), 0.14);
          put(c.at[0], c.at[1], size, (c.at[0] * 7) % 6.28, BED(variant, stage), 1);
          const raining = at.phase === 'hit' && year?.events.includes('rain');
          if (raining) {
            shine(c.at[0], c.at[1], mm(44) * (0.8 + 0.2 * pulse(now, 1.2)), 0, I.cool, 0.7);
            // Runoff streaming in, and drops rippling the basin.
            for (let k = 0; k < 8; k++) {
              const a = (k / 8) * 6.28 + c.at[0];
              const s = (now * 0.7 + k * 0.37) % 1;
              const d = mm(30) * (1 - s);
              shine(c.at[0] + Math.cos(a) * d, c.at[1] + Math.sin(a) * d * 0.85, mm(3), 0, I.cool, Math.sin(Math.PI * s));
            }
            const ripple = (now * 1.6 + c.at[1]) % 1;
            shine(c.at[0] + Math.sin(now * 3 + c.at[0]) * mm(2.5), c.at[1] + Math.cos(now * 2.3) * mm(1.5), mm(9) * ripple, 0, I.ring, 0.7 * (1 - ripple));
          } else if (age > 2.2) {
            // Pollen twinkling over the open flowers, petals on the breeze, two butterflies.
            for (let k = 0; k < 3; k++) {
              const tw = Math.max(0, Math.sin(now * 2.3 + k * 2.1 + c.at[0])) ** 6;
              const a = k * 2.1 + c.at[1];
              shine(c.at[0] + Math.cos(a) * mm(10), c.at[1] + Math.sin(a) * mm(10), mm(4), 0, I.gold, tw);
            }
            if (Math.random() < 0.03 && petals.length < 60) {
              const a = Math.random() * 6.28;
              petals.push({ x: c.at[0] + Math.cos(a) * mm(18), y: c.at[1] + Math.sin(a) * mm(18), born: now, img: I.petal + Math.floor(Math.random() * PETAL_COLOURS.length), spin: Math.random() * 6.28 });
            }
            for (let k = 0; k < 2; k++) {
              const ph = k * 3.1 + c.at[0];
              const a = now * (0.5 + 0.2 * k) + ph;
              const R = mm(28);
              const x = c.at[0] + Math.cos(a) * R + Math.sin(a * 2.7) * R * 0.2;
              const y = c.at[1] + Math.sin(a * 1.2) * R * 0.8 + Math.cos(a * 3.1) * R * 0.2;
              const dx = -Math.sin(a) + Math.cos(a * 2.7) * 0.54;
              const dy = Math.cos(a * 1.2) * 0.96 - Math.sin(a * 3.1) * 0.62;
              const flap = 0.2 + 0.8 * Math.abs(Math.sin(now * 14 + ph));
              putWH(x, y, mm(9) * flap, mm(9), Math.atan2(dx, -dy), I.fly + k, 1);
            }
          }
        } else if (c.kind === 'solar') {
          // Modules click in from a corner; the light slides across the glass.
          const look = lookOf(c.building);
          const sunny = at.phase === 'hit' && year?.events.includes('sun') ? 1 : 0;
          const sweep = ((now * (0.18 + 0.4 * sunny) + c.at[0] * 0.01) % 1.6) - 0.3;
          for (const m of look.modules) {
            const k = age - m.order * 0.06;
            if (k <= 0) continue;
            const pop = (k < 0.15 ? ease(k / 0.15) : 1) * (k < 0.3 ? 1 + 0.3 * Math.sin((k / 0.3) * Math.PI) : 1);
            putWH(m.at[0], m.at[1], look.mw * pop, look.mh * pop, look.angle, I.module, 1);
            const band = Math.max(0, 1 - Math.abs(m.along / 2 - sweep) * 5);
            const a = band * (0.22 + 0.6 * sunny) + (k < 0.4 ? 1 - k / 0.4 : 0);
            if (a > 0.02) shineWH(m.at[0], m.at[1], look.mw, look.mh, look.angle, I.sheen, Math.min(1, a));
          }
          if (sunny) {
            const m = look.modules[Math.floor(now * 3 + c.at[0]) % look.modules.length];
            const tw = Math.sin(((now * 3) % 1) * Math.PI);
            shine(m.at[0], m.at[1], mm(12) * tw, now * 2, I.glint, tw);
            if (Math.random() < 0.1 && p) add({ kind: 'mote', from: [...m.at], to: bank(p), life: 1.4 });
          }
        } else if (c.kind === 'renovate') {
          // A bright seam wraps the walls, then the windows light up in a wave.
          const look = lookOf(c.building);
          const ring = [...buildings[c.building].ring, buildings[c.building].ring[0]];
          const wrap = Math.min(1, age / 1.4);
          if (wrap < 1) {
            const d = wrap * look.around;
            lines.push({ points: wallsUpTo(look, d), colour: '#ffbe6e', width: mm(1.2), alpha: 0.95 });
            const [hx, hy] = alongWalls(look, d);
            shine(hx, hy, mm(14), 0, I.warm, 1);
            shine(hx, hy, mm(9), now * 6, I.glint, 1);
          } else {
            lines.push({ points: ring, colour: '#ff963c', width: mm(2.4), alpha: 0.32 });
            lines.push({ points: ring, colour: '#ffd7a0', width: mm(0.6), alpha: 0.95 });
            for (const w of look.windows) {
              const on = Math.min(1, Math.max(0, (age - 1.4 - w.far / mm(40)) / 0.3));
              if (on > 0) shine(w.at[0], w.at[1], mm(3.4), look.angle, I.window, on * (0.75 + 0.25 * Math.sin(now * 1.3 + w.twinkle)));
            }
            if (age < 2.4) shine(c.at[0], c.at[1], mm(50) * ease(age - 1.4), 0, I.warm, 0.5 * (2.4 - age));
            if (at.phase === 'hit' && year?.events.includes('price')) {
              // A cool shield ripples off the jacket.
              const s = (now * 1.6) % 1;
              const [cx, cy] = buildings[c.building].centre;
              lines.push({ points: ring, colour: COOL, width: mm(0.8), alpha: 0.9 });
              lines.push({ points: ring.map(([x, y]) => [cx + (x - cx) * (1 + s * 0.25), cy + (y - cy) * (1 + s * 0.25)]), colour: COOL, width: mm(1), alpha: 0.6 * (1 - s) });
            }
          }
        }
        if (p && age < 2) shine(c.at[0], c.at[1], mm(30) * (1 - age / 2), 0, PLAYER_GLOW(p.index), 1 - age / 2);
      }
      // Storm clouds roll in with the forecast, hang over the cloudburst and flicker with lightning.
      if (year?.events.includes('rain') && (at.phase === 'forecast' || at.phase === 'plan' || at.phase === 'hit')) {
        const share = (t - at.from) / (at.until - at.from);
        const cover = at.phase === 'forecast' ? 0.5 * share : at.phase === 'plan' ? 0.5 - 0.15 * Math.sin(share * 3.14) : Math.min(1, (at.until - t) / 1.5);
        const r = R.seeded(at.round * 53 + 9);
        for (let i = 0; i < 14; i++) {
          const size = mm(150 + r() * 160);
          const span = W + size;
          const x = ((r() * span + now * mm(6 + r() * 8)) % span) - size / 2;
          const y = r() * H;
          putWH(x, y, size, size * 0.7, r() * 0.6 - 0.3, I.cloud, 0.75 * cover);
          if (at.phase === 'hit' && t > at.from + R.SILENCE && Math.random() < 0.004) {
            add({ kind: 'strike', x, y, size, life: 0.35 });
            add({ kind: 'strike', x, y, size, life: 0.25, delay: 0.45 });
          }
        }
      }
      // The sun climbs over the table in sunny and hot years, its rays turning.
      const bright = year?.events.includes('sun') || year?.events.includes('heat');
      if (bright && (at.phase === 'forecast' || at.phase === 'plan' || at.phase === 'hit')) {
        const share = (t - at.from) / (at.until - at.from);
        const power = at.phase === 'forecast' ? 0.6 * share : at.phase === 'plan' ? 0.3 : Math.min(1, (at.until - t) / 1.2);
        const hot = year.events.includes('heat');
        const sx = at.phase === 'hit' ? W * (0.12 + 0.76 * share) : W * 0.12;
        const sy = H * (0.2 - 0.08 * Math.sin(share * 3.14));
        const size = mm(hot ? 300 : 240) * (0.9 + 0.1 * pulse(now, 0.4));
        shine(sx, sy, size, now * 0.15, I.rays, power);
        shine(sx, sy, size * 0.8, -now * 0.1, I.rays, power * 0.6);
        shine(sx, sy, size * 1.6, 0, hot ? I.warm : I.gold, 0.35 * power);
      }
      // Illustrated weather over the real simulations.
      if (at.phase === 'hit' && year && t > at.from + R.SILENCE) {
        const k = Math.min(1, (t - at.from - R.SILENCE) / 0.8, (at.until - t) / 0.8);
        if (year.events.includes('rain')) {
          // Streaks of rain across the whole table, new ones twelve times a second.
          const r = R.seeded(Math.floor(now * 12) * 7 + 1);
          for (let i = 0; i < 220; i++) shine(r() * W, r() * H, mm(14 + r() * 10), 0, I.streak, 0.5 * k);
          // Puddles swell where nothing drinks the water, then shrink away.
          const pr = R.seeded(at.round * 131 + 5);
          for (let i = 0; i < 26; i++) {
            const [x, y, sz, turn] = [pr() * W, pr() * H, mm(18 + pr() * 26), pr() * 6.28];
            put(x, y, sz * k, turn, I.puddle, 0.55 * k);
            const ring = (now * 0.9 + i * 0.37) % 1;
            shine(x + Math.sin(i) * sz * 0.2, y, sz * 0.5 * ring, 0, I.ring, 0.35 * (1 - ring) * k);
          }
        }
        if (year.events.includes('sun')) {
          // A warm glare travelling with the sun.
          const share = (t - at.from) / (at.until - at.from);
          shine(W * (0.1 + 0.8 * share), H * (0.15 + 0.1 * Math.sin(share * 3.14)), Math.max(W, H) * 1.3, 0, I.gold, 0.2 * k);
        }
        if (year.events.includes('price') && Math.random() < 0.25) {
          const r = Math.random;
          shine(r() * W, r() * H, mm(30 + r() * 30), r() * 6.28, I.spark, 0.9 * k);
        }
      }
      // Petals drift off the gardens on the breeze and fade.
      petals = petals.filter((q) => now - q.born < 3.5);
      for (const q of petals) {
        const s = (now - q.born) / 3.5;
        q.x += mm(4) / 60;
        q.y += (mm(1) + Math.sin(now * 3 + q.spin) * mm(3)) / 60;
        put(q.x, q.y, mm(q.big ? 6 : 3.4), q.spin + now * (q.big ? 5 : 2), q.img, 1 - s);
      }
      // Old walls leak warmth when energy is dear: a hint in the forecast, a flood when it lands.
      const dear = year?.events.includes('price') && (at.phase === 'forecast' || at.phase === 'plan' || at.phase === 'hit');
      if (dear) {
        const strength = at.phase === 'hit' ? 1 : 0.45;
        let shown = 0;
        for (let i = 0; i < buildings.length && shown < 50; i++) {
          if (!(game.homes[i] >= 0)) continue;
          if (game.cards.some((q) => q.kind === 'renovate' && q.building === i)) continue;
          shown++;
          const look = lookOf(i);
          for (let k = 0; k < Math.min(4, look.edges.length); k++) {
            const e = look.edges[(k * 2 + i) % look.edges.length];
            const s = (now * 0.5 + k * 0.29 + i * 0.13) % 1;
            const along = 0.2 + 0.6 * (((k * 0.37 + i * 0.21) % 1));
            const x = e.a[0] + (e.c[0] - e.a[0]) * along + e.nx * s * mm(9);
            const y = e.a[1] + (e.c[1] - e.a[1]) * along + e.ny * s * mm(9);
            shine(x, y, mm(7 + 5 * s), 0, I.warm, 0.8 * (1 - s) * strength);
          }
        }
      }
      // The sun sweeps across the summer day while a sunny year lands.
      if (at.phase === 'hit' && year?.events.includes('sun') && sunStream) {
        const share = (t - at.from) / (at.until - at.from);
        sunAt(6 + 14 * share);
      }
      // Heat breathes while it lasts.
      if (at.phase === 'hit' && year?.events.includes('heat') && t > at.from + R.SILENCE) {
        heatField.setStyle({ opacity: 0.4 + 0.25 * pulse(now, 0.6) });
        for (const change of result?.players ?? []) {
          for (const i of change.hit.slice(0, 40)) {
            const b = buildings[i];
            shine(b.centre[0] + Math.sin(now * 2 + i) * mm(2), b.centre[1] - ((now * 6 + i) % 1) * mm(6), mm(14), 0, I.shimmer, 0.5);
          }
        }
      }
      // Birds come where it is green: one for every two grown trees or gardens, at most eight a player.
      const greens = new Map();
      for (const c of game.cards) {
        if ((c.kind === 'tree' && R.growth(c, round) >= 1) || (c.kind === 'garden' && c.round < round)) {
          if (!greens.has(c.slot)) greens.set(c.slot, []);
          greens.get(c.slot).push(c.at);
        }
      }
      const wanted = [];
      for (const [slot, spots] of greens) for (let k = 0; k < Math.min(8, Math.floor(spots.length / 2)); k++) wanted.push({ slot, spots, k });
      while (birds.length < wanted.length) {
        const w = wanted[birds.length];
        const from = w.spots[Math.floor(Math.random() * w.spots.length)];
        birds.push({ slot: w.slot, at: [...from], to: [...from], left: 0, born: now });
      }
      birds.length = Math.min(birds.length, wanted.length);
      for (const bird of birds) {
        bird.left -= 1 / 60;
        if (bird.left <= 0) {
          const spots = greens.get(bird.slot) ?? [];
          if (spots.length) bird.to = spots[Math.floor(Math.random() * spots.length)];
          bird.left = 2 + Math.random() * 4;
        }
        const dx = bird.to[0] - bird.at[0];
        const dy = bird.to[1] - bird.at[1];
        const d = Math.hypot(dx, dy);
        const speed = mm(30) / 60;
        if (d > speed) {
          bird.at[0] += (dx / d) * speed;
          bird.at[1] += (dy / d) * speed;
        }
        const angle = Math.atan2(dx, -dy);
        const flap = d > speed ? 0.75 + 0.25 * Math.sin(now * 30) : 0.6;
        put(bird.at[0], bird.at[1], mm(3.2) * flap, angle, I.bird, 0.95);
      }
      if (birds.length && now > nextChirp && (at.phase === 'payoff' || at.phase === 'forecast' || at.phase === 'finale' || at.phase === 'over')) {
        sound.chirp();
        nextChirp = now + 2.5 + Math.random() * (6 - Math.min(4, birds.length * 0.4));
      }
    }

    // Short-lived effects.
    effects = effects.filter((e) => now - e.born - (e.delay ?? 0) < e.life);
    for (const e of effects) {
      const age = now - e.born - (e.delay ?? 0);
      if (age < 0) continue;
      const s = age / e.life;
      if (e.kind === 'wave' || e.kind === 'pop') shine(e.x, e.y, e.size * (e.kind === 'pop' ? 0.4 + ease(s) : 0.2 + 0.9 * ease(s)), 0, e.img, 1 - s);
      else if (e.kind === 'firework') {
        shine(e.x, e.y, e.size * (0.3 + ease(s)), age * 3, e.img, 1 - s);
        if (e.img === I.gold) shine(e.x, e.y, e.size * 2 * ease(s), 0, I.ring, (1 - s) * 0.6);
      } else if (e.kind === 'flash') shine(W / 2, H / 2, Math.max(W, H) * 2.2, 0, I.glow, 0.35 * (1 - s) * (0.6 + 0.4 * Math.random()));
      else if (e.kind === 'strike') {
        // Lightning inside a cloud: the cloud lights up and a bolt forks out of it.
        shine(e.x, e.y, e.size * 1.2, 0, I.glow, 0.8 * (1 - s));
        shine(e.x, e.y + e.size * 0.2, e.size * 0.45, 0.3, I.spark, 1 - s);
        shine(W / 2, H / 2, Math.max(W, H) * 2, 0, I.glow, 0.12 * (1 - s));
      } else if (e.kind === 'mote') {
        const k = ease(s);
        const x = e.from[0] + (e.to[0] - e.from[0]) * k;
        const y = e.from[1] + (e.to[1] - e.from[1]) * k - Math.sin(Math.PI * k) * mm(10);
        shine(x, y, mm(4), 0, I.gold, 1);
        shine(x, y, mm(1.6), 0, I.glow, 1);
      } else if (e.kind === 'glint') shine(e.x, e.y, mm(16) * (0.5 + s), s * 3, I.glint, 1 - s);
      else if (e.kind === 'coin' || e.kind === 'coin-out') {
        const k = ease(s);
        const x = e.from[0] + (e.to[0] - e.from[0]) * k;
        const y = e.from[1] + (e.to[1] - e.from[1]) * k - Math.sin(Math.PI * s) * mm(12);
        put(x, y, mm(9), 0, I.coin, e.kind === 'coin-out' ? 1 - s * 0.6 : 1);
        shine(x, y, mm(8), 0, I.gold, 0.5 * (1 - s));
      } else if (e.kind === 'hit') {
        const b = buildings[e.building];
        if (!b) continue;
        const flicker = e.event === 'price' ? (Math.random() < 0.5 ? 1 : 0.2) : pulse(age, 2.5);
        const colour = e.event === 'rain' ? '#5fb8ff' : e.event === 'price' ? '#ffe27a' : '#ff5a36';
        lines.push({ points: [...b.ring, b.ring[0]], colour, width: mm(1.1), alpha: (1 - s) * flicker });
        if (e.event === 'price' && Math.random() < 0.15) shine(b.centre[0], b.centre[1], mm(9), Math.random() * 6, I.spark, 0.9);
        if (e.event !== 'price') shine(b.centre[0], b.centre[1], mm(10), 0, I.red, 0.45 * (1 - s) * flicker);
      } else if (e.kind === 'saved') {
        const b = buildings[e.building];
        if (!b) continue;
        lines.push({ points: [...b.ring, b.ring[0]], colour: COOL, width: mm(0.9), alpha: (1 - s) * 0.9 });
      }
    }

    // The finale: the winner's district shines gold.
    if (game && (at.phase === 'finale' || at.phase === 'over')) {
      const winner = game.players.find((p) => p.slot === R.ranking(game)[0].slot);
      // Confetti over the winner while the fireworks last.
      if (at.phase === 'finale' && petals.length < 500) {
        const d = game.districts[winner.index];
        for (let k = 0; k < 4; k++) petals.push({ x: d.x0 + Math.random() * (d.x1 - d.x0), y: d.y0 + Math.random() * (d.y1 - d.y0), born: now, img: I.petal + Math.floor(Math.random() * PETAL_COLOURS.length), spin: Math.random() * 6.28, big: true });
      }
      for (let i = 0; i < buildings.length; i++) {
        if (game.homes[i] !== winner.index) continue;
        const b = buildings[i];
        lines.push({ points: [...b.ring, b.ring[0]], colour: '#ffd34d', width: mm(1), alpha: 0.5 + 0.5 * pulse(now + i * 0.05, 0.7) });
      }
    }

    things.set(buffer, n);
    light.set(glowBuffer, g);
    strokes.set(lines);
  });

  // Cards placed while this view watches pop in; the time they arrived is this view's own.
  const play = handlers.tool;
  handlers.tool = (input) => {
    const before = game?.cards.length ?? 0;
    play(input);
    if (game && game.cards.length > before) game.cards[game.cards.length - 1].placedAt = performance.now() / 1000;
  };

  void prepare();
  return handlers;
}
