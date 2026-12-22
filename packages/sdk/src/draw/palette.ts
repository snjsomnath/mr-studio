// The table's palette and style (#93, docs/visualisation.md §6). Layers refer to
// named slots (`@accent`, `@warm`, `@cat3`) and named ramps instead of raw colours, so a
// table with several layers reads as one piece and changing the palette recolours them all.
// The sets are tuned for a dark, projected table: every slot is light enough to project
// (C1, C2), warm means sun and heat, cool means shade and night, green is vegetation, red
// is a warning and white is kept for focus (C3, C4).

import type { Rgba } from '../blocks/scale.ts';
import { colour } from '../blocks/scale.ts';

/** The slots every set fills. */
export const PALETTE_SLOTS = ['accent', 'focus', 'warm', 'cool', 'green', 'warning', 'neutral', 'cat1', 'cat2', 'cat3', 'cat4', 'cat5', 'cat6', 'cat7', 'cat8'] as const;
export type PaletteSlot = (typeof PALETTE_SLOTS)[number];

/** What each slot is for, in the editor's words. */
export const SLOT_ROLES: Record<PaletteSlot, string> = {
  accent: 'Accent: the table’s own colour',
  focus: 'Focus: the thing being discussed',
  warm: 'Warm: sun, heat, energy',
  cool: 'Cool: shade, cold, night',
  green: 'Green: trees and parks',
  warning: 'Warning: a failed threshold',
  neutral: 'Neutral: context',
  cat1: 'Category 1',
  cat2: 'Category 2',
  cat3: 'Category 3',
  cat4: 'Category 4',
  cat5: 'Category 5',
  cat6: 'Category 6',
  cat7: 'Category 7',
  cat8: 'Category 8',
};

/** A ramp is a list of colours from low to high, spread evenly. */
export type Ramp = readonly string[];

export interface PaletteSet {
  id: string;
  name: string;
  description: string;
  slots: Record<PaletteSlot, string>;
  /** Sequential ramps rise in lightness (C2); `diverging` has a lit middle (C6). */
  ramps: Record<string, Ramp>;
  /** The style's own variants, where they differ from STYLE_DEFAULTS. */
  variants?: Partial<StyleVariants>;
}

/**
 * The table style's variants (Design › Table styles): how every look that follows the style is
 * drawn. Each is a factor on what a look sets, so a look keeps its own proportions. A look changed
 * by hand (`own_style`) is drawn exactly as set, and colours that carry meaning (energy classes,
 * signal in dBm, soil depth) never follow the style: they are ramps and schemes, not slots.
 */
export interface StyleVariants {
  /** Line widths, point sizes and outlines, 0.5 to 2. */
  lines: number;
  /** Glows, 0 (none) to 2. */
  glow: number;
  /** How far the map at rest dims while a layer is open, 0 (not at all) to 0.8. */
  backdrop: number;
  /** How fast things move: pulses, flows, particles, crowds, rays and draw-in, 0.5 to 2. */
  pace: number;
}
export const STYLE_DEFAULTS: StyleVariants = { lines: 1, glow: 1, backdrop: 0, pace: 1 };
/** The limits of each variant. */
export const STYLE_LIMITS: Record<keyof StyleVariants, [number, number]> = { lines: [0.5, 2], glow: [0, 2], backdrop: [0, 0.8], pace: [0.5, 2] };
/** The steps the editor offers for each variant, in words. */
export const STYLE_STEPS: Record<keyof StyleVariants, readonly (readonly [number, string])[]> = {
  lines: [[0.75, 'Fine'], [1, 'Regular'], [1.4, 'Bold']],
  glow: [[0, 'None'], [0.6, 'Soft'], [1, 'Normal'], [1.5, 'Strong']],
  backdrop: [[0, 'Stays bright'], [0.35, 'Dims'], [0.65, 'Dims a lot']],
  pace: [[0.7, 'Calm'], [1, 'Normal'], [1.4, 'Lively']],
};

const RAMPS = {
  sun: ['#2a1458', '#7a2a7a', '#c8466a', '#f0803c', '#fcc860', '#fff6c8'],
  ice: ['#141e50', '#1f4f9a', '#2f86c8', '#5cc0e0', '#a8e6f0', '#eefcff'],
  glow: ['#1d1a4a', '#3b3f9e', '#2f8fb0', '#3cc79a', '#b8e86a', '#fbffc8'],
  // Grey with no hue (#1019): a second scale beside a coloured one (rock under soil) that can never be read as part of it.
  stone: ['#1f1f21', '#3d3d40', '#5e5f62', '#86878a', '#b4b5b7', '#e6e6e7'],
  diverging: ['#3b6fe0', '#7fb2f0', '#e8e4dc', '#f6a85c', '#e2463c'],
  // Scales that carry meaning (look-presets.ts): the same on every table, whatever its style.
  // Signal strength, weak to strong (dBm, coverage): dark violet to a lit yellow-green.
  signal: ['#2a1a5e', '#3a3fa0', '#2a7fb8', '#25b39a', '#8fdc5a', '#f4fa9c'],
  // Ground and soil depth, shallow to deep reads dark to light so the deep places stand out.
  earth: ['#3a2416', '#6b4226', '#9c6b3c', '#c99b62', '#e8cd96', '#fbf1d8'],
  // Road and rail noise in 5 dB bands (#1207): the scale noise maps use, < 35 to ≥ 80 dB(A), calm
  // grey-blues through a pale middle to the reds and purples above the guideline levels. With
  // class edges every 5 dB from 35 to 80, each band takes one of these colours exactly.
  noise: ['#82a6ad', '#a0babf', '#b8d6d1', '#cee4cc', '#e2f2bf', '#f3c683', '#e87e4d', '#cd463e', '#a11a4d', '#75085c', '#430a4a'],
} satisfies Record<string, Ramp>;

