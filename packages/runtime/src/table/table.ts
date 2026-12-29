import { revealPath, revealPolygon, sameReveal, tableFrame, tableMmPx, lonLatToTable } from '@mrstudio/sdk';
import type { CanvasOverlay, DrawingOverlay, Colormap, FieldOverlay, FieldOverlayStyle, FlowOverlay, FlowOverlayStyle, MapHandle, ModelHandle, PictureOverlay, PixelRect, RevealShape, Shape, ShapeOverlay, SiteInfo, SpriteImage, SpriteOverlay, SpriteStyle, StrokeOverlay, TablePicture, TablePointer, DisplayQuality } from '@mrstudio/sdk';
import maplibregl, { SMOOTH_CANVAS } from '../shared/maplibre';

type DetailRenderer = (g: CanvasRenderingContext2D, scale: number) => void;
import type { StyleSpecification } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';

import { MapCanvasOverlay } from './overlays/canvas-overlay.ts';
import { MapFieldOverlay } from './overlays/field-overlay.ts';
import { MapFlowOverlay } from './overlays/flow-overlay.ts';
import { MapSpriteOverlay } from './overlays/sprite-overlay.ts';
import { MapStrokeOverlay } from './overlays/stroke-overlay.ts';
import { MapPictureOverlay } from './overlays/picture-overlay.ts';
import { ModelView } from '../model/view.ts';
import { drawOpening, drawOpeningBorder, PHASES } from '../present/opening/opening.ts';
import type { Opening } from '../present/opening/opening.ts';
import { pixelRatio } from './quality.ts';
import { tablePointer } from './table-pointer.ts';

const EARTH_CIRCUMFERENCE_M = 40_075_016.686;
/** Width in pixels of a layer's canvas unless it asks for another. */
const CANVAS_WIDTH = 2048;
/** How wide the build's canvas is when it is draped on a calibrated model (#997), in pixels. */
const OPENING_CANVAS_WIDTH = 2048;
/** Each scene layer has an invisible marker in the map's stack; what the layer draws goes just below it. */
const slot = (instance: string) => `slot:${instance}`;

/**
 * The table view: a map locked to the site. Without a calibration the extent
 * fills the container, so on a correctly shaped window one site metre is the
 * same number of pixels in both directions. On the projected table, the site's
 * calibration decides the view instead, so the image lands on the physical model.
 */
export class TableView {
  readonly ready: Promise<void>;
  /** The model surface, once `attachModel` has loaded the twin. Null on a host or a device without one. */
  model: ModelView | null = null;
  private map: maplibregl.Map;
  readonly site: SiteInfo;
  readonly container: HTMLElement;
  /** Map layer ids each scene layer has added, in the order it added them. */
  private owned = new Map<string, string[]>();
  private calibrated: boolean;
  /** What each layer has drawn, so its intensity can be applied to all of it. */
  private drawn = new Map<string, Drawn>();
  /** Layers whose drawing is clipped to a revealing layer's shape (#287): the members of a Magnifier's or a Reveal line's reveal. */
  private clippable = new Set<string>();
  /** The shape each clipped layer shows through; absent shows everything. */
  private clips = new Map<string, RevealShape>();
  /** The layers each revealing layer shows through its shape, by the revealing layer. */
  private revealed = new Map<string, readonly string[]>();
  /** Drawings a revealing layer puts under the layers it reveals (an X-ray's cover), by the revealing layer. */
  private under = new Map<string, Set<string>>();
  /**
   * A shape moved, or a drawing changed while something is revealed, during this frame of the
   * layers (#915): the map draws now, in the same frame as the glass on its page canvas, so what
   * it reveals stays under it however fast it moves.
   */
  private redrawWanted = false;
  /** Layers that draw a sharp picture for a magnifier (#351), and the scene's order to stack them in. */
  private details = new Map<string, DetailRenderer>();
  /** What layers ask of the ambient glow (#476), in the order they asked, the most recent last. */
  private glowWishes = new Map<string, 'off' | string>();
  private order: string[] = [];
  /** How many pointer listeners each layer has, so a click meant for a layer's own tool is left to it. */
  private listening = new Map<string, number>();
  private detailCanvas: HTMLCanvasElement | null = null;
  /** While the opening zoom plays: where the model will be when it lands, and the timer that starts it. */
  private intro: { footprint: [number, number][]; timer: number; resized: boolean } | null = null;

  /**
   * The plan lane of the table's output stage (#1042): page content in plan pixels, the flat map's
   * own pixels with the table at rest, carried as a whole by the projector's homography onto the
   * table top. The strips and the glow in the margins, the opening's border light and notices go
   * here, never straight on the surface. See `placeOutput` and docs/contracts/output.md.
   */
  readonly plan: HTMLElement;

  /** `calibrated` applies the site's table calibration, when it has one. */
  constructor(container: HTMLElement, site: SiteInfo, calibrated = false) {
    this.site = site;
    this.container = container;
    this.calibrated = calibrated;
    const blank: StyleSpecification = {
      version: 8,
      sources: {},
      layers: [],
    };
    // The background is the surface's own, so the map stays clear where it draws nothing and the twin can show through.
    container.style.backgroundColor = site.basemap.background;
    this.map = new maplibregl.Map({
      container,
      style: site.basemap.style ?? blank,
      ...this.view(),
      interactive: false,
      attributionControl: false,
      fadeDuration: 0,
    });
    new ResizeObserver(() => {
      this.fit();
      this.reclipElements();
    }).observe(container);
    this.map.on('move', this.reclipElements);
    this.plan = document.createElement('div');
    this.plan.className = 'table-plan';
    this.plan.setAttribute('aria-hidden', 'true');
    container.append(this.plan);
    this.ready = new Promise((resolve) => {
      void this.map.once('load', () => resolve());
    });
  }

