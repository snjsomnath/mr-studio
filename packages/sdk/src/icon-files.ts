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

/** Fetches, checks and draws a file once; until it is ready, or when it is refused, there is none. */
function load(path: string): IconFile {
  let file = files.get(path);
  if (file) return file;
  file = { state: 'loading', tints: new Map() };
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
      const url = URL.createObjectURL(new Blob([text], { type: 'image/svg+xml' }));
      try {
        const image = new Image(MASK_PX, MASK_PX);
        image.src = url;
        await image.decode();
        const mask = canvas(MASK_PX);
        const pen = mask?.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
        if (!mask || !pen) return refuse('there is no canvas to draw it in');
        // Fitted into the square, keeping its proportions.
        const w = image.naturalWidth || MASK_PX;
        const h = image.naturalHeight || MASK_PX;
        const k = MASK_PX / Math.max(w, h);
        pen.drawImage(image, (MASK_PX - w * k) / 2, (MASK_PX - h * k) / 2, w * k, h * k);
        entry.mask = mask;
        entry.state = 'ready';
      } finally {
        URL.revokeObjectURL(url);
      }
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
export function drawIconFile(pen: Pen, path: string, x: number, y: number, r: number): boolean {
  const file = load(path);
  if (file.state !== 'ready' || !file.mask) return false;
  const [colour, alpha] = opaque(pen.fillStyle);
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
