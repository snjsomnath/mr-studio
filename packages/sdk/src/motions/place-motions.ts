// Place motions (#161, #162, #163, #1149): ways to animate a list of places on the table from a
// location, a weight and an optional label alone, plus the cinematic set (place-cinematic.ts)
// and the six event effects (#830, event-effects.ts).
// All are 2D, top-down and text-free; sizes are in table millimetres. They read the place data
// standard (places.ts, #160). The painter, fitting and types are in place-paint.ts.

import { css } from '../blocks/scale.ts';
import type { Rgba } from '../blocks/scale.ts';
import { rampColour } from '../draw/palette.ts';
import { EVENT_EFFECTS } from './event-effects.ts';
import { CINEMATIC_MOTIONS } from './place-cinematic.ts';
import { ARRIVAL_S, Painter, TAU, WHITE, clamp, ease, easeIO, hexRgba, makeCanvas, massOf, setup } from './place-paint.ts';
import type { Ctx2D, PlaceKnob, PlaceMotionDef, Scene } from './place-paint.ts';

export { ARRIVAL_S, PREVIEW_SPACING_DU, SHARED_KNOBS, makeCanvas, placeFit, placeSpacing } from './place-paint.ts';
export type { Fit, PlaceEnv, PlaceGlow, PlaceKnob, PlaceMotionDef, PlaceMotionGroup, PlaceStage } from './place-paint.ts';

/** The sub-steps of a place motion that steps (#341), for the controller's strip. */
export function placeStepTitles(motion: string): string[] {
  return ['The places', placeMotion(motion)?.label ?? 'The motion'];
}

// ---- The motions ---------------------------------------------------------------------

const M: PlaceMotionDef[] = [];
const knob = (key: string, label: string, min: number, max: number, step: number, value: number, unit?: string): PlaceKnob => ({ key, label, min, max, step, value, unit });

M.push({
  id: 'ripples', group: 'Place motions', label: 'Ripples and sonar', about: 'Rings pulse out from each place. Bigger, longer rings mean a more important place.',
  data: 'places', columns: ['weight', 'category'],
  knobs: [knob('rings', 'Rings', 1, 6, 1, 3), knob('period', 'Every', 1, 6, 0.1, 2.8, ' s'), knob('reach', 'Reach', 0.3, 2.5, 0.05, 1, '×'), knob('thickness', 'Thickness', 0.3, 3, 0.05, 1, '×')],
  create(env) {
    const { scene, k, frame } = setup(this, env);
    return {
      draw: (view, time, alpha) =>
        frame(view, time, alpha, (p, t) => {
          scene.places.forEach((pl, i) => {
            const rmax = (70 + pl.w * 190) * k.reach!;
            const n = Math.round(k.rings!);
            for (let r = 0; r < n; r++) {
              const ph = (((t + i * 0.37) / k.period! + r / n) % 1 + 1) % 1;
              p.ring(pl.x, pl.y, ph * rmax, pl.c, Math.pow(1 - ph, 1.6) * 0.95, (3 + 6 * (1 - ph)) * k.thickness!);
            }
          });
        }),
    };
  },
});

M.push({
  id: 'catchment', group: 'Place motions', label: 'Catchment bloom', about: 'Reach grows outward along the streets from one place at a time, in three distance bands.',
  data: 'places', columns: ['name'], uses: ['streets'], extra: 'Streets come from the site’s street network (OSM or your own lines). Nothing to author.',
  knobs: [knob('reach', 'Reach', 0.3, 2.5, 0.05, 1, '×'), knob('period', 'Each place', 3, 15, 0.5, 6.5, ' s')],
  create(env) {
    const { scene, k, frame } = setup(this, env);
    const bands: Rgba[] = [env.palette.slots.warm, env.palette.slots.warning, env.palette.slots.cat6].map((h) => hexRgba(h));
    return {
      draw: (view, time, alpha) =>
        frame(view, time, alpha, (p, t) => {
          if (!scene.pdist.length) return;
          const per = k.period!;
          const i = Math.floor(t / per) % scene.places.length;
          const ph = (t % per) / per;
          const Rm = 760 * k.reach!;
          const reach = ease(ph / 0.7) * Rm;
          const fade = ph > 0.85 ? 1 - (ph - 0.85) / 0.15 : 1;
          const d = scene.pdist[i]!;
          const band = (x: number) => bands[x < Rm / 3 ? 0 : x < (2 * Rm) / 3 ? 1 : 2]!;
          for (const pass of [0, 1]) {
            for (const [a0, b0, len] of scene.edges) {
              let [a, b] = [a0, b0];
              if (d[a]! > d[b]!) [a, b] = [b, a];
              if (!(d[a]! < reach)) continue;
              const f = d[b]! <= reach ? 1 : Math.min(1, (reach - d[a]!) / len);
              const A = scene.nodes[a]!;
              const B = scene.nodes[b]!;
              const x = A.x + (B.x - A.x) * f;
              const y = A.y + (B.y - A.y) * f;
              const c = band(d[a]! + f * len * 0.5);
              if (pass === 0) p.line(A.x, A.y, x, y, c, 0.06 * fade, 28);
              else {
                p.line(A.x, A.y, x, y, c, 0.95 * fade, 6);
                if (f < 1) p.glow(x, y, 26, [255, 240, 220, 1], 0.9 * fade);
              }
            }
          }
          const P = scene.places[i]!;
          p.glow(P.x, P.y, 70, P.c, 0.9 * fade);
          p.dot(P.x, P.y, 12, WHITE, fade);
        }),
    };
  },
});