/** Ramps that stand for a measured quantity: a look using one keeps it when the table style changes. */
export const MEANING_RAMPS: readonly string[] = ['signal', 'earth', 'diverging', 'noise'];

/** The built-in sets. `night` is the default. */
export const PALETTE_SETS: readonly PaletteSet[] = [
  {
    id: 'night',
    name: 'Night',
    description: 'Bright, clear colours on a dark table. The default.',
    slots: {
      accent: '#4fd1c5', focus: '#f8fafc', warm: '#fbbf24', cool: '#60a5fa', green: '#2dcd8c', warning: '#e2364c', neutral: '#94a3b8',
      cat1: '#4fd1c5', cat2: '#fbbf24', cat3: '#f472b6', cat4: '#60a5fa', cat5: '#a3e635', cat6: '#c084fc', cat7: '#fb923c', cat8: '#e2e8f0',
    },
    ramps: RAMPS,
  },
  {
    id: 'ember',
    name: 'Ember',
    description: 'Warm and soft, for energy, heat and evening stories.',
    slots: {
      accent: '#ff8a4c', focus: '#fff7ed', warm: '#ffb347', cool: '#7c9cf5', green: '#5fd39a', warning: '#ff4d5e', neutral: '#b6a89c',
      cat1: '#ff8a4c', cat2: '#ffd166', cat3: '#ef6f9c', cat4: '#7c9cf5', cat5: '#9ee37d', cat6: '#c99cff', cat7: '#ff6b6b', cat8: '#f1e3d3',
    },
    ramps: RAMPS,
  },
  {
    id: 'harbour',
    name: 'Harbour',
    description: 'Cool blues and greens, for water, air and mobility.',
    slots: {
      accent: '#38bdf8', focus: '#f0f9ff', warm: '#fcd34d', cool: '#818cf8', green: '#34d399', warning: '#f43f5e', neutral: '#94a3b8',
      cat1: '#38bdf8', cat2: '#34d399', cat3: '#fcd34d', cat4: '#a78bfa', cat5: '#f472b6', cat6: '#2dd4bf', cat7: '#fb923c', cat8: '#e2e8f0',
    },
    ramps: RAMPS,
  },
  {
    id: 'quiet',
    name: 'Quiet',
    description: 'Soft colours, fine lines, little glow and a calm pace. The map dims under what is open.',
    slots: {
      accent: '#9cc9c2', focus: '#f1f5f9', warm: '#e8c48a', cool: '#9db7e0', green: '#8fcfa8', warning: '#ec8a8a', neutral: '#a3acb9',
      cat1: '#9cc9c2', cat2: '#e8c48a', cat3: '#d9a3c4', cat4: '#9db7e0', cat5: '#bcd89a', cat6: '#c2a8e0', cat7: '#e3a88a', cat8: '#dfe3ea',
    },
    ramps: RAMPS,
    variants: { lines: 0.75, glow: 0.6, backdrop: 0.35, pace: 0.7 },
  },
  {
    id: 'bold',
    name: 'Bold',
    description: 'Strong colours, heavy lines and a lively pace: a big room, a bright projector, a crowd.',
    slots: {
      accent: '#22e3d3', focus: '#ffffff', warm: '#ffc021', cool: '#4aa8ff', green: '#2bf08f', warning: '#ff2d55', neutral: '#b4c0d0',
      cat1: '#22e3d3', cat2: '#ffc021', cat3: '#ff5cc8', cat4: '#4aa8ff', cat5: '#b6ff3a', cat6: '#c77dff', cat7: '#ff8a1f', cat8: '#f1f5f9',
    },
    ramps: RAMPS,
    variants: { lines: 1.4, glow: 1.5, backdrop: 0, pace: 1.4 },
  },
];

/** The table style as site.json has it (`palette`): a set, the slots this table changes and its variants. */
export interface SitePalette {
  set?: string;
  slots?: Record<string, string>;
  lines?: number;
  glow?: number;
  backdrop?: number;
  pace?: number;
}

export interface ResolvedPalette {
  set: PaletteSet;
  slots: Record<PaletteSlot, string>;
  ramps: Record<string, Ramp>;
  /** The variants every look that follows the style is drawn with. */
  style: StyleVariants;
}

