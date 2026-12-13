import { readSiteGeometry, colormaps, cssGradient, defineLayer, stretch } from '@mrstudio/sdk';
import type { FieldFrame, FlowOverlay, LayerManifest, TableContext } from '@mrstudio/sdk';

import { windHero } from './hero.ts';
import manifest from '../layer.json';

interface Params {
  speed: number;
  direction: number;
  style: 'ribbons' | 'particles' | 'map';
  scale: string;
  trees: boolean;
  facades: boolean;
  detail: string;
  playback: number;
  opacity: number;
  backdrop: number;
}

/** The field arrives a few times a second; the tracers animate on the table in between. */
const FIELD_HZ = 8;
/** Share of the table's longer side a tracer crosses per second, per m/s of wind. */
const TRACER_RATE = 0.04;
/**
 * How loud the wind sound plays, 0 to 1, for a wind of `speed` m/s: a breeze is quiet, and from
 * about 12 m/s it is at full volume. Never silent while the layer shows, as in the demo (#998).
 */
function windLoudness(speed: number): number {
  return Math.min(1, 0.35 + 0.65 * Math.max(0, speed) / 12);
}

const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];

function kernelParams(ctx: TableContext<Params>) {
  const { speed, direction, trees, detail } = ctx.params;
  return { speed, direction_deg: direction, trees, resolution: Number(detail) };
}