M.push({
  id: 'territories', group: 'Place motions', label: 'Territories', about: 'Each place claims the area closest to it; heavier places claim more. The borders glow softly.',
  data: 'places', columns: ['weight'],
  knobs: [knob('fill', 'Fill', 0, 0.5, 0.01, 0.13), knob('border', 'Border', 0, 1, 0.05, 0.92), knob('breathing', 'Glow pulse', 0, 1, 0.05, 0.28)],
  create(env) {
    const { scene, k, frame } = setup(this, env);
    const VW = 320;
    const VH = Math.max(20, Math.round((VW * scene.H) / scene.W));
    const canvas = makeCanvas(VW, VH);
    const g = canvas?.getContext('2d') as Ctx2D | null | undefined;
    const img = g?.createImageData(VW, VH);
    const own = new Int16Array(VW * VH);
    return {
      draw: (view, time, alpha) =>
        frame(view, time, alpha, (p, t) => {
          const ws = scene.places.map((pl) => 0.6 + pl.w * 0.6);
          // The borders pulse together, the same for every place: rhythm, not data.
          const beat = 1 - k.breathing! * 0.5 * (1 - Math.cos(t * 1.2));
          if (canvas && g && img) {
            const cw = scene.W / VW;
            const ch = scene.H / VH;
            for (let y = 0; y < VH; y++)
              for (let x = 0; x < VW; x++) {
                const wx = (x + 0.5) * cw;
                const wy = (y + 0.5) * ch;
                let best = Infinity;
                let o = 0;
                scene.places.forEach((pl, i) => {
                  const v = Math.hypot(wx - pl.x, wy - pl.y) / ws[i]!;
                  if (v < best) [best, o] = [v, i];
                });
                own[y * VW + x] = o;
              }
            const D = img.data;
            for (let y = 0; y < VH; y++)
              for (let x = 0; x < VW; x++) {
                const i = y * VW + x;
                const o = own[i]!;
                const edge = (x < VW - 1 && own[i + 1] !== o) || (y < VH - 1 && own[i + VW] !== o) || (x > 0 && own[i - 1] !== o) || (y > 0 && own[i - VW] !== o);
                const c = scene.places[o]!.c;
                // Claims fade out far from every place, so empty parts of a real table stay dark.
                const far = Math.hypot((x + 0.5) * cw - scene.places[o]!.x, (y + 0.5) * ch - scene.places[o]!.y) / (REACH_DU * ws[o]!);
                D[i * 4] = c[0];
                D[i * 4 + 1] = c[1];
                D[i * 4 + 2] = c[2];
                D[i * 4 + 3] = 255 * (edge ? k.border! * beat : k.fill!) * Math.exp(-far * far);
              }
            g.putImageData(img, 0, 0);
            p.raster(canvas, scene.W, scene.H);
          }
          scene.places.forEach((pl, i) => p.glow(pl.x, pl.y, 30 + 30 * ws[i]!, pl.c, 0.6));
        }),
    };
  },
});

M.push({
  id: 'metaballs', group: 'Place motions', label: 'Metaballs', about: 'Soft blobs drift and melt together when places sit close, so clusters read as one shape.',
  data: 'places', columns: ['weight', 'category'],
  knobs: [knob('size', 'Size', 0.3, 2.5, 0.05, 1, '×'), knob('drift', 'Drift', 0, 2, 0.05, 1, '×'), knob('rim', 'Rim', 0, 1.5, 0.05, 0.85)],
  create(env) {
    const { scene, k, frame } = setup(this, env);
    const GW = 240;
    const GH = Math.max(20, Math.round((GW * scene.H) / scene.W));
    const canvas = makeCanvas(GW, GH);
    const g = canvas?.getContext('2d') as Ctx2D | null | undefined;
    const img = g?.createImageData(GW, GH);
    return {
      draw: (view, time, alpha) =>
        frame(view, time, alpha, (p, t) => {
          const C = scene.places.map((pl, i) => ({ x: pl.x + 110 * k.drift! * Math.sin(t * 0.35 + i * 1.7), y: pl.y + 80 * k.drift! * Math.cos(t * 0.28 + i * 2.3), r: (55 + 80 * pl.w) * k.size!, c: pl.c }));
          if (canvas && g && img) {
            const D = img.data;
            const sx = scene.W / GW;
            const sy = scene.H / GH;
            for (let y = 0; y < GH; y++)
              for (let x = 0; x < GW; x++) {
                const wx = (x + 0.5) * sx;
                const wy = (y + 0.5) * sy;
                let f = 0, r = 0, gg = 0, b = 0;
                for (const c of C) {
                  const v = (c.r * c.r) / ((wx - c.x) ** 2 + (wy - c.y) ** 2 + 1);
                  f += v; r += c.c[0] * v; gg += c.c[1] * v; b += c.c[2] * v;
                }
                const i = (y * GW + x) * 4;
                const a = clamp((f - 0.7) / 0.3, 0, 1) * 0.42 + Math.exp(-(((f - 1) / 0.08) ** 2)) * k.rim!;
                D[i] = r / f; D[i + 1] = gg / f; D[i + 2] = b / f; D[i + 3] = Math.min(255, a * 255);
              }
            g.putImageData(img, 0, 0);
            p.raster(canvas, scene.W, scene.H);
          }
          for (const c of C) p.dot(c.x, c.y, 5, WHITE, 0.8);
        }),
    };
  },
});

M.push({
  id: 'spokes', group: 'Place motions', label: 'Spokes', about: 'Lines reach out from one place at a time to the other places within a set radius, nearest first.',
  data: 'places', columns: ['weight'],
  knobs: [knob('radius', 'Radius', 0.3, 2.5, 0.05, 1, '×'), knob('period', 'Each place', 2, 12, 0.5, 5.5, ' s'), knob('width', 'Line', 0.3, 3, 0.05, 1, '×')],
  create(env) {
    const { scene, k, frame } = setup(this, env);
    const SR = 430 * k.radius!;
    const targets = scene.places.map((pl, i) => scene.places.filter((_, j) => j !== i).map((q) => ({ q, d: Math.hypot(q.x - pl.x, q.y - pl.y) })).filter((o) => o.d < SR && o.d > 5).sort((a, b) => a.d - b.d));
    return {
      draw: (view, time, alpha) =>
        frame(view, time, alpha, (p, t) => {
          const per = k.period!;
          const i = Math.floor(t / per) % scene.places.length;
          const ph = (t % per) / per;
          const P = scene.places[i]!;
          const reach = ease(ph / 0.6) * SR;
          const fade = ph > 0.85 ? 1 - (ph - 0.85) / 0.15 : 1;
          for (const { q, d } of targets[i]!) {
            if (d > reach) continue;
            const a = (1 - (0.6 * d) / SR) * fade;
            const pop = Math.min(1, (reach - d) / 50);
            p.line(P.x, P.y, q.x, q.y, P.c, a * 0.75, 2.5 * k.width!);
            p.glow(q.x, q.y, 16 * pop, P.c, a);
            p.dot(q.x, q.y, 4.5 * pop, WHITE, a);
          }
          p.pen.setLineDash([p.m(10), p.m(12)]);
          p.ring(P.x, P.y, reach, P.c, 0.35 * fade, 2);
          p.pen.setLineDash([]);
          p.glow(P.x, P.y, 70, P.c, 0.9 * fade);
          p.dot(P.x, P.y, 12, WHITE, fade);
        }),
    };
  },
});

