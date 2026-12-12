// Cinematic place motions (#1149): eight calmer ways to show a list of places, each from only a
// location, a weight and an optional label, with the table's own streets and buildings where they
// help. Some darken or veil the table, like lighting in a film: they draw with plain paint over
// what is below, where the other motions only add light. All 2D, top-down and text-free.

import { css } from '../blocks/scale.ts';
import type { Rgba } from '../blocks/scale.ts';
import { TAU, WHITE, clamp, ease, easeIO, makeCanvas, setup } from './place-paint.ts';
import type { Canvas, Ctx2D, Painter, PlaceKnob, PlaceMotionDef, Scene } from './place-paint.ts';

const knob = (key: string, label: string, min: number, max: number, step: number, value: number, unit?: string): PlaceKnob => ({ key, label, min, max, step, value, unit });
const G = 'Cinematic' as const;
const STREETS = 'Uses the table’s own streets; without them it works round each place instead.';
const NIGHT: Rgba = [4, 7, 18, 1];

/** A low-resolution canvas over the whole table, smoothed when drawn, for veils and mist. */
function veilCanvas(scene: Scene, width = 320): { canvas: Canvas; g: Ctx2D; w: number; h: number; sx: number } | null {
  const w = width;
  const h = Math.max(16, Math.round((w * scene.H) / Math.max(1, scene.W)));
  const canvas = makeCanvas(w, h);
  const g = canvas?.getContext('2d') as Ctx2D | null | undefined;
  return canvas && g ? { canvas, g, w, h, sx: w / Math.max(1, scene.W) } : null;
}

/** Paints `v` over the table with plain paint (a veil darkens what is below), then goes back to adding light. */
function overlay(p: Painter, scene: Scene, v: { canvas: Canvas }): void {
  const pen = p.pen;
  const keep = pen.globalCompositeOperation;
  pen.globalCompositeOperation = 'source-over';
  p.raster(v.canvas, scene.W, scene.H);
  pen.globalCompositeOperation = keep;
}

/** A soft round hole in a veil: `r` in du, `a` how clear its middle is. */
function hole(v: { g: Ctx2D; sx: number }, x: number, y: number, r: number, a: number): void {
  if (r <= 0 || a <= 0) return;
  const g = v.g;
  const [cx, cy, cr] = [x * v.sx, y * v.sx, r * v.sx];
  const gr = g.createRadialGradient(cx, cy, 0, cx, cy, cr);
  gr.addColorStop(0, `rgba(0,0,0,${a})`);
  gr.addColorStop(0.55, `rgba(0,0,0,${a * 0.75})`);
  gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr;
  g.beginPath();
  g.arc(cx, cy, cr, 0, TAU);
  g.fill();
}

/** Places in the order they are visited: as listed, or heaviest first. */
const orderOf = (scene: Scene, heaviest: boolean) => {
  const idx = scene.places.map((_, i) => i);
  return heaviest ? idx.sort((a, b) => scene.places[b]!.w - scene.places[a]!.w) : idx;
};

/** The street edges a place reaches within `reach` du of walking, nearest first. */
function reachEdges(scene: Scene, i: number, reach: number): [number, number, number][] {
  const d = scene.pdist[i];
  if (!d) return [];
  return scene.edges.filter(([a, b]) => Math.min(d[a]!, d[b]!) < reach).sort((x, y) => Math.min(d[x[0]]!, d[x[1]]!) - Math.min(d[y[0]]!, d[y[1]]!));
}

type PathPen = { beginPath(): void; moveTo(x: number, y: number): void; lineTo(x: number, y: number): void; stroke(): void };

/**
 * Strokes the streets place `i` has reached by walking `rho` du onto `g` through `toPx`: each
 * edge from its near end as far as `rho` gets, in three distance bands, `style(band)` before each.
 */