  /** What a scene layer may draw. Ids are namespaced by the layer, and everything lands in its slot. */
  handle(instance: string, track: (cleanup: () => void) => void): MapHandle {
    const map = this.map;
    const drawn = this.drawnBy(instance);
    const add = (id: string, layer: maplibregl.AddLayerObject) => {
      this.ensureSlot(instance);
      map.addLayer(layer, slot(instance));
      this.owned.get(instance)!.push(id);
    };
    const forget = (id: string) => {
      const owned = this.owned.get(instance);
      if (owned) owned.splice(owned.indexOf(id) >>> 0, 1);
    };
    // Sprites, pictures and strokes: marks a reveal cuts and the layer's intensity fades.
    const mark = <O extends MapSpriteOverlay | MapPictureOverlay | MapStrokeOverlay>(overlay: O): O => {
      const name = overlay.id;
      add(name, overlay);
      overlay.setGain(this.shown(instance, drawn));
      overlay.setClip(this.clips.get(instance) ?? null);
      drawn.cut.add(overlay);
      drawn.overlays.add(overlay);
      drawn.marks.add(overlay);
      track(() => {
        drawn.overlays.delete(overlay);
        drawn.marks.delete(overlay);
        drawn.cut.delete(overlay);
        overlay.remove();
        forget(name);
      });
      return overlay;
    };
    return {
      addField: (name: string, style: FieldOverlayStyle & { colormap: Colormap }): FieldOverlay => {
        const id = `field:${instance}:${name}`;
        const overlay = new MapFieldOverlay(map, id, this.site, style);
        add(id, overlay);
        overlay.setGain(this.shown(instance, drawn));
        overlay.setClip(this.clips.get(instance) ?? null);
        drawn.overlays.add(overlay);
        drawn.fields.add(overlay);
        track(() => {
          drawn.fields.delete(overlay);
          drawn.overlays.delete(overlay);
          overlay.remove();
          forget(id);
        });
        return overlay;
      },
      addDrawing: (name: string, options = {}): DrawingOverlay => this.drawing(instance, name, options, { add, forget, track }),
      addCanvas: (id: string, style?: { opacity?: number; top?: boolean }): CanvasOverlay => {
        const overlay = new MapCanvasOverlay(this.map, this.container, `canvas:${instance}:${id}`, this.site, style);
        overlay.setGain(this.shown(instance, drawn));
        drawn.overlays.add(overlay);
        drawn.clipped.add(overlay.element);
        drawn.surfaces.add(overlay.element);
        this.clipElement(instance, overlay.element);
        // Through a calibration the canvas is shown inside the map, so it is draped on the model
        // with it (#1002); otherwise it stays over the page.
        const drapeIn = (layer: { id: string; type: 'raster'; source: string; paint: Record<string, number> }) => add(layer.id, layer as maplibregl.AddLayerObject);
        this.drapeable.set(overlay, drapeIn);
        if (this.model?.calibrated) overlay.drape(true, drapeIn);
        track(() => {
          this.drapeable.delete(overlay);
          drawn.overlays.delete(overlay);
          drawn.surfaces.delete(overlay.element);
          drawn.clipped.delete(overlay.element);
          overlay.remove();
          forget(`drape:canvas:${instance}:${id}`);
        });
        return overlay;
      },
      addFlow: (id: string, style: FlowOverlayStyle & { colormap: Colormap }): FlowOverlay => {
        const overlay = new MapFlowOverlay(this.map, `flow:${instance}:${id}`, this.site, style);
        add(`flow:${instance}:${id}`, overlay);
        overlay.setGain(this.shown(instance, drawn));
        drawn.overlays.add(overlay);
        drawn.flows.add(overlay);
        track(() => {
          drawn.overlays.delete(overlay);
          drawn.flows.delete(overlay);
          overlay.remove();
          forget(`flow:${instance}:${id}`);
        });
        return overlay;
      },
      addSprites: (id: string, images: SpriteImage[], style?: SpriteStyle): SpriteOverlay => mark(new MapSpriteOverlay(this.map, `sprites:${instance}:${id}`, this.site, images, style)),
      addPictures: (id: string, style?: { opacity?: number }): PictureOverlay => mark(new MapPictureOverlay(this.map, `pictures:${instance}:${id}`, this.site, style)),
      addStrokes: (id: string, style?: { opacity?: number }): StrokeOverlay => mark(new MapStrokeOverlay(this.map, `strokes:${instance}:${id}`, this.site, style)),
      addPicture: (): TablePicture => {
        const picture = this.picture(instance);
        track(() => picture.remove());
        return picture;
      },
      addDetail: (render: DetailRenderer): void => {
        this.details.set(instance, render);
        track(() => {
          if (this.details.get(instance) === render) this.details.delete(instance);
        });
      },
      detail: (centre: [number, number], radius_m: number, size: number) => this.detail(instance, centre, radius_m, size),
      setGlow: (glow: 'off' | string | null): void => {
        this.glowWishes.delete(instance);
        if (glow) this.glowWishes.set(instance, glow);
      },
      addShapes: (name: string, style?: { opacity?: number }): ShapeOverlay => {
        const overlay = this.shapes(`shapes:${instance}:${name}`, style?.opacity ?? 1, add, forget, this.shown(instance, drawn));
        drawn.overlays.add(overlay);
        track(() => {
          drawn.overlays.delete(overlay);
          overlay.remove();
        });
        return overlay;
      },
    };
  }

  /** A canvas in table metres, drawn in the layer's slot and uploaded only on commit. */
  private drawing(instance: string, name: string, options: NonNullable<Parameters<MapHandle['addDrawing']>[1]>, kit: { add: (id: string, layer: maplibregl.AddLayerObject) => void; forget: (id: string) => void; track: (cleanup: () => void) => void }): DrawingOverlay {
    const { add, forget, track } = kit;
    const map = this.map;
    const drawn = this.drawnBy(instance);
      const id = `drawing:${instance}:${name}`;
      const { width_m, height_m } = this.site.extent;
      const element = document.createElement('canvas');
      element.width = Math.round(options.resolution ?? CANVAS_WIDTH);
      element.height = Math.max(1, Math.round((element.width * height_m) / width_m));
      const scale = element.width / width_m;
      const ctx = element.getContext('2d')!;
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      // An item of a revealing layer draws on its own canvas; what the map shows is that canvas
      // clipped to the shape, made again on every commit and every change of the shape.
      let shown = element;
      if (this.clippable.has(instance)) {
        shown = document.createElement('canvas');
        shown.width = element.width;
        shown.height = element.height;
        const out = shown.getContext('2d')!;
        const compose = () => {
          const clip = this.clips.get(instance);
          out.setTransform(1, 0, 0, 1, 0, 0);
          out.clearRect(0, 0, shown.width, shown.height);
          if (clip?.kind === 'none') return;
          out.save();
          if (clip) {
            out.setTransform(scale, 0, 0, scale, 0, 0);
            revealPath(out, clip, width_m, height_m);
            out.clip();
            out.setTransform(1, 0, 0, 1, 0, 0);
          }
          out.drawImage(element, 0, 0);
          out.restore();
        };
        compose();
        const reclip = () => {
          compose();
          const source = map.getSource(id) as maplibregl.CanvasSource | undefined;
          source?.play();
          source?.pause();
          map.triggerRepaint();
        };
        drawn.reclip.add(reclip);
        track(() => drawn.reclip.delete(reclip));
        drawn.compose.set(id, compose);
        track(() => drawn.compose.delete(id));
      }
      drawn.pictures.set(shown, scale);
      track(() => drawn.pictures.delete(shown));
      // The canvas is uploaded only on commit, so a static layer costs nothing per frame. Shown
      // smaller than drawn, it is blended down rather than read every other pixel (#922).
      map.addSource(id, { type: SMOOTH_CANVAS, canvas: shown, coordinates: this.site.corners, animate: false } as unknown as maplibregl.CanvasSourceSpecification);
      // The layer's own opacity, which its intensity scales.
      drawn.canvases.set(id, options.opacity ?? 1);
      add(id, { id, type: 'raster', source: id, paint: { 'raster-opacity': canvasOpacity(options.opacity ?? 1, this.shown(instance, drawn)), 'raster-fade-duration': 0 } });
      if (options.under) {
        const under = this.under.get(instance) ?? new Set();
        this.under.set(instance, under.add(id));
        this.placeUnder();
      }
      let removed = false;
      const remove = () => {
        if (removed) return;
        removed = true;
        this.under.get(instance)?.delete(id);
        drawn.canvases.delete(id);
        if (map.getLayer(id)) map.removeLayer(id);
        if (map.getSource(id)) map.removeSource(id);
        forget(id);
      };
      track(remove);
      return {
        ctx,
        width: width_m,
        height: height_m,
        scale,
        clear: () => ctx.clearRect(0, 0, width_m, height_m),
        commit: () => {
          if (removed) return;
          if (this.clippable.size) this.redrawWanted = true;
          drawn.compose.get(id)?.();
          const source = map.getSource(id) as maplibregl.CanvasSource | undefined;
          // Playing and pausing makes the source read the canvas once.
          source?.play();
          source?.pause();
          map.triggerRepaint();
        },
        setOpacity: (opacity) => {
          if (removed) return;
          drawn.canvases.set(id, opacity);
          map.setPaintProperty(id, 'raster-opacity', canvasOpacity(opacity, this.shown(instance, drawn)));
        },
        remove,
      };
  }

