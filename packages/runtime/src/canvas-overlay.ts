import type { CanvasOverlay, SiteInfo } from '@mrstudio/sdk';
import type { Map as MapLibreMap } from 'maplibre-gl';

/**
 * A 2D canvas over the table view. It follows the map, so whatever fits or
 * calibrates the map also places the drawing. Layers draw in CSS pixels.
 */
export class MapCanvasOverlay implements CanvasOverlay {
  readonly context: CanvasRenderingContext2D;
  width = 0;
  height = 0;
  pixelsPerMetre = 1;
  revision = 0;

  private canvas: HTMLCanvasElement;
  private map: MapLibreMap;
  private container: HTMLElement;
  private site: SiteInfo;
  private observer: ResizeObserver;
  private onMove = () => this.measure(false);
  private opacity = 1;
  private gain = 1;
  /** While a projector calibration drapes the map on the model (#1002): the map layer that shows this canvas. */
  private draped: { id: string; copy: HTMLCanvasElement; place: () => void; compose: () => void } | null = null;

  constructor(map: MapLibreMap, container: HTMLElement, id: string, site: SiteInfo, style?: { opacity?: number; top?: boolean }) {
    this.map = map;
    this.container = container;
    this.site = site;
    this.canvas = document.createElement('canvas');
    this.canvas.dataset.overlay = id;
    this.canvas.setAttribute('aria-hidden', 'true');
    // A `top` canvas sits over every other layer canvas, whatever order they were made in.
    this.canvas.style.cssText = `position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:${style?.top ? 3 : 2}`;
    if (style?.opacity !== undefined) this.setOpacity(style.opacity);
    this.context = this.canvas.getContext('2d')!;
    container.append(this.canvas);
    this.observer = new ResizeObserver(() => this.measure(true));
    this.observer.observe(container);
    map.on('move', this.onMove);
    this.measure(true);
  }

  /** The canvas itself, for the runtime to clip (#287). Not part of the layer API. */
  get element(): HTMLCanvasElement {
    return this.canvas;
  }

  project(lonLat: readonly number[]): [number, number] {
    const point = this.map.project([lonLat[0]!, lonLat[1]!]);
    return [point.x, point.y];
  }

  clear(): void {
    this.context.clearRect(0, 0, this.width, this.height);
  }

  setOpacity(opacity: number): void {
    this.opacity = opacity;
    this.canvas.style.opacity = String(opacity * this.gain);
    if (this.draped && this.map.getLayer(this.draped.id)) this.map.setPaintProperty(this.draped.id, 'raster-opacity', Math.min(1, Math.max(0, opacity * this.gain)));
  }