function strokeReach(scene: Scene, i: number, edges: [number, number, number][], rho: number, reach: number, toPx: (x: number, y: number) => [number, number], g: PathPen, style: (band: number) => void): void {
  const d = scene.pdist[i]!;
  for (let band = 0; band < 3; band++) {
    const lo = (reach * band) / 3;
    const hi = (reach * (band + 1)) / 3;
    let any = false;
    for (const [a0, b0, len] of edges) {
      let [a, c] = [a0, b0];
      if (d[a]! > d[c]!) [a, c] = [c, a];
      const da = d[a]!;
      if (da >= rho || da >= hi || da < lo) continue;
      const f = Math.min(1, (rho - da) / Math.max(1e-6, len));
      const A = scene.nodes[a]!;
      const C = scene.nodes[c]!;
      if (!any) {
        style(band);
        g.beginPath();
        any = true;
      }
      g.moveTo(...toPx(A.x, A.y));
      g.lineTo(...toPx(A.x + (C.x - A.x) * f, A.y + (C.y - A.y) * f));
    }
    if (any) g.stroke();
  }
}

const M: PlaceMotionDef[] = [];

// 1. Spotlight tour: the table dims and a soft light glides from place to place.
M.push({
  id: 'spotlight', group: G, label: 'Spotlight tour', about: 'The table dims and a soft spotlight glides from place to place, in the order of the list or heaviest first. Each place blooms as the light reaches it, like an opening shot.',
  data: 'places', columns: ['weight'],
  knobs: [knob('dwell', 'Stay at each', 1, 8, 0.25, 3, ' s'), knob('dark', 'Darkness', 0.2, 0.95, 0.05, 0.82), knob('size', 'Light size', 0.4, 2.5, 0.05, 1, '×'), knob('heaviest', 'Heaviest first', 0, 1, 1, 0)],
  create(env) {
    const { scene, k, frame } = setup(this, env);
    const v = veilCanvas(scene);
    const order = orderOf(scene, k.heaviest! >= 0.5);
    return {
      draw: (view, time, alpha) =>
        frame(view, time, alpha, (p, t) => {
          const move = 1.4;
          const per = k.dwell! + move;
          const n = order.length;
          const step = Math.floor(t / per);
          const ph = t - step * per;
          const from = scene.places[order[((step % n) + n) % n]!]!;
          const to = scene.places[order[(((step + 1) % n) + n) % n]!]!;
          const f = ph < k.dwell! ? 0 : easeIO((ph - k.dwell!) / move);
          const x = from.x + (to.x - from.x) * f;
          const y = from.y + (to.y - from.y) * f;
          const r = (360 + 240 * (from.w + (to.w - from.w) * f)) * k.size!;
          // The light arrived at this step's place as the step began.
          const here = order[((step % n) + n) % n]!;
          if (v) {
            v.g.globalCompositeOperation = 'source-over';
            v.g.clearRect(0, 0, v.w, v.h);
            v.g.fillStyle = css(NIGHT, k.dark!);
            v.g.fillRect(0, 0, v.w, v.h);
            v.g.globalCompositeOperation = 'destination-out';
            hole(v, x, y, r, 1);
            overlay(p, scene, v);
          }
          // The light itself, and each place blooming as it arrives.
          // A warm pool of light on the ground, in table units so it matches the clearing.
          p.glow(x, y, (r * 0.6 * p.s) / p.ms, [255, 240, 210, 1], 0.45);
          scene.places.forEach((pl, i) => {
            const age = i === here ? ph : Infinity;
            if (age < 2.2) {
              const e = age / 2.2;
              p.ring(pl.x, pl.y, ease(e) * (70 + 70 * pl.w), pl.c, (1 - e) * 0.8, 3);
              p.glow(pl.x, pl.y, 60 + 60 * pl.w, pl.c, (1 - e) * 0.9);
            }
            const near = Math.hypot(pl.x - x, pl.y - y) < r * 0.7;
            p.glow(pl.x, pl.y, 26 + 26 * pl.w, pl.c, near ? 0.8 : 0.25);
            p.dot(pl.x, pl.y, 3 + 2 * pl.w, WHITE, near ? 0.95 : 0.35);
          });
        }),
    };
  },
});