  /** Points, lines and areas as one GeoJSON source, drawn in the layer's slot. */
  private shapes(
    source: string,
    opacity: number,
    add: (id: string, layer: maplibregl.AddLayerObject) => void,
    forget: (id: string) => void,
    intensity: number,
  ): ShapeOverlay & { setGain(gain: number): void } {
    const map = this.map;
    const colour = ['coalesce', ['get', 'colour'], '#ffffff'] as unknown as string;
    map.addSource(source, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    const is = (type: string) => ['==', ['geometry-type'], type] as maplibregl.FilterSpecification;
    add(`${source}:fill`, { id: `${source}:fill`, type: 'fill', source, filter: is('Polygon'), paint: { 'fill-color': colour } });
    add(`${source}:line`, {
      id: `${source}:line`,
      type: 'line',
      source,
      filter: ['!=', ['geometry-type'], 'Point'],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': colour, 'line-width': ['*', 4, ['coalesce', ['get', 'weight'], 1]] as unknown as number },
    });
    add(`${source}:point`, {
      id: `${source}:point`,
      type: 'circle',
      source,
      filter: is('Point'),
      paint: { 'circle-color': colour, 'circle-radius': 9, 'circle-stroke-color': '#000000', 'circle-stroke-width': 2 },
    });
    let base = opacity;
    let gain = Math.min(1, Math.max(0, intensity));
    const setOpacity = (raw: number) => {
      base = raw;
      const value = raw * gain;
      map.setPaintProperty(`${source}:fill`, 'fill-opacity', 0.25 * value);
      map.setPaintProperty(`${source}:line`, 'line-opacity', value);
      map.setPaintProperty(`${source}:point`, 'circle-opacity', value);
      map.setPaintProperty(`${source}:point`, 'circle-stroke-opacity', value);
    };
    setOpacity(opacity);
    let removed = false;
    return {
      set: (shapes: Shape[]) => {
        if (removed) return;
        void (map.getSource(source) as maplibregl.GeoJSONSource).setData({
          type: 'FeatureCollection',
          features: shapes.map((shape) => ({
            type: 'Feature',
            geometry: shape.geometry,
            properties: { ...(shape.colour ? { colour: shape.colour } : {}), ...(shape.weight ? { weight: Math.min(3, Math.max(0.25, shape.weight)) } : {}) },
          })),
        });
      },
      setOpacity: (value: number) => !removed && setOpacity(value),
      setGain: (value: number) => {
        gain = Math.min(1, Math.max(0, value));
        if (!removed) setOpacity(base);
      },
      remove: () => {
        if (removed) return;
        removed = true;
        for (const kind of ['fill', 'line', 'point']) {
          map.removeLayer(`${source}:${kind}`);
          forget(`${source}:${kind}`);
        }
        map.removeSource(source);
      },
    };
  }

  /** Pointer input on the table surface for one layer. */
  /** A canvas above every layer, for what the runtime itself draws (the attention cue). */
  topCanvas(id: string): CanvasOverlay {
    const overlay = new MapCanvasOverlay(this.map, this.container, id, this.site);
    return overlay;
  }

  pointer(track: (cleanup: () => void) => void, instance?: string): TablePointer {
    const pointer = tablePointer(this.container, (x, y) => this.locate(x, y), track);
    if (!instance) return pointer;
    return {
      on: (callback) => {
        this.listening.set(instance, (this.listening.get(instance) ?? 0) + 1);
        track(() => {
          const left = (this.listening.get(instance) ?? 1) - 1;
          if (left > 0) this.listening.set(instance, left);
          else this.listening.delete(instance);
        });
        pointer.on(callback);
      },
    };
  }

  /**
   * What a point of the surface (CSS pixels from its top left corner) points at on the map: the
   * map's own pixel there, table metres and WGS84. Read from the map, so it agrees with what
   * layers drew through it at any zoom (the opening, a flat table calibration). Through a
   * projector calibration the point is followed through the projector onto the model first
   * (#1231): the projected picture is warped, so the surface pixel is not the map pixel.
   */
  locate(x: number, y: number): { px: [number, number]; point: [number, number]; lonLat: [number, number] } | null {
    const px: [number, number] | null = this.model ? this.model.mapPixelAt(x, y) : [x, y];
    if (!px || !Number.isFinite(px[0]) || !Number.isFinite(px[1])) return null;
    const at = this.map.unproject(px);
    const lonLat: [number, number] = [at.lng, at.lat];
    return { px, point: tableFrame(this.site).toTable(lonLat), lonLat };
  }

  /** Whether a layer reads mouse clicks on the map itself (CoolPaths' ends, Sunlight's spot), so a click there is its input. */
  listens(instance: string): boolean {
    return this.listening.has(instance);
  }

  /**
   * The layers that drew something under a point of the page (#425), topmost first: a mark on a
   * canvas or drawing, a shape, a map feature, or a field. Within `slop` CSS pixels, so a thin
   * line is easy to hit. The 3D model is not counted.
   */
  hits(clientX: number, clientY: number, slop = 4): string[] {
    const rect = this.container.getBoundingClientRect();
    if (clientX < rect.left || clientY < rect.top || clientX > rect.right || clientY > rect.bottom) return [];
    // What is under the point on the map: its pixel there (the layers' canvases and map
    // features are in map pixels) and table metres, through the calibration when there is one.
    const at = this.locate(clientX - rect.left, clientY - rect.top);
    if (!at) return [];
    const [x, y] = at.px;
    const metres = at.point;
    // Map pixels per table metre here, for the slop in metres.
    const frame = tableFrame(this.site);
    const step = this.map.project(frame.toLonLat([metres[0] + 1, metres[1]]));
    const fit = { scale: Math.max(1e-6, Math.hypot(step.x - x, step.y - y)) };
    const out: string[] = [];
    const box: [maplibregl.PointLike, maplibregl.PointLike] = [
      [x - slop, y - slop],
      [x + slop, y + slop],
    ];
    for (const instance of [...this.order].reverse()) {
      const drawn = this.drawn.get(instance);
      if (!drawn || drawn.intensity <= 0 || this.clips.get(instance)?.kind === 'none') continue;
      let hit = false;
      for (const canvas of drawn.surfaces) {
        if (hit) break;
        const ratio = canvas.width / Math.max(1, canvas.clientWidth || rect.width);
        hit = inked(canvas, x * ratio, y * ratio, slop * ratio);
      }
      for (const [canvas, scale] of drawn.pictures) {
        if (hit) break;
        hit = inked(canvas, metres[0] * scale, metres[1] * scale, (slop / fit.scale) * scale);
      }
      for (const mark of drawn.marks) {
        if (hit) break;
        hit = mark.hit(metres[0], metres[1], slop / fit.scale);
      }
      if (!hit) {
        const vector = (this.owned.get(instance) ?? []).filter((id) => VECTOR.has(this.map.getLayer(id)?.type ?? ''));
        hit = vector.length > 0 && this.map.queryRenderedFeatures(box, { layers: vector }).length > 0;
      }
      // A field or a flow covers the table, so it counts for the layer only where nothing above it was hit.
      if (!hit && drawn.fields.size + drawn.flows.size > 0 && metres[0] >= 0 && metres[1] >= 0 && metres[0] <= this.site.extent.width_m && metres[1] <= this.site.extent.height_m) hit = true;
      if (hit) out.push(instance);
    }
    return out;
  }

  /** Applies a layer's intensity (0 to 2) to everything it has drawn and will draw. */
  /** The editor's solo (#1029): only these instances show, the rest at `rest` of their strength; null shows everything. */
  solo(instances: ReadonlySet<string> | null, rest = 0): void {
    this.soloed = instances ? { instances, rest } : null;
    for (const [id, drawn] of this.drawn) this.applyGains(id, drawn);
  }

  private soloed: { instances: ReadonlySet<string>; rest: number } | null = null;

  setIntensity(instance: string, intensity: number): void {
    const drawn = this.drawnBy(instance);
    drawn.intensity = intensity;
    this.applyGains(instance, drawn);
  }

  /**
   * Puts a layer's intensity on each thing it has drawn. While the opening fade brings the layer
   * in, each part has its own share of it: the first part a layer drew comes first, the next a
   * moment later, so the base map's ground, water, streets and buildings appear one after another.
   */
  private applyGains(instance: string, drawn: Drawn): void {
    let part = 0;
    for (const overlay of drawn.overlays) overlay.setGain(this.shown(instance, drawn, part++));
    for (const [id, opacity] of drawn.canvases) this.map.setPaintProperty(id, 'raster-opacity', canvasOpacity(opacity, this.shown(instance, drawn, part++)));
    this.model?.setIntensity(instance, this.shown(instance, drawn, 0));
  }

  /**
   * A layer's intensity as its part number `part` shows it: lower while the opening fade brings
   * the layer in. Without `part`, the part the layer draws next.
   */
  private shown(instance: string, drawn: Drawn, part = drawn.overlays.size + drawn.canvases.size): number {
    const solo = this.soloed && !this.soloed.instances.has(instance) ? this.soloed.rest : 1;
    const fade = this.fading;
    if (!fade) return drawn.intensity * solo;
    const rank = fade.ranks.get(instance);
    if (rank === undefined) return drawn.intensity * solo;
    const progress = (performance.now() - fade.start - fade.hold - rank * FADE_LAYER_GAP_MS) / FADE_LAYER_MS;
    return drawn.intensity * solo * partShare(progress, part);
  }

  private drawnBy(instance: string) {
    let drawn = this.drawn.get(instance);
    if (!drawn) this.drawn.set(instance, (drawn = { overlays: new Set(), pictures: new Map(), surfaces: new Set(), canvases: new Map(), intensity: 1, clipped: new Set(), fields: new Set(), flows: new Set(), marks: new Set(), cut: new Set(), reclip: new Set(), compose: new Map() }));
    return drawn;
  }

  /**
   * Makes a layer clippable by a revealing layer's shape (#287): call before it starts, so its
   * drawings get a canvas of their own to clip. Until a shape arrives it shows nowhere.
   */
  setClippable(instance: string, clippable: boolean): void {
    if (clippable) {
      this.clippable.add(instance);
      if (!this.clips.has(instance)) this.clips.set(instance, { kind: 'none' });
    } else {
      this.clippable.delete(instance);
      this.setClip(instance, null);
    }
  }

  /** Shows what a layer draws only inside `shape` (table metres); null shows all of it. */
  setClip(instance: string, shape: RevealShape | null): void {
    const before = this.clips.get(instance) ?? null;
    if (sameReveal(before, shape)) return;
    if (shape) this.clips.set(instance, shape);
    else this.clips.delete(instance);
    const drawn = this.drawn.get(instance);
    if (!drawn) return;
    if (drawn.reclip.size || drawn.fields.size || drawn.cut.size) this.redrawWanted = true;
    for (const reclip of drawn.reclip) reclip();
    for (const field of drawn.fields) field.setClip(shape);
    for (const overlay of drawn.cut) overlay.setClip(shape);
    for (const element of drawn.clipped) this.clipElement(instance, element);
  }

  /**
   * Called after every layer's frame: if a reveal moved, the map draws at once rather than on
   * its own next frame, which may come after this one is on screen (#915). It replaces the
   * map's pending frame, so it adds no drawing when the map would have drawn anyway.
   */
  endFrame(): void {
    if (!this.redrawWanted) return;
    this.redrawWanted = false;
    this.map.redraw();
  }

  /** Clips a layer canvas to its layer's shape, as a CSS polygon in the view's pixels. */
  private clipElement(instance: string, element: HTMLElement): void {
    const shape = this.clips.get(instance);
    if (!shape) {
      element.style.clipPath = '';
      return;
    }
    if (shape.kind === 'none') {
      element.style.clipPath = 'polygon(0 0, 0 0, 0 0)';
      return;
    }
    const frame = this.frame ?? (this.frame = tableFrame(this.site));
    const points = revealPolygon(shape, frame.width, frame.height).map((p) => {
      const at = this.map.project(frame.toLonLat(p));
      return `${at.x.toFixed(1)}px ${at.y.toFixed(1)}px`;
    });
    element.style.clipPath = `polygon(${points.join(', ')})`;
  }

  private frame: ReturnType<typeof tableFrame> | null = null;
  /** Layer canvases that go inside the map while a calibration drapes it (#1002), with how each adds its map layer. */
  private drapeable = new Map<MapCanvasOverlay, (layer: { id: string; type: 'raster'; source: string; paint: Record<string, number> }) => void>();

  /** The view moved or resized: page elements of clipped layers are clipped again. */
  private reclipElements = (): void => {
    for (const [instance, drawn] of this.drawn) if (this.clips.has(instance)) for (const element of drawn.clipped) this.clipElement(instance, element);
  };

  /**
   * A copy of what the table shows inside a rectangle, for a magnifier (#287): the map with every
   * canvas over it, except those of the layer asking. Copied as the map draws, since a WebGL
   * picture is only readable during its frame.
   */
  private picture(instance: string): TablePicture {
    const { map, container } = this;
    const canvas = document.createElement('canvas');
    const g = canvas.getContext('2d')!;
    let wanted: PixelRect | null = null;
    let removed = false;
    const picture = {
      canvas,
      taken: null as PixelRect | null,
      revision: 0,
      want(rect: PixelRect) {
        if (removed) return;
        wanted = { ...rect };
        map.triggerRepaint();
      },
      remove() {
        if (removed) return;
        removed = true;
        map.off('render', grab);
        canvas.width = canvas.height = 1;
      },
    };
    const grab = () => {
      if (!wanted || removed) return;
      const rect = wanted;
      wanted = null;
      const source = map.getCanvas();
      const box = container.getBoundingClientRect();
      if (box.width < 1 || rect.width < 1 || rect.height < 1) return;
      const ratio = source.width / Math.max(1, source.clientWidth || box.width);
      const width = Math.max(1, Math.round(rect.width * ratio));
      const height = Math.max(1, Math.round(rect.height * ratio));
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      } else g.clearRect(0, 0, width, height);
      g.fillStyle = this.site.basemap.background;
      g.fillRect(0, 0, width, height);
      const k = width / rect.width;
      try {
        for (const layer of container.querySelectorAll('canvas')) {
          // The plan lane (the margins) is not part of the table's picture.
          if (layer.closest('.table-plan')) continue;
          if (layer.dataset.overlay?.startsWith(`canvas:${instance}:`) || layer.closest(`[data-layer="${instance}"]`)) continue;
          const r = layer.getBoundingClientRect();
          if (r.width < 1 || r.height < 1 || layer.width < 1) continue;
          const style = getComputedStyle(layer);
          if (style.visibility === 'hidden' || style.display === 'none') continue;
          g.globalAlpha = Number(style.opacity) || 1;
          const sx = layer.width / r.width;
          const sy = layer.height / r.height;
          // Only the part under the rectangle: source pixels of this canvas, then where they land.
          const left = rect.x - (r.left - box.left);
          const top = rect.y - (r.top - box.top);
          g.drawImage(layer, left * sx, top * sy, rect.width * sx, rect.height * sy, 0, 0, rect.width * k, rect.height * k);
        }
      } catch (error) {
        console.warn('[picture] the table could not be copied', error);
      }
      g.globalAlpha = 1;
      picture.taken = rect;
      picture.revision++;
    };
    map.on('render', grab);
    return picture;
  }

