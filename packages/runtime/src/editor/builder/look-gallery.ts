// The Look gallery (Format › Look, Design › Table styles in docs/editor-ui.md): looks for what a
// layer's data actually is, from the SDK's one list (look-presets.ts), with the ones written for
// its kind of data first. Hovering a look shows it on the map at once, on this page only; moving
// off leaves nothing changed, and a click keeps it. A look follows the table style until it is
// changed by hand, and the card says which it does.

import { DATA_KINDS, carriesMeaning, categorySlots, guessDataKind, looksFor, lookPreset, paletteHex, rampColour, schemeFor } from '@mrstudio/sdk';
import type { DataClues, DataKind, GeometryKind, LookColumn, LookPreset, Paint, RecipeBlock, ResolvedPalette } from '@mrstudio/sdk';
import { el } from '../../controller/controls.ts';
import { button } from './builder.ts';
import { setting } from '../settings-list.ts';

const SVG = 'http://www.w3.org/2000/svg';

function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  return node;
}

/** The colours a paint shows: one, a category set, or a ramp's ends and middle. */
function paintColours(paint: Paint | undefined, palette: ResolvedPalette): string[] {
  if (!paint) return [palette.slots.accent];
  if (typeof paint === 'string') return [paletteHex(paint, palette)];
  if (paint.kind === 'category') return categorySlots(palette).slice(0, 4);
  const ramp = palette.ramps[paint.ramp ?? 'sun'] ?? palette.ramps.sun!;
  return [0, 0.25, 0.5, 0.75, 1].map((t) => {
    const [r, g, b] = rampColour(ramp, t);
    return `rgb(${Math.round(r)} ${Math.round(g)} ${Math.round(b)})`;
  });
}

/**
 * A small picture of a look, drawn from its props in the table's palette: points, lines, areas
 * or a ramp, with its glow, dashes and hatching. Plain shapes and gradients only (no SVG filters,
 * which froze WebKit on the Mac, #181).
 */