// 2. Shockwave reveal: one ring rolls out from the heaviest place and lights the others as it passes.
M.push({
  id: 'shockwave', group: G, label: 'Shockwave reveal', about: 'One ring rolls out from the most important place. Each other place pops in as the ring passes it, then the table holds and starts again.',
  data: 'places', columns: ['weight'],
  knobs: [knob('pace', 'Pace', 0.3, 3, 0.05, 1, '×'), knob('hold', 'Hold', 0, 8, 0.25, 3, ' s'), knob('width', 'Ring width', 0.3, 3, 0.05, 1, '×')],
  create(env) {
    const { scene, k, frame } = setup(this, env);
    const oi = orderOf(scene, true)[0] ?? 0;
    const O = scene.places[oi]!;
    const dist = scene.places.map((pl) => Math.hypot(pl.x - O.x, pl.y - O.y));
    const far = Math.max(200, ...dist) + 120;
    return {
      draw: (view, time, alpha) =>
        frame(view, time, alpha, (p, t) => {
          const speed = 320 * k.pace!;
          const run = far / speed;
          const per = run + k.hold! + 1.2;
          const ph = ((t % per) + per) % per;
          const rho = ph * speed;
          const out = ph > run + k.hold! ? 1 - (ph - run - k.hold!) / 1.2 : 1;
          if (rho < far) {
            const fade = 1 - rho / far;
            for (let n = 0; n < 4; n++) p.ring(O.x, O.y, Math.max(1, rho - n * 10 * k.width!), WHITE, (0.5 - n * 0.11) * fade, (6 - n) * k.width!);
            p.ring(O.x, O.y, rho, O.c, 0.5 * fade, 14 * k.width!);
          }
          scene.places.forEach((pl, i) => {
            const age = (rho - dist[i]!) / speed;
            if (age < 0) return;
            const pop = Math.min(1, age / 0.25);
            if (age < 1.4) p.ring(pl.x, pl.y, ease(age / 1.4) * (50 + 60 * pl.w), pl.c, (1 - age / 1.4) * 0.9, 4);
            p.glow(pl.x, pl.y, (34 + 40 * pl.w) * (1 + 0.6 * Math.max(0, 1 - age)), pl.c, 0.85 * pop * out);
            p.dot(pl.x, pl.y, 3.5 + 2.5 * pl.w, WHITE, pop * out);
          });
        }),
    };
  },
});

