// The Masterplan's hero on the controller (#286): the drawing itself, as the table shows it. The
// phases the table shows are full, those still to come faint, the one pointed at on the table
// lit, and it turns from lines to colour when the table does. The artwork stays readable on the
// controller while the table is clean.
import { siteDataUrl } from '@mrstudio/sdk';
import type { PanelContext, PanelHandlers } from '@mrstudio/sdk';

import { datasetOf, loadPicture, orderedPhases, paintPiece, rasterise } from './drawing.ts';
import type { Params, Piece } from './drawing.ts';

const STYLE = `
.mrs-plan { position: relative; border-radius: 1.125rem; overflow: hidden; user-select: none;
  background: radial-gradient(120% 100% at 50% 0%, #1d2233 0%, #10131d 60%, #0a0c14 100%);
  box-shadow: 0 1.25rem 3.75rem rgb(0 0 0 / 0.35), inset 0 0 0 1px rgb(255 255 255 / 0.06); }
.mrs-plan.is-on-black { background: #000; }
.mrs-plan canvas { display: block; width: 100%; height: calc(clamp(16rem, 52vh, 40rem) * var(--mrs-hero-scale, 1)); }
`;

/** Seconds a phase or the colour takes to change on the controller. */
const EASE_S = 0.8;

export function planHero(ctx: PanelContext<Params>, el: HTMLElement): PanelHandlers {
  el.innerHTML = `<style>${STYLE}</style>`;
  const root = document.createElement('div');
  root.className = 'mrs-plan';
  const canvas = document.createElement('canvas');
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', ctx.say('The drawing'));
  root.append(canvas);
  el.append(root);
  // On black when the table shows it on black (#1127), as the Lindholmen artwork's controller did.
  const ground = () => root.classList.toggle('is-on-black', (ctx.params.backdrop ?? 0) >= 0.5);
  ground();
  const g = canvas.getContext('2d')!;

  let base: Piece | null = null;
  let colourImage: ImageBitmap | null = null;
  let phases: { name: string; piece: Piece | null; shown: number }[] = [];
  /** Lets go of pictures no longer shown (#1142). */
  const release = (b: Piece | null, c: ImageBitmap | null, pieces: (Piece | null)[]) => {
    b?.image.close();
    c?.close();
    for (const piece of pieces) piece?.image.close();
  };
  let aspect = ctx.site.extent.width_m / Math.max(1e-6, ctx.site.extent.height_m);
  let colour = 0;
  const lit = new Map<string, number>();
  let frame = 0;
  let last = 0;
  let loading = 0;
  let loadedKey = '';

  const target = () => ({
    colour: colourImage && ctx.params.look === 'colour' && ctx.shared.turned !== false ? 1 : 0,
    shown: (k: number) => {
      const list = ctx.shared.shown as number[] | undefined;
      return Array.isArray(list) ? (list[k] ?? 0) : 1;
    },
  });

  async function load() {
    const mine = ++loading;
    const name = datasetOf(ctx.site, ctx.params.dataset);
    let svg: Document | null = null;
    const url = name ? siteDataUrl(ctx.site, name) : null;
    if (url) {
      try {
        const response = await fetch(url);
        if (response.ok) svg = new DOMParser().parseFromString(await response.text(), 'image/svg+xml');
      } catch {
        svg = null;
      }
    }
    if (svg?.querySelector('parsererror') || svg?.documentElement.localName !== 'svg') svg = null;
    const box = (svg?.documentElement.getAttribute('viewBox') ?? '').split(/[\s,]+/).map(Number);
    const nextAspect = box.length === 4 && box.every(Number.isFinite) && box[3]! > 0 ? box[2]! / box[3]! : aspect;
    // Pictured at about the size it is shown at, on a sharp screen, and no larger (#1142): the
    // controller shows the whole drawing, so it needs far fewer pixels than the table.
    const ratio = Math.min(2, globalThis.devicePixelRatio || 1);
    const width = Math.round(Math.min(1600, Math.max(640, canvas.clientWidth * ratio)));
    const height = Math.max(1, Math.round(width / nextAspect));
    const groups = svg ? orderedPhases(svg) : [];
    const nextBase = svg ? (await rasterise(svg, null, width, height)).piece : null;
    const pieces: (Piece | null)[] = [];
    for (const { group } of groups) pieces.push((await rasterise(svg!, group.getAttribute('data-mrs-phase'), width, height)).piece);
    const nextColour = await loadPicture(ctx.params.colour ? siteDataUrl(ctx.site, ctx.params.colour) : null, width);
    if (mine !== loading) {
      release(nextBase, nextColour, pieces);
      return;
    }
    release(base, colourImage, phases.map((p) => p.piece));
    aspect = nextAspect;
    base = nextBase;
    colourImage = nextColour;
    phases = groups.map(({ name }, k) => ({ name, piece: pieces[k] ?? null, shown: target().shown(k) }));
    colour = target().colour;
    request();
  }

  function request() {
    if (!frame) frame = requestAnimationFrame(draw);
  }

  function draw(now: number) {
    frame = 0;
    const dt = last ? Math.min(0.1, (now - last) / 1000) : 0;
    last = now;
    const step = dt / EASE_S;
    const toward = (from: number, to: number) => (Math.abs(to - from) <= step ? to : from + Math.sign(to - from) * step);
    const aim = target();
    let moving = false;
    colour = toward(colour, aim.colour);
    if (colour !== aim.colour) moving = true;
    const pointing = String(ctx.shared.pointing ?? '');
    phases.forEach((p, k) => {
      p.shown = toward(p.shown, aim.shown(k));
      const l = toward(lit.get(p.name) ?? 0, p.name === pointing ? 1 : 0);
      lit.set(p.name, l);
      if (p.shown !== aim.shown(k) || (l > 0 && l < 1)) moving = true;
    });

    const ratio = Math.min(2, globalThis.devicePixelRatio || 1);
    const w = Math.max(1, canvas.clientWidth);
    const h = Math.max(1, canvas.clientHeight);
    if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
      canvas.width = Math.round(w * ratio);
      canvas.height = Math.round(h * ratio);
    }
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    g.clearRect(0, 0, w, h);
    const scale = Math.min((w - 32) / aspect, h - 32);
    const bw = aspect * scale;
    const bh = scale;
    const x = (w - bw) / 2;
    const y = (h - bh) / 2;
    // The drawing's unit square onto the box it is shown in.
    const inBox = (draw: () => void) => {
      g.save();
      g.transform(bw, 0, 0, bh, x, y);
      draw();
      g.restore();
    };
    if (base) {
      g.globalAlpha = 1 - colour;
      inBox(() => paintPiece(g, base!));
    }
    if (colourImage && colour > 0) {
      g.globalAlpha = colour;
      g.drawImage(colourImage, x, y, bw, bh);
    }
    for (const p of phases) {
      if (!p.piece) continue;
      const piece = p.piece;
      const l = lit.get(p.name) ?? 0;
      const alpha = Math.min(1, p.shown + (1 - p.shown) * l);
      if (alpha <= 0) continue;
      g.globalAlpha = alpha;
      inBox(() => paintPiece(g, piece));
      if (l > 0) {
        g.save();
        g.globalCompositeOperation = 'lighter';
        g.globalAlpha = 0.3 * l;
        inBox(() => paintPiece(g, piece));
        g.restore();
      }
    }
    g.globalAlpha = 1;
    if (moving) request();
    else last = 0;
  }

  const observer = new ResizeObserver(request);
  observer.observe(canvas);
  ctx.onCleanup(() => {
    observer.disconnect();
    if (frame) cancelAnimationFrame(frame);
    loading++;
    release(base, colourImage, phases.map((p) => p.piece));
    base = null;
    colourImage = null;
    phases = [];
  });
  loadedKey = `${ctx.params.dataset}|${ctx.params.colour}`;
  void load();

  return {
    update() {
      ground();
      const key = `${ctx.params.dataset}|${ctx.params.colour}`;
      if (key !== loadedKey) {
        loadedKey = key;
        void load();
      }
      request();
    },
  };
}