  /** The sharp pictures layers draw for a magnifier, other than `asking`'s own, in the scene's order (#351). */
  private detail(asking: string, centre: [number, number], radius_m: number, size: number): HTMLCanvasElement | null {
    const renderers = this.order.filter((id) => id !== asking && this.details.has(id) && !this.clips.has(id));
    if (renderers.length === 0 || radius_m <= 0 || size < 1) return null;
    const canvas = this.detailCanvas ??= document.createElement('canvas');
    if (canvas.width !== size || canvas.height !== size) canvas.width = canvas.height = size;
    const g = canvas.getContext('2d')!;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, size, size);
    const scale = size / (2 * radius_m);
    for (const id of renderers) {
      g.save();
      g.setTransform(scale, 0, 0, scale, -(centre[0] - radius_m) * scale, -(centre[1] - radius_m) * scale);
      try {
        this.details.get(id)!(g, scale);
      } catch (error) {
        console.warn(`[${id}] detail`, error);
      }
      g.restore();
    }
    return canvas;
  }

  /** Stacks the scene's layers in this order, bottom first. */
  setOrder(scene: string[]): void {
    this.order = [...scene];
    for (const instance of scene) {
      this.ensureSlot(instance);
      for (const id of this.owned.get(instance)!) if (this.map.getLayer(id)) this.map.moveLayer(id);
      this.map.moveLayer(slot(instance));
    }
    this.placeUnder();
  }

  /** The layers `instance` reveals through its shape (a Magnifier's or a Reveal line's members), bottom first. */
  setRevealed(instance: string, members: readonly string[]): void {
    this.revealed.set(instance, [...members]);
    this.placeUnder();
  }

  /**
   * Puts the drawings a revealing layer keeps under what it reveals below the lowest map layer of
   * its members. Through a projector calibration the members' canvases are draped into the map in
   * their own places, under the revealing layer's, so its cover hid them and the X-ray was black (#1196).
   */
  private placeUnder(): void {
    if (this.under.size === 0) return;
    let order: string[] | undefined;
    for (const [instance, ids] of this.under) {
      const members = this.revealed.get(instance);
      if (!ids.size || !members?.length) continue;
      const theirs = new Set(members.flatMap((member) => [...(this.owned.get(member) ?? []), slot(member)]));
      const before = (order ??= this.map.getLayersOrder()).find((id) => theirs.has(id));
      if (!before) continue;
      for (const id of ids) {
        if (!this.map.getLayer(id)) continue;
        this.map.moveLayer(id, before);
        order = undefined;
      }
    }
  }

  /** Forgets a layer that left the scene. */
  dropSlot(instance: string): void {
    if (this.map.getLayer(slot(instance))) this.map.removeLayer(slot(instance));
    this.owned.delete(instance);
    this.drawn.delete(instance);
  }

  private ensureSlot(instance: string): void {
    if (this.owned.has(instance)) return;
    this.owned.set(instance, []);
    this.map.addLayer({ id: slot(instance), type: 'background', layout: { visibility: 'none' } });
  }

  private quality: DisplayQuality = 'good';

  /** How finely the table is drawn (#134): the map's and the model's pixel density, and the sun shadows' detail. */
  setQuality(quality: DisplayQuality): void {
    this.quality = quality;
    this.map.setPixelRatio(pixelRatio(quality));
    this.model?.setQuality(quality);
  }

  /** Loads the site's twin and lays the model surface over the map. Resolves to null when that is not possible. */
  async attachModel(): Promise<ModelView | null> {
    try {
      this.model = await ModelView.create(this.container, this.site, this.map);
      this.model.setQuality(this.quality);
      for (const [layer, drawn] of this.drawn) this.model.setIntensity(layer, this.shown(layer, drawn, 0));
      // Layer canvases go inside the draped map and the plan lane follows the projector (#1042).
      this.model.onCalibrationChange(() => this.placeOutput());
      this.map.on('move', () => this.placeOutput());
      new ResizeObserver(() => this.placeOutput()).observe(this.container);
      this.placeOutput();
    } catch (error) {
      console.warn('model surface is off; the table stays flat:', (error as Error).message);
    }
    return this.model;
  }

  /**
   * The output stage's one placement (#1042). Through a calibration every layer canvas goes inside
   * the map, so it is draped on the twin with everything else, and the plan lane takes the
   * projector's homography onto the table top. Without one, plan pixels are the surface's pixels.
   */
  placeOutput(): void {
    if (this.intro) return;
    const calibrated = !!this.model?.calibrated;
    for (const [overlay, add] of this.drapeable) overlay.drape(calibrated, add);
    const transform = this.model?.planTransform() ?? '';
    this.plan.style.transformOrigin = transform ? '0 0' : '';
    this.plan.style.transform = transform;
    const room = this.planRoom();
    for (const [key, value] of Object.entries(room)) this.plan.style.setProperty(`--room-${key}`, `${value}px`);
  }

  /** A layer's `ctx.model`. Without a twin, fields go to the flat map and the rest does nothing. */
  modelHandle(layer: string, track: (cleanup: () => void) => void): ModelHandle {
    if (this.model) return this.model.handle(layer, track);
    const map = this.handle(layer, track);
    return {
      calibrated: false,
      addField: (id, style) => map.addField(`model:${id}`, style),
      addLight: () => ({ set: () => {}, remove: () => {} }),
      sunShadowMask: async () => null,
      setMaterial: () => {},
      focus: () => {},
      pick: () => null,
    };
  }

  /**
   * Where the site's extent (the physical model) is in plan pixels, as its four corners from the
   * top left: where the flat map draws it with the table at rest. What goes in the margins (the
   * ribbons, #78; the glow, #476) is laid out around it in the plan lane, which the output stage
   * carries onto the table through the projector (#1042).
   */
  footprint(): [number, number][] {
    // During the opening zoom the ribbons stay where the model lands, not where it is on the way.
    if (this.intro) return this.intro.footprint;
    return this.site.corners.map((corner) => {
      const point = this.map.project(corner);
      return [point.x, point.y];
    });
  }

  /** The part of the plan the projector reaches, in plan pixels: the room the margins' content is laid out in. */
  planRoom(): { left: number; top: number; width: number; height: number } {
    return this.model?.planRoom() ?? { left: 0, top: 0, width: Math.max(1, this.container.clientWidth), height: Math.max(1, this.container.clientHeight) };
  }

  /** Runs when the footprint may have moved: the window resized, the view or the calibration changed. */
  onViewChange(listener: () => void): () => void {
    const observer = new ResizeObserver(() => listener());
    observer.observe(this.container);
    this.map.on('moveend', listener);
    this.viewListeners.add(listener);
    const off = this.model?.onCalibrationChange(listener);
    return () => {
      observer.disconnect();
      this.viewListeners.delete(listener);
      this.map.off('moveend', listener);
      off?.();
    };
  }

  /**
   * A picture of the table as it is now, for the table's card on Home (#131): the map and
   * whatever is drawn over it, `width` pixels wide, as a JPEG. The map draws with WebGL,
   * whose picture is only readable during a frame, so it is taken as the map renders.
   * Null when there is nothing to take (the map never rendered).
   */
  /** What the open layers ask of the ambient glow, the most recent first (#476). */
  glowWish(): 'off' | string | null {
    let last: 'off' | string | null = null;
    for (const [instance, wish] of this.glowWishes) if (this.drawn.has(instance)) last = wish;
    return last;
  }

  /**
   * The table copied `width` pixels wide, for the ambient glow (#476): the map and every canvas
   * over it, taken as the map renders, with where the site's corners are in that copy. Null when
   * the map doesn't render within a second.
   *
   * The copy is the flat map, as laid out before any projector calibration (#997): the map's
   * own canvas and each 2D canvas at its place in the page without the warp that carries it onto
   * the model. The projected model's canvas is left out. Copied as seen, the warped canvases
   * landed at their bounding boxes and the model's picture mixed with the flat map's, so the glow
   * read its colours from the wrong places on a calibrated table.
   */
  sample(width: number): Promise<{ image: ImageData; edges: [[number, number], [number, number], [number, number], [number, number]] } | null> {
    const { map, container } = this;
    const out = (this.sampleCanvas ??= document.createElement('canvas'));
    return new Promise((resolve) => {
      const timer = setTimeout(() => resolve(null), 1000);
      void map.once('render', () => {
        clearTimeout(timer);
        try {
          const boxWidth = container.clientWidth;
          const boxHeight = container.clientHeight;
          if (boxWidth < 1 || boxHeight < 1) return resolve(null);
          const scale = width / boxWidth;
          const height = Math.max(1, Math.round(boxHeight * scale));
          if (out.width !== width || out.height !== height) [out.width, out.height] = [width, height];
          const g = out.getContext('2d', { willReadFrequently: true })!;
          g.fillStyle = this.site.basemap.background;
          g.fillRect(0, 0, width, height);
          const mapCanvas = map.getCanvas();
          for (const canvas of container.querySelectorAll('canvas')) {
            if (canvas.classList.contains('table-model') || canvas.closest('.table-plan')) continue;
            if (canvas.width < 1) continue;
            const place = layoutBox(canvas, container);
            if (!place || place.width < 1 || place.height < 1) continue;
            const style = getComputedStyle(canvas);
            if (style.visibility === 'hidden' || style.display === 'none') continue;
            // The draped map's own canvas is see-through on the page (the model shows it), but it is the picture.
            const opacity = canvas === mapCanvas ? 1 : Number(style.opacity);
            const alpha = Number.isFinite(opacity) ? opacity : 1;
            if (alpha <= 0) continue;
            g.globalAlpha = alpha;
            g.drawImage(canvas, place.left * scale, place.top * scale, place.width * scale, place.height * scale);
          }
          g.globalAlpha = 1;
          const edges = this.site.corners.map((corner) => {
            const point = map.project(corner);
            return [point.x * scale, point.y * scale];
          }) as [[number, number], [number, number], [number, number], [number, number]];
          resolve({ image: g.getImageData(0, 0, width, height), edges });
        } catch (error) {
          console.warn('[glow] no copy of the table', error);
          resolve(null);
        }
      });
      map.triggerRepaint();
    });
  }
  private sampleCanvas: HTMLCanvasElement | null = null;

  snapshot(width = 640): Promise<Blob | null> {
    const { map, container } = this;
    return new Promise((resolve) => {
      const timer = setTimeout(() => resolve(null), 1500);
      void map.once('render', () => {
        clearTimeout(timer);
        try {
          const box = container.getBoundingClientRect();
          if (box.width < 1 || box.height < 1) return resolve(null);
          const scale = width / box.width;
          const out = document.createElement('canvas');
          out.width = width;
          out.height = Math.round(box.height * scale);
          const g = out.getContext('2d')!;
          g.fillStyle = this.site.basemap.background;
          g.fillRect(0, 0, out.width, out.height);
          // Every canvas in the table, in the order they stack: the map, the model, overlays.
          for (const canvas of container.querySelectorAll('canvas')) {
            if (canvas.closest('.table-plan')) continue;
            const r = canvas.getBoundingClientRect();
            if (r.width < 1 || r.height < 1 || canvas.width < 1) continue;
            g.globalAlpha = Number(getComputedStyle(canvas).opacity) || 1;
            g.drawImage(canvas, (r.left - box.left) * scale, (r.top - box.top) * scale, r.width * scale, r.height * scale);
          }
          g.globalAlpha = 1;
          out.toBlob((blob) => resolve(blob), 'image/jpeg', 0.85);
        } catch (error) {
          console.warn('No picture of the table:', error);
          resolve(null);
        }
      });
      map.triggerRepaint();
    });
  }

  /** The zoom at which the extent exactly fits the container. */
  private fitZoom(): number {
    const { width_m, height_m } = this.site.extent;
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    const metresPerPixel = Math.max(width_m / width, height_m / height);
    const latitude = (this.site.origin.lat * Math.PI) / 180;
    return Math.log2((EARTH_CIRCUMFERENCE_M * Math.cos(latitude)) / (512 * metresPerPixel));
  }

  /** The camera: the calibrated table view, or the extent fitted to the container. */
  private view(): { center: [number, number]; bearing: number; zoom: number } {
    const calibration = this.calibrated ? this.site.calibration : null;
    if (!calibration) {
      return { center: [this.site.origin.lon, this.site.origin.lat], bearing: this.site.extent.rotation_deg, zoom: this.fitZoom() };
    }
    // The zoom was found at one window size. Scale it, so the same ground stays in view at another.
    const scale = calibration.window ? Math.max(1, this.container.clientWidth) / calibration.window.width_px : 1;
    return { center: [calibration.center.lon, calibration.center.lat], bearing: calibration.bearing, zoom: calibration.zoom + Math.log2(scale) };
  }

  private fit(): void {
    this.map.resize();
    // A resize during the opening zoom waits for it to land, so the zoom is not cut short.
    if (this.intro) this.intro.resized = true;
    else this.map.jumpTo(this.view());
  }

  /**
   * The opening zoom (#446): the table starts zoomed out over the city around it, holds a
   * moment, then slowly and smoothly zooms in to its own view, as the Lindholmen table did. It
   * plays when the table starts and when the controller's Reset puts the table back.
   *
   * The map itself zooms out (four times the ground, so the streets around the model show) and
   * eases back in. Through a projector calibration the plan is pinned to the table at rest first
   * (#1042), so the zooming map is still draped on the model through the projector: the zoom
   * happens inside the plan, never to the warped picture.
   */
  playIntro(): void {
    this.endIntro();
    this.openCurtain(CURTAIN_LIFT_MS);
    const footprint = this.footprint();
    const target = this.view();
    const intro = { footprint, timer: 0, resized: false };
    this.intro = intro;
    const model = this.model?.calibrated ? this.model : null;
    model?.pinPlan(true);
    const land = () => {
      if (this.intro !== intro) return;
      this.intro = null;
      model?.pinPlan(false);
      this.placeOutput();
      if (intro.resized) this.map.jumpTo(this.view());
      // The ribbons find their place again now the zoom has landed.
      for (const listener of this.viewListeners) listener();
    };
    this.map.jumpTo({ ...target, zoom: target.zoom - INTRO_ZOOM_OUT });
    intro.timer = window.setTimeout(() => {
      if (this.intro !== intro) return;
      this.map.easeTo({ ...target, duration: INTRO_MS, easing: easeInOutCubic, essential: true });
      void this.map.once('moveend', land);
    }, INTRO_HOLD_MS);
    this.cancelIntro = () => {
      clearTimeout(intro.timer);
      this.map.stop();
      land();
    };
  }

  /**
   * The opening fade, the table's default opening (present.md, Opening): the table starts empty
   * on its background and the layers at rest come in one after another, the bottom one first.
   * Within a layer each part it drew comes a moment after the one before, so the base map's
   * ground, water, streets and buildings build up in turn. The ribbons and the ambient glow come
   * last. It plays when the table starts and when the controller's Reset puts the table back.
   * `layers` are the layers at rest in stacking order, bottom first; a layer opened while it plays
   * shows at once.
   */
  playFade(layers: readonly string[], hold = FADE_HOLD_MS, curtain = CURTAIN_LIFT_MS): void {
    this.endIntro();
    this.openCurtain(curtain);
    const start = performance.now();
    const fade = { start, hold, ranks: new Map(layers.map((id, rank) => [id, rank])), frame: 0, end: start + hold + Math.max(0, layers.length - 1) * FADE_LAYER_GAP_MS + FADE_LAYER_MS };
    this.fading = fade;
    this.container.classList.add('is-fading-in');
    const apply = () => {
      for (const id of fade.ranks.keys()) {
        const drawn = this.drawn.get(id);
        if (drawn) this.applyGains(id, drawn);
      }
    };
    const finish = () => {
      cancelAnimationFrame(fade.frame);
      if (this.fading !== fade) return;
      this.fading = null;
      apply();
      this.container.classList.remove('is-fading-in');
      for (const element of this.container.querySelectorAll<HTMLElement>('.table-ribbon, .table-glow')) {
        element.animate([{ opacity: 0 }, { opacity: 1 }], { duration: FADE_MARGIN_MS, easing: 'ease-out', fill: 'backwards' });
      }
    };
    const tick = () => {
      if (this.fading !== fade) return;
      if (performance.now() >= fade.end) return finish();
      apply();
      fade.frame = requestAnimationFrame(tick);
    };
    tick();
    this.cancelIntro = finish;
  }

  /**
   * The signature opening (#697): the place builds itself from its streets, buildings and trees
   * on a dark table, and the layers at rest fade in as the dark lifts. `length` is the build's
   * length in milliseconds.
   */
  playBuild(layers: readonly string[], opening: Opening, length: number): void {
    // The layers wait under the dark until it starts to lift. The build's first frame is as dark
    // as the curtain, so the curtain goes at once.
    this.playFade(layers, length * PHASES.lift[0], 0);
    const finishFade = this.cancelIntro;
    const painter = this.model?.calibrated ? this.drapedOpening() : this.flatOpening();
    const start = performance.now();
    let frame = 0;
    const done = () => {
      cancelAnimationFrame(frame);
      painter.remove();
    };
    const tick = () => {
      const elapsed = performance.now() - start;
      if (elapsed >= length) return done();
      painter.draw(opening, elapsed / length);
      frame = requestAnimationFrame(tick);
    };
    tick();
    this.cancelIntro = () => {
      done();
      finishFade?.();
    };
  }

  /** The build drawn on a page canvas over the flat map: map pixels are the surface's pixels. */
  private flatOpening(): { draw(opening: Opening, t: number): void; remove(): void } {
    const overlay = new MapCanvasOverlay(this.map, this.container, 'opening', this.site, { top: true });
    overlay.element.style.zIndex = '4';
    return {
      draw: (opening, t) => drawOpening(overlay.context, overlay, opening, (p) => overlay.project(p), t, tableMmPx(overlay, this.site, 1)),
      remove: () => overlay.remove(),
    };
  }

  /**
   * The build drawn into the map itself, on a canvas over the site's extent, when a projector
   * calibration drapes the map on the model (#997). It then goes through the projector's camera
   * with everything else and lands on the roofs and slopes, as the layers do. A page canvas only
   * follows the calibration at the ground's typical height, so on a hilly site or under a
   * projector at an angle the build landed beside the model.
   */
  private drapedOpening(): { draw(opening: Opening, t: number): void; remove(): void } {
    const { map, site } = this;
    const { width_m, height_m } = site.extent;
    const canvas = document.createElement('canvas');
    canvas.width = OPENING_CANVAS_WIDTH;
    canvas.height = Math.max(1, Math.round((canvas.width * height_m) / width_m));
    const context = canvas.getContext('2d')!;
    const size = { width: canvas.width, height: canvas.height };
    const mm = tableMmPx({ pixelsPerMetre: canvas.width / width_m }, site, 1);
    const project = ([lon, lat]: readonly number[]): [number, number] => {
      const [u, v] = lonLatToTable(site, lon!, lat!);
      return [u * size.width, v * size.height];
    };
    // Dark from the first frame the map shows, as the curtain it takes over from.
    context.fillStyle = CURTAIN_COLOUR;
    context.fillRect(0, 0, size.width, size.height);
    const id = 'opening';
    map.addSource(id, { type: 'canvas', canvas, coordinates: site.corners, animate: true } as maplibregl.CanvasSourceSpecification);
    // Over every layer of the map: added last, with no layer to go before.
    map.addLayer({ id, type: 'raster', source: id, paint: { 'raster-opacity': 1, 'raster-fade-duration': 0 } });
    // The border's light reaches past the model's edge, where nothing is draped, so it is drawn
    // in the plan lane around the model, as the ambient glow is (#1042).
    const border = document.createElement('canvas');
    border.className = 'table-opening-border';
    border.style.cssText = 'position:absolute;pointer-events:none;z-index:4';
    this.plan.append(border);
    const borderContext = border.getContext('2d')!;
    return {
      draw: (opening, t) => {
        drawOpening(context, size, opening, project, t, mm, false);
        const room = this.planRoom();
        const footprint = this.footprint().map(([x, y]) => [x - room.left, y - room.top] as [number, number]);
        const { width, height } = room;
        Object.assign(border.style, { left: `${room.left}px`, top: `${room.top}px`, width: `${width}px`, height: `${height}px` });
        const ratio = window.devicePixelRatio || 1;
        if (border.width !== Math.round(width * ratio) || border.height !== Math.round(height * ratio)) [border.width, border.height] = [Math.round(width * ratio), Math.round(height * ratio)];
        borderContext.setTransform(ratio, 0, 0, ratio, 0, 0);
        const [tl, tr] = footprint as [[number, number], [number, number]];
        const borderMm = tableMmPx({ pixelsPerMetre: Math.hypot(tr[0] - tl[0], tr[1] - tl[1]) / width_m }, site, 1);
        drawOpeningBorder(borderContext, { width, height }, footprint, t, borderMm);
      },
      remove: () => {
        if (map.getLayer(id)) map.removeLayer(id);
        if (map.getSource(id)) map.removeSource(id);
        border.remove();
        map.triggerRepaint();
      },
    };
  }

  /**
   * The curtain (#775): a dark cover over the whole projected table, so it never shows a flash
   * of white, black or the last visitor's layer between one picture and the next. It closes
   * before a replay of the opening (after Reset or the idle reset) and when Present stops, and
   * the opening lifts it. Closing it again while it closes keeps the time it has left.
   */
  closeCurtain(ms = 0): Promise<void> {
    const curtain = this.curtainElement();
    const from = Number(getComputedStyle(curtain).opacity) || 0;
    curtain.getAnimations().forEach((a) => a.cancel());
    curtain.style.opacity = '1';
    if (ms <= 0 || from >= 1) return Promise.resolve();
    const animation = curtain.animate([{ opacity: from }, { opacity: 1 }], { duration: ms * (1 - from), easing: 'ease-in-out' });
    return animation.finished.then(
      () => undefined,
      () => undefined,
    );
  }

  /** Whether the curtain is closed (or closing). */
  get curtained(): boolean {
    return this.curtain?.style.opacity === '1';
  }

  /**
   * Keeps the projected table dark for good (#1042): a calibration is saved for this projector
   * but the model view that carries the picture through it could not start (no WebGL). The flat
   * map would land unwarped beside the model, which the table never does.
   */
  withhold(): void {
    this.withheld = true;
    void this.closeCurtain();
  }

  private withheld = false;

  /** Lifts the curtain over `ms`, or at once. */
  openCurtain(ms = 0): void {
    const curtain = this.curtain;
    if (this.withheld || !curtain || curtain.style.opacity !== '1') return;
    const from = Number(getComputedStyle(curtain).opacity) || 0;
    curtain.getAnimations().forEach((a) => a.cancel());
    curtain.style.opacity = '0';
    if (ms > 0 && from > 0) curtain.animate([{ opacity: from }, { opacity: 0 }], { duration: ms, easing: 'ease-out' });
  }

  private curtain: HTMLElement | null = null;
  private curtainElement(): HTMLElement {
    if (this.curtain) return this.curtain;
    const curtain = document.createElement('div');
    curtain.className = 'table-curtain';
    curtain.setAttribute('aria-hidden', 'true');
    Object.assign(curtain.style, { position: 'absolute', inset: '0', zIndex: '40', pointerEvents: 'none', background: CURTAIN_COLOUR, opacity: '0' });
    this.container.append(curtain);
    this.curtain = curtain;
    return curtain;
  }

  /** While the opening fade plays: when it started, each layer's place in it, and when it ends. */
  private fading: { start: number; hold: number; ranks: Map<string, number>; frame: number; end: number } | null = null;
  private cancelIntro: (() => void) | null = null;
  private viewListeners = new Set<() => void>();

  /** Lands an opening zoom that is still playing, at once. */
  private endIntro(): void {
    const cancel = this.cancelIntro;
    this.cancelIntro = null;
    cancel?.();
    if (this.intro) {
      this.intro = null;
      this.map.jumpTo(this.view());
    }
  }
}