// 3. Lights on at dusk: the table falls to night, the places light up, then the blocks round them.
M.push({
  id: 'dusk', group: G, label: 'Lights on at dusk', about: 'The table fades to night. The places light up one by one, then the buildings around each one glow in its colour. Then day comes back and it starts again.',
  data: 'places', columns: ['weight'], uses: ['buildings'], extra: 'Uses the table’s own buildings; without them only the places light up.',
  knobs: [knob('dark', 'Night', 0.2, 0.9, 0.05, 0.62), knob('every', 'Next light', 0.2, 3, 0.05, 0.7, ' s'), knob('reach', 'Reach', 0.3, 3, 0.05, 1, '×'), knob('hold', 'Night lasts', 2, 20, 0.5, 7, ' s')],
  create(env) {
    const { scene, k, frame } = setup(this, env);
    const order = orderOf(scene, true);
    const turn = new Map(order.map((i, n) => [i, n]));
    // Each building belongs to the place that reaches it best, if any does.
    const homes = scene.buildings.map(([x, y]) => {
      let best = -1;
      let bv = 0;
      let bd = 0;
      scene.places.forEach((pl, i) => {
        const R = 260 * (0.45 + 0.75 * pl.w) * k.reach!;
        const d = Math.hypot(x - pl.x, y - pl.y);
        const v = 1 - d / R;
        if (v > bv) [bv, best, bd] = [v, i, d];
      });
      return { best, v: bv, d: bd };
    });
    return {
      draw: (view, time, alpha) =>
        frame(view, time, alpha, (p, t) => {
          const fall = 2.5;
          const lights = order.length * k.every!;
          const per = fall + lights + k.hold! + 2;
          const ph = ((t % per) + per) % per;
          const night = ph < fall ? easeIO(ph / fall) : ph > per - 2 ? 1 - easeIO((ph - (per - 2)) / 2) : 1;
          const pen = p.pen;
          const keep = pen.globalCompositeOperation;
          pen.globalCompositeOperation = 'source-over';
          const [x0, y0] = p.x(0, 0);
          const [x1, y1] = p.x(scene.W, scene.H);
          pen.fillStyle = css(NIGHT, k.dark! * night);
          pen.fillRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0));
          pen.globalCompositeOperation = keep;
          const since = (i: number) => ph - fall - (turn.get(i) ?? 0) * k.every!;
          scene.buildings.forEach((_, n) => {
            const h = homes[n]!;
            if (h.best < 0) return;
            const age = since(h.best) - 0.4 - h.d / 420;
            if (age <= 0) return;
            const a = Math.min(1, age / 0.8) * (0.25 + 0.6 * h.v) * night;
            if (a > 0.02) p.footprint(scene.footprints[n]!, css(scene.places[h.best]!.c, a));
          });
          scene.places.forEach((pl, i) => {
            const age = since(i);
            if (age < 0) return;
            const on = Math.min(1, age / 0.35) * night;
            if (age < 0.9) p.glow(pl.x, pl.y, 110 + 80 * pl.w, WHITE, (1 - age / 0.9) * 0.7 * night);
            p.glow(pl.x, pl.y, 40 + 40 * pl.w, pl.c, 0.9 * on);
            p.dot(pl.x, pl.y, 3.5 + 2.5 * pl.w, [255, 248, 230, 1], on);
          });
        }),
    };
  },
});

// 4. Fog lifts: drifting mist burns off outward from each place, heavier places first.
M.push({
  id: 'fog', group: G, label: 'Fog lifts', about: 'The table starts under drifting mist that burns off outward from each place, faster round heavier places. Then the mist rolls back in.',
  data: 'places', columns: ['weight'],
  knobs: [knob('thick', 'Thickness', 0.2, 1, 0.05, 0.45), knob('clear', 'Clearing', 2, 20, 0.5, 6, ' s'), knob('reach', 'Clear area', 0.3, 3, 0.05, 1, '×'), knob('drift', 'Drift', 0, 3, 0.05, 1, '×')],
  create(env) {
    const { scene, k, frame, rnd } = setup(this, env);
    const v = veilCanvas(scene, 256);
    const blobs = Array.from({ length: 46 }, () => ({ x: rnd() * scene.W, y: rnd() * scene.H, r: (0.12 + rnd() * 0.22) * Math.max(scene.W, scene.H), vx: 8 + rnd() * 18, vy: (rnd() - 0.5) * 8, a: 0.25 + rnd() * 0.35 }));
    const mist: Rgba = [214, 222, 232, 1];
    return {
      draw: (view, time, alpha) =>
        frame(view, time, alpha, (p, t) => {
          if (!v) return;
          const per = 1.5 + k.clear! + 4 + 3;
          const ph = ((t % per) + per) % per;
          // How clear each place's hole is: opens over `clear` seconds (heavier first), closes as the mist rolls back.
          const back = ph > per - 3 ? easeIO((ph - (per - 3)) / 3) : 0;
          const g = v.g;
          g.globalCompositeOperation = 'source-over';
          g.clearRect(0, 0, v.w, v.h);
          for (const b of blobs) {
            const x = ((((b.x + b.vx * t * k.drift!) % (scene.W + 2 * b.r)) + scene.W + 2 * b.r) % (scene.W + 2 * b.r)) - b.r;
            const y = b.y + Math.sin(t * 0.05 + b.r) * b.vy * 6;
            const [cx, cy, cr] = [x * v.sx, y * v.sx, b.r * v.sx];
            const gr = g.createRadialGradient(cx, cy, 0, cx, cy, cr);
            gr.addColorStop(0, css(mist, b.a * k.thick!));
            gr.addColorStop(1, css(mist, 0));
            g.fillStyle = gr;
            g.beginPath();
            g.arc(cx, cy, cr, 0, TAU);
            g.fill();
          }
          // A thin even haze under the drifting banks, so the whole table is veiled.
          g.fillStyle = css(mist, 0.22 * k.thick!);
          g.fillRect(0, 0, v.w, v.h);
          g.globalCompositeOperation = 'destination-out';
          scene.places.forEach((pl) => {
            const open = ease((ph - 1.5) / (k.clear! * (1.25 - 0.75 * pl.w))) * (1 - back);
            hole(v, pl.x, pl.y, open * (150 + 230 * pl.w) * k.reach!, 1);
          });
          overlay(p, scene, v);
          scene.places.forEach((pl) => {
            const open = ease((ph - 1.5) / (k.clear! * (1.25 - 0.75 * pl.w))) * (1 - back);
            p.glow(pl.x, pl.y, 30 + 30 * pl.w, pl.c, 0.25 + 0.6 * open);
            p.dot(pl.x, pl.y, 3 + 2 * pl.w, WHITE, 0.3 + 0.65 * open);
          });
        }),
    };
  },
});

