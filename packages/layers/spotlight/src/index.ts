// Spotlight (#1018): a light a visitor or the host drags onto the table to say "look here". The
// rest of the table dims and one circle stays lit, over whatever layer is open: it runs alongside,
// as the Sketch does. One light for the whole table, kept in the host as `x`, `y` (as the
// Magnifier's glass is), so the projector, the editor, the controller and the phones agree and a
// recording logs every move. The last phone to move it shows its colour and animal for a moment.
import { ANIMAL_EMOJI, defineLayer, tableFrame, tablePad } from '@mrstudio/sdk';
import type { LayerManifest, PanelContext, PanelHandlers, Sender } from '@mrstudio/sdk';

import manifest from '../layer.json';
import { WHO_S, radiusOf, strength } from './light.ts';

export { radiusOf, strength };

export interface Params {
  size: number;
  dim: number;
  edge: 'soft' | 'hard';
  fade: number;
  phones: boolean;
  follow: boolean;
  x: number;
  y: number;
}

/** After the light moved here, how long values coming back from the host are older than what is shown. */
const ECHO_MS = 500;

export default defineLayer<Params>({
  manifest: manifest as LayerManifest,

  table(ctx) {
    const frame = tableFrame(ctx.site);
    const { width, height } = frame;
    const canvas = ctx.map.addCanvas('light', { top: true });
    let centre: [number, number] = [ctx.params.x * width, ctx.params.y * height];
    // Dark until someone moves it, so a table that keeps it on at rest opens as usual.
    let movedAt = -Infinity;
    let shownAt = -Infinity;
    let who: { colour: string; animal?: string; at: number } | null = null;
    let dragging: string | null = null;
    let drawn = '';

    const clamp = (v: number, hi: number) => Math.min(hi, Math.max(0, v));
    const radius = () => radiusOf(ctx.params.size, width, height);
    const lit = (now: number) => strength((now - movedAt) / 1000, ctx.params.fade, (now - shownAt) / 1000);

    /** The light was moved: it comes up if it had faded and its fade starts over. */
    function woke(now: number) {
      if (lit(now) <= 0.01) shownAt = now;
      movedAt = now;
    }
    function moveTo(point: [number, number], by?: Sender) {
      const now = performance.now();
      woke(now);
      centre = [clamp(point[0], width), clamp(point[1], height)];
      who = by ? { colour: by.colour, animal: by.avatar ? ANIMAL_EMOJI[by.avatar] : undefined, at: now } : null;
      ctx.setParams({ x: Number((centre[0] / width).toFixed(4)), y: Number((centre[1] / height).toFixed(4)) });
    }

    ctx.pointer.on((sample) => {
      if (sample.source === 'phone' || sample.source === 'script') return;
      if (ctx.params.follow) {
        if (sample.phase === 'move') moveTo(sample.point);
        return;
      }
      // Without follow, the mouse drags the light itself, so clicks elsewhere stay with the open layer.
      if (sample.phase === 'down') {
        const near = Math.hypot(sample.point[0] - centre[0], sample.point[1] - centre[1]) <= radius();
        if (near && lit(performance.now()) > 0.01) dragging = sample.id;
      } else if (sample.phase === 'move' && dragging === sample.id && sample.pressed) moveTo(sample.point);
      else if (sample.phase === 'up' || sample.phase === 'leave') dragging = null;
    });

    ctx.onFrame(() => {
      const now = performance.now();
      const a = lit(now);
      const whoAge = who ? (now - who.at) / 1000 : Infinity;
      const at = canvas.project(frame.toLonLat(centre));
      const r = radius() * canvas.pixelsPerMetre;
      const key = a <= 0 ? 'off' : `${at[0].toFixed(1)},${at[1].toFixed(1)},${r.toFixed(1)},${a.toFixed(3)},${ctx.params.dim},${ctx.params.edge},${whoAge < WHO_S ? whoAge.toFixed(2) : ''},${canvas.revision}`;
      if (key === drawn) return;
      drawn = key;
      canvas.clear();
      if (a <= 0) return;
      const g = canvas.context;
      // The table darkens around the light, with a soft or a hard edge.
      g.save();
      g.fillStyle = `rgb(0 0 0 / ${(ctx.params.dim * a).toFixed(3)})`;
      g.fillRect(0, 0, canvas.width, canvas.height);
      g.globalCompositeOperation = 'destination-out';
      const inner = ctx.params.edge === 'hard' ? r * 0.97 : r * 0.55;
      const hole = g.createRadialGradient(at[0], at[1], inner, at[0], at[1], r);
      hole.addColorStop(0, 'rgb(0 0 0 / 1)');
      hole.addColorStop(1, 'rgb(0 0 0 / 0)');
      g.fillStyle = hole;
      g.beginPath();
      g.arc(at[0], at[1], r, 0, Math.PI * 2);
      g.fill();
      // A faint warm light inside, so the circle reads on a dark table too.
      g.globalCompositeOperation = 'source-over';
      const glow = g.createRadialGradient(at[0], at[1], 0, at[0], at[1], r);
      glow.addColorStop(0, `rgb(255 244 214 / ${(0.1 * a).toFixed(3)})`);
      glow.addColorStop(1, 'rgb(255 244 214 / 0)');
      g.fillStyle = glow;
      g.beginPath();
      g.arc(at[0], at[1], r, 0, Math.PI * 2);
      g.fill();
      g.restore();
      // Who moved it: a ring in the phone's colour and its animal beside it, for a moment.
      if (who && whoAge < WHO_S) {
        const fade = whoAge < WHO_S - 0.6 ? 1 : (WHO_S - whoAge) / 0.6;
        const line = Math.max(2, Math.min(canvas.width, canvas.height) / 300);
        g.save();
        g.globalAlpha = fade * a;
        g.strokeStyle = who.colour;
        g.lineWidth = line;
        g.beginPath();
        g.arc(at[0], at[1], r + line * 1.5, 0, Math.PI * 2);
        g.stroke();
        if (who.animal) {
          const badge = Math.max(14, r * 0.22);
          const [bx, by] = [at[0] + (r + badge * 0.4) * Math.SQRT1_2, at[1] - (r + badge * 0.4) * Math.SQRT1_2];
          g.fillStyle = who.colour;
          g.beginPath();
          g.arc(bx, by, badge, 0, Math.PI * 2);
          g.fill();
          g.font = `${Math.round(badge * 1.25)}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          g.fillText(who.animal, bx, by + badge * 0.06);
        }
        g.restore();
      }
    });

    return {
      update(changed) {
        const now = performance.now();
        // A move made elsewhere (the controller, another table window): the light comes up there.
        if ((changed.includes('x') || changed.includes('y')) && now - movedAt > ECHO_MS) {
          centre = [ctx.params.x * width, ctx.params.y * height];
          woke(now);
          who = null;
        }
        if (changed.includes('size') || changed.includes('fade')) woke(now);
      },
      tool(input) {
        const geometry = input.geometry;
        if (input.tool !== 'point' || geometry.type !== 'Point') return;
        // The operator can keep the light for the controller and the mouse.
        if (input.participant && !ctx.params.phones) return;
        moveTo(frame.toTable(geometry.coordinates), input.participant);
      },
    };
  },

  hero(ctx: PanelContext<Params>, el: HTMLElement): PanelHandlers {
    const { width_m, height_m } = ctx.site.extent;
    let local: [number, number] | null = null;
    // A small pad: the Spotlight sits under the open layer, which keeps the room (#1018).
    el.innerHTML = `<style>.mrs-spot { width: min(100%, 20rem); } .mrs-spot .mrs-pad canvas { height: clamp(8rem, 18vh, 11rem); }</style>`;
    const box = document.createElement('div');
    box.className = 'mrs-spot';
    el.append(box);
    const pad = tablePad(ctx, box, {
      label: ctx.say('Move the spotlight'),
      caption: ctx.say('Drag to point at a place'),
      draw(g, box) {
        const [fx, fy] = local ?? [ctx.params.x, ctx.params.y];
        const x = box.x + fx * box.width;
        const y = box.y + fy * box.height;
        const r = Math.max(5, (radiusOf(ctx.params.size, width_m, height_m) / width_m) * box.width);
        g.fillStyle = 'rgb(255 244 214 / 0.22)';
        g.strokeStyle = 'rgb(255 244 214 / 0.9)';
        g.lineWidth = 2;
        g.beginPath();
        g.arc(x, y, r, 0, Math.PI * 2);
        g.fill();
        g.stroke();
      },
      onDrag(at, phase) {
        local = phase === 'up' ? null : at;
        ctx.setParams({ x: Number(at[0].toFixed(4)), y: Number(at[1].toFixed(4)) });
        pad.redraw();
      },
    });
    return { update: () => pad.redraw() };
  },
});
