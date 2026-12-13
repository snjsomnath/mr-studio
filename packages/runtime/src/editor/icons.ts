/**
 * The editor's icons: 24 unit line drawings, shown at 16 px in panels and 20 px
 * on the ribbon's large buttons. A layer names its icon in `layer.json`; names
 * this set does not have fall back to `layers`.
 */
import { PATHS } from '@mrstudio/sdk/src/draw/icon-paths.ts';

/** Icons an author can give a layer's button. */
export const LAYER_ICONS = ['sun', 'wind', 'droplet', 'route', 'footprints', 'tram', 'car', 'tree', 'lightbulb', 'images', 'pencil', 'map', 'magnifier', 'spotlight', 'swipe', 'blocks', 'layers', 'home', 'eye', 'play'];

const NS = 'http://www.w3.org/2000/svg';

/** An icon by name, `size` px square, drawn in the current text colour. */
export function icon(name: string | undefined, size = 16): SVGSVGElement {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.5');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(NS, 'path');
  path.setAttribute('d', PATHS[name ?? ''] ?? PATHS.layers!);
  svg.append(path);
  return svg;
}