M.push({
  id: 'fireflies', group: 'Place motions', label: 'Fireflies', about: 'Sparkles drift and blink around each place. More of them gather round heavier places.',
  data: 'places', columns: ['weight'],
  knobs: [knob('count', 'How many', 40, 600, 10, 240), knob('drift', 'Drift', 0.3, 2.5, 0.05, 1, '×'), knob('blink', 'Blink', 0.3, 3, 0.05, 1, '×')],
  create(env) {
    const { scene, k, frame, rnd } = setup(this, env);
    const total = scene.places.reduce((s, p) => s + p.w, 0) || 1;
    const flies = Array.from({ length: Math.round(k.count!) }, () => {
      let r = rnd() * total;
      let pi = 0;
      for (let i = 0; i < scene.places.length; i++) if ((r -= scene.places[i]!.w) <= 0) { pi = i; break; }
      const pl = scene.places[pi]!;
      return { pi, rho: (30 + rnd() * 150 * (0.5 + pl.w)) * k.drift!, f1: 0.15 + rnd() * 0.35, f2: 0.15 + rnd() * 0.35, f3: 0.6 + rnd(), p1: rnd() * 7, p2: rnd() * 7, p3: rnd() * 7, ft: 1 + rnd() * 2.5, pt: rnd() * 7, rank: rnd(), warm: rnd() < 0.6 };
    });
    const warm = hexRgba(env.palette.slots.warm);
    const green = hexRgba(env.palette.slots.green);
    return {
      draw: (view, time, alpha) =>
        frame(view, time, alpha, (p, t) => {
          for (const f of flies) {
            const pl = scene.places[f.pi]!;
            const x = pl.x + f.rho * Math.sin(t * f.f1 + f.p1) + 22 * Math.sin(t * f.f3 + f.p3);
            const y = pl.y + f.rho * 0.75 * Math.cos(t * f.f2 + f.p2) + 22 * Math.cos(t * f.f3 * 1.3 + f.p3);
            const b = Math.pow(Math.max(0, Math.sin(t * f.ft * k.blink! + f.pt)), 3);
            p.glow(x, y, 24, f.warm ? warm : green, b * 0.7);
            p.dot(x, y, 3.4, [255, 252, 235, 1], 0.15 + 0.85 * b);
          }
        }),
    };
  },
});

M.push({
  id: 'contours', group: 'Place motions', label: 'Contour rise', about: 'Density contours ripple up out of the ground, ring by ring, like a heat map coming alive.',
  data: 'places', columns: ['weight'],
  knobs: [knob('levels', 'Levels', 3, 12, 1, 8), knob('spread', 'Smoothing', 0.3, 3, 0.05, 1, '×'), knob('period', 'Rise every', 3, 20, 0.5, 8, ' s')],
  create(env) {
    const { scene, k, frame } = setup(this, env);
    const GW = 128;
    const GH = Math.max(12, Math.round((GW * scene.H) / scene.W));
    const dens = new Float32Array(GW * GH);
    const sources = scene.places.map((p) => ({ x: p.x, y: p.y, w: 1 + 3 * p.w }));
    const sig = 85 * k.spread!;
    let most = 0;
    for (let y = 0; y < GH; y++)
      for (let x = 0; x < GW; x++) {
        const wx = (x / (GW - 1)) * scene.W;
        const wy = (y / (GH - 1)) * scene.H;
        let s = 0;
        for (const q of sources) s += q.w * Math.exp(-((wx - q.x) ** 2 + (wy - q.y) ** 2) / (2 * sig * sig));
        dens[y * GW + x] = s;
        most = Math.max(most, s);
      }
    for (let i = 0; i < dens.length; i++) dens[i]! /= most || 1;
    const canvas = makeCanvas(GW, GH);
    const g = canvas?.getContext('2d') as Ctx2D | null | undefined;
    const img = g?.createImageData(GW, GH);
    const val = new Float32Array(GW * GH);
    const ramp = env.palette.ramps.glow ?? env.palette.ramps.sun ?? [];
    return {
      draw: (view, time, alpha) =>
        frame(view, time, alpha, (p, t) => {
          const per = k.period!;
          const ph = (t % per) / per;
          const s = easeIO(ph / 0.75);
          const fade = ph > 0.88 ? 1 - (ph - 0.88) / 0.12 : 1;
          for (let i = 0; i < val.length; i++) val[i] = dens[i]! * s * (1 + 0.06 * Math.sin(t * 3 - dens[i]! * 12));
          if (canvas && g && img) {
            const D = img.data;
            for (let i = 0; i < val.length; i++) {
              const c = rampColour(ramp, val[i]!);
              D[i * 4] = c[0]; D[i * 4 + 1] = c[1]; D[i * 4 + 2] = c[2]; D[i * 4 + 3] = val[i]! * 95 * fade;
            }
            g.putImageData(img, 0, 0);
            p.raster(canvas, scene.W, scene.H);
          }
          const sx = scene.W / (GW - 1);
          const sy = scene.H / (GH - 1);
          const L = Math.round(k.levels!);
          for (let l = 1; l <= L; l++) {
            const lv = l / (L + 1);
            const c = rampColour(ramp, lv);
            p.pen.strokeStyle = css(c, 0.9 * fade);
            p.pen.lineWidth = p.m(2 + l * 0.35);
            p.pen.beginPath();
            for (let y = 0; y < GH - 1; y++)
              for (let x = 0; x < GW - 1; x++) {
                const a = val[y * GW + x]!, b = val[y * GW + x + 1]!, cc = val[(y + 1) * GW + x + 1]!, d = val[(y + 1) * GW + x]!;
                const pts: [number, number][] = [];
                const e = (v1: number, v2: number, x1: number, y1: number, x2: number, y2: number) => {
                  if (v1 < lv !== v2 < lv) {
                    const f = (lv - v1) / (v2 - v1);
                    pts.push(p.x((x1 + (x2 - x1) * f) * sx, (y1 + (y2 - y1) * f) * sy));
                  }
                };
                e(a, b, x, y, x + 1, y); e(b, cc, x + 1, y, x + 1, y + 1); e(d, cc, x, y + 1, x + 1, y + 1); e(a, d, x, y, x, y + 1);
                for (let n = 0; n + 1 < pts.length; n += 2) {
                  p.pen.moveTo(pts[n]![0], pts[n]![1]);
                  p.pen.lineTo(pts[n + 1]![0], pts[n + 1]![1]);
                }
              }
            p.pen.stroke();
          }
        }),
    };
  },
});

// ---- Circular waves (#162) -------------------------------------------------------

function ringDots(p: Painter, x: number, y: number, r: number, n: number, rot: number, size: number, c: Rgba, a: number): void {
  for (let k = 0; k < n; k++) {
    const th = rot + (k / n) * TAU;
    p.dot(x + r * Math.cos(th), y + r * Math.sin(th), size, c, a);
  }
}