// 5. Long exposure: walkers on the streets leave light trails that build up, like a night time-lapse.
M.push({
  id: 'long-exposure', group: G, label: 'Long exposure', about: 'Walkers on the real streets head for the places and leave light trails that build up, like a time-lapse photo of the city at night, then slowly fade and start again.',
  data: 'places', columns: ['weight'], uses: ['streets'], extra: 'Walkers use the table’s own streets; without them the motion shows only the places.',
  knobs: [knob('count', 'Walkers', 20, 600, 10, 180), knob('pace', 'Pace', 0.3, 3, 0.05, 1, '×'), knob('build', 'Exposure', 4, 40, 1, 16, ' s'), knob('bright', 'Brightness', 0.2, 2, 0.05, 1)],
  create(env) {
    const { scene, k, frame, rnd } = setup(this, env);
    const film = veilCanvas(scene, 720);
    const total = scene.places.reduce((s, pl) => s + pl.w, 0) || 1;
    const pickPlace = () => {
      let r = rnd() * total;
      for (let i = 0; i < scene.places.length; i++) if ((r -= scene.places[i]!.w) <= 0) return i;
      return 0;
    };
    // Walkers start on streets within reach of the places.
    const near = scene.edges.filter(([a]) => scene.pdist.some((d) => d[a]! < 700));
    const pool = near.length ? near : scene.edges;
    type Walker = { a: number; b: number; u: number; sp: number; to: number };
    const start = (): Walker => {
      const e = pool[Math.floor(rnd() * pool.length)]!;
      return { a: e[0], b: e[1], u: rnd(), sp: (70 + rnd() * 50) * k.pace!, to: pickPlace() };
    };
    const walkers: Walker[] = pool.length && scene.pdist.length ? Array.from({ length: Math.round(k.count!) }, start) : [];
    const arrive = scene.places.map(() => 0);
    let last: number | null = null;
    let cycle = -1;
    return {
      draw: (view, time, alpha) =>
        frame(view, time, alpha, (p, t) => {
          let dt = last === null ? 0 : t - last;
          last = t;
          if (dt < 0 || dt > 0.25) dt = 0.016;
          const per = k.build! + 4;
          const ph = ((t % per) + per) % per;
          const c = Math.floor(t / per);
          if (film) {
            const g = film.g;
            if (c !== cycle) {
              cycle = c;
              g.clearRect(0, 0, film.w, film.h);
            }
            // The film keeps almost everything while it exposes, then lets it go over four seconds.
            g.globalCompositeOperation = 'destination-out';
            g.fillStyle = `rgba(0,0,0,${ph < k.build! ? 0.004 : clamp(dt * 1.2, 0, 1)})`;
            g.fillRect(0, 0, film.w, film.h);
            g.globalCompositeOperation = 'lighter';
            g.lineCap = 'round';
            g.lineWidth = Math.max(1, 2.2 * (film.w / 720));
          }
          for (const w of walkers) {
            const A = scene.nodes[w.a]!;
            const B = scene.nodes[w.b]!;
            const len = Math.hypot(B.x - A.x, B.y - A.y) || 1;
            const u0 = w.u;
            w.u += (w.sp * dt) / len;
            const u1 = Math.min(1, w.u);
            if (film && ph < k.build!) {
              film.g.strokeStyle = css(scene.places[w.to]!.c, 0.16 * k.bright!);
              film.g.beginPath();
              film.g.moveTo((A.x + (B.x - A.x) * u0) * film.sx, (A.y + (B.y - A.y) * u0) * film.sx);
              film.g.lineTo((A.x + (B.x - A.x) * u1) * film.sx, (A.y + (B.y - A.y) * u1) * film.sx);
              film.g.stroke();
            }
            let guard = 0;
            while (w.u >= 1 && guard++ < 8) {
              w.u -= 1;
              if (w.b === scene.placeNode[w.to]) {
                arrive[w.to] = 1;
                Object.assign(w, start(), { u: 0 });
                break;
              }
              // Mostly the step that gets closer to its place along the streets, sometimes a wander.
              const d = scene.pdist[w.to]!;
              const options = scene.adj[w.b]!.filter(([n]) => n !== w.a || scene.adj[w.b]!.length === 1);
              const next = rnd() < 0.22 ? options[Math.floor(rnd() * options.length)] : options.reduce((m, o) => (d[o[0]]! < d[m[0]]! ? o : m), options[0]!);
              [w.a, w.b] = [w.b, next ? next[0] : w.a];
            }
          }
          if (film) p.raster(film.canvas, scene.W, scene.H);
          for (let i = 0; i < arrive.length; i++) arrive[i] = Math.max(0, arrive[i]! - dt * 1.2);
          scene.places.forEach((pl, i) => p.glow(pl.x, pl.y, 30 + 30 * pl.w + 30 * arrive[i]!, pl.c, 0.5 + 0.4 * arrive[i]!));
          for (const w of walkers) {
            const A = scene.nodes[w.a]!;
            const B = scene.nodes[w.b]!;
            p.dot(A.x + (B.x - A.x) * w.u, A.y + (B.y - A.y) * w.u, 2.6, [255, 250, 240, 1], 0.9);
          }
        }),
    };
  },
});