export function lookThumbnail(preset: Pick<LookPreset, 'block' | 'props' | 'motion'>, palette: ResolvedPalette, uid: string): SVGSVGElement {
  const p = preset.props;
  const root = svg('svg', { viewBox: '0 0 64 40', 'aria-hidden': 'true' });
  const defs = svg('defs', {});
  root.append(defs, svg('rect', { width: 64, height: 40, fill: '#0e1624' }));
  const colours = paintColours(p.color, palette);
  const glow = Math.min(1, Math.max(0, Number(p.glow ?? p.edge_glow ?? 0)));
  const opacity = Number(p.opacity ?? 1);
  if (preset.block === 'raster') {
    const grad = svg('linearGradient', { id: `${uid}-r`, x1: 0, x2: 1, y1: 0, y2: 0 });
    colours.forEach((c, i) => grad.append(svg('stop', { offset: i / Math.max(1, colours.length - 1), 'stop-color': c })));
    defs.append(grad);
    const cut = p.hide_below !== null && p.hide_below !== undefined;
    root.append(svg('path', { d: cut ? 'M0 40 C10 18 22 30 32 12 C42 0 54 16 64 6 V40 Z' : 'M0 0 H64 V40 H0 Z', fill: `url(#${uid}-r)`, opacity }));
    if (cut && Number(p.edge_glow) > 0) root.append(svg('path', { d: 'M0 40 C10 18 22 30 32 12 C42 0 54 16 64 6', fill: 'none', stroke: paletteHex(String(p.edge_color ?? '@focus'), palette), 'stroke-width': 1.5 }));
    return root;
  }
  if (preset.block === 'fill') {
    const stroke = p.stroke ? paletteHex(String(p.stroke), palette) : 'none';
    const shapes = ['M6 8 H26 V24 H6 Z', 'M32 6 H58 V18 H32 Z', 'M14 28 H44 V36 H14 Z', 'M48 22 H60 V36 H48 Z'];
    if (p.hatch) {
      const pattern = svg('pattern', { id: `${uid}-h`, width: 4, height: 4, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' });
      pattern.append(svg('rect', { width: 1.6, height: 4, fill: colours[0]! }));
      defs.append(pattern);
    }
    shapes.forEach((d, i) => {
      const fill = p.hatch ? `url(#${uid}-h)` : colours[i % colours.length]!;
      if (Number(p.shadow_mm) > 0) root.append(svg('path', { d, fill: '#000', opacity: 0.5, transform: 'translate(2 2)' }));
      if (glow > 0) root.append(svg('path', { d, fill: 'none', stroke: stroke === 'none' ? colours[0]! : stroke, 'stroke-width': 4, opacity: 0.25 * glow }));
      root.append(svg('path', { d, fill, 'fill-opacity': Math.max(0.15, opacity), stroke, 'stroke-width': Math.max(0.5, Number(p.stroke_mm ?? 0.6)) }));
    });
    return root;
  }
  if (preset.block === 'lines') {
    const width = Math.max(0.6, Number(p.width_mm ?? 2) * 0.9);
    const dash = p.dash === 'dashed' ? `${Number(p.dash_mm ?? 6) * 0.8} ${Number(p.gap_mm ?? 4) * 0.8}` : p.dash === 'dotted' ? `0.1 ${width * 2}` : '';
    ['M2 30 C16 30 18 10 34 12 S52 30 62 20', 'M4 8 C20 14 40 4 60 10'].forEach((d, i) => {
      const colour = colours[i % colours.length]!;
      if (glow > 0) root.append(svg('path', { d, fill: 'none', stroke: colour, 'stroke-width': width + 5 * glow, opacity: 0.25, 'stroke-linecap': 'round' }));
      if (p.casing) root.append(svg('path', { d, fill: 'none', stroke: '#05080d', 'stroke-width': width + 1.6, 'stroke-linecap': 'round' }));
      root.append(svg('path', { d, fill: 'none', stroke: colour, 'stroke-width': width, opacity, 'stroke-dasharray': dash, 'stroke-linecap': 'round' }));
    });
    if (preset.motion) root.append(svg('circle', { cx: 34, cy: 12, r: 1.8, fill: '#fff' }));
    return root;
  }
  // Points.
  const r = Math.max(1.5, Number(typeof p.radius_mm === 'number' ? p.radius_mm : 4) * 0.7);
  const spots: [number, number][] = [[16, 24], [36, 14], [50, 28]];
  if (preset.motion?.block === 'pulse') spots.splice(0, 3, [32, 20]);
  spots.forEach(([x, y], i) => {
    const colour = colours[i % colours.length]!;
    if (glow > 0) {
      const grad = svg('radialGradient', { id: `${uid}-g${i}` });
      grad.append(svg('stop', { offset: 0, 'stop-color': colour, 'stop-opacity': 0.7 * glow }), svg('stop', { offset: 1, 'stop-color': colour, 'stop-opacity': 0 }));
      defs.append(grad);
      root.append(svg('circle', { cx: x, cy: y, r: r * 3, fill: `url(#${uid}-g${i})` }));
    }
    if (preset.motion?.block === 'pulse') for (const k of [1.8, 3, 4.2]) root.append(svg('circle', { cx: x, cy: y, r: r * k, fill: 'none', stroke: colour, 'stroke-width': 0.8, opacity: 0.9 / k }));
    if (preset.motion?.block === 'rays') for (let a = 0; a < 8; a++) root.append(svg('path', { d: `M${x} ${y} L${x + Math.cos(a * 0.785) * 18} ${y + Math.sin(a * 0.785) * 18}`, stroke: colour, 'stroke-width': 0.6, opacity: 0.6 }));
    if (p.direction) root.append(svg('path', { d: `M${x} ${y} L${x + 14} ${y - 9} A16 16 0 0 1 ${x + 14} ${y + 9} Z`, fill: colour, opacity: 0.3 }));
    const shape = String(p.shape ?? 'circle');
    if (shape === 'triangle') root.append(svg('path', { d: `M${x} ${y - r} L${x + r} ${y + r * 0.8} L${x - r} ${y + r * 0.8} Z`, fill: colour, opacity }));
    else if (shape === 'ring') root.append(svg('circle', { cx: x, cy: y, r, fill: 'none', stroke: colour, 'stroke-width': 1.2, opacity }));
    else root.append(svg('circle', { cx: x, cy: y, r, fill: colour, opacity }));
    if (p.core) root.append(svg('circle', { cx: x, cy: y, r: r * 0.4, fill: '#fff' }));
  });
  return root;
}

/** What the gallery works with: the look being shown, the data's clues and what to do on hover and on pick. */
export interface GalleryOptions {
  block: RecipeBlock;
  clues: DataClues;
  columns: readonly LookColumn[];
  palette: ResolvedPalette;
  /** Shows a look on the map without saving it; null shows the look as saved again. */
  preview(preset: LookPreset | null): void;
  /** Keeps a look. */
  pick(preset: LookPreset): void;
}

let galleries = 0;

/** The looks for this look block's data, those for its kind first, then More looks. */
export function lookGallery(o: GalleryOptions): HTMLElement {
  const kind: DataKind = guessDataKind(o.clues);
  const { fits, more } = looksFor(o.block.block as GeometryKind, kind);
  const current = lookPreset(o.block.props?.preset as string | undefined)?.id;
  const wrap = setting('layer.look', 'format:layer', el('section', 'lb-gallery'));
  wrap.dataset.kind = kind;
  const uid = `lg${++galleries}`;
  const tile = (preset: LookPreset, n: number): HTMLElement => {
    const node = el('button', 'lb-look');
    node.type = 'button';
    node.dataset.look = preset.id;
    node.title = preset.about;
    node.setAttribute('aria-pressed', String(preset.id === current));
    node.append(lookThumbnail(preset, o.palette, `${uid}-${n}`), el('span', undefined, preset.name));
    // The map shows the look while the pointer (or the keyboard) is on it.
    const show = () => o.preview(preset);
    const hide = () => o.preview(null);
    node.addEventListener('pointerenter', show);
    node.addEventListener('pointerleave', hide);
    node.addEventListener('focus', show);
    node.addEventListener('blur', hide);
    node.addEventListener('click', () => o.pick(preset));
    return node;
  };
  const grid = (list: readonly LookPreset[], offset: number) => {
    const node = el('div', 'lb-looks');
    list.forEach((preset, i) => node.append(tile(preset, offset + i)));
    return node;
  };
  const heading = kind === 'any' || kind === 'measure' ? `Looks for ${o.block.block === 'raster' ? 'a raster of values' : o.block.block === 'fill' ? 'areas' : o.block.block}` : `Looks for ${DATA_KINDS[kind].label.toLowerCase()}`;
  wrap.append(el('h4', undefined, heading));
  if (kind !== 'any' && kind !== 'measure') wrap.append(el('p', 'lb-hint', `${DATA_KINDS[kind].family}: guessed from the data’s name and columns. Hover a look to see it on the map.`));
  else wrap.append(el('p', 'lb-hint', 'Hover a look to see it on the map; click to keep it.'));
  if (fits.length) wrap.append(grid(fits, 0));
  if (more.length) {
    const details = el('details', 'lb-more-looks');
    details.append(el('summary', undefined, `More looks (${more.length})`), grid(more, fits.length));
    // Open when the look in use is one of them.
    details.open = fits.length === 0 || more.some((p) => p.id === current);
    wrap.append(details);
  }
  return wrap;
}

/**
 * The line under the gallery that says whether this look follows the table style, and whether its
 * colours carry a meaning the style leaves alone. `follow` is offered once it was changed by hand.
 */
export function styleLine(block: RecipeBlock, palette: ResolvedPalette, rows: readonly Record<string, unknown>[], follow: () => void): HTMLElement {
  const line = el('div', 'lb-style-line');
  const paint = block.props?.color as Paint | undefined;
  const meaning =
    carriesMeaning(paint) ||
    (paint && typeof paint === 'object' && paint.kind === 'category' && (paint.scheme ?? 'auto') === 'auto' && Boolean(schemeFor(rows.map((r) => r[paint.by]))));
  if (block.props?.own_style === true) {
    line.append(el('span', 'lb-style-own', 'Changed by hand: drawn exactly as set here.'));
    const again = button('lb-link', 'Follow the table style again');
    again.addEventListener('click', follow);
    line.append(again);
  } else {
    line.append(el('span', 'lb-style-follows', `Follows the table style (${palette.set.name}): its lines, glow and pace.`));
  }
  if (meaning) line.append(el('span', 'lb-hint', 'Its colours carry a meaning of their own, so they stay as they are when the table style changes.'));
  return line;
}