M.push({
  id: 'dot-pulse', group: 'Circular waves', label: 'Dot pulse', about: 'Rings made of dots expand out of each place and fade, like a sonar ping drawn in dots.',
  data: 'places', columns: ['weight'],
  knobs: [knob('rings', 'Rings', 2, 10, 1, 6), knob('dots', 'Dots', 0.3, 2.5, 0.05, 1, '×'), knob('period', 'Every', 1, 8, 0.1, 2.9, ' s'), knob('size', 'Dot size', 0.3, 2.5, 0.05, 1, '×')],
  create(env) {
    const { scene, k, frame } = setup(this, env);
    return {
      draw: (view, time, alpha) =>
        frame(view, time, alpha, (p, t) => {
          scene.places.forEach((pl, i) => {
            const rmax = 80 + 160 * pl.w;
            const n = Math.round(k.rings!);
            for (let r = 0; r < n; r++) {
              const ph = ((t / k.period! + i * 0.13 + r / n) % 1 + 1) % 1;
              ringDots(p, pl.x, pl.y, ph * rmax, Math.round((10 + ph * 18 * (0.6 + pl.w)) * k.dots!), ph * 1.2 + i, 4.5 * (1 - 0.5 * ph) * k.size!, pl.c, Math.pow(1 - ph, 1.2));
            }
            p.glow(pl.x, pl.y, 26, pl.c, 0.6);
          });
        }),
    };
  },
});

M.push({
  id: 'counter-rings', group: 'Circular waves', label: 'Counter-rotating rings', about: 'Concentric rings of dots turn in opposite directions. More rings for bigger places.',
  data: 'places', columns: ['weight'],
  knobs: [knob('rings', 'Rings', 0.3, 2.5, 0.05, 1, '×'), knob('spacing', 'Spacing', 0.5, 2.5, 0.05, 1, '×'), knob('spin', 'Spin', 0, 2, 0.05, 0.45), knob('size', 'Dot size', 0.3, 2.5, 0.05, 1, '×')],
  create(env) {
    const { scene, k, frame } = setup(this, env);
    return {
      draw: (view, time, alpha) =>
        frame(view, time, alpha, (p, t) => {
          scene.places.forEach((pl, i) => {
            const nr = Math.max(1, Math.round((2 + pl.w * 4) * k.rings!));
            for (let r = 1; r <= nr; r++) {
              const rad = r * 24 * k.spacing! + 3 * Math.sin(t * 2 + r + i);
              const pul = 0.6 + 0.4 * Math.sin(t * 1.6 - r * 0.7 + i);
              p.ring(pl.x, pl.y, rad, pl.c, 0.12, 1.5);
              ringDots(p, pl.x, pl.y, rad, 6 * r, (r % 2 ? 1 : -1) * t * k.spin! + i, (3.2 + 1.3 * pul) * k.size!, pl.c, 0.5 + 0.5 * pul);
            }
          });
        }),
    };
  },
});

M.push({
  id: 'sound-ring', group: 'Circular waves', label: 'Sound ring', about: 'A closed waveform wraps each place, like a circular audio visualiser. Heavier places wobble harder.',
  data: 'places', columns: ['weight'],
  knobs: [knob('layers', 'Layers', 1, 6, 1, 4), knob('amplitude', 'Wobble', 0.2, 2.5, 0.05, 1, '×'), knob('radius', 'Radius', 0.4, 2.5, 0.05, 1, '×')],
  create(env) {
    const { scene, k, frame } = setup(this, env);
    return {
      draw: (view, time, alpha) =>
        frame(view, time, alpha, (p, t) => {
          scene.places.forEach((pl, i) => {
            const lvl = (0.35 + 0.65 * pl.w) * 0.8;
            const r0 = (40 + 55 * pl.w) * k.radius!;
            for (let L = 0; L < Math.round(k.layers!); L++) {
              const r = r0 + L * 14;
              const amp = Math.max(2, 16 - L * 3) * lvl * k.amplitude!;
              p.pen.beginPath();
              for (let s = 0; s <= 180; s++) {
                const th = (s / 180) * TAU;
                const w = Math.sin(th * 6 + t * 3 + L * 0.6 + i) * 0.5 + Math.sin(th * 11 - t * 4.3 + i * 2) * 0.3 + Math.sin(th * 3 + t * 1.7 + L) * 0.4;
                const [x, y] = p.x(pl.x + (r + amp * w) * Math.cos(th), pl.y + (r + amp * w) * Math.sin(th));
                if (s) p.pen.lineTo(x, y);
                else p.pen.moveTo(x, y);
              }
              p.pen.closePath();
              p.pen.strokeStyle = css(pl.c, 0.14);
              p.pen.lineWidth = p.m(10);
              p.pen.stroke();
              p.pen.strokeStyle = css(L ? pl.c : WHITE, L ? Math.max(0.2, 0.75 - L * 0.15) : 0.85);
              p.pen.lineWidth = Math.max(0.8, p.m(L ? 2 : 2.5));
              p.pen.stroke();
            }
            p.glow(pl.x, pl.y, r0, pl.c, 0.4 * lvl);
          });
        }),
    };
  },
});

M.push({
  id: 'spectrum', group: 'Circular waves', label: 'Spectrum bars', about: 'Bars around each place rise and fall like an equaliser, taller round heavier places.',
  data: 'places', columns: ['weight'],
  knobs: [knob('bars', 'Bars', 12, 72, 1, 36), knob('width', 'Bar width', 0.3, 2.5, 0.05, 1, '×'), knob('height', 'Height', 0.3, 2.5, 0.05, 1, '×')],
  create(env) {
    const { scene, k, frame } = setup(this, env);
    return {
      draw: (view, time, alpha) =>
        frame(view, time, alpha, (p, t) => {
          scene.places.forEach((pl, i) => {
            const n = Math.round(k.bars!);
            const r0 = 34 + 30 * pl.w;
            const live = 0.75;
            for (let b = 0; b < n; b++) {
              const th = (b / n) * TAU;
              const v = Math.pow(Math.abs(Math.sin(b * 1.7 + t * (2.2 + (b % 5) * 0.4) + i) * Math.sin(b * 0.45 - t * 1.1 + i * 3)), 0.8) * live;
              const h = (6 + v * (30 + 70 * pl.w)) * k.height!;
              p.line(pl.x + r0 * Math.cos(th), pl.y + r0 * Math.sin(th), pl.x + (r0 + h) * Math.cos(th), pl.y + (r0 + h) * Math.sin(th), v > 0.7 ? WHITE : pl.c, 0.35 + 0.6 * v, 5 * k.width!);
            }
            p.glow(pl.x, pl.y, r0, pl.c, 0.5);
          });
        }),
    };
  },
});