// 6. Focus pull: everything but one place and its walking reach falls back into shadow.
M.push({
  id: 'focus', group: G, label: 'Focus pull', about: 'Everything falls back into shadow except one place and the streets within walking reach of it. The focus moves from place to place, like a camera changing focus.',
  data: 'places', columns: ['weight'], uses: ['streets'], extra: STREETS,
  knobs: [knob('dwell', 'Stay at each', 1.5, 10, 0.25, 4, ' s'), knob('walk', 'Walking reach', 0.3, 3, 0.05, 1, '×'), knob('dark', 'Shadow', 0.2, 0.95, 0.05, 0.8), knob('heaviest', 'Heaviest first', 0, 1, 1, 0)],
  create(env) {
    const { scene, k, frame } = setup(this, env);
    const v = veilCanvas(scene);
    const order = orderOf(scene, k.heaviest! >= 0.5);
    const reachOf = (i: number) => 520 * (0.6 + 0.6 * scene.places[i]!.w) * k.walk!;
    const edges = scene.places.map((_, i) => reachEdges(scene, i, reachOf(i)));
    const clearAround = (i: number, a: number) => {
      if (!v || a <= 0) return;
      const pl = scene.places[i]!;
      const R = reachOf(i);
      hole(v, pl.x, pl.y, R, a);
      if (!scene.pdist.length) return;
      const g = v.g;
      g.lineCap = 'round';
      strokeReach(scene, i, edges[i]!, R, R, (x, y) => [x * v.sx, y * v.sx], g, (b) => {
        g.strokeStyle = `rgba(0,0,0,${a * (1 - b * 0.28)})`;
        g.lineWidth = Math.max(1.5, 46 * v.sx * (1 - b * 0.2));
      });
    };
    return {
      draw: (view, time, alpha) =>
        frame(view, time, alpha, (p, t) => {
          const shift = 1.2;
          const per = k.dwell! + shift;
          const n = order.length;
          const step = Math.floor(t / per);
          const ph = t - step * per;
          const cur = order[((step % n) + n) % n]!;
          const next = order[(((step + 1) % n) + n) % n]!;
          const f = ph < k.dwell! ? 0 : easeIO((ph - k.dwell!) / shift);
          if (v) {
            v.g.globalCompositeOperation = 'source-over';
            v.g.clearRect(0, 0, v.w, v.h);
            v.g.fillStyle = css(NIGHT, k.dark!);
            v.g.fillRect(0, 0, v.w, v.h);
            v.g.globalCompositeOperation = 'destination-out';
            clearAround(cur, 1 - f);
            if (next !== cur) clearAround(next, f);
            overlay(p, scene, v);
          }
          // The streets in focus glow faintly in the place's colour, so the walking reach reads.
          for (const [i, a] of [[cur, 1 - f], [next, f]] as const) {
            if (a <= 0.02 || !scene.pdist.length) continue;
            const pl = scene.places[i]!;
            strokeReach(scene, i, edges[i]!, reachOf(i), reachOf(i), (x, y) => p.x(x, y), p.pen, (band) => {
              p.pen.strokeStyle = css(pl.c, 0.75 * a * (1 - band * 0.3));
              p.pen.lineWidth = Math.max(0.8, p.m(6));
            });
          }
          scene.places.forEach((pl, i) => {
            const focus = i === cur ? 1 - f : i === next ? f : 0;
            p.glow(pl.x, pl.y, 30 + 40 * pl.w, pl.c, 0.2 + 0.7 * focus);
            p.dot(pl.x, pl.y, 3 + 2.5 * pl.w, WHITE, 0.3 + 0.7 * focus);
            if (focus > 0.05) p.ring(pl.x, pl.y, 26 + 30 * pl.w, pl.c, 0.6 * focus, 2.5);
          });
        }),
    };
  },
});

