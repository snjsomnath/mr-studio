import { defineLayer, tableSpace } from '@mrstudio/sdk';
import type { LayerManifest } from '@mrstudio/sdk';

import manifest from '../layer.json';
import { candidates, tableInPicture, visible } from './legend.ts';
import { resolve } from './presets.ts';
import { request } from './request.ts';

interface Params {
  /** A map that comes with MR Studio (`presets.ts`), or `custom` for the address and layers below. */
  map: string;
  /** `wms`, or `arcgis` for an ArcGIS MapServer or ImageServer address (#42). */
  service: string;
  url: string;
  layers: string;
  styles: string;
  source: string;
  /** A source from the Sources manager whose key or login signs the request (#42). */
  signin: string;
  opacity: number;
}

/** What to ask the host for, or nothing while the map is not set up yet. */
function wanted(params: Params) {
  const wanted = resolve(params);
  // An ArcGIS service shows all its layers when none are named; a WMS needs at least one.
  const needsLayers = wanted.service !== 'arcgis';
  if ((!wanted.url.trim() && !wanted.signin?.trim()) || (needsLayers && !wanted.layers.trim())) return null;
  return wanted;
}

/** The picture's own pixels, as the service drew them (no smoothing), to tell which legend rows show. */
function picturePixels(image: ImageBitmap): ImageData | null {
  const canvas =
    typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(image.width, image.height) : Object.assign(document.createElement('canvas'), { width: image.width, height: image.height });
  const g = canvas.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
  if (!g) return null;
  g.imageSmoothingEnabled = false;
  g.drawImage(image, 0, 0);
  return g.getImageData(0, 0, image.width, image.height);
}

export default defineLayer<Params>({
  manifest: manifest as LayerManifest,

  // A slideshow fetches its maps when it opens; the host keeps them for a venue without a connection.
  async prefetch(site, params) {
    const map = wanted(params);
    if (map) await fetch(request(site, map).href).then((response) => response.arrayBuffer());
  },

  async table(ctx) {
    const canvas = ctx.map.addDrawing('wms', { opacity: ctx.params.opacity });
    const space = tableSpace(ctx.site);
    let asked = 0;

    async function load() {
      const mine = ++asked;
      canvas.clear();
      canvas.commit();
      const map = wanted(ctx.params);
      if (!map) {
        ctx.publish({ note: ctx.say('Choose a map, or give the service address (or a sign-in from Sources) and its layers') });
        return;
      }
      const { href, legend: legendHref, bbox, width, height } = request(ctx.site, map);
      ctx.publish({ note: ctx.say('Loading the map…'), source: map.source });
      ctx.legend.set([]);
      // A photo has nothing to explain; any other map may have a legend (#1194), asked alongside.
      const photo = (map.format ?? '').includes('jpeg');
      const legend = photo || !legendHref ? Promise.resolve(null) : fetch(legendHref).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      try {
        const response = await fetch(href);
        if (!response.ok) throw new Error(await response.text());
        const image = await createImageBitmap(await response.blob());
        if (mine !== asked) {
          image.close();
          return;
        }
        // Image pixels are linear in lon/lat, and so are table metres: three corners fix the mapping.
        const at = (px: number, py: number) => space.toTable(bbox[0] + (px / width) * (bbox[2] - bbox[0]), bbox[3] - (py / height) * (bbox[3] - bbox[1]));
        const [ox, oy] = at(0, 0);
        const [rx, ry] = at(image.width, 0);
        const [dx, dy] = at(0, image.height);
        const g = canvas.ctx;
        canvas.clear();
        g.save();
        g.transform((rx - ox) / image.width, (ry - oy) / image.width, (dx - ox) / image.height, (dy - oy) / image.height, ox, oy);
        g.drawImage(image, 0, 0);
        g.restore();
        const pixels = photo ? null : picturePixels(image);
        // The decoded picture is on the canvas now; let go of it at once, not when the page tidies up (#1136).
        image.close();
        canvas.commit();
        ctx.publish({ note: '', source: map.source });
        const rows = candidates(await legend);
        if (mine === asked && pixels && rows.length > 0) ctx.legend.set(visible(rows, pixels, tableInPicture(ctx.site, bbox, pixels.width, pixels.height)));
      } catch (error) {
        if (mine === asked) ctx.publish({ note: ctx.say('The map could not be loaded: {reason}', { reason: (error as Error).message.slice(0, 200) }) });
      }
    }

    ctx.onCleanup(() => void asked++);
    await load();

    return {
      update(changed) {
        if (changed.includes('opacity')) canvas.setOpacity(ctx.params.opacity);
        if (changed.some((key) => key === 'map' || key === 'service' || key === 'url' || key === 'layers' || key === 'styles' || key === 'signin')) void load();
      },
    };
  },
});