M.push({
  id: 'bulge', group: 'Circular waves', label: 'Travelling bulge', about: 'Dots on a ring joined to the centre by spokes. A swell runs around the ring, like a clock hand or a scan.',
  data: 'places', columns: ['weight'],
  knobs: [knob('dots', 'Dots', 6, 40, 1, 16), knob('width', 'Bulge width', 0.3, 3, 0.05, 1, '×'), knob('sweep', 'Sweep', 0.2, 4, 0.05, 1.4), knob('spokes', 'Spokes', 0, 1, 0.05, 0.55)],
  create(env) {
    const { scene, k, frame } = setup(this, env);
    return {
      draw: (view, time, alpha) =>
        frame(view, time, alpha, (p, t) => {
          scene.places.forEach((pl, i) => {
            const n = Math.round(k.dots!);
            const r0 = 50 + 60 * pl.w;
            const head = (t * k.sweep! + i) % TAU;
            for (let d = 0; d < n; d++) {
              const th = (d / n) * TAU;
              let dd = Math.abs(th - head);
              dd = Math.min(dd, TAU - dd);
              const b = Math.exp((-dd * dd * 3) / (k.width! * k.width!));
              const r = r0 + 14 * b;
              const x = pl.x + r * Math.cos(th);
              const y = pl.y + r * Math.sin(th);
              p.line(pl.x, pl.y, x, y, pl.c, (0.12 + 0.55 * b) * (k.spokes! / 0.55), 1.5 + 2 * b);
              p.glow(x, y, 10 + 14 * b, pl.c, 0.4 + 0.6 * b);
              p.dot(x, y, 2.5 + 3.5 * b, WHITE, 0.5 + 0.5 * b);
            }
          });
        }),
    };
  },
});

M.push({
  id: 'galaxy', group: 'Circular waves', label: 'Spiral galaxy', about: 'Particles swirl on spiral arms around a place. Inner ones turn faster, so the arms wind up.',
  data: 'places', columns: ['weight'],
  knobs: [knob('arms', 'Arms', 1, 6, 1, 3), knob('count', 'Particles', 0.3, 3, 0.1, 1, '×'), knob('winding', 'Winding', 0.3, 3, 0.05, 1.6), knob('spin', 'Spin', 0.2, 3, 0.05, 1, '×')],
  create(env) {
    const { scene, k, frame, rnd } = setup(this, env);
    const arms = Math.round(k.arms!);
    const gal = scene.places.map((pl) => Array.from({ length: Math.round((40 + pl.w * 90) * k.count!) }, (_, n) => ({ arm: n % arms, r: 8 + Math.pow(rnd(), 0.7) * (70 + 90 * pl.w), j: (rnd() - 0.5) * 0.5, s: 1 + rnd() * 2.2 })));
    return {
      draw: (view, time, alpha) =>
        frame(view, time, alpha, (p, t) => {
          scene.places.forEach((pl, i) => {
            p.glow(pl.x, pl.y, 40 + 30 * pl.w, pl.c, 0.5);
            const dir = i % 2 ? 1 : -1;
            for (const g of gal[i]!) {
              const base = (g.arm * TAU) / arms + Math.log(g.r) * k.winding! + g.j;
              const om = (26 / Math.sqrt(g.r)) * k.spin!;
              const th = base + t * om * dir;
              const x = pl.x + g.r * Math.cos(th);
              const y = pl.y + g.r * Math.sin(th);
              if (g.s > 2.4) {
                const th2 = th - om * 0.12 * dir;
                p.line(pl.x + g.r * Math.cos(th2), pl.y + g.r * Math.sin(th2), x, y, pl.c, 0.5, g.s);
              }
              p.dot(x, y, g.s, g.s > 2.4 ? WHITE : pl.c, 0.85);
            }
          });
        }),
    };
  },
});

// ---- Cultural gravity (#163): places that act on the map ----------------------------

const GX = 'These react to the site’s own streets and buildings, so there is nothing extra to author.';

/** How far, in du, a place's motion reaches: about a preview's place spacing and a half. */
const REACH_DU = 480;

/** The street edges within reach of a place, or all of them when none are. */
function nearEdges(scene: Scene): [number, number, number][] {
  const near = scene.edges.filter(([a]) => {
    const n = scene.nodes[a]!;
    return scene.places.some((p) => Math.hypot(p.x - n.x, p.y - n.y) < REACH_DU * 1.5);
  });
  return near.length ? near : scene.edges;
}

/** Pull of all places at a point: the strongest place, its pull and the sum. */
function pullAt(scene: Scene, mass: (i: number, t: number) => number, x: number, y: number, t: number, strength = 1) {
  let best = 0, bv = 0, sum = 0;
  for (let i = 0; i < scene.places.length; i++) {
    const p = scene.places[i]!;
    const v = (mass(i, t) * 1e5 * strength) / ((x - p.x) ** 2 + (y - p.y) ** 2 + 9000);
    sum += v;
    if (v > bv) [bv, best] = [v, i];
  }
  return { best, bv, sum };
}

// The original Cultural Gravity of the Lindholmen table (interactive_map `lindholmen`,
// animations/cultural-gravity.js), restored (#1149): each place a soft halo in its colour, sized
// by its weight, with three wavy rings and a bright centre; then a crowd streams in from a ring
// round each place and falls into it. Stepped, Next first shows the places one by one.

/** Halo radius of a place in du: the original's 200 m well times its weight, on the preview's spacing. */
const haloOf = (w: number, reach: number) => (95 + 150 * w) * reach;

function wavyRing(p: Painter, x: number, y: number, r: number, phase: number, ring: number, c: Rgba, a: number, widthD: number): void {
  const amp = Math.max(3, r * 0.07) * (1 + ring * 0.22);
  const freq = 7 + ring;
  const speed = 4.2 + ring * 1.1;
  const pen = p.pen;
  pen.beginPath();
  for (let i = 0; i <= 72; i++) {
    const th = (i / 72) * TAU;
    const rr = r + amp * Math.sin(th * freq + phase * speed + ring * 1.7) + amp * 0.32 * Math.sin(th * freq * 0.5 - phase * speed * 0.7);
    const [px, py] = p.x(x + rr * Math.cos(th), y + rr * Math.sin(th));
    if (i) pen.lineTo(px, py);
    else pen.moveTo(px, py);
  }
  pen.closePath();
  pen.strokeStyle = css(c, a);
  pen.lineWidth = Math.max(0.6, p.m(widthD));
  pen.stroke();
}