  /**
   * Shows the canvas inside the map rather than over the page, or back over the page (#1002).
   * Through a projector calibration the map is draped on the twin and seen through the solved
   * projector camera, so it lands on the roofs and slopes. A page canvas only follows the
   * calibration on a flat ground plane, so on a hilly site (Chalmers) rings, rays and paths
   * landed beside the buildings they meet. `add` puts the map layer in the layer's place.
   * Not part of the layer API.
   */
  drape(on: boolean, add?: (layer: { id: string; type: 'raster'; source: string; paint: Record<string, number> }) => void): void {
    if (on === !!this.draped) return;
    if (!on) {
      const { id, place, compose } = this.draped!;
      this.map.off('move', place);
      this.map.off('resize', place);
      this.map.off('render', compose);
      if (this.map.getLayer(id)) this.map.removeLayer(id);
      if (this.map.getSource(id)) this.map.removeSource(id);
      this.draped = null;
      this.canvas.style.visibility = '';
      this.map.triggerRepaint();
      return;
    }
    const id = `drape:${this.canvas.dataset.overlay ?? 'canvas'}`;
    // The map reads a copy, clipped as the page canvas would be (a reveal, an X-ray); the page
    // canvas itself stays hidden but keeps its pixels, which picking reads.
    const copy = document.createElement('canvas');
    const g = copy.getContext('2d')!;
    const compose = () => {
      if (copy.width !== this.canvas.width || copy.height !== this.canvas.height) [copy.width, copy.height] = [this.canvas.width, this.canvas.height];
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, copy.width, copy.height);
      const clip = clipPolygon(this.canvas.style.clipPath);
      if (clip === 'none') return;
      if (clip) {
        const ratio = this.canvas.width / Math.max(1, this.width);
        g.beginPath();
        clip.forEach(([x, y], i) => (i ? g.lineTo(x * ratio, y * ratio) : g.moveTo(x * ratio, y * ratio)));
        g.closePath();
        g.save();
        g.clip();
        g.drawImage(this.canvas, 0, 0);
        g.restore();
      } else g.drawImage(this.canvas, 0, 0);
    };
    // The canvas covers the map's box: its corners are wherever the map shows those pixels.
    const corners = (): [[number, number], [number, number], [number, number], [number, number]] => {
      const w = this.width;
      const h = this.height;
      return ([[0, 0], [w, 0], [w, h], [0, h]] as const).map(([x, y]) => {
        const at = this.map.unproject([x, y]);
        return [at.lng, at.lat] as [number, number];
      }) as [[number, number], [number, number], [number, number], [number, number]];
    };
    const place = () => (this.map.getSource(id) as { setCoordinates?: (c: number[][]) => void } | undefined)?.setCoordinates?.(corners());
    compose();
    this.map.addSource(id, { type: 'canvas', canvas: copy, coordinates: corners(), animate: true } as never);
    const layer = { id, type: 'raster' as const, source: id, paint: { 'raster-opacity': Math.min(1, Math.max(0, this.opacity * this.gain)), 'raster-fade-duration': 0 } };
    if (add) add(layer);
    else this.map.addLayer(layer as never);
    this.map.on('move', place);
    this.map.on('resize', place);
    this.map.on('render', compose);
    this.draped = { id, copy, place, compose };
    this.canvas.style.visibility = 'hidden';
  }

  /** Whether the canvas is shown inside the map (#1002). */
  get isDraped(): boolean {
    return this.draped !== null;
  }

  /** The layer's intensity, set by the runtime from host state: below 1 fades. Not part of the layer API. */
  setGain(gain: number): void {
    this.gain = Math.min(1, Math.max(0, gain));
    this.setOpacity(this.opacity);
  }

  remove(): void {
    this.drape(false);
    this.observer.disconnect();
    this.map.off('move', this.onMove);
    this.canvas.remove();
  }

  /** Matches the backing store to the container and works out the scale. */
  private measure(resized: boolean): void {
    if (resized) {
      const ratio = window.devicePixelRatio || 1;
      this.width = Math.max(1, this.container.clientWidth);
      this.height = Math.max(1, this.container.clientHeight);
      this.canvas.width = Math.round(this.width * ratio);
      this.canvas.height = Math.round(this.height * ratio);
      this.context.setTransform(ratio, 0, 0, ratio, 0, 0);
    } else {
      this.clear();
    }
    const [left, right] = [this.project(this.site.corners[0]), this.project(this.site.corners[1])];
    this.pixelsPerMetre = Math.hypot(right[0] - left[0], right[1] - left[1]) / this.site.extent.width_m || 1;
    this.revision++;
  }
}

/** The points of a `polygon(Xpx Ypx, …)` clip path in CSS pixels; 'none' for the hide-all clip, null for no clip. */
export function clipPolygon(clipPath: string): [number, number][] | 'none' | null {
  if (!clipPath || !clipPath.startsWith('polygon(')) return null;
  const points = clipPath
    .slice(8, -1)
    .split(',')
    .map((pair) => pair.trim().split(/\s+/).map((v) => Number.parseFloat(v)) as [number, number]);
  if (!points.every((p) => p.length === 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]))) return null;
  // The runtime hides a layer with a polygon of three points at the corner.
  return points.every(([x, y]) => x === 0 && y === 0) ? 'none' : points;
}