/** How far out the opening zoom starts, in map zoom steps: 2 shows four times the ground across. */
const INTRO_ZOOM_OUT = 2;
/** How long the table holds zoomed out before it zooms in, and how long the zoom takes. */
const INTRO_HOLD_MS = 900;
const INTRO_MS = 6500;
const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/** The curtain's colour: the dark the opening builds on (opening.ts). */
const CURTAIN_COLOUR = 'rgb(4 6 12)';
/** How long the curtain takes to lift for the fade and the zoom, which start from the table's own background. */
const CURTAIN_LIFT_MS = 500;

/** The opening fade: how long the table stays empty, how far apart the layers start, and how long each takes. */
const FADE_HOLD_MS = 600;
const FADE_LAYER_GAP_MS = 850;
const FADE_LAYER_MS = 3000;
/** How long the ribbons and the ambient glow take to come in once the layers are in. */
const FADE_MARGIN_MS = 1200;
/** Where in its layer's fade each part starts: a step later than the part before, the last ones together. */
const FADE_PART_STEP = 0.12;
const FADE_PART_LAST = 0.6;

/**
 * How much of part `part` of a layer shows when the layer's fade is at `progress` (0 to 1, and
 * beyond): 0 before its turn, easing to 1, and every part fully in when the layer's fade ends.
 */