/** One place's halo, rings and centre, `grow` 0 to 1 as it arrives. */
function halo(p: Painter, pl: Scene['places'][number], i: number, t: number, k: Record<string, number>, grow: number): void {
  if (grow <= 0) return;
  const r = haloOf(pl.w, k.reach!) * ease(grow);
  const [cx, cy] = p.x(pl.x, pl.y);
  const pr = p.l(r);
  if (pr > 0.5) {
    const gr = p.pen.createRadialGradient(cx, cy, 0, cx, cy, pr);
    const level = Math.min(1, grow) * k.halo!;
    gr.addColorStop(0, css(pl.c, 0.34 * level));
    gr.addColorStop(0.6, css(pl.c, 0.13 * level));
    gr.addColorStop(1, css(pl.c, 0));
    p.pen.fillStyle = gr;
    p.pen.beginPath();
    p.pen.arc(cx, cy, pr, 0, TAU);
    p.pen.fill();
  }
  const phase = t + i * 1.3;
  const a = Math.min(1, grow);
  if (k.waves! > 0) {
    wavyRing(p, pl.x, pl.y, r * 0.62, phase, 0, pl.c, 0.54 * a * k.waves!, 2.2);
    wavyRing(p, pl.x, pl.y, r * 0.82, phase + 0.3, 1, pl.c, 0.42 * a * k.waves!, 2);
    wavyRing(p, pl.x, pl.y, r * 1.03, phase + 0.6, 2, pl.c, 0.3 * a * k.waves!, 1.8);
  }
  p.glow(pl.x, pl.y, 26 * (0.6 + pl.w), pl.c, 0.75 * a);
  p.dot(pl.x, pl.y, 6.5 * (0.6 + pl.w * 0.6), pl.c, a);
  p.dot(pl.x, pl.y, 2.2 * (0.6 + pl.w * 0.6), WHITE, 0.9 * a);
}

M.push({
  id: 'cultural-gravity', group: 'Cultural gravity', label: 'Cultural gravity', about: 'The original Lindholmen animation: each place a soft halo with wavy rings, sized by its weight. Then a crowd streams in from all around and falls into the places, more to the heavier ones.',
  data: 'places', columns: ['weight', 'category'],
  extra: 'Turn on “Next shows the places, then starts it” for the original two steps: the places appear one by one, then the crowd starts.',
  knobs: [knob('count', 'Crowd', 50, 1500, 10, 600), knob('reach', 'Halo size', 0.3, 2.5, 0.05, 1, '×'), knob('waves', 'Wavy rings', 0, 1.5, 0.05, 1), knob('halo', 'Halo', 0, 2, 0.05, 1)],
  arrive(p, scene, age, k, time) {
    scene.places.forEach((pl, i) => halo(p, pl, i, time, k, (age - i * ARRIVAL_S) / 0.8));
  },
  create(env) {
    const { scene, k, frame, rnd } = setup(this, env);
    const total = scene.places.reduce((s, pl) => s + pl.w, 0) || 1;
    type Person = { x: number; y: number; vx: number; vy: number; age: number; life: number; size: number; pi: number };
    const crowd: Person[] = [];
    const spawn = (): Person => {
      let r = rnd() * total;
      let pi = 0;
      for (let i = 0; i < scene.places.length; i++) if ((r -= scene.places[i]!.w) <= 0) { pi = i; break; }
      const pl = scene.places[pi]!;
      const ring = haloOf(pl.w, k.reach!) * 1.4 * (0.7 + rnd() * 0.6);
      const th = rnd() * TAU;
      return { x: pl.x + ring * Math.cos(th), y: pl.y + ring * Math.sin(th), vx: 0, vy: 0, age: 0, life: 3.3 + rnd() * 1.3, size: 1 + rnd() * 0.9, pi };
    };
    let last: number | null = null;
    let ramp = 0;
    return {
      draw: (view, time, alpha) =>
        frame(view, time, alpha, (p, t) => {
          let dt = last === null ? 0 : t - last;
          last = t;
          if (dt < 0 || dt > 0.25) dt = 0.016;
          scene.places.forEach((pl, i) => halo(p, pl, i, t, k, 1));
          // The crowd ramps up over a couple of seconds, as on the original.
          ramp = Math.min(1, ramp + dt * 0.7);
          const most = Math.round(k.count! * ramp);
          for (let n = 0; n < Math.ceil(720 * ramp * dt) && crowd.length < most; n++) crowd.push(spawn());
          for (let n = crowd.length - 1; n >= 0; n--) {
            const q = crowd[n]!;
            const pl = scene.places[q.pi]!;
            const R = haloOf(pl.w, k.reach!);
            let dx = pl.x - q.x;
            let dy = pl.y - q.y;
            const d = Math.hypot(dx, dy) || 1;
            dx /= d;
            dy /= d;
            // Faster as they near the place, with a sideways wander.
            const pull = R * 0.22 * (1 + Math.max(0, (R - d) / R) * 2);
            const wob = Math.sin(q.age * 9 + n) * 0.38 * R * 0.22;
            const f = 1 - Math.pow(0.85, dt * 60);
            q.vx += (dx * pull - dy * wob - q.vx) * f;
            q.vy += (dy * pull + dx * wob - q.vy) * f;
            q.x += q.vx * dt;
            q.y += q.vy * dt;
            q.age += dt;
            if (d < 5 || q.age > q.life) {
              crowd.splice(n, 1);
              continue;
            }
            const a = Math.min(1, 1 - q.age / q.life) * 0.95;
            p.dot(q.x, q.y, q.size * 3.2, pl.c, a);
            p.dot(q.x, q.y, q.size * 1.35, WHITE, a * 0.7);
          }
        }),
    };
  },
});