/** The site's palette with its overrides applied over its set (or `night`). */
export function resolvePalette(palette?: SitePalette | null): ResolvedPalette {
  const set = PALETTE_SETS.find((s) => s.id === palette?.set) ?? PALETTE_SETS[0]!;
  const slots = { ...set.slots };
  for (const [slot, value] of Object.entries(palette?.slots ?? {})) {
    if ((PALETTE_SLOTS as readonly string[]).includes(slot) && /^#[0-9a-f]{6}$/i.test(value)) slots[slot as PaletteSlot] = value;
  }
  const style = { ...STYLE_DEFAULTS, ...(set.variants ?? {}) };
  for (const key of Object.keys(STYLE_LIMITS) as (keyof StyleVariants)[]) {
    const value = palette?.[key];
    if (typeof value === 'number' && Number.isFinite(value)) style[key] = value;
    const [lo, hi] = STYLE_LIMITS[key];
    style[key] = Math.min(hi, Math.max(lo, style[key]));
  }
  return { set, slots, ramps: set.ramps, style };
}

let lastKey: string | null = null;
let lastPalette: ResolvedPalette | null = null;

/**
 * The palette a core layer draws with, from its site (`ctx.site`, which follows the table's
 * palette as it changes). Cheap to call every frame: it resolves again only when the palette
 * changed. Compare `.set` or the result itself to notice a change and redraw.
 */
export function tablePalette(site: { palette?: SitePalette | null }): ResolvedPalette {
  const key = JSON.stringify(site.palette ?? null);
  if (key !== lastKey || !lastPalette) {
    lastKey = key;
    lastPalette = resolvePalette(site.palette);
  }
  return lastPalette;
}

/**
 * The style a built-in layer's own colours follow (#1086: Street glow and the rest of map life kept
 * their colours whatever the table style). Null while the table keeps the default style as it
 * comes, so a table that never chose one keeps each layer's classic colours; once a style is
 * chosen, or a colour of it changed, map life wears it. Variants (lines, glow, pace) are factors
 * of 1 by default, so a layer can always multiply by `tablePalette(site).style`.
 */
export function styleColours(site: { palette?: SitePalette | null }): ResolvedPalette | null {
  const p = site.palette;
  const chosen = Boolean(p && ((p.set && p.set !== PALETTE_SETS[0]!.id) || Object.keys(p.slots ?? {}).length));
  return chosen ? tablePalette(site) : null;
}

/** `#rrggbb` as the `r g b` a canvas's `rgb()` takes. */
export function rgbWords(hex: string): string {
  const n = Number.parseInt(hex.slice(1, 7), 16);
  return `${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255}`;
}

/** The categorical slots, in order. */
export function categorySlots(palette: ResolvedPalette): string[] {
  return [1, 2, 3, 4, 5, 6, 7, 8].map((n) => palette.slots[`cat${n}` as PaletteSlot]);
}

/** A colour as written in a recipe: `@slot` from the palette, or `#rrggbb`. Unknown slots fall back to neutral. */
export function paletteColour(value: string | undefined, palette: ResolvedPalette, fallback: PaletteSlot = 'neutral'): Rgba {
  if (!value) return colour(palette.slots[fallback]);
  if (value.startsWith('@')) return colour(palette.slots[value.slice(1) as PaletteSlot] ?? palette.slots[fallback]);
  try {
    return colour(value);
  } catch {
    return colour(palette.slots[fallback]);
  }
}

/** The hex of a recipe colour, for swatches and legends. */
export function paletteHex(value: string | undefined, palette: ResolvedPalette): string {
  const [r, g, b] = paletteColour(value, palette);
  return `#${[r, g, b].map((c) => Math.round(c).toString(16).padStart(2, '0')).join('')}`;
}

/** A colour along a ramp, `t` from 0 to 1. */
export function rampColour(ramp: Ramp, t: number): Rgba {
  const stops = ramp.map((c) => colour(c));
  if (stops.length === 0) return [255, 255, 255, 1];
  const x = Math.min(1, Math.max(0, Number.isFinite(t) ? t : 0)) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(x));
  if (stops.length === 1) return stops[0]!;
  const a = stops[i]!;
  const b = stops[i + 1]!;
  const f = x - i;
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f, a[3] + (b[3] - a[3]) * f];
}

/** CIE lightness, 0 (black) to 100 (white). */
export function lightness(hex: string): number {
  const [r, g, b] = colour(hex).slice(0, 3).map((c) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return y > 0.008856 ? 116 * Math.cbrt(y) - 16 : 903.3 * y;
}

/**
 * Whether a colour shows on the projected table. A projector cannot draw darker than the
 * room makes the model, so a dark colour shows as almost nothing (§1, C1). Returns a
 * warning for the picker, or null.
 */
export function projectionWarning(hex: string): string | null {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return null;
  const l = lightness(hex);
  if (l < 30) return 'Too dark to see on the projected table: a projector cannot draw darker than the model.';
  if (l < 45) return 'Dim on the projected table. Fine for quiet context, not for what matters.';
  return null;
}
