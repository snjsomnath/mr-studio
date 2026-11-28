// Artistic pages (#679): a picture or SVG artwork behind a page's grid, frameless panels and
// decorative shapes. Data stays readable: the artwork is held to an opacity at which every text
// colour of the theme keeps its contrast even where the artwork is pure white or pure black.

import { contrast, STYLE_TOKENS } from './theme.ts';
import type { Issue } from './validate.ts';
import { mediaUrl } from './widgets/media.ts';

/** A picture or SVG behind a page: a file of the table folder, `cover` (default) or `contain`. */
export interface PageArtwork {
  picture: string;
  fit?: 'cover' | 'contain';
  /** How strongly it shows, 0 to 1. Held down to what the theme's text allows (`artworkLimit`). */
  opacity?: number;
}

/** The opacity artwork takes unless it says: soft enough to sit behind numbers. */
export const ARTWORK_OPACITY = 0.15;

/** A theme's colours, with the defaults for what it leaves out. */
function colours(theme: Record<string, unknown> | null | undefined): Record<string, string> {
  const merged: Record<string, string> = {};
  for (const [name, spec] of Object.entries(STYLE_TOKENS)) {
    if (spec.kind !== 'color') continue;
    const given = theme?.[name];
    merged[name] = typeof given === 'string' && /^#[0-9a-fA-F]{6}$/.test(given) ? given : spec.default;
  }
  return merged;
}

/** `top` laid over `bottom` at `alpha`, as #rrggbb. */
function blend(top: string, bottom: string, alpha: number): string {
  const ch = (hex: string, i: number) => parseInt(hex.slice(i, i + 2), 16);
  const mix = (i: number) => Math.round(alpha * ch(top, i) + (1 - alpha) * ch(bottom, i)).toString(16).padStart(2, '0');
  return `#${mix(1)}${mix(3)}${mix(5)}`;
}

/**
 * The strongest opacity artwork may have on this theme: every text colour that must read on the
 * page background still does where the artwork is white, and where it is black.
 */
export function artworkLimit(theme?: Record<string, unknown> | null): number {
  const c = colours(theme);
  const background = c['color.background']!;
  const texts = Object.entries(STYLE_TOKENS).filter(([, spec]) => spec.kind === 'color' && spec.contrast?.against.includes('color.background'));
  const fine = (alpha: number) =>
    ['#ffffff', '#000000'].every((extreme) => {
      const under = blend(extreme, background, alpha);
      return texts.every(([name, spec]) => contrast(c[name]!, under) >= (spec.kind === 'color' ? (spec.contrast?.min ?? 1) : 1));
    });
  let alpha = 0;
  while (alpha < 1 && fine(Math.round((alpha + 0.01) * 100) / 100)) alpha = Math.round((alpha + 0.01) * 100) / 100;
  return alpha;
}

/** What is wrong with a page's artwork; empty when it is fine. */
export function validateArtwork(art: unknown, path: string, theme?: Record<string, unknown> | null): Issue[] {
  const issues: Issue[] = [];
  if (!art || typeof art !== 'object' || Array.isArray(art)) return [{ path, rule: 'schema', message: 'is { "picture": "media/…", "fit"?: "cover" | "contain", "opacity"?: 0 to 1 }' }];
  const a = art as Record<string, unknown>;
  for (const key of Object.keys(a)) if (!['picture', 'fit', 'opacity'].includes(key)) issues.push({ path: `${path}.${key}`, rule: 'schema', message: 'is not a field: picture, fit and opacity are' });
  if (!mediaUrl(a.picture)) issues.push({ path: `${path}.picture`, rule: 'schema', message: 'is a picture or SVG in the table folder, such as media/pattern.svg' });
  if (a.fit !== undefined && a.fit !== 'cover' && a.fit !== 'contain') issues.push({ path: `${path}.fit`, rule: 'schema', message: 'is cover or contain' });
  if (a.opacity !== undefined) {
    const limit = artworkLimit(theme);
    if (typeof a.opacity !== 'number' || a.opacity < 0 || a.opacity > 1) issues.push({ path: `${path}.opacity`, rule: 'schema', message: 'is 0 to 1' });
    else if (a.opacity > limit) issues.push({ path: `${path}.opacity`, rule: 'text', message: `is ${a.opacity}; above ${limit} the theme's text would not read over every part of it, so it shows at ${limit}` });
  }
  return issues;
}

/** Puts artwork behind a page, or takes it away. A refused picture shows nothing. */
export function applyArtwork(page: HTMLElement, art: PageArtwork | undefined, theme?: Record<string, unknown> | null): void {
  const url = art ? mediaUrl(art.picture) : null;
  if (!art || !url) {
    delete page.dataset.artwork;
    page.style.removeProperty('--mrs-artwork');
    page.style.removeProperty('--mrs-artwork-fit');
    page.style.removeProperty('--mrs-artwork-opacity');
    return;
  }
  const wanted = typeof art.opacity === 'number' && art.opacity >= 0 ? art.opacity : ARTWORK_OPACITY;
  page.dataset.artwork = art.picture;
  page.style.setProperty('--mrs-artwork', `url("${url}")`);
  page.style.setProperty('--mrs-artwork-fit', art.fit === 'contain' ? 'contain' : 'cover');
  page.style.setProperty('--mrs-artwork-opacity', String(Math.min(wanted, artworkLimit(theme))));
}