M.push({
  id: 'pilgrims', group: 'Cultural gravity', label: 'Pilgrims', about: 'Walkers move along the real streets and drift toward whichever place pulls hardest. Places flash as people arrive.',
  data: 'places', columns: ['weight'], extra: `${GX} Walkers use the street network.`, uses: ['streets'],
  knobs: [knob('count', 'Walkers', 40, 800, 10, 320), knob('pace', 'Pace', 0.3, 3, 0.05, 1, '×'), knob('follow', 'Follow the pull', 0, 3, 0.05, 1), knob('trail', 'Trail', 0, 3, 0.05, 1, '×')],
  create(env) {
    const { scene, k, frame, rnd } = setup(this, env);
    const mass = massOf(env, scene);
    // Walkers start and restart on the streets around the places, not out where nothing pulls.
    const near = nearEdges(scene);
    const walkers = near.length ? Array.from({ length: Math.round(k.count!) }, () => {
      const e = near[Math.floor(rnd() * near.length)]!;
      return { a: e[0], b: e[1], u: rnd(), sp: (60 + rnd() * 50) * k.pace! };
    }) : [];
    const arrive = scene.places.map(() => 0);
    const nodePlace = new Map(scene.placeNode.map((n, i) => [n, i]));
    let last: number | null = null;
    return {
      draw: (view, time, alpha) =>
        frame(view, time, alpha, (p, t) => {
          let dt = last === null ? 0 : t - last;
          last = t;
          if (dt < 0 || dt > 0.25) dt = 0.016;
          for (const w of walkers) {
            const A = scene.nodes[w.a]!, B = scene.nodes[w.b]!;
            const len = Math.hypot(B.x - A.x, B.y - A.y) || 1;
            w.u += (w.sp * dt) / len;
            let guard = 0;
            while (w.u >= 1 && guard++ < 8) {
              w.u -= 1;
              const pi = nodePlace.get(w.b);
              if (pi !== undefined && rnd() < 0.7) {
                arrive[pi] = 1;
                const e = near[Math.floor(rnd() * near.length)]!;
                [w.a, w.b, w.u] = [e[0], e[1], 0];
                break;
              }
              let best = w.a, bs = -Infinity;
              for (const [n] of scene.adj[w.b]!) {
                if (n === w.a && scene.adj[w.b]!.length > 1) continue;
                const s = pullAt(scene, mass, scene.nodes[n]!.x, scene.nodes[n]!.y, t).sum * k.follow! + rnd() * 18;
                if (s > bs) [bs, best] = [s, n];
              }
              [w.a, w.b] = [w.b, best];
            }
          }
          for (let i = 0; i < arrive.length; i++) arrive[i] = Math.max(0, arrive[i]! - dt * 1.5);
          scene.places.forEach((pl, i) => p.glow(pl.x, pl.y, 30 + 50 * mass(i, t) + 40 * arrive[i]!, pl.c, 0.5 + 0.5 * arrive[i]!));
          for (const w of walkers) {
            const A = scene.nodes[w.a]!, B = scene.nodes[w.b]!;
            const x = A.x + (B.x - A.x) * w.u, y = A.y + (B.y - A.y) * w.u;
            const u0 = Math.max(0, w.u - (30 * k.trail!) / (Math.hypot(B.x - A.x, B.y - A.y) || 1));
            const c = scene.places[pullAt(scene, mass, x, y, t).best]!.c;
            if (k.trail! > 0) p.line(A.x + (B.x - A.x) * u0, A.y + (B.y - A.y) * u0, x, y, c, 0.5, 3);
            p.dot(x, y, 3.6, [255, 250, 240, 1], 0.95);
          }
        }),
    };
  },
});

M.push({
  id: 'lit-blocks', group: 'Cultural gravity', label: 'Lit blocks', about: 'Buildings light up in the colour of the place that pulls them hardest, and waves of light roll out across the blocks.',
  data: 'places', columns: ['weight'], extra: GX, uses: ['buildings'],
  knobs: [knob('reach', 'Reach', 0.3, 3, 0.05, 1, '×'), knob('wave', 'Wave speed', 0, 3, 0.05, 1, '×'), knob('base', 'Brightness', 0, 2, 0.05, 1, '×')],
  create(env) {
    const { scene, k, frame } = setup(this, env);
    const mass = massOf(env, scene);
    return {
      draw: (view, time, alpha) =>
        frame(view, time, alpha, (p, t) => {
          scene.buildings.forEach(([x, y], n) => {
            const { best, bv } = pullAt(scene, mass, x, y, t, k.reach! * k.reach!);
            const pl = scene.places[best]!;
            const d = Math.hypot(x - pl.x, y - pl.y);
            const wave = k.wave! > 0 ? Math.exp(-(((d - ((t * 260 * k.wave! + best * 300) % 900)) / 60) ** 2)) * mass(best, t) : 0;
            const a = clamp((bv - 1.2) / 7, 0, 0.8) * k.base! + wave * 0.8;
            if (a < 0.04) return;
            // The building's own footprint lights up, not a box around it.
            p.footprint(scene.footprints[n]!, css(pl.c, Math.min(1, a)));
          });
          scene.places.forEach((pl, i) => p.glow(pl.x, pl.y, 40 + 40 * mass(i, t), pl.c, 0.6));
        }),
    };
  },
});

M.push({
  id: 'field-lines', group: 'Cultural gravity', label: 'Field lines', about: 'Light dust is swept across the whole map by the places’ pull, curving between them and falling into the strongest.',
  data: 'places', columns: ['weight'],
  knobs: [knob('count', 'Dust', 100, 1500, 20, 520), knob('trail', 'Trail', 2, 40, 1, 14), knob('pull', 'Pull', 0.3, 3, 0.05, 1, '×')],
  create(env) {
    const { scene, k, frame, rnd } = setup(this, env);
    const mass = massOf(env, scene);
    const spawn = (): [number, number] => {
      // Dust rises within reach of the places (on a real table they may fill only part of it).
      const pl = scene.places[Math.floor(rnd() * scene.places.length)]!;
      const r = REACH_DU * 1.6 * Math.sqrt(rnd());
      const a = rnd() * TAU;
      return [clamp(pl.x + r * Math.cos(a), 0, scene.W), clamp(pl.y + r * Math.sin(a), 0, scene.H)];
    };
    const tracers = Array.from({ length: Math.round(k.count!) }, () => ({ x: 0, y: 0, tr: [] as [number, number][], age: rnd() * 4 }));
    for (const q of tracers) [q.x, q.y] = spawn();
    let last: number | null = null;
    const field = (x: number, y: number, t: number): [number, number] => {
      let fx = 0, fy = 0;
      for (let i = 0; i < scene.places.length; i++) {
        const p = scene.places[i]!;
        const ex = p.x - x, ey = p.y - y;
        const d2 = ex * ex + ey * ey + 2500;
        const s = (mass(i, t) * 9e6 * k.pull!) / (d2 * Math.sqrt(d2));
        fx += ex * s; fy += ey * s;
      }
      return [fx, fy];
    };
    return {
      draw: (view, time, alpha) =>
        frame(view, time, alpha, (p, t) => {
          let dt = last === null ? 0 : t - last;
          last = t;
          if (dt < 0 || dt > 0.25) dt = 0.016;
          for (const q of tracers) {
            const [fx, fy] = field(q.x, q.y, t);
            const m = Math.hypot(fx, fy) || 1;
            const sp = Math.min(260, 30 + m);
            q.x += (fx / m) * sp * dt;
            q.y += (fy / m) * sp * dt;
            q.age += dt;
            q.tr.push([q.x, q.y]);
            if (q.tr.length > k.trail!) q.tr.shift();
            const best = pullAt(scene, mass, q.x, q.y, t).best;
            const P = scene.places[best]!;
            if (Math.hypot(q.x - P.x, q.y - P.y) < 18 || q.age > 7) {
              [q.x, q.y] = spawn();
              [q.tr, q.age] = [[], 0];
              continue;
            }
            if (q.tr.length > 1) {
              p.pen.strokeStyle = css(P.c, 0.55);
              p.pen.lineWidth = Math.max(0.8, p.m(2));
              p.pen.beginPath();
              q.tr.forEach(([x, y], n) => {
                const [px, py] = p.x(x, y);
                if (n) p.pen.lineTo(px, py);
                else p.pen.moveTo(px, py);
              });
              p.pen.stroke();
            }
          }
          scene.places.forEach((pl, i) => p.glow(pl.x, pl.y, 30 + 40 * mass(i, t), pl.c, 0.7));
        }),
    };
  },
});

