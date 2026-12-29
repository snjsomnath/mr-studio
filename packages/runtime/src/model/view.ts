import { SURFACE_KINDS, decomposeProjector, parseTwin, projectorDepthRange, projectorHidesModel, projectorMatrices } from '@mrstudio/sdk';
import type {
  Colormap,
  DisplayQuality,
  FieldFrame,
  FieldOverlay,
  LightHandle,
  ModelFieldStyle,
  ModelHandle,
  ModelBox,
  ModelHit,
  ModelLight,
  ModelPoint,
  PointLight,
  ProjectorCalibration,
  SiteInfo,
  SpotLight,
  SunLight,
  SurfaceMaterial,
  SurfaceQuery,
  TwinMesh,
} from '@mrstudio/sdk';
import type { Map as MapLibreMap } from 'maplibre-gl';
import * as THREE from 'three';

import { cssColor } from './colour.ts';
import { cssMatrix, homography } from './homography.ts';
import { ModelFieldOverlay, premultipliedOver } from './field.ts';
import { SunMask, type Footprint } from './sun-shadows.ts';
import { pixelRatio, shadowDetail } from '../table/quality.ts';
import { reportError } from '../shared/diagnostics.ts';

const DRAPE_VERTEX = /* glsl */ `
attribute float kind;
varying vec2 vLocal;
varying float vKind;
void main() {
  vLocal = position.xy;
  vKind = kind;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

// The flat map (basemap and whatever layers drew through ctx.map), laid over the twin from straight above.
// It is a picture of the plan, so it goes on the ground and the roofs and leaves the walls alone.
const DRAPE_FRAGMENT = /* glsl */ `
precision highp float;
uniform sampler2D uMap;
uniform mat3 uMapFromLocal; // local metres to map texture coordinates
varying vec2 vLocal;
varying float vKind;
void main() {
  if (vKind > 1.5) discard;
  vec2 uv = (uMapFromLocal * vec3(vLocal, 1.0)).xy;
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) discard;
  gl_FragColor = texture2D(uMap, uv); // already premultiplied
}`;

const FOCUS_VERTEX = /* glsl */ `
attribute float focusMask;
varying float vMask;
varying vec2 vLocal;
void main() {
  vMask = focusMask;
  vLocal = position.xy;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

// Black laid over everything outside the focus, so it dims the twin and whatever is under it alike.
const FOCUS_FRAGMENT = /* glsl */ `
precision highp float;
uniform vec4 uWithin; // east, north, radius; w is 1 when in use
uniform float uDim;
varying float vMask;
varying vec2 vLocal;
void main() {
  float inside = vMask;
  if (uWithin.w > 0.5) inside *= 1.0 - smoothstep(uWithin.z * 0.85, uWithin.z, distance(vLocal, uWithin.xy));
  gl_FragColor = vec4(0.0, 0.0, 0.0, (1.0 - inside) * (1.0 - uDim));
}`;

interface BuildingInfo {
  id: string;
  properties: Record<string, unknown>;
  /** Polygons in local metres, each its outer ring then holes. */
  polygons: [number, number][][][];
}

interface LightEntry {
  layer: string;
  spec: ModelLight;
  objects: THREE.Object3D[];
  apply(): void;
}

interface MaterialEntry {
  layer: string;
  query: SurfaceQuery;
  material: SurfaceMaterial;
}

interface FocusEntry {
  layer: string;
  query: SurfaceQuery;
  dim: number;
}

/** WGS84 to the site's local metres, the same tangent plane the host uses. */
function tangentPlane(origin: { lon: number; lat: number }) {
  const A = 6_378_137;
  const E2 = 0.006_694_379_990_14;
  const phi = (origin.lat * Math.PI) / 180;
  const s = 1 - E2 * Math.sin(phi) ** 2;
  const perDegLon = ((A / Math.sqrt(s)) * Math.cos(phi) * Math.PI) / 180;
  const perDegLat = (((A * (1 - E2)) / s ** 1.5) * Math.PI) / 180;
  return {
    toLonLat: (east: number, north: number): [number, number] => [origin.lon + east / perDegLon, origin.lat + north / perDegLat],
    toLocal: (lon: number, lat: number): [number, number] => [(lon - origin.lon) * perDegLon, (lat - origin.lat) * perDegLat],
  };
}


const asArray = <T>(value: T | T[] | undefined): T[] | undefined => (value === undefined ? undefined : Array.isArray(value) ? value : [value]);

/**
 * The model surface: the site's digital twin, rendered with three.js through the projector's
 * camera, on a canvas over the flat map. Without a calibration the camera looks straight down
 * and matches the map exactly, so a flat table or a screen shows what it always did.
 */
export class ModelView {
  readonly twin: TwinMesh;
  readonly canvas: HTMLCanvasElement;
  private readonly site: SiteInfo;
  private readonly map: MapLibreMap;
  private readonly container: HTMLElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.Camera();
  private readonly geometry = new THREE.BufferGeometry();
  private readonly base: THREE.Mesh;
  private readonly baseMaterial: THREE.MeshLambertMaterial;
  private readonly drape: THREE.Mesh;
  private readonly drapeMaterial: THREE.ShaderMaterial;
  private readonly mapTexture: THREE.CanvasTexture;
  private readonly focusMesh: THREE.Mesh;
  private readonly focusMaterial: THREE.ShaderMaterial;
  private readonly centre: THREE.Vector3;
  private readonly radius: number;
  /** The twin's box in the local frame: what a calibration has to keep in view. */
  private readonly box: ModelBox;
  private readonly fields = new Set<ModelFieldOverlay>();
  private readonly lights = new Set<LightEntry>();
  private materials: MaterialEntry[] = [];
  private focuses: FocusEntry[] = [];
  private buildings: BuildingInfo[] | null = null;
  private sunMask: SunMask | null = null;
  private quality: DisplayQuality = 'good';
  /** Each layer's callback for when its sun mask would come out differently. */
  private sunMaskChanged = new Map<string, () => void>();
  private buildingsLoaded: Promise<void> = Promise.resolve();
  private saved: ProjectorCalibration | null = null;
  /** `undefined` follows the saved calibration; anything else replaces it, as the calibration tool does while it works. */
  private override: ProjectorCalibration | null | undefined = undefined;
  private followSaved = false;
  private mirrored = false;
  private draped = false;
  private dirty = true;
  private fieldOrder = 10;
  private calibrationListeners = new Set<() => void>();
  /** Each layer's intensity (0 to 2), as the host holds it. It scales the layer's fields and lights. */
  private intensities = new Map<string, number>();
  /** When set, only this layer's lights and fields show. */
  private solo: string | null = null;

  /** Loads the twin from the host and sets the view up over `container`. Throws when there is no twin or no WebGL. */
  static async create(container: HTMLElement, site: SiteInfo, map: MapLibreMap): Promise<ModelView> {
    const response = await fetch('/api/model');
    if (!response.ok) throw new Error(`the host has no twin (${response.status})`);
    const view = new ModelView(container, site, map, parseTwin(await response.arrayBuffer()));
    view.buildingsLoaded = view.loadBuildings();
    return view;
  }

  private constructor(container: HTMLElement, site: SiteInfo, map: MapLibreMap, twin: TwinMesh) {
    this.container = container;
    this.site = site;
    this.map = map;
    this.twin = twin;

    this.canvas = document.createElement('canvas');
    this.canvas.className = 'table-model';
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, alpha: true, antialias: true });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.append(this.canvas);

    const vertices = twin.kinds.length;
    const g = this.geometry;
    g.setAttribute('position', new THREE.BufferAttribute(twin.positions, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(twin.normals, 3, true));
    g.setAttribute('kind', new THREE.BufferAttribute(twin.kinds, 1));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(vertices * 4).fill(1), 4));
    g.setAttribute('aEmissive', new THREE.BufferAttribute(new Float32Array(vertices * 3), 3));
    g.setAttribute('focusMask', new THREE.BufferAttribute(new Uint8Array(vertices), 1, true));
    g.setIndex(new THREE.BufferAttribute(twin.indices, 1));
    g.computeBoundingSphere();
    this.centre = g.boundingSphere!.center.clone();
    this.radius = Math.max(1, g.boundingSphere!.radius);
    g.computeBoundingBox();
    this.box = { min: g.boundingBox!.min.toArray() as [number, number, number], max: g.boundingBox!.max.toArray() as [number, number, number] };

    // The base pass: the twin's own surfaces, shaded by whatever lights layers add.
    this.baseMaterial = new THREE.MeshLambertMaterial({ vertexColors: true, alphaTest: 0.004 });
    this.baseMaterial.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('void main() {', 'attribute vec3 aEmissive;\nvarying vec3 vEmissive;\nvoid main() {\n  vEmissive = aEmissive;')
      shader.fragmentShader = shader.fragmentShader
        .replace('void main() {', 'varying vec3 vEmissive;\nvoid main() {')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += vEmissive;');
    };
    this.base = new THREE.Mesh(g, this.baseMaterial);
    this.base.castShadow = true;
    this.base.receiveShadow = true;
    this.base.frustumCulled = false;
    this.scene.add(this.base);

    this.mapTexture = new THREE.CanvasTexture(map.getCanvas());
    this.mapTexture.flipY = false;
    this.mapTexture.premultiplyAlpha = true;
    // Through a calibration the projector usually sees the table smaller than the flat map draws
    // it, and at a slant: blending between mipmaps keeps thin edges smooth there rather than
    // stepped (#922). Making the levels is one quick pass on the graphics card per map frame.
    this.mapTexture.generateMipmaps = true;
    this.mapTexture.minFilter = THREE.LinearMipmapLinearFilter;
    this.mapTexture.magFilter = THREE.LinearFilter;
    this.mapTexture.colorSpace = THREE.NoColorSpace;
    this.drapeMaterial = new THREE.ShaderMaterial({
      vertexShader: DRAPE_VERTEX,
      fragmentShader: DRAPE_FRAGMENT,
      uniforms: { uMap: { value: this.mapTexture }, uMapFromLocal: { value: new THREE.Matrix3() } },
    });
    premultipliedOver(this.drapeMaterial);
    this.drape = new THREE.Mesh(g, this.drapeMaterial);
    this.drape.frustumCulled = false;
    this.drape.renderOrder = 1;
    this.scene.add(this.drape);

    this.focusMaterial = new THREE.ShaderMaterial({
      vertexShader: FOCUS_VERTEX,
      fragmentShader: FOCUS_FRAGMENT,
      uniforms: { uWithin: { value: new THREE.Vector4() }, uDim: { value: 0.15 } },
    });
    premultipliedOver(this.focusMaterial);
    this.focusMesh = new THREE.Mesh(g, this.focusMaterial);
    this.focusMesh.frustumCulled = false;
    this.focusMesh.renderOrder = 1000;
    this.focusMesh.visible = false;
    this.scene.add(this.focusMesh);

    this.camera.matrixAutoUpdate = false;
    new ResizeObserver(() => this.resize()).observe(container);
    map.on('move', () => this.updateCamera());
    map.on('resize', () => this.updateCamera());
    // The map's drawing buffer only holds its picture during this event, so the copy is taken here.
    // While a tool has the surface to itself (calibration), the draped map is hidden, so the
    // map life animating underneath does not redraw the twin each frame.
    map.on('render', () => {
      if (!this.draped || this.solo !== null) return;
      this.mapTexture.needsUpdate = true;
      this.renderer.initTexture(this.mapTexture);
      this.invalidate();
    });
    this.resize();
    this.refreshMode();
    requestAnimationFrame(this.frame);
  }

  // ---- Calibration and camera ---------------------------------------------

  /** True when a projector calibration decides the view, false when the twin is seen from straight above. */
  get calibrated(): boolean {
    return this.activeCalibration() !== null;
  }

  /** The calibration the host holds for this machine and site. */
  get savedCalibration(): ProjectorCalibration | null {
    return this.saved;
  }

  /** Sets the saved calibration and whether this surface follows it (the projected table does; previews do not). */
  setCalibration(calibration: ProjectorCalibration | null, follow = this.followSaved): void {
    this.saved = calibration;
    this.followSaved = follow;
    // A saved calibration that cannot show the twin is not used (#1135): the table shows the flat
    // map, as without one, rather than go blank. The controller says so (calibration-cue.ts).
    const hidden = calibration ? projectorHidesModel(calibration.matrix, calibration.image, this.box) : null;
    this.unusable = hidden;
    if (hidden && follow) reportError(new Error(`the saved projector calibration is not used: ${hidden}; the table shows the flat map until it is calibrated again`));
    this.cameraChanged();
  }

  /** The twin's box in the local frame, which a calibration has to show. */
  get modelBox(): ModelBox {
    return this.box;
  }

  /** Why the saved calibration is not used, or null when it is (or there is none). */
  get unusableCalibration(): string | null {
    return this.unusable;
  }

  private unusable: string | null = null;

  /** Replaces the view's camera while a tool works on it. `undefined` goes back to the saved calibration. */
  setCalibrationOverride(calibration: ProjectorCalibration | null | undefined): void {
    this.override = calibration;
    this.cameraChanged();
  }

  onCalibrationChange(listener: () => void): () => void {
    this.calibrationListeners.add(listener);
    return () => this.calibrationListeners.delete(listener);
  }

  /**
   * Where the corners of the site's extent land on the surface through the projector, at the
   * model's lowest ground, in CSS pixels (top left, top right, bottom right, bottom left).
   * Null without a calibration: then the flat map's corners are where the model is.
   */
  footprint(): [number, number][] | null {
    if (!this.calibrated) return null;
    this.geometry.computeBoundingBox();
    const ground = this.geometry.boundingBox?.min.z ?? 0;
    const plane = tangentPlane(this.site.origin);
    const corners = this.site.corners.map(([lon, lat]) => this.project([...plane.toLocal(lon, lat), ground]));
    return corners.every((corner) => corner !== null) ? (corners as [number, number][]) : null;
  }

  /**
   * The one transform of the table's plan lane (table-output.ts, #1042): the homography that takes
   * plan pixels (the flat map's pixels with the table at rest) to where the projector puts that
   * point of the table-top plane, the twin's lowest ground, on which the model stands. Exact on
   * that plane, so what the lane holds (the strips and the glow in the margins, notices) lands
   * square on the physical table. Row major. Null without a calibration: plan pixels are then the
   * surface's pixels.
   */
  planHomography(): number[] | null {
    if (!this.calibrated) return null;
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    const [a, b, c, d, e, f] = this.planAffine();
    const det = a * e - b * d;
    if (Math.abs(det) < 1e-12) return null;
    const from: [number, number][] = [[0, 0], [width, 0], [width, height], [0, height]];
    const to: [number, number][] = [];
    for (const [x, y] of from) {
      // Plan pixels to local metres: the plan's affine map, inverted.
      const east = (e * (x - c) - b * (y - f)) / det;
      const north = (a * (y - f) - d * (x - c)) / det;
      const landed = this.project([east, north, this.twin.minZ]);
      if (!landed) return null;
      to.push(landed);
    }
    return homography(from, to);
  }

  /** `planHomography` as a CSS transform for an element whose origin is its top left; '' without a calibration. */
  planTransform(): string {
    const matrix = this.planHomography();
    return matrix ? cssMatrix(matrix) : '';
  }

  /**
   * The part of the plan the projector reaches, as the largest upright box inside it, in plan
   * pixels: where the plan lane can lay out what goes in the margins. Without a calibration it is
   * the surface. Bounded at four surfaces either way, for a projector that sees the plane edge on.
   */
  planRoom(): { left: number; top: number; width: number; height: number } {
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    const whole = { left: 0, top: 0, width, height };
    const h = this.planHomography();
    const inverse = h && invert3(h);
    if (!inverse) return whole;
    const back = ([x, y]: [number, number]): [number, number] | null => {
      const w = inverse[6]! * x + inverse[7]! * y + inverse[8]!;
      if (w <= 1e-9) return null;
      return [(inverse[0]! * x + inverse[1]! * y + inverse[2]!) / w, (inverse[3]! * x + inverse[4]! * y + inverse[5]!) / w];
    };
    const corners = ([[0, 0], [width, 0], [width, height], [0, height]] as [number, number][]).map(back);
    if (corners.some((corner) => corner === null)) return whole;
    const points = corners as [number, number][];
    // The inner box of the four corners, whichever way the picture is turned or mirrored on the
    // table: the middle two along each axis.
    const xs = points.map(([x]) => x).sort((p, q) => p - q);
    const ys = points.map(([, y]) => y).sort((p, q) => p - q);
    const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
    const box = { left: clamp(xs[1]!, -2 * width, width), right: clamp(xs[2]!, 0, 3 * width), top: clamp(ys[1]!, -2 * height, height), bottom: clamp(ys[2]!, 0, 3 * height) };
    if (box.right - box.left < 1 || box.bottom - box.top < 1) return whole;
    return { left: box.left, top: box.top, width: box.right - box.left, height: box.bottom - box.top };
  }

  /**
   * Pins the plan to the table at rest, or lets it follow the map again. While pinned the drape
   * keeps the map's pixels where they were, so the map can move inside the plan (the opening
   * zoom) and the picture still lands on the model through the projector, rather than the whole
   * warped picture being moved after the warp.
   */
  pinPlan(on: boolean): void {
    this.pinned = on ? this.mapAffine() : null;
    this.updateCamera();
    for (const listener of this.calibrationListeners) listener();
  }

  private pinned: [number, number, number, number, number, number] | null = null;

  /** Local metres to plan pixels: the map's own view, or the one pinned at rest. */
  private planAffine(): [number, number, number, number, number, number] {
    return this.pinned ?? this.mapAffine();
  }

  /** Where a model point lands on the surface, in CSS pixels from its top left corner. Null when it is behind the camera. */
  project(point: ModelPoint): [number, number] | null {
    const clip = new THREE.Vector4(point[0], point[1], point[2], 1).applyMatrix4(this.camera.matrixWorldInverse).applyMatrix4(this.camera.projectionMatrix);
    if (clip.w <= 0) return null;
    const x = (clip.x / clip.w + 1) / 2;
    const y = (1 - clip.y / clip.w) / 2;
    return [(this.mirrored ? 1 - x : x) * this.container.clientWidth, y * this.container.clientHeight];
  }

  private activeCalibration(): ProjectorCalibration | null {
    if (this.override !== undefined) return this.override;
    return this.followSaved && !this.unusable ? this.saved : null;
  }

  private cameraChanged(): void {
    this.updateCamera();
    this.refreshMode();
    for (const listener of this.calibrationListeners) listener();
  }

  /** The flat map's own view as an affine map from local metres to its CSS pixels. */
  private mapAffine(): [number, number, number, number, number, number] {
    const plane = tangentPlane(this.site.origin);
    const at = (east: number, north: number) => this.map.project(plane.toLonLat(east, north));
    const [o, e, n] = [at(0, 0), at(100, 0), at(0, 100)];
    return [(e.x - o.x) / 100, (n.x - o.x) / 100, o.x, (e.y - o.y) / 100, (n.y - o.y) / 100, o.y];
  }

  private updateCamera(): void {
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    const [a, b, c, d, e, f] = this.planAffine();
    (this.drapeMaterial.uniforms.uMapFromLocal!.value as THREE.Matrix3).set(a / width, b / width, c / width, d / height, e / height, f / height, 0, 0, 1);

    const calibration = this.activeCalibration();
    const camera = this.camera;
    if (calibration) {
      const lens = decomposeProjector(calibration.matrix, calibration.image);
      // Clipped by depth along the optical axis, not by straight-line distance: through a far,
      // shifted lens the two differ by more than the model's size and the whole twin was cut away (#1135).
      const range = projectorDepthRange(lens, this.box) ?? { near: 0.05, far: 1 };
      const { view, projection } = projectorMatrices(lens, calibration.image, range.near, range.far);
      camera.matrix.fromArray(view).invert();
      camera.projectionMatrix.fromArray(projection);
      this.mirrored = lens.mirrored;
    } else {
      // Straight down, pixel for pixel what the flat map shows. Higher is nearer.
      const low = this.twin.minZ - 1;
      const range = this.twin.maxZ + 1 - low;
      camera.matrix.identity();
      camera.projectionMatrix.set(
        (2 * a) / width, (2 * b) / width, 0, (2 * c) / width - 1,
        (-2 * d) / height, (-2 * e) / height, 0, 1 - (2 * f) / height,
        0, 0, -2 / range, (this.twin.maxZ + 1 + low) / range,
        0, 0, 0, 1,
      );
      this.mirrored = false;
    }
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    camera.updateMatrixWorld(true);
    this.canvas.style.transform = this.mirrored ? 'scaleX(-1)' : '';
    this.invalidate();
  }

  private resize(): void {
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this.renderer.setPixelRatio(pixelRatio(this.quality));
    this.renderer.setSize(width, height, false);
    this.updateCamera();
  }

  /**
   * Decides how the twin and the flat map share the surface. While nothing lights or recolours
   * the twin and the camera is straight above, the map shows as it is and the twin only adds to
   * it. Otherwise the map is laid over the twin as a texture, so it follows the camera too.
   */
  private refreshMode(): void {
    const lit = this.lights.size > 0 || this.materials.length > 0 || this.solo !== null;
    this.baseMaterial.colorWrite = lit;
    const draped = lit || this.calibrated;
    if (draped !== this.draped) {
      this.draped = draped;
      this.drape.visible = draped;
      this.map.getCanvas().style.opacity = draped ? '0' : '';
      this.container.classList.toggle('is-draped', draped);
      if (draped) this.map.triggerRepaint();
    }
    const shown = (layer: string) => this.solo === null || this.solo === layer;
    this.drape.visible = this.draped && this.solo === null;
    for (const field of this.fields) field.setHidden(!shown(field.layer));
    for (const light of this.lights) for (const object of light.objects) object.visible = shown(light.layer);
    this.focusMesh.visible = this.focuses.length > 0 && this.solo === null;
    this.container.classList.toggle('is-projector', this.calibrated);
    this.invalidate();
  }

  /** How finely the table is drawn (#134): the model's pixel density and the sun shadows' detail. */
  setQuality(quality: DisplayQuality): void {
    if (quality === this.quality) return;
    this.quality = quality;
    this.resize();
    this.sunMask?.dispose();
    this.sunMask = null;
    for (const changed of this.sunMaskChanged.values()) changed();
    this.invalidate();
  }

  /** Gives the surface to one layer: everything other layers added, and the flat map, is hidden until `null`. */
  setSolo(layer: string | null): void {
    const was = this.solo;
    this.solo = layer;
    this.refreshMode();
    // The draped map was not copied while hidden: take a fresh picture of it.
    if (was !== null && layer === null && this.draped) this.map.triggerRepaint();
  }

  /** Applies a layer's intensity to the fields and lights it has added and will add. */
  setIntensity(layer: string, intensity: number): void {
    this.intensities.set(layer, intensity);
    for (const field of this.fields) if (field.layer === layer) field.setGain(intensity);
    for (const light of this.lights) if (light.layer === layer) light.apply();
    this.invalidate();
  }

  // ---- Rendering -----------------------------------------------------------

  invalidate(): void {
    this.dirty = true;
  }

  private frame = (now: number): void => {
    for (const field of this.fields) if (field.tick(now)) this.dirty = true;
    if (this.dirty) {
      this.dirty = false;
      this.renderer.render(this.scene, this.camera);
    }
    requestAnimationFrame(this.frame);
  };

  // ---- Buildings and surface queries ---------------------------------------

  private async loadBuildings(): Promise<void> {
    if (!this.site.data.buildings) return;
    try {
      const response = await fetch(`/site/${this.site.data.buildings}`);
      const collection = (await response.json()) as {
        features?: { id?: unknown; properties?: Record<string, unknown> | null; geometry?: { type?: string; coordinates?: unknown } | null }[];
      };
      const plane = tangentPlane(this.site.origin);
      const local = (ring: number[][]) => ring.map(([lon, lat]) => plane.toLocal(lon!, lat!));
      const polygonsOf = (geometry: { type?: string; coordinates?: unknown } | null | undefined): [number, number][][][] => {
        if (geometry?.type === 'Polygon') return [(geometry.coordinates as number[][][]).map(local)];
        if (geometry?.type === 'MultiPolygon') return (geometry.coordinates as number[][][][]).map((polygon) => polygon.map(local));
        return [];
      };
      this.buildings = (collection.features ?? []).map((feature, index) => ({
        id: String(feature.id ?? feature.properties?.id ?? index),
        properties: feature.properties ?? {},
        polygons: polygonsOf(feature.geometry),
      }));
      this.applyMaterials();
      this.applyFocus();
      this.sunMask?.setFootprints(this.footprints());
    } catch (error) {
      console.warn('building footprints could not be read; buildings are known by number only', error);
    }
  }

  /** The buildings' footprints once they are read, or null when the site has none (or they could not be read). */
  async footprintsReady(): Promise<Footprint[] | null> {
    await this.buildingsLoaded;
    return this.buildings ? this.footprints() : null;
  }

  /** The buildings' footprints, in the form sun shadows take them. */
  private footprints(): Footprint[] {
    // A ring repeats its first point at the end; casters do not need it twice.
    const open = (ring: [number, number][]) => (ring.length > 1 && ring[0]![0] === ring.at(-1)![0] && ring[0]![1] === ring.at(-1)![1] ? ring.slice(0, -1) : ring);
    return (this.buildings ?? []).flatMap((building, index) => building.polygons.map((rings) => ({ number: index + 1, rings: rings.map(open) })));
  }

  private buildingId(number: number): string | undefined {
    if (number === 0) return undefined;
    return this.buildings?.[number - 1]?.id ?? String(number - 1);
  }

  /** The building numbers a query allows, or null when it does not ask about buildings. */
  private buildingNumbers(query: SurfaceQuery): Set<number> | null {
    const ids = asArray(query.building);
    const attribute = query.attribute;
    if (!ids && !attribute) return null;
    const wanted = ids ? new Set(ids.map(String)) : null;
    const numbers = new Set<number>();
    const count = this.buildings?.length ?? this.twin.buildings.reduce((max, b) => Math.max(max, b), 0);
    for (let number = 1; number <= count; number++) {
      if (wanted && !wanted.has(this.buildingId(number)!)) continue;
      if (attribute) {
        const value = this.buildings?.[number - 1]?.properties[attribute.name];
        if (value === undefined || value === null) continue;
        if (attribute.equals !== undefined && value !== attribute.equals) continue;
        if (attribute.in && !attribute.in.includes(value)) continue;
        const n = Number(value);
        if (attribute.min !== undefined && !(n >= attribute.min)) continue;
        if (attribute.max !== undefined && !(n <= attribute.max)) continue;
      }
      numbers.add(number);
    }
    return numbers;
  }

  /** Calls `visit` for every vertex a query picks. `within` is tested at the vertex unless `skipWithin`. */
  private select(query: SurfaceQuery, visit: (vertex: number) => void, skipWithin = false): void {
    const kinds = asArray(query.kind)?.map((kind) => SURFACE_KINDS.indexOf(kind));
    const numbers = this.buildingNumbers(query);
    const within = skipWithin ? undefined : query.within;
    const { kinds: kindOf, buildings, positions } = this.twin;
    for (let i = 0; i < kindOf.length; i++) {
      if (kinds && !kinds.includes(kindOf[i]!)) continue;
      if (numbers && !numbers.has(buildings[i]!)) continue;
      if (within && Math.hypot(positions[i * 3]! - within.east, positions[i * 3 + 1]! - within.north) > within.radius_m) continue;
      visit(i);
    }
  }

  private applyMaterials(): void {
    const color = this.geometry.getAttribute('color') as THREE.BufferAttribute;
    const emissive = this.geometry.getAttribute('aEmissive') as THREE.BufferAttribute;
    const colors = color.array as Float32Array;
    const glow = emissive.array as Float32Array;
    colors.fill(1);
    glow.fill(0);
    // With no light on, a surface's colour could not be seen, so it shows as its own light instead.
    const unlit = this.lights.size === 0;
    const explicit = unlit ? new Float32Array(glow.length) : null;
    let transparent = false;
    const c = new THREE.Color();
    for (const entry of this.materials) {
      const { color: paint, emissive: light, opacity } = entry.material;
      const rgb = paint === undefined ? null : cssColor(paint, c).toArray();
      const lightRgb = light === undefined ? null : cssColor(light, c).toArray();
      if (opacity !== undefined && opacity < 1) transparent = true;
      this.select(entry.query, (i) => {
        if (rgb) {
          colors.set(rgb, i * 4);
          explicit?.set(rgb, i * 3);
        }
        if (lightRgb) glow.set(lightRgb, i * 3);
        if (opacity !== undefined) colors[i * 4 + 3] = opacity;
      });
    }
    if (explicit) for (let i = 0; i < glow.length; i++) glow[i]! += explicit[i]!;
    color.needsUpdate = true;
    emissive.needsUpdate = true;
    if (this.baseMaterial.transparent !== transparent) {
      this.baseMaterial.transparent = transparent;
      this.baseMaterial.needsUpdate = true;
    }
    this.refreshMode();
  }

  private applyFocus(): void {
    const focus = this.focuses[this.focuses.length - 1];
    this.focusMesh.visible = focus !== undefined && this.solo === null;
    if (focus) {
      const mask = this.geometry.getAttribute('focusMask') as THREE.BufferAttribute;
      (mask.array as Uint8Array).fill(0);
      this.select(focus.query, (i) => ((mask.array as Uint8Array)[i] = 255), true);
      mask.needsUpdate = true;
      const within = focus.query.within;
      (this.focusMaterial.uniforms.uWithin!.value as THREE.Vector4).set(within?.east ?? 0, within?.north ?? 0, within?.radius_m ?? 0, within ? 1 : 0);
      this.focusMaterial.uniforms.uDim!.value = focus.dim;
    }
    this.invalidate();
  }

  // ---- Lights --------------------------------------------------------------

  private makeLight(layer: string, spec: ModelLight): LightEntry {
    // A facing white surface reflects a light of intensity pi as full white.
    const strength = (value: number | undefined) => (value ?? 1) * Math.PI * (this.intensities.get(layer) ?? 1);
    const point = (p: ModelPoint) => new THREE.Vector3(p[0], p[1], p[2]);
    let entry: LightEntry;
    if (spec.type === 'sun') {
      const light = new THREE.DirectionalLight();
      const sky = new THREE.HemisphereLight();
      sky.position.set(0, 0, 1);
      const size = this.renderer.capabilities.maxTextureSize >= 4096 ? 4096 : 2048;
      light.shadow.mapSize.set(size, size);
      const shadowCamera = light.shadow.camera;
      shadowCamera.left = shadowCamera.bottom = -this.radius;
      shadowCamera.right = shadowCamera.top = this.radius;
      shadowCamera.near = this.radius * 0.98;
      shadowCamera.far = this.radius * 3.02;
      shadowCamera.updateProjectionMatrix();
      light.shadow.bias = -0.0004;
      // Walls at an angle to the grid are staircases of cell edges. Sampling the shadow a cell and a half out along the
      // shading normal clears the steps, so such a wall is lit as the plane it stands for.
      light.shadow.normalBias = this.site.grid.cell_m * 1.6;
      light.target.position.copy(this.centre);
      entry = {
        layer,
        spec,
        objects: [light, light.target, sky],
        apply: () => {
          const sun = entry.spec as SunLight;
          const azimuth = (sun.azimuth * Math.PI) / 180;
          const altitude = (sun.altitude * Math.PI) / 180;
          const direction = new THREE.Vector3(Math.sin(azimuth) * Math.cos(altitude), Math.cos(azimuth) * Math.cos(altitude), Math.sin(altitude));
          light.position.copy(this.centre).addScaledVector(direction, this.radius * 2);
          // The sun fades out as it crosses the horizon rather than switching off.
          const up = Math.min(1, Math.max(0, (sun.altitude + 0.5) / 1.5));
          cssColor(sun.color ?? '#ffffff', light.color);
          light.intensity = strength(sun.intensity) * up;
          light.castShadow = sun.shadows ?? true;
          cssColor(sun.sky?.color ?? '#ffffff', sky.color);
          sky.groundColor.copy(sky.color).multiplyScalar(0.35);
          sky.intensity = sun.sky ? strength(sun.sky.intensity) : 0;
        },
      };
    } else if (spec.type === 'point') {
      const light = new THREE.PointLight();
      light.decay = 0;
      entry = {
        layer,
        spec,
        objects: [light],
        apply: () => {
          const lamp = entry.spec as PointLight;
          light.position.copy(point(lamp.position));
          cssColor(lamp.color ?? '#ffffff', light.color);
          light.intensity = strength(lamp.intensity);
          light.distance = lamp.range_m ?? 30;
          light.castShadow = lamp.shadows ?? false;
        },
      };
    } else {
      const light = new THREE.SpotLight();
      light.decay = 0;
      entry = {
        layer,
        spec,
        objects: [light, light.target],
        apply: () => {
          const spot = entry.spec as SpotLight;
          light.position.copy(point(spot.position));
          light.target.position.copy(point(spot.target));
          cssColor(spot.color ?? '#ffffff', light.color);
          light.intensity = strength(spot.intensity);
          light.distance = spot.range_m ?? 30;
          light.angle = (((spot.angle_deg ?? 60) / 2) * Math.PI) / 180;
          light.penumbra = spot.softness ?? 0.3;
          light.castShadow = spot.shadows ?? false;
        },
      };
    }
    entry.apply();
    return entry;
  }

  // ---- What layers get -----------------------------------------------------

  /** The `ctx.model` of one layer. Everything added through it is registered with `track` for removal. */
  handle(layer: string, track: (cleanup: () => void) => void): ModelHandle {
    const view = this;
    let cleanupRegistered = false;
    // Materials and focus belong to the layer as a whole; one cleanup clears them.
    const own = () => {
      if (cleanupRegistered) return;
      cleanupRegistered = true;
      track(() => {
        view.materials = view.materials.filter((entry) => entry.layer !== layer);
        view.focuses = view.focuses.filter((entry) => entry.layer !== layer);
        view.applyMaterials();
        view.applyFocus();
      });
    };
    return {
      get calibrated() {
        return view.calibrated;
      },
      addField: (_id: string, style: ModelFieldStyle & { colormap: Colormap }): FieldOverlay => {
        const overlay = new ModelFieldOverlay(layer, view.geometry, view.site, style, {
          floatLinear: view.renderer.extensions.has('OES_texture_float_linear'),
          invalidate: () => view.invalidate(),
          detach: (removed) => {
            view.fields.delete(removed);
            view.scene.remove(removed.mesh);
            view.invalidate();
          },
        });
        overlay.mesh.renderOrder = view.fieldOrder++;
        overlay.setGain(view.intensities.get(layer) ?? 1);
        view.fields.add(overlay);
        view.scene.add(overlay.mesh);
        view.refreshMode();
        track(() => overlay.remove());
        return overlay;
      },
      addLight: <L extends ModelLight>(light: L): LightHandle<L> => {
        const entry = view.makeLight(layer, { ...light });
        const wasUnlit = view.lights.size === 0;
        view.lights.add(entry);
        view.scene.add(...entry.objects);
        if (wasUnlit) view.applyMaterials();
        else view.refreshMode();
        let removed = false;
        const remove = () => {
          if (removed) return;
          removed = true;
          view.lights.delete(entry);
          view.scene.remove(...entry.objects);
          for (const object of entry.objects) (object as Partial<THREE.Light>).dispose?.();
          if (view.lights.size === 0) view.applyMaterials();
          else view.refreshMode();
        };
        track(remove);
        return {
          set: (patch) => {
            Object.assign(entry.spec, patch);
            entry.apply();
            view.invalidate();
          },
          remove,
        };
      },
      sunShadowMask: async (sun: { azimuth: number; altitude: number }, onChange?: () => void, options?: { moving?: boolean }): Promise<FieldFrame | null> => {
        if (onChange) {
          if (!view.sunMaskChanged.has(layer)) track(() => view.sunMaskChanged.delete(layer));
          view.sunMaskChanged.set(layer, onChange);
        }
        await view.buildingsLoaded;
        if (!view.sunMask) {
          const plane = tangentPlane(view.site.origin);
          const corners = view.site.corners.map(([lon, lat]) => plane.toLocal(lon, lat));
          view.sunMask = new SunMask(view.renderer, view.geometry, view.twin, corners, shadowDetail(view.quality));
          if (view.buildings) view.sunMask.setFootprints(view.footprints());
        }
        return view.sunMask.render(sun.azimuth, sun.altitude, options?.moving);
      },
      setMaterial: (target: SurfaceQuery, material: SurfaceMaterial): void => {
        own();
        view.materials.push({ layer, query: target, material });
        view.applyMaterials();
      },
      focus: (region: SurfaceQuery | null, options?: { dim?: number }): void => {
        own();
        view.focuses = view.focuses.filter((entry) => entry.layer !== layer);
        if (region) view.focuses.push({ layer, query: region, dim: Math.min(1, Math.max(0, options?.dim ?? 0.15)) });
        view.applyFocus();
      },
      pick: (x: number, y: number): ModelHit | null => view.pick(x, y),
    };
  }

  /** The camera's ray through a point of the surface image. `x` and `y` are fractions from the top left corner. */
  private ray(x: number, y: number): THREE.Ray {
    const ndcX = (this.mirrored ? 1 - x : x) * 2 - 1;
    const ndcY = 1 - y * 2;
    const unproject = (z: number) => new THREE.Vector3(ndcX, ndcY, z).applyMatrix4(this.camera.projectionMatrixInverse).applyMatrix4(this.camera.matrixWorld);
    const from = unproject(-1);
    return new THREE.Ray(from, unproject(1).sub(from).normalize());
  }

  /**
   * The flat map's own CSS pixel that shows at a point of the surface, in CSS pixels from its top
   * left corner: what a mouse or finger there points at. Through a projector calibration the
   * picture is the map draped on the twin, so the camera's ray is followed onto the twin (or the
   * table-top plane, off the model) and the drape's own transform gives the map pixel there. The
   * same pixel without a calibration, where the surface is the map. Null when the ray meets
   * neither, as above the horizon.
   */
  mapPixelAt(x: number, y: number): [number, number] | null {
    if (!this.calibrated) return [x, y];
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    const ray = this.ray(x / width, y / height);
    const hit = new THREE.Raycaster(ray.origin, ray.direction).intersectObject(this.base, false)[0]?.point ?? ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 0, 1), -this.twin.minZ), new THREE.Vector3());
    if (!hit) return null;
    const [a, b, c, d, e, f] = this.planAffine();
    return [a * hit.x + b * hit.y + c, d * hit.x + e * hit.y + f];
  }

  /** Where a point of the surface image meets the twin. `x` and `y` are fractions from the top left corner. */
  pick(x: number, y: number): ModelHit | null {
    const ray = this.ray(x, y);
    const raycaster = new THREE.Raycaster(ray.origin, ray.direction);
    const hit = raycaster.intersectObject(this.base, false)[0];
    if (!hit?.face) return null;
    const vertex = hit.face.a;
    return {
      position: [hit.point.x, hit.point.y, hit.point.z],
      kind: SURFACE_KINDS[this.twin.kinds[vertex]!] ?? 'ground',
      building: this.buildingId(this.twin.buildings[vertex]!),
    };
  }
}

/** The inverse of a row-major 3 x 3 matrix, or null when it has none. */
function invert3(m: number[]): number[] | null {
  const [a, b, c, d, e, f, g, h, i] = m as [number, number, number, number, number, number, number, number, number];
  const A = e * i - f * h;
  const B = -(d * i - f * g);
  const C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-12) return null;
  return [A / det, -(b * i - c * h) / det, (b * f - c * e) / det, B / det, (a * i - c * g) / det, -(a * f - c * d) / det, C / det, -(a * h - b * g) / det, (a * e - b * d) / det];
}
