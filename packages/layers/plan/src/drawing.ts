// What the Masterplan's table and its controller hero share: the params, finding the drawing,
// and turning it into pictures (the base, each phase, the colour version).
import { phaseNumber, phaseTitle } from '@mrstudio/sdk';
import type { SiteInfo } from '@mrstudio/sdk';

export interface Params {
  dataset: string;
  reveal: boolean;
  look: 'line' | 'colour';
  opening: 'none' | 'fade' | 'trace';
  opening_s: number;
  colour: string;
  colour_after_s: number;
  colour_s: number;
  start: 'all' | 'base';
  grow: 'middle' | 'phase';
  earlier: number;
  later: number;
  finale: boolean;
  /** In the finale, a pulsing ring marks every phase's middle (#416). */
  marks: boolean;
  hover: boolean;
  corners: string;
  /** Quarter turns the drawing is shown at, in degrees clockwise: "0", "90", "180" or "270". */
  turn: string;
  motion: 'roles' | 'none';
  role_s: number;
  opacity: number;
  /** How dark the map goes behind the drawing, 0 to 1 (#1127). */
  backdrop: number;
  /** Who made it, small on the table in the front left corner (#1129). */
  caption: string;
  /** The controller offers Play for the phases; off leaves Back and Next only (#1129). */
  play: boolean;
}

export /** The drawing's dataset: the one named, or the table's first SVG. */
function datasetOf(site: SiteInfo, named: string): string | null {
  if (named) return named;
  return Object.entries(site.data ?? {}).find(([, path]) => String(path).toLowerCase().endsWith('.svg'))?.[0] ?? null;
}

/** A box in the drawing's unit square: left, top, right, bottom. */
export type Box = [number, number, number, number];

/** One part of the drawing, pictured only where it paints (#1142): the picture and where it goes in the unit square. */
export interface Piece {
  image: ImageBitmap;
  box: Box;
}

/** How wide the low-resolution copy is that finds where a part paints, and that hover reads. */
export const MASK_W = 256;

/**
 * One part of the drawing, ready to paint: the phase `keep`, or with `keep` null what lies
 * outside every phase. It is pictured only over the box it paints in, at `width` by `height`
 * pixels for the whole drawing, so a phase that covers a tenth of the drawing costs a tenth of
 * the memory (#1142). `mask` is the low-resolution copy of the whole drawing that hover reads.
 */
export async function rasterise(svg: Document, keep: string | null, width: number, height: number): Promise<{ piece: Piece | null; box: Box | null; mask: ImageData | null }> {
  const copy = partOf(svg, keep);
  const maskH = Math.max(1, Math.round((MASK_W * height) / Math.max(1, width)));
  const small = await render(copy, MASK_W, maskH, null);
  const canvas = document.createElement('canvas');
  canvas.width = MASK_W;
  canvas.height = maskH;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  let mask: ImageData | null = null;
  if (g) {
    g.drawImage(small, 0, 0, MASK_W, maskH);
    try {
      mask = g.getImageData(0, 0, MASK_W, maskH);
    } catch {
      mask = null;
    }
  }
  const box = mask ? paintedBox(mask) : [0, 0, 1, 1] as Box;
  if (!box) return { piece: null, box: null, mask };
  // A mask pixel around it, so antialiased edges and thin lines the small copy missed stay in.
  const [u0, v0, u1, v1] = box;
  const padU = 1 / MASK_W;
  const padV = 1 / maskH;
  const cut: Box = [Math.max(0, u0 - padU), Math.max(0, v0 - padV), Math.min(1, u1 + padU), Math.min(1, v1 + padV)];
  const full = await render(copy, Math.max(1, Math.round((cut[2] - cut[0]) * width)), Math.max(1, Math.round((cut[3] - cut[1]) * height)), cut);
  const image = await createImageBitmap(full);
  return { piece: { image, box: cut }, box, mask };
}

/** Where a low-resolution copy paints, in the unit square, or null when it paints nothing. */
function paintedBox(mask: ImageData): Box | null {
  const { width: w, height: h, data } = mask;
  let [x0, y0, x1, y1] = [w, h, -1, -1];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if ((data[(y * w + x) * 4 + 3] ?? 0) > 16) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  return x1 < 0 ? null : [x0 / w, y0 / h, (x1 + 1) / w, (y1 + 1) / h];
}