M.push({
  id: 'street-pulses', group: 'Cultural gravity', label: 'Street pulses', about: 'Each place sends pulses down the streets. Where two places’ pulses meet, the street flares.',
  data: 'places', columns: ['weight'], extra: GX, uses: ['streets'],
  knobs: [knob('interval', 'Every', 0.8, 6, 0.1, 2.4, ' s'), knob('pace', 'Pace', 0.3, 3, 0.05, 1, '×'), knob('length', 'Length', 0.3, 3, 0.05, 1, '×'), knob('travel', 'Travel', 0.3, 3, 0.05, 1, '×')],
  create(env) {
    const { scene, k, frame } = setup(this, env);
    return {
      draw: (view, time, alpha) =>
        frame(view, time, alpha, (p, t) => {
          if (!scene.pdist.length) return;
          const sp = 230 * k.pace!;
          const per = k.interval!;
          const far = 750 * k.travel!;
          scene.places.forEach((pl, i) => {
            const d = scene.pdist[i]!;
            for (let n = 0; n < Math.ceil(far / (sp * per)) + 1; n++) {
              const age = ((t + i * 0.5) % per) + n * per;
              const rho = age * sp;
              const str = pl.w * Math.max(0, 1 - rho / far);
              if (str <= 0) continue;
              for (const [a0, b0, len] of scene.edges) {
                let [a, b] = [a0, b0];
                if (d[a]! > d[b]!) [a, b] = [b, a];
                if (!(d[a]! <= rho && rho < d[b]!)) continue;
                const f = Math.min(1, (rho - d[a]!) / len);
                const f0 = Math.max(0, f - (70 * k.length!) / len);
                const A = scene.nodes[a]!, B = scene.nodes[b]!;
                p.line(A.x + (B.x - A.x) * f0, A.y + (B.y - A.y) * f0, A.x + (B.x - A.x) * f, A.y + (B.y - A.y) * f, pl.c, 0.9 * str, 6);
                p.glow(A.x + (B.x - A.x) * f, A.y + (B.y - A.y) * f, 18, pl.c, str);
              }
            }
            p.glow(pl.x, pl.y, 34 + 20 * pl.w, pl.c, 0.7);
          });
        }),
    };
  },
});

M.push({
  id: 'threads', group: 'Cultural gravity', label: 'Threads of belonging', about: 'Every building hangs a gently swaying thread to the place that pulls it hardest.',
  data: 'places', columns: ['weight'], extra: GX, uses: ['buildings'],
  knobs: [knob('opacity', 'Opacity', 0.2, 2, 0.05, 1, '×'), knob('sag', 'Sag', 0, 3, 0.05, 1, '×'), knob('reach', 'Reach', 0.3, 3, 0.05, 1, '×')],
  create(env) {
    const { scene, k, frame } = setup(this, env);
    const mass = massOf(env, scene);
    return {
      draw: (view, time, alpha) =>
        frame(view, time, alpha, (p, t) => {
          scene.buildings.forEach(([x, y], n) => {
            const { best, bv } = pullAt(scene, mass, x, y, t, k.reach! * k.reach!);
            const pl = scene.places[best]!;
            const a = clamp((bv - 0.5) / 5, 0, 0.7) * k.opacity!;
            if (a < 0.05) return;
            const sag = 12 * k.sag! * Math.sin(t * 1.5 + n);
            const [x0, y0] = p.x(x, y);
            const [cx, cy] = p.x((x + pl.x) / 2 + sag, (y + pl.y) / 2 + sag);
            const [x1, y1] = p.x(pl.x, pl.y);
            p.pen.strokeStyle = css(pl.c, Math.min(1, a));
            p.pen.lineWidth = Math.max(0.6, p.m(1.4));
            p.pen.beginPath();
            p.pen.moveTo(x0, y0);
            p.pen.quadraticCurveTo(cx, cy, x1, y1);
            p.pen.stroke();
            p.dot(x, y, 2.6, pl.c, Math.min(1, a * 1.8));
          });
          scene.places.forEach((pl, i) => p.glow(pl.x, pl.y, 30 + 50 * mass(i, t), pl.c, 0.8));
        }),
    };
  },
});

M.push(...CINEMATIC_MOTIONS);
M.push(...EVENT_EFFECTS);

/** Every place motion, in the gallery's order: place motions, circular waves, cultural gravity, cinematic (#1149), then the event effects (#830). */
export const PLACE_MOTIONS: readonly PlaceMotionDef[] = M;
export const PLACE_MOTION_IDS = M.map((m) => m.id);
export function placeMotion(id: string): PlaceMotionDef | undefined {
  return M.find((m) => m.id === id);
}

/**
 * Motions deleted in #1149, and the current one that stands in for each, so a table that still
 * names one (a saved prop, or a choice on its own control) keeps moving instead of going blank (#1190).
 */
export const RETIRED_PLACE_MOTIONS: Readonly<Record<string, string>> = {
  'gravity-well': 'cultural-gravity',
  orbiters: 'galaxy',
  constellations: 'spokes',
  comets: 'spokes',
};
/** The motion to draw for an id: itself, or what replaced it when it was retired. */
export function drawnPlaceMotion(id: string): PlaceMotionDef | undefined {
  return placeMotion(id) ?? placeMotion(RETIRED_PLACE_MOTIONS[id] ?? '');
}

/** Design units: metres per du on this table (1.25 table mm). */
export function placeUnit(metresPerTableMm: number): number {
  return 1.25 * metresPerTableMm;
}