// 7. Ink bloom: colour soaks out from each place along the streets, like watercolour.
M.push({
  id: 'ink', group: G, label: 'Ink bloom', about: 'Colour soaks out from each place along the streets and into the blocks nearby, like watercolour, and stops at walking distance. Then it dries away and blooms again.',
  data: 'places', columns: ['weight'], uses: ['streets', 'buildings'], extra: 'Uses the table’s own streets and buildings; without streets the colour spreads in a circle.',
  knobs: [knob('walk', 'Walking reach', 0.3, 3, 0.05, 1, '×'), knob('grow', 'Bloom', 2, 20, 0.5, 6, ' s'), knob('wet', 'Strength', 0.2, 2, 0.05, 1), knob('hold', 'Hold', 0, 12, 0.5, 4, ' s')],
  create(env) {
    const { scene, k, frame } = setup(this, env);
    const reachOf = (i: number) => 420 * (0.55 + 0.6 * scene.places[i]!.w) * k.walk!;
    const edges = scene.places.map((_, i) => reachEdges(scene, i, reachOf(i)));
    // Each building soaks up the colour of the place whose walk reaches its nearest street first.
    const net = env.data.streets;
    const bNode = net ? env.data.buildings.map((b) => net.nearest(b.point)) : [];
    return {
      draw: (view, time, alpha) =>
        frame(view, time, alpha, (p, t) => {
          const per = k.grow! + k.hold! + 2.5;
          const ph = ((t % per) + per) % per;
          const dry = ph > k.grow! + k.hold! ? 1 - easeIO((ph - k.grow! - k.hold!) / 2.5) : 1;
          const pen = p.pen;
          scene.places.forEach((pl, i) => {
            const R = reachOf(i);
            const rho = ease((ph - i * 0.25) / k.grow!) * R;
            if (rho <= 0) return;
            if (!scene.pdist.length) {
              p.glow(pl.x, pl.y, (rho * p.s) / p.ms, pl.c, 0.5 * dry * k.wet!);
              return;
            }
            // Wide and faint, then narrow and stronger: the wash, then the pigment along the street.
            for (const [w, a] of [[34, 0.12], [9, 0.4]] as const) {
              strokeReach(scene, i, edges[i]!, rho, R, (x, y) => p.x(x, y), pen, (b) => {
                pen.strokeStyle = css(pl.c, a * (1 - b * 0.3) * dry * k.wet!);
                pen.lineWidth = Math.max(0.8, p.m(w));
              });
            }
            p.glow(pl.x, pl.y, 50 + 40 * pl.w, pl.c, 0.7 * dry);
          });
          if (scene.pdist.length && bNode.length) {
            scene.footprints.forEach((fp, n) => {
              const node = bNode[n]!;
              if (node < 0) return;
              let best = -1;
              let bf = 0;
              scene.places.forEach((_, i) => {
                const R = reachOf(i);
                const rho = ease((ph - i * 0.25) / k.grow!) * R;
                const d = scene.pdist[i]![node]!;
                if (d < rho) {
                  const f = (1 - d / R) * Math.min(1, (rho - d) / 80);
                  if (f > bf) [bf, best] = [f, i];
                }
              });
              if (best >= 0 && bf > 0.02) p.footprint(fp, css(scene.places[best]!.c, 0.32 * bf * dry * k.wet!));
            });
          }
        }),
    };
  },
});

