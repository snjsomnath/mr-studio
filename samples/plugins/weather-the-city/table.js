// Weather the city on the projected table (#948): the board is the real model. Districts glow in
// each player's colour, cards land on it with a pop, and each year's weather plays out on the
// buildings with the real kernels: rain runs and pools (stormwater), heat burns where the sun
// lies longest (sunlight), shadows sweep over solar roofs. No words or numbers on the map.

import * as R from './rules.js';
import { buildingTraits } from './traits.js';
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
const I = { glow: 0, ring: 1, crown: 2, garden: 3, solar: 4, glint: 5, coin: 6, bird: 7, splash: 8, shimmer: 9, spark: 10, warm: 11, cool: 12, red: 13, gold: 14 };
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
];
const PLAYER_GLOW = (k) => 15 + k * 2;
const PLAYER_RING = (k) => 16 + k * 2;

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
    g.fillStyle = 'rgba(3,6,16,0.72)';
    g.fillRect(0, 0, W, H);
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
      g.fillStyle = art.rgba(colour, owner ? 0.42 : 0.25);
      g.fill();
      const renovated = game?.cards.some((c) => c.kind === 'renovate' && c.building === i);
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

  // ---- The weather ----
  const openRain = async (severity) => {
    closeRain();
    pools.setStyle({ opacity: 0.85 });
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
      heatField.setStyle({ opacity: 0.9 });
    }
    if (events.includes('price')) sound.crackle(4);
    if (events.includes('sun')) {
      sound.sunrise();
      shadowField.setStyle({ opacity: 0.8 });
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
  const put = (x, y, size, angle, img, alpha) => {
    if ((n + 1) * SPRITE_FLOATS > buffer.length) {
      const bigger = new Float32Array(buffer.length * 2);
      bigger.set(buffer);
      buffer = bigger;
    }
    buffer.set([x, y, size, size, angle, img, alpha], n++ * SPRITE_FLOATS);
  };
  const shine = (x, y, size, angle, img, alpha) => {
    if ((g + 1) * SPRITE_FLOATS > glowBuffer.length) {
      const bigger = new Float32Array(glowBuffer.length * 2);
      bigger.set(glowBuffer);
      glowBuffer = bigger;
    }
    glowBuffer.set([x, y, size, size, angle, img, alpha], g++ * SPRITE_FLOATS);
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
          const size = mm(10 + 14 * R.growth(c, round)) * popIn;
          put(c.at[0], c.at[1], size, (c.at[0] * 13) % 6.28, I.crown, 1);
          if (at.phase === 'hit' && year?.events.includes('heat')) shine(c.at[0], c.at[1], size * 2.6, 0, I.cool, 0.7);
        } else if (c.kind === 'garden') {
          put(c.at[0], c.at[1], mm(20) * popIn, now * 0.2, I.garden, 0.95);
          if (at.phase === 'hit' && year?.events.includes('rain')) shine(c.at[0], c.at[1], mm(48) * (0.8 + 0.2 * pulse(now, 1.2)), 0, I.cool, 0.75);
        } else if (c.kind === 'solar') {
          put(c.at[0], c.at[1], mm(16) * popIn, 0, I.solar, 0.95);
          if (at.phase === 'hit' && year?.events.includes('sun')) shine(c.at[0], c.at[1], mm(26), now * 2, I.glint, pulse(now * 1.7 + c.at[0], 0.8));
        } else if (c.kind === 'renovate') {
          shine(c.at[0], c.at[1], mm(34), 0, I.warm, 0.45 + 0.15 * pulse(now, 0.4));
        }
        if (p && age < 2) shine(c.at[0], c.at[1], mm(30) * (1 - age / 2), 0, PLAYER_GLOW(p.index), 1 - age / 2);
      }
      // The sun sweeps across the summer day while a sunny year lands.
      if (at.phase === 'hit' && year?.events.includes('sun') && sunStream) {
        const share = (t - at.from) / (at.until - at.from);
        sunAt(6 + 14 * share);
      }
      // Heat breathes while it lasts.
      if (at.phase === 'hit' && year?.events.includes('heat') && t > at.from + R.SILENCE) {
        heatField.setStyle({ opacity: 0.55 + 0.35 * pulse(now, 0.6) });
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
      else if (e.kind === 'glint') shine(e.x, e.y, mm(16) * (0.5 + s), s * 3, I.glint, 1 - s);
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
