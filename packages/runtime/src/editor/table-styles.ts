// Design › Table styles (docs/editor-ui.md): the table style as PowerPoint's Themes and Variants.
// A style is a palette set with its own variants (lines, glow, backdrop, pace); every look that
// follows the style changes with it, a look changed by hand does not, and colours that carry
// meaning (energy classes, signal in dBm, soil depth) never do. Hovering a style shows the table in
// it at once on this page only; moving off brings the saved one back, and a click keeps it.

import { PALETTE_SETS, STYLE_STEPS, resolvePalette } from '@mrstudio/sdk';
import type { PaletteSet, SitePalette, StyleVariants } from '@mrstudio/sdk';
import { el } from '../controller/controls.ts';
import { PALETTE_THEME, paletteThemeChoice } from './palette-theme.ts';
import { setting } from './settings-list.ts';
import type { Editor } from './editor.ts';

const SVG = 'http://www.w3.org/2000/svg';

/** A style's picture: its accent line, a warm point and a cool area on the dark table, drawn as heavy as its lines. */
function styleSwatch(set: PaletteSet): SVGSVGElement {
  const root = document.createElementNS(SVG, 'svg');
  root.setAttribute('viewBox', '0 0 56 34');
  root.setAttribute('aria-hidden', 'true');
  const lines = set.variants?.lines ?? 1;
  const glow = set.variants?.glow ?? 1;
  root.innerHTML =
    `<rect width="56" height="34" rx="3" fill="#0e1624"/>` +
    `<rect x="31" y="17" width="19" height="11" rx="1.5" fill="${set.slots.cool}" opacity=".45"/>` +
    (glow > 0 ? `<path d="M5 25 L18 12 L28 19 L48 6" stroke="${set.slots.accent}" stroke-width="${(2 + 4 * glow) * lines}" opacity=".22" fill="none" stroke-linecap="round" stroke-linejoin="round"/>` : '') +
    `<path d="M5 25 L18 12 L28 19 L48 6" stroke="${set.slots.accent}" stroke-width="${1.8 * lines}" fill="none" stroke-linecap="round" stroke-linejoin="round"/>` +
    `<circle cx="16" cy="27" r="${2.6 * lines}" fill="${set.slots.warm}"/><circle cx="16" cy="27" r="${1 * lines}" fill="#fff"/>` +
    `<circle cx="40" cy="10" r="${2.2 * lines}" fill="${set.slots.cat3}"/>`;
  return root;
}

/** Saves the table style, and keeps a controller that wears the table's colours in step (#93). */
export function saveStyle(ed: Editor, palette: SitePalette | null): Promise<unknown> {
  return ed.send('palette.set', { palette }).then((done) => {
    if (ed.store.state.site.tv?.theme_name === PALETTE_THEME) void ed.send('site.tv', paletteThemeChoice(palette));
    return done;
  });
}

/** The table's style as saved, without the one tried on hover. */
function saved(ed: Editor): SitePalette {
  return structuredClone(ed.store.state.site.palette ?? {}) as SitePalette;
}

/** The style gallery: one card per style, hover to try it on the table, click to keep it. */
export function styleGallery(ed: Editor): HTMLElement {
  const current = resolvePalette(ed.store.state.site.palette).set.id;
  const gallery = setting('table.style', 'ribbon:design', el('div', 'ed-themes ed-styles'));
  gallery.setAttribute('role', 'radiogroup');
  gallery.ariaLabel = 'Table style';
  for (const set of PALETTE_SETS) {
    const node = el('button', 'ed-theme ed-style');
    node.type = 'button';
    node.dataset.style = set.id;
    node.setAttribute('role', 'radio');
    node.setAttribute('aria-checked', String(current === set.id));
    node.title = `${set.name}: ${set.description} Looks made from your data and map life (Street glow, Street life, Building lights) follow it; colours that carry meaning, and analyses such as Sunlight and Wind, stay.`;
    node.append(styleSwatch(set), el('span', undefined, set.name));
    // The map shows the style while the pointer (or the keyboard) is on it; nothing is saved.
    const show = () => ed.store.previewPalette({ set: set.id });
    const hide = () => ed.store.previewPalette(undefined);
    node.addEventListener('pointerenter', show);
    node.addEventListener('pointerleave', hide);
    node.addEventListener('focus', show);
    node.addEventListener('blur', hide);
    // A style is its colours and its variants together, as a theme in PowerPoint: picking one starts from it.
    // It is saved before the preview ends: ending it redraws the ribbon under the pointer (#1063).
    node.addEventListener('click', () => {
      const saving = saveStyle(ed, set.id === PALETTE_SETS[0]!.id ? null : { set: set.id });
      ed.store.previewPalette(undefined);
      markStyle(set.id);
      void saving.then(() => markStyle(set.id));
    });
    gallery.append(node);
  }
  return gallery;
}

/** Marks the picked style on whichever gallery is on screen now (the ribbon may have been redrawn). */
function markStyle(id: string): void {
  for (const node of document.querySelectorAll<HTMLElement>('.ed-style[data-style]')) node.setAttribute('aria-checked', String(node.dataset.style === id));
}

const VARIANT_LABEL: Record<keyof StyleVariants, string> = { lines: 'Lines', glow: 'Glow', backdrop: 'Backdrop', pace: 'Pace' };
const VARIANT_TIP: Record<keyof StyleVariants, string> = {
  lines: 'How heavy lines, points and outlines are drawn, on every look that follows the table style',
  glow: 'How much the looks that follow the table style glow',
  backdrop: 'How far the map under an open layer dims, so what is open stands out',
  pace: 'How fast pulses, flows, particles, crowds and rays move on the looks that follow the table style',
};

/** The variants: Lines, Glow, Backdrop and Pace, each a few steps, over the style's own. */
export function styleVariants(ed: Editor): HTMLElement[] {
  const resolved = resolvePalette(ed.store.state.site.palette);
  return (Object.keys(STYLE_STEPS) as (keyof StyleVariants)[]).map((key) => {
    const select = setting('table.style', 'ribbon:design', el('select', 'ed-variant'));
    select.ariaLabel = VARIANT_LABEL[key];
    select.title = VARIANT_TIP[key];
    select.dataset.variant = key;
    const steps = STYLE_STEPS[key];
    // The step nearest the table's value is the one shown.
    const value = resolved.style[key];
    const nearest = steps.reduce((best, step) => (Math.abs(step[0] - value) < Math.abs(best[0] - value) ? step : best), steps[0]!);
    for (const [v, words] of steps) select.append(Object.assign(el('option', undefined, words), { value: String(v), selected: v === nearest[0] }));
    select.addEventListener('change', () => {
      const palette = saved(ed);
      const own = resolved.set.variants?.[key] ?? { lines: 1, glow: 1, backdrop: 0, pace: 1 }[key];
      const v = Number(select.value);
      // The style's own value is not written: changing the style later brings its own.
      if (v === own) delete palette[key];
      else palette[key] = v;
      void saveStyle(ed, Object.keys(palette).length ? palette : null);
    });
    const row = el('label', 'ed-variant-row');
    row.append(el('span', undefined, VARIANT_LABEL[key]), select);
    return row;
  });
}
