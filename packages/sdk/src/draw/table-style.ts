// The table style on a look (Design › Table styles, docs/visualisation.md §6). A look follows the
// style unless it was changed by hand: its line widths, point sizes and outlines take the style's
// `lines`, its glows `glow`, and its motion `pace`. Colours follow through the palette's slots
// (`@accent`), and colours that carry meaning (a scheme such as energy classes, a ramp such as
// signal or earth) are left alone: they are not slots, so no style can recolour them.

import { MEANING_RAMPS } from './palette.ts';
import { MOTION_DEFAULTS } from '../recipe/recipe.ts';
import type { StyleVariants } from './palette.ts';
import { categoryScheme } from './schemes.ts';
import type { Paint, Size } from '../recipe/recipe-scales.ts';
import type { RecipeBlock } from '../types.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type StyleProps = Record<string, any>;

/** Whether a look follows the table style: every look does until it is changed by hand. */
export function followsStyle(block: Pick<RecipeBlock, 'props'>): boolean {
  return block.props?.own_style !== true;
}

/** The style props of a look (Look tab): changing one by hand stops the look following the table style. */
export const STYLED_PROPS: readonly string[] = ['color', 'radius_mm', 'width_mm', 'stroke', 'stroke_mm', 'glow', 'edge_glow', 'edge_color', 'opacity', 'casing', 'dash', 'hatch', 'shadow_mm', 'shape'];

function scaleSize(size: Size | undefined, factor: number): Size | undefined {
  if (size === undefined || size === null) return size;
  if (typeof size === 'number') return size * factor;
  if (typeof size === 'object' && Array.isArray(size.range)) return { ...size, range: [size.range[0] * factor, size.range[1] * factor] };
  return size;
}

const glowOf = (value: unknown, factor: number): number | undefined => (typeof value === 'number' ? Math.min(1, Math.max(0, value * factor)) : undefined);

/**
 * A look block as the table style draws it. The block itself is not changed; a look changed by
 * hand, or a style with every variant at 1, gives the block back as it is.
 */
export function styleLook(block: RecipeBlock, style: StyleVariants | undefined): RecipeBlock {
  if (!style || !followsStyle(block)) return block;
  const { lines, glow } = style;
  if (lines === 1 && glow === 1) return block;
  const props: StyleProps = { ...(block.props ?? {}) };
  const set = (key: string, value: unknown) => {
    if (value !== undefined) props[key] = value;
  };
  if (block.block === 'points') {
    // Points are given a size when they have none, so the style has something to scale.
    set('radius_mm', scaleSize(props.radius_mm ?? 4, lines));
    set('stroke_mm', scaleSize(props.stroke_mm, lines));
    set('glow', glowOf(props.glow ?? 0.5, glow));
  } else if (block.block === 'lines') {
    set('width_mm', scaleSize(props.width_mm ?? 2, lines));
    set('arrow_mm', scaleSize(props.arrow_mm, lines));
    set('glow', glowOf(props.glow ?? 0.3, glow));
  } else if (block.block === 'fill') {
    set('stroke_mm', scaleSize(props.stroke_mm ?? 0.6, lines));
    set('edge_glow', glowOf(props.edge_glow, glow));
  } else if (block.block === 'raster') {
    set('edge_glow', glowOf(props.edge_glow, glow));
  }
  return { ...block, props };
}

/** Motion props as the table style's pace draws them: faster or slower, never different. */
export function styleMotion(block: string, props: StyleProps, style: StyleVariants | undefined): StyleProps {
  if (!style || (style.pace === 1 && style.lines === 1)) return props;
  const { pace, lines } = style;
  // A prop the block leaves out is drawn at its default, so the default is what gets scaled.
  const out: StyleProps = { ...((MOTION_DEFAULTS as Record<string, StyleProps>)[block] ?? {}), ...props };
  const times = (key: string, factor: number) => {
    if (typeof out[key] === 'number') out[key] = out[key] * factor;
  };
  if (block === 'pulse') times('period_s', 1 / pace);
  if (block === 'draw-in') times('duration_s', 1 / pace);
  if (block === 'flow') times('speed_mm', pace);
  if (block === 'particles' || block === 'attract' || block === 'gravity') {
    times('speed_mm', pace);
    times('size_mm', lines);
  }
  if (block === 'rays') {
    times('speed_mm', pace);
    times('width_mm', lines);
  }
  return out;
}

/**
 * Whether a colour carries meaning of its own: a category scheme (energy classes A to G) or a
 * ramp that stands for a quantity (signal, soil depth, a change around a middle). The editor says
 * such a scale stays as it is when the table style changes.
 */
export function carriesMeaning(paint: Paint | undefined): boolean {
  if (!paint || typeof paint !== 'object') return false;
  if (paint.kind === 'category') return Boolean(paint.scheme && categoryScheme(paint.scheme));
  return MEANING_RAMPS.includes(String(paint.ramp ?? ''));
}