// 8. Heartbeat: every place beats in time, harder for heavier places.
M.push({
  id: 'heartbeat', group: G, label: 'Heartbeat', about: 'All the places pulse together like a heartbeat, a double beat and a rest. Heavier places beat bigger. A ripple can carry the beat out from the heaviest place.',
  data: 'places', columns: ['weight'],
  knobs: [knob('bpm', 'Beats a minute', 30, 120, 1, 56), knob('size', 'Beat size', 0.3, 2.5, 0.05, 1, '×'), knob('ripple', 'Ripple', 0, 1, 0.05, 0.3)],
  create(env) {
    const { scene, k, frame } = setup(this, env);
    const O = scene.places[orderOf(scene, true)[0] ?? 0]!;
    const dist = scene.places.map((pl) => Math.hypot(pl.x - O.x, pl.y - O.y));
    const far = Math.max(1, ...dist);
    // Lub and dub: two quick swells, then a rest.
    const beat = (ph: number) => Math.exp(-(((ph - 0.08) / 0.05) ** 2)) + 0.7 * Math.exp(-(((ph - 0.3) / 0.06) ** 2));
    return {
      draw: (view, time, alpha) =>
        frame(view, time, alpha, (p, t) => {
          const per = 60 / k.bpm!;
          scene.places.forEach((pl, i) => {
            const at = t - (dist[i]! / far) * k.ripple! * per * 1.5;
            const ph = (((at / per) % 1) + 1) % 1;
            const b = beat(ph);
            const R = (34 + 44 * pl.w) * k.size!;
            p.glow(pl.x, pl.y, R * (1 + 0.45 * b), pl.c, 0.45 + 0.5 * b);
            // A ring leaves on each lub.
            if (ph < 0.6) {
              const e = ph / 0.6;
              p.ring(pl.x, pl.y, R * (0.6 + 1.6 * ease(e)), pl.c, (1 - e) * 0.55, 3 * (1 - e) + 0.8);
            }
            p.dot(pl.x, pl.y, (3.5 + 2.5 * pl.w) * (1 + 0.25 * b), WHITE, 0.95);
          });
        }),
    };
  },
});

/** The eight cinematic motions, for the gallery after the cultural gravity set. */
export const CINEMATIC_MOTIONS: readonly PlaceMotionDef[] = M;