/** The drawing with only the phase `keep`, or with `keep` null only what lies outside every phase. */
function partOf(svg: Document, keep: string | null): SVGSVGElement {
  const copy = svg.documentElement.cloneNode(true) as SVGSVGElement;
  for (const group of copy.querySelectorAll('[data-mrs-phase]')) if (group.getAttribute('data-mrs-phase') !== keep) group.remove();
  if (keep !== null) {
    // Only the phase: shapes outside every phase belong to the base picture.
    const phase = copy.querySelector(`[data-mrs-phase="${keep}"]`);
    const keepPath = new Set<Element>();
    for (let n: Element | null = phase; n && n !== copy; n = n.parentElement) keepPath.add(n);
    const prune = (parent: Element) => {
      for (const child of [...parent.children]) {
        const tag = child.localName.toLowerCase();
        if (['defs', 'style', 'clippath', 'mask', 'symbol', 'lineargradient', 'radialgradient', 'pattern', 'filter', 'marker'].includes(tag)) continue;
        if (child === phase) continue;
        if (keepPath.has(child)) prune(child);
        else child.remove();
      }
    };
    prune(copy);
  }
  // The drawing's own frame, kept to cut boxes from it.
  const box = (copy.getAttribute('viewBox') ?? '').split(/[\s,]+/).map(Number);
  const frame = box.length === 4 && box.every(Number.isFinite) && box[2]! > 0 && box[3]! > 0
    ? box
    : [0, 0, parseFloat(copy.getAttribute('width') ?? '') || 1, parseFloat(copy.getAttribute('height') ?? '') || 1];
  copy.setAttribute('data-mrs-frame', frame.join(' '));
  return copy;
}

/** `copy` as an image of `width` by `height` pixels, of the whole drawing or only the box `cut`. */
async function render(copy: SVGSVGElement, width: number, height: number, cut: Box | null): Promise<HTMLImageElement> {
  const [fx, fy, fw, fh] = (copy.getAttribute('data-mrs-frame') ?? '0 0 1 1').split(' ').map(Number) as [number, number, number, number];
  const [u0, v0, u1, v1] = cut ?? [0, 0, 1, 1];
  copy.setAttribute('viewBox', `${fx + u0 * fw} ${fy + v0 * fh} ${(u1 - u0) * fw} ${(v1 - v0) * fh}`);
  copy.setAttribute('preserveAspectRatio', 'none');
  copy.setAttribute('width', String(width));
  copy.setAttribute('height', String(height));
  const blob = new Blob([new XMLSerializer().serializeToString(copy)], { type: 'image/svg+xml' });
  const url = URL.createObjectURL(blob);
  const image = new Image();
  image.src = url;
  try {
    await image.decode();
  } finally {
    URL.revokeObjectURL(url);
  }
  return image;
}

export /**
 * A picture (PNG, JPEG, WebP or SVG) of a dataset at most `maxWidth` pixels wide, or null. A
 * colour version is often far larger than the table can show (#1142): it is kept at the size
 * it is drawn at, not as it was exported.
 */
async function loadPicture(url: string | null, maxWidth: number): Promise<ImageBitmap | null> {
  if (!url) return null;
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const full = await createImageBitmap(await response.blob());
    if (full.width <= maxWidth) return full;
    const width = Math.max(1, Math.round(maxWidth));
    const small = await createImageBitmap(full, { resizeWidth: width, resizeHeight: Math.max(1, Math.round((full.height * width) / full.width)), resizeQuality: 'high' });
    full.close();
    return small;
  } catch {
    console.warn(`[plan] '${url}' could not be shown`);
    return null;
  }
}

/** Paints `piece` into the unit square, as the placement in `g` maps it. */
export function paintPiece(g: CanvasRenderingContext2D, piece: Piece): void {
  const [u0, v0, u1, v1] = piece.box;
  g.drawImage(piece.image, u0, v0, u1 - u0, v1 - v0);
}

/** A phase group's own <title>, which drawings exported from Illustrator or Boxy carry. */
function titleOf(group: Element): string | null {
  for (const child of group.children) if (child.localName.toLowerCase() === 'title') return child.textContent?.trim() || null;
  return null;
}

/**
 * The drawing's phases in the order Next reveals them, with their names. Phases named with
 * numbers ("01_PROJECT BOUNDARY", "02 Living campus") go in that order (#300); others in the
 * drawing's own order.
 */
export function orderedPhases(svg: Document): { group: Element; name: string }[] {
  const groups = [...svg.querySelectorAll('[data-mrs-phase]')].map((group, k) => {
    const raw = titleOf(group) ?? group.getAttribute('data-mrs-name') ?? `Part ${k + 1}`;
    return { group, name: phaseTitle(raw), number: phaseNumber(raw) ?? phaseNumber(group.getAttribute('data-mrs-name')), k };
  });
  if (groups.length > 1 && groups.every((g) => g.number !== null)) groups.sort((a, b) => a.number! - b.number! || a.k - b.k);
  return groups.map(({ group, name }) => ({ group, name }));
}