export function partShare(progress: number, part: number): number {
  const from = Math.min(part * FADE_PART_STEP, FADE_PART_LAST);
  const t = Math.min(1, Math.max(0, (progress - from) / (1 - FADE_PART_LAST)));
  return t * t * (3 - 2 * t);
}

interface Drawn {
  overlays: Set<{ setGain(gain: number): void }>;
  /** Pixels a click on the map can land on (#425): drawings in table metres, canvases in CSS pixels. */
  pictures: Map<HTMLCanvasElement, number>;
  surfaces: Set<HTMLCanvasElement>;
  canvases: Map<string, number>;
  intensity: number;
  /** Layer canvases a reveal clips. */
  clipped: Set<HTMLElement>;
  fields: Set<MapFieldOverlay>;
  flows: Set<MapFlowOverlay>;
  /** Sprites and lines the graphics card draws, in table metres, that a click can land on (#425, #609). */
  marks: Set<{ hit(x: number, y: number, radius: number): boolean }>;
  /** Sprites and strokes, cut in their shaders to a revealing layer's shape (#619). */
  cut: Set<{ setClip(shape: RevealShape | null): void }>;
  /** Makes each clipped drawing again after the shape changed. */
  reclip: Set<() => void>;
  /** By drawing: makes its clipped copy, before a commit. */
  compose: Map<string, () => void>;
}