export default defineLayer<Params>({
  manifest: manifest as LayerManifest,

  // The wind sound (#998), when the layer's Sound tab follows its value: louder in a stronger wind.
  loudness: (params) => windLoudness(params.speed),

  async table(ctx) {
    // Frames are quantised over 0..fieldMax; the legend ends at the chosen colour range.
    let fieldMax = 2.5 * ctx.params.speed;
    const ramp = () => stretch(colormaps.speed, Number(ctx.params.scale) / fieldMax);
    // Under ribbons and particles the speed map is a quiet backdrop (#143), as strong as the author sets; 0 hides it.
    const mapOpacity = () => ctx.params.opacity * (ctx.params.style === 'map' ? 1 : ctx.params.backdrop ?? 0.1);
    const flowStyle = () => ({
      mode: ctx.params.style === 'particles' ? ('particles' as const) : ('ribbons' as const),
      // Both styles are coloured by speed with white highlights, as in the Chalmers demo (#159).
      colormap: colormaps.speed,
      max: Number(ctx.params.scale),
      rate: TRACER_RATE * ctx.params.playback,
      opacity: ctx.params.opacity,
      // Walls the wind blows straight at glow warm, as in the Chalmers demo (#174).
      facadeGlow: ctx.params.facades ?? true,
    });

    const speed = ctx.map.addField('speed', { colormap: ramp(), opacity: mapOpacity() });
    let flow: FlowOverlay | null = null;
    // Building outlines for the facade glow, in table metres; none on a site without buildings.
    const buildings = ((await readSiteGeometry(ctx.site, 'buildings'))?.polygons ?? []).map((p) => p.geometry as [number, number][][]);
    let u: FieldFrame | null = null;
    let v: FieldFrame | null = null;
    const restyle = () => {
      speed.setStyle({ colormap: ramp(), opacity: mapOpacity() });
      if (ctx.params.style === 'map') {
        flow?.remove();
        flow = null;
      } else if (flow) {
        flow.setStyle(flowStyle());
      } else {
        flow = ctx.map.addFlow('flow', flowStyle());
        flow.setFacades(buildings);
        if (u && v) flow.set(u, v);
      }
    };
    restyle();

    // The trees the wind feels (#561): faint crowns over the moving air while "Trees slow the
    // wind" is on, so people see where and why it slows. Off, they go, and so does their drag.
    // They fade with the layer, and step aside while a Trees layer inside this one draws the
    // trees, so that layer's opacity fades the whole tree (#623).
    const canopy = ctx.map.addDrawing('canopy', { resolution: 2048, opacity: ctx.params.opacity });
    const crowns = ((await readSiteGeometry(ctx.site, 'trees'))?.points ?? []).map(({ geometry: [x, y], properties }) => ({
      x,
      y,
      radius: 2 + (Number(properties.height) || 8) * 0.22,
    }));
    const treesInside = () => ctx.members.some((member) => member.use === 'trees' && member.active);
    let canopyShown: boolean | null = null;
    const drawCanopy = () => {
      const show = Boolean(ctx.params.trees && crowns.length) && !treesInside();
      if (show === canopyShown) return;
      canopyShown = show;
      canopy.clear();
      if (show) {
        const g = canopy.ctx;
        g.fillStyle = 'rgb(96 178 112 / 0.16)';
        g.strokeStyle = 'rgb(150 220 160 / 0.5)';
        g.lineWidth = Math.max(0.4, 1.2 / canopy.scale);
        g.beginPath();
        for (const tree of crowns) {
          g.moveTo(tree.x + tree.radius, tree.y);
          g.arc(tree.x, tree.y, tree.radius, 0, Math.PI * 2);
        }
        g.fill();
        g.stroke();
      }
      canopy.commit();
    };
    drawCanopy();
    // Items come and go without a change to this layer's params: look twice a second.
    let sinceCheck = 0;
    ctx.onFrame((dt) => {
      sinceCheck += dt;
      if (sinceCheck < 0.5) return;
      sinceCheck = 0;
      drawCanopy();
    });

    const stream = await ctx.engine.open('wind', kernelParams(ctx), ['speed', 'u', 'v'], { maxHz: FIELD_HZ });
    stream.on('speed', (frame) => {
      if (frame.max !== fieldMax) {
        fieldMax = frame.max;
        speed.setStyle({ colormap: ramp() });
      }
      speed.set(frame);
    });
    stream.on('u', (frame) => (u = frame));
    stream.on('v', (frame) => {
      v = frame;
      // The components travel as two frames; draw once both belong to the same result.
      if (u && u.revision === frame.revision) flow?.set(u, frame);
    });
    stream.onStatus((status) => {
      ctx.publish({
        settled: status.state === 'done',
        progress: Math.round(status.progress * 100),
        peak: Math.round(status.info.peak_mps * 10) / 10,
        cell: status.info.lattice.cell_m,
      });
    });

    return {
      update(changed) {
        if (changed.some((key) => key === 'style' || key === 'scale' || key === 'opacity' || key === 'backdrop' || key === 'playback' || key === 'facades')) restyle();
        if (changed.some((key) => key === 'speed' || key === 'direction' || key === 'trees' || key === 'detail')) stream.set(kernelParams(ctx));
        if (changed.includes('trees')) drawCanopy();
        if (changed.includes('opacity')) canopy.setOpacity(ctx.params.opacity);
      },
    };
  },

  // The controller's hero: a compass dial and a speed band over moving air (#76).
  hero: (ctx, el) => windHero(ctx as never, el),

  panel(ctx, el) {
    el.innerHTML = `
      <style>
        /* Sized by the dashboard's unit, as the SDK's widgets are, so it fits any panel (#1182). */
        .wind-panel { display: grid; gap: calc(1.2 * var(--mrs-u, 8px)); min-width: 0; }
        .wind-readout { display: flex; justify-content: space-between; align-items: center; gap: var(--mrs-gap, 12px); font-variant-numeric: tabular-nums; min-width: 0; }
        .wind-readout > div { min-width: 0; }
        .wind-speed { font-size: var(--mrs-type-number-s, 2rem); font-weight: 600; line-height: 1.1; white-space: nowrap; }
        .wind-from { opacity: 0.7; font-size: var(--mrs-type-body, 1rem); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .wind-arrow { width: calc(5.5 * var(--mrs-u, 8px)); height: calc(5.5 * var(--mrs-u, 8px)); flex: none; transition: transform 0.2s; }
        .wind-ramp { height: calc(1.2 * var(--mrs-u, 8px)); border-radius: calc(0.6 * var(--mrs-u, 8px)); }
        .wind-ticks { display: flex; justify-content: space-between; font-size: var(--mrs-type-label, 0.8rem); opacity: 0.7; margin-top: calc(0.5 * var(--mrs-u, 8px)); white-space: nowrap; }
        .wind-status { font-size: var(--mrs-type-label, 0.85rem); opacity: 0.7; }
      </style>
      <div class="wind-panel">
        <div class="wind-readout">
          <div><div class="wind-speed"></div><div class="wind-from"></div></div>
          <svg class="wind-arrow" viewBox="-12 -12 24 24" aria-hidden="true">
            <circle r="11" fill="none" stroke="currentColor" stroke-opacity="0.25"/>
            <path d="M0 8 L0 -7 M-4 -3 L0 -8 L4 -3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
        </div>
        <div><div class="wind-ramp"></div><div class="wind-ticks"><span>0</span><span></span><span></span></div></div>
        <div class="wind-status"></div>
      </div>`;
    const speed = el.querySelector<HTMLElement>('.wind-speed')!;
    const from = el.querySelector<HTMLElement>('.wind-from')!;
    const arrow = el.querySelector<SVGElement>('.wind-arrow')!;
    const ramp = el.querySelector<HTMLElement>('.wind-ramp')!;
    const [, middle, top] = el.querySelectorAll<HTMLElement>('.wind-ticks span');
    const status = el.querySelector<HTMLElement>('.wind-status')!;
    ramp.style.background = cssGradient(colormaps.speed);

    function update() {
      const { direction, scale } = ctx.params;
      const { settled, progress, peak } = ctx.shared;
      speed.textContent = `${ctx.params.speed} m/s`;
      from.textContent = ctx.say('from the {direction}', { direction: ctx.say(COMPASS[Math.round(direction / 45) % 8]!) });
      // The arrow points the way the wind blows, as seen on the table.
      arrow.style.transform = `rotate(${direction + 180 - ctx.site.extent.rotation_deg}deg)`;
      middle!.textContent = `${Number(scale) / 2}`;
      top!.textContent = `${scale}+ m/s`;
      const fastest = peak ? ` ${ctx.say('Fastest spot {speed} m/s.', { speed: peak })}` : '';
      status.textContent = settled ? `${ctx.say('Steady.')}${fastest}` : progress === undefined ? '' : `${ctx.say('Settling, {progress}%.', { progress })}${fastest}`;
    }
    update();
    return { update };
  },
});
