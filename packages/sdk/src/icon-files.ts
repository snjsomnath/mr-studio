// A table's own pictograms (#674): SVG files in its folder, such as `data/media/icons/bench.svg`,
// used wherever a point look takes one of the built-in pictograms. Each is checked against the
// drawings' safe list (#673), drawn once into a mask, and tinted by the look's colour, so it
// follows the palette like the built-in ones and costs a single image draw per point.

import type { Pen } from './blocks/view.ts';
import { svgProblems } from './svg-check.ts';

/** Whether a pictogram name is a file in the table folder rather than one of the built-in ones. */
export function isIconFile(name: unknown): name is string {
  return typeof name === 'string' && /\.svg$/i.test(name) && !/^[a-z]+:|^\/|\.\.|\\/i.test(name);
}

/** The side of the mask a file is drawn into, in pixels: sharp at 12 mm on a 4K projector. */
const MASK_PX = 128;

interface IconFile {
  state: 'loading' | 'ready' | 'refused';
  mask?: HTMLCanvasElement | OffscreenCanvas;
  /** A marker template's text, when the file has `{{column}}` placeholders. */
  template?: string;
  /** A template drawn per distinct filling, as it comes in. */
  filled: Map<string, HTMLCanvasElement | OffscreenCanvas | null>;
  problem?: string;
  /** Tinted copies by colour: a look has few colours, so this stays small. */
  tints: Map<string, HTMLCanvasElement | OffscreenCanvas>;
}

const files = new Map<string, IconFile>();

function canvas(px: number): HTMLCanvasElement | OffscreenCanvas | null {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(px, px);
  if (typeof document !== 'undefined') return Object.assign(document.createElement('canvas'), { width: px, height: px });
  return null;
}

/** A `{{column}}` placeholder in a marker template. */
const TEMPLATE = /\{\{\s*[\w.-]+\s*\}\}/;

/** Draws SVG text into a square canvas, fitted and centred. */
async function rasterise(text: string): Promise<HTMLCanvasElement | OffscreenCanvas | null> {
  const url = URL.createObjectURL(new Blob([text], { type: 'image/svg+xml' }));
  try {
    const image = new Image(MASK_PX, MASK_PX);
    image.src = url;
    await image.decode();
    const out = canvas(MASK_PX);
    const pen = out?.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
    if (!out || !pen) return null;
    const w = image.naturalWidth || MASK_PX;
    const h = image.naturalHeight || MASK_PX;
    const k = MASK_PX / Math.max(w, h);
    pen.drawImage(image, (MASK_PX - w * k) / 2, (MASK_PX - h * k) / 2, w * k, h * k);
    return out;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Text made safe to stand inside SVG text or an attribute. */
function escape(value: unknown): string {
  const text = value === null || value === undefined ? '' : typeof value === 'number' ? String(Math.round(value * 100) / 100) : String(value);
  return [...text]
    .slice(0, 40)
    .join('')
    .replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

/**
 * Fills a marker template (#674): `{{column}}` takes the point's value, cut to 40 characters and
 * escaped so it can only ever be text, and `{{color}}` the look's colour for the point.
 */
export function fillTemplate(template: string, item: Readonly<Record<string, unknown>> | null | undefined, colour: string): string {
  return template.replace(/\{\{\s*([\w.-]+)\s*\}\}/g, (_, key: string) => (key === 'color' ? escape(colour) : escape(item?.[key])));
}

/** The most fillings of one template kept drawn: past it, new ones draw as plain marks. */
export const TEMPLATE_FILLINGS = 256;

/** Fetches, checks and draws a file once; until it is ready, or when it is refused, there is none. */
function load(path: string): IconFile {
  let file = files.get(path);
  if (file) return file;
  file = { state: 'loading', tints: new Map(), filled: new Map() };
  files.set(path, file);
  const entry = file;
  const refuse = (problem: string) => {
    entry.state = 'refused';
    entry.problem = problem;
    console.warn(`[icons] ${path} is not drawn: ${problem}`);
  };
  if (typeof fetch === 'undefined' || typeof Image === 'undefined') {
    refuse('there is no browser to draw it in');
    return entry;
  }
  void fetch(`/site/${path.split('/').map(encodeURIComponent).join('/')}`, { cache: 'no-store' })
    .then((response) => (response.ok ? response.text() : Promise.reject(new Error(`it could not be read (${response.status})`))))
    .then(async (text) => {
      const problems = svgProblems(text);
      if (problems.length) return refuse(problems[0]!);
      if (TEMPLATE.test(text)) {
        // A marker template is drawn per filling, as points ask for it.
        entry.template = text;
        entry.state = 'ready';
        return;
      }
      const mask = await rasterise(text);
      if (!mask) return refuse('there is no canvas to draw it in');
      entry.mask = mask;
      entry.state = 'ready';
    })
    .catch((error: Error) => refuse(error.message));
  return entry;
}

/** Why a table's pictogram is not drawn, once its file has been read; undefined while it is fine or still loading. */
export function iconFileProblem(path: string): string | undefined {
  return files.get(path)?.problem;
}

/** Splits `rgba(r, g, b, a)` into the opaque colour and its alpha, so a fade does not make new tints. */
function opaque(style: unknown): [string, number] {
  const text = typeof style === 'string' ? style : '#fff';
  const m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+))?\s*\)$/i.exec(text);
  if (!m) return [text, 1];
  return [`rgb(${m[1]}, ${m[2]}, ${m[3]})`, m[4] === undefined ? 1 : Number(m[4])];
}

/**
 * Draws a table's pictogram file of radius `r` at x, y in the pen's fill colour. Returns false
 * while the file is loading or when it was refused, so the caller draws a plain mark instead.
 */
export function drawIconFile(pen: Pen, path: string, x: number, y: number, r: number, item?: Readonly<Record<string, unknown>> | null): boolean {
  const file = load(path);
  if (file.state !== 'ready') return false;
  const [colour, alpha] = opaque(pen.fillStyle);
  if (file.template !== undefined) {
    // A marker template: drawn once per distinct filling, in its own colours.
    const text = fillTemplate(file.template, item, colour);
    let drawn = file.filled.get(text);
    if (drawn === undefined) {
      if (file.filled.size >= TEMPLATE_FILLINGS) return false;
      file.filled.set(text, null);
      void rasterise(text).then((made) => file.filled.set(text, made)).catch(() => {});
      return false;
    }
    if (!drawn) return false;
    const before = pen.globalAlpha;
    pen.globalAlpha = before * alpha;
    pen.drawImage(drawn as CanvasImageSource, x - r, y - r, 2 * r, 2 * r);
    pen.globalAlpha = before;
    return true;
  }
  if (!file.mask) return false;
  let tint = file.tints.get(colour);
  if (!tint) {
    const made = canvas(MASK_PX);
    const tpen = made?.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
    if (!made || !tpen) return false;
    tpen.drawImage(file.mask, 0, 0);
    tpen.globalCompositeOperation = 'source-in';
    tpen.fillStyle = colour;
    tpen.fillRect(0, 0, MASK_PX, MASK_PX);
    if (file.tints.size > 32) file.tints.clear();
    file.tints.set(colour, (tint = made));
  }
  const before = pen.globalAlpha;
  pen.globalAlpha = before * alpha;
  pen.drawImage(tint as CanvasImageSource, x - r, y - r, 2 * r, 2 * r);
  pen.globalAlpha = before;
  return true;
}