/** Map layers whose features a click can find. */
const VECTOR = new Set(['fill', 'line', 'circle', 'symbol', 'fill-extrusion', 'heatmap']);

/** Whether a canvas has a visible pixel within `radius` of `(x, y)`, in its own pixels. */
function inked(canvas: HTMLCanvasElement, x: number, y: number, radius: number): boolean {
  const r = Math.max(1, Math.ceil(radius));
  const left = Math.max(0, Math.floor(x) - r);
  const top = Math.max(0, Math.floor(y) - r);
  const width = Math.min(canvas.width, Math.floor(x) + r + 1) - left;
  const height = Math.min(canvas.height, Math.floor(y) + r + 1) - top;
  if (width <= 0 || height <= 0) return false;
  try {
    const data = canvas.getContext('2d')!.getImageData(left, top, width, height).data;
    for (let i = 3; i < data.length; i += 4) if (data[i]! > 24) return true;
  } catch {
    // A canvas holding a picture from elsewhere cannot be read; it does not count.
  }
  return false;
}

/** A canvas fades below intensity 1. It is already drawn at full strength, so above 1 it stays as it is. */
function canvasOpacity(opacity: number, intensity: number): number {
  return opacity * Math.min(1, Math.max(0, intensity));
}

/**
 * Where `element` is laid out inside `container`, in CSS pixels, ignoring CSS transforms: the
 * place it has before a projector calibration warps it (#997). Null when it is not inside.
 */
function layoutBox(element: HTMLElement, container: HTMLElement): { left: number; top: number; width: number; height: number } | null {
  let left = 0;
  let top = 0;
  let at: HTMLElement | null = element;
  // The table's container is positioned (the map makes it so), so offset parents end there.
  while (at && at !== container) {
    left += at.offsetLeft;
    top += at.offsetTop;
    at = at.offsetParent as HTMLElement | null;
  }
  if (!at) return null;
  return { left, top, width: element.offsetWidth, height: element.offsetHeight };
}
