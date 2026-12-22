// Draws a layer made of blocks from its recipe (site.md, Layers drawn by blocks). Such a layer has no
// code of its own: its manifest carries the recipe under `custom`, and this player loads
// each data entry, styles it with the SDK's look blocks (`compileLook`) and the table's
// palette, and runs its motion. When the recipe is saved again (the layer builder saves as
// the author edits) the player restyles in place without starting over, so the preview on
// the table stays live and nothing replays unless the data changed.

import {
  datasetUrl,
  feedAt,
  feedToGeojson,
  feedCredits,
  readVenues,
  sunPosition,
  applyLookExpressions,
  boundFilters,
  boundOverrides,
  filterShapes,
  revealLook,
  mapSurface,
  compileLook,
  ease,
  metresPerTableMm,
  motionFor,
  parseCsv,
  SoundStage,
  hearsSound,
  networkFiles,
  placeFiles,
  placeStepTitles,
  rasterPicture,
  cutStrokes,
  rasterProps,
  framesAt,
  framesScale,
  loadSiteFrames,
  lookLegend,
  readShapes,
  resolvePalette,
  styleLook,
  styleMotion,
  followsStyle,
  tableFrame,
  OWN_PERIODS,
  needsObstacles,
  obstacles as obstacleScene,
  AmbienceStage,
} from '@mrstudio/sdk';
import { setTableTime } from './table-time.ts';
import type { ViewScene, RasterPicture, CompiledLook, Recipe, FieldFrame, FieldOverlay, StrokeOverlay, GeoJsonCollection, LayerManifest, LegendItem, LayerModule, RecipeData, Shapes, SiteInfo, TableContext, TableFrame, OwnPeriod } from '@mrstudio/sdk';

const EMPTY: Shapes = { areas: [], paths: [], spots: [] };

/** A data entry that is a raster of values (#601): a GeoTIFF, drawn by a raster look. */
/** Play-head seconds a second for each stretch the controller's Show picks (#917): about a minute through each. */
const STRETCH_PACE: Record<string, number> = { tonight: 900, weekend: 3600, next7: 10800, rolling: 900 };

export function isRasterData(data: RecipeData, site: Pick<SiteInfo, 'data'>): boolean {
  const path = data.path ?? (data.dataset ? site.data?.[data.dataset] : undefined);
  // A GeoTIFF, or a folder of them: hourly rasters, or a stack of frames (#979).
  return typeof path === 'string' && (/\.tiff?$/i.test(path) || !/\.[a-z0-9]+\/?$/i.test(path));
}
/** Seconds a layer takes to fade in when its recipe says `enter: fade` (M4). */
const FADE_S = 1.2;

/** Loaded files, by URL, so restyling and reopening do not fetch again. */
const files = new Map<string, Promise<GeoJsonCollection>>();

/** Where a data entry's file is served, or null for map services (drawn by the WMS layer, not here). */
export function dataUrl(data: RecipeData, site: Pick<SiteInfo, 'data' | 'feeds'>): string | null {
  if (data.dataset) return datasetUrl(site, data.dataset);
  if (data.path) return `/site/${data.path}`;
  return null;
}

/** A CSV of points becomes GeoJSON points, from its longitude and latitude columns. */
function csvPoints(text: string): GeoJsonCollection {
  const rows = parseCsv(text);
  const keys = Object.keys(rows[0] ?? {});
  const find = (names: string[]) => keys.find((k) => names.includes(k.toLowerCase()));
  const lon = find(['lon', 'lng', 'long', 'longitude', 'x']);
  const lat = find(['lat', 'latitude', 'y']);
  if (!lon || !lat) throw new Error('a CSV of points needs longitude and latitude columns (lon, lat)');
  return {
    type: 'FeatureCollection',
    features: rows
      .filter((row) => Number.isFinite(Number(row[lon])) && Number.isFinite(Number(row[lat])))
      .map((row) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [Number(row[lon]), Number(row[lat])] }, properties: row })),
  };
}

/** Loads one data entry as GeoJSON, cached. */
export function loadData(url: string): Promise<GeoJsonCollection> {
  let file = files.get(url);
  if (!file) {
    file = fetch(url).then(async (response) => {
      if (!response.ok) throw new Error(`${url}: ${response.status}`);
      // A web feed (#820) is read and mapped into points as site.json says (#822).
      const feed = feedAt(url);
      if (feed) {
        // Items that only name a venue take its spot from the table's venue list (#825).
        const venues = feed.feed.venues ? await fetch(`/site/${feed.feed.venues}`).then((r) => (r.ok ? r.text() : '')).catch(() => '') : '';
        return feedToGeojson(feed.feed, await response.text(), response.headers.get('content-type') ?? undefined, {}, readVenues(venues)) as GeoJsonCollection;
      }
      if (/\.csv$/i.test(url)) return csvPoints(await response.text());
      const parsed = (await response.json()) as GeoJsonCollection;
      if (parsed?.type !== 'FeatureCollection' || !Array.isArray(parsed.features)) throw new Error(`${url} is not GeoJSON`);
      return parsed;
    });
    file.catch(() => files.delete(url));
    files.set(url, file);
  }
  return file;
}

const geometries = new Map<string, Promise<Shapes>>();
/**
 * Streets, buildings and targets that motions move along or around (#921): only their shapes, in
 * table metres, read once per table and shared by every layer that needs them. Unlike loadData,
 * the GeoJSON itself is not kept, nor the features' columns: Universeum's 39 MB of walkways held
 * the heap at 300 MB or more while Events was on.
 */
export function loadGeometry(url: string, frame: TableFrame): Promise<Shapes> {
  const key = `${url}|${frame.width}|${frame.height}|${frame.toLonLat([0, 0]).join(',')}`;
  let shapes = geometries.get(key);
  if (!shapes) {
    shapes = fetch(url).then(async (response) => {
      if (!response.ok) throw new Error(`${url}: ${response.status}`);
      const parsed = /\.csv$/i.test(url) ? csvPoints(await response.text()) : ((await response.json()) as GeoJsonCollection);
      if (!Array.isArray(parsed?.features)) throw new Error(`${url} is not GeoJSON`);
      for (const feature of parsed.features) feature.properties = {};
      return readShapes(parsed, frame);
    });
    shapes.catch(() => geometries.delete(key));
    geometries.set(key, shapes);
  }
  return shapes;
}

/** A phone's own stretches (#921), as the phone's chips say them. */
const PERIOD_WORDS: Record<OwnPeriod, string> = { tonight: 'Tonight', weekend: 'This weekend', next7: 'Next 7 days' };

const tables = new Map<string, Promise<Record<string, unknown>[]>>();
/** Loads a CSV table (a network's links and series), cached. */
export function loadTable(url: string): Promise<Record<string, unknown>[]> {
  let table = tables.get(url);
  if (!table) {
    table = fetch(url).then(async (response) => {
      if (!response.ok) throw new Error(`${url}: ${response.status}`);
      return parseCsv(await response.text()) as Record<string, unknown>[];
    });
    table.catch(() => tables.delete(url));
    tables.set(url, table);
  }
  return table;
}

/** A site dataset by name, or a file in the site folder by path. */
function siteFile(name: string, site: Pick<SiteInfo, 'data' | 'feeds'>): string | null {
  return dataUrl({ id: name, dataset: name }, site) ?? (/\.[a-z0-9]+$/i.test(name) ? `/site/${name}` : null);
}

/** Rasters of values on the table's grid (#601): every frame of a stack (#979), with their labels and one scale. */
type FieldStack = { frames: FieldFrame[]; labels: string[]; scale: ReturnType<typeof framesScale> | null };

/**
 * The raster looks of a layer drawn by blocks: their coloured fields and the glow along their cut,
 * drawn again only when their props, the palette or the data changed. `env` reads the recipe, the
 * rasters loaded and the layer's time as they are now.
 */
function rasterLooks(ctx: TableContext, env: { recipe: () => Recipe; fields: () => Map<string, FieldStack>; time: () => number }) {
  /**
   * Each raster look's coloured field and the glow along its cut, by look id. A stack of frames
   * (#979) also has `next`, the frame it is fading into, and keeps each frame's picture once made.
   */
  const rasters = new Map<string, { main: FieldOverlay; next: FieldOverlay; edge: StrokeOverlay; key: string; legend: LegendItem[]; pictures: Map<number, RasterPicture>; shown: [number, number]; since: number | null; props: ReturnType<typeof rasterProps>; data: string }>();
  // A raster fades in from when its picture is first drawn, not from when the layer came on: a large
  // GeoTIFF often arrives after the layer's own fade is over, and then simply appeared (#1217).
  const fadeOf = (overlay: { since: number | null }) => (env.recipe().enter === 'cut' ? 1 : ease((env.time() - (overlay.since ?? env.time())) / FADE_S));
  /** Draws the raster looks again: only when their props, the palette or the data changed. */
  const drawRasters = (overrides: Record<string, Record<string, unknown>>) => {
    const wanted = new Set<string>();
    for (const block of env.recipe().look ?? []) {
      if (block.block !== 'raster') continue;
      const stack = block.data ? env.fields().get(block.data) : undefined;
      const field = stack?.frames[0];
      if (!stack || !field) continue;
      wanted.add(block.id);
      let overlay = rasters.get(block.id);
      const empty = { colormap: { stops: [[0, 0, 0, 0, 0], [1, 0, 0, 0, 0]] as [number, number, number, number, number][] }, opacity: 0 };
      if (!overlay) {
        overlay = {
          main: ctx.map.addField(`raster-${block.id}`, { ...empty, smooth: false }),
          next: ctx.map.addField(`raster-${block.id}-next`, { ...empty, smooth: false }),
          // The glowing cut (#1019): a traced line, crisp at any zoom, above the colours.
          edge: ctx.map.addStrokes(`raster-${block.id}-cut`, { opacity: 0 }),
          key: '',
          legend: [],
          pictures: new Map(),
          shown: [-1, -1],
          since: null,
          props: rasterProps(block.props),
          data: block.data!,
        };
        rasters.set(block.id, overlay);
      }
      // The table style's glow reaches the cut too, unless the look was changed by hand.
      const props = rasterProps(styleLook(block, resolvePalette(ctx.site.palette).style).props, overrides[block.id]);
      const key = JSON.stringify([props, stack.frames.map((f) => [f.revision, f.width, f.height]), ctx.site.palette]);
      if (key === overlay.key) continue;
      overlay.key = key;
      overlay.props = props;
      overlay.data = block.data!;
      // Every frame on one scale (#979), so a colour is the same value in each.
      overlay.pictures = new Map();
      overlay.shown = [-1, -1];
      const picture = framePicture(overlay, 0);
      overlay.legend = picture.legend.map((row) => ({ ...row, id: `${block.id}-${row.id}` }));
      overlay.since ??= env.time();
      showFrames(overlay, rasterFrame(block.id, stack.frames.length), true);
    }
    for (const [id, overlay] of rasters) {
      if (wanted.has(id)) continue;
      overlay.main.remove();
      overlay.next.remove();
      overlay.edge.remove();
      rasters.delete(id);
    }
  };
  /** A frame's picture, made once per style (#979). */
  const framePicture = (overlay: NonNullable<ReturnType<typeof rasters.get>>, index: number): RasterPicture => {
    let picture = overlay.pictures.get(index);
    if (!picture) {
      const stack = env.fields().get(overlay.data)!;
      const frame = stack.frames[Math.min(index, stack.frames.length - 1)]!;
      picture = rasterPicture(frame, overlay.props, resolvePalette(ctx.site.palette), stack.frames.length > 1 && stack.scale ? stack.scale : undefined);
      overlay.pictures.set(index, picture);
    }
    return picture;
  };
  /** Where a raster look's frames are now (#979): the Through time motion on it, held by the controller's When. */
  const rasterFrame = (lookId: string, count: number): { index: number; blend: number } => {
    if (count <= 1) return { index: 0, blend: 0 };
    const motion = (env.recipe().motion ?? []).find((m) => m.on === lookId && m.block === 'timeline');
    const held = ctx.params.time_play === false ? Number(ctx.params.time_at) / 100 : null;
    // Without a Through time motion a stack shows its first frame unless the controller holds another.
    if (!motion) return framesAt(count, 0, { blend: true }, held ?? 0);
    return framesAt(count, env.time(), motion.props ?? {}, held);
  };
  /** Shows frame `at.index` and fades the next one in over it by `at.blend`. */
  const showFrames = (overlay: NonNullable<ReturnType<typeof rasters.get>>, at: { index: number; blend: number }, restyle = false) => {
    const alpha = fadeOf(overlay);
    const next = at.blend > 0.001 ? at.index + 1 : -1;
    if (restyle || overlay.shown[0] !== at.index) {
      const picture = framePicture(overlay, at.index);
      overlay.main.setStyle({ colormap: picture.colormap, opacity: overlay.props.opacity * alpha, smooth: false });
      overlay.main.set(picture.frame);
      const frame = picture.frame;
      overlay.edge.set(cutStrokes(picture, [frame.width, frame.height], [ctx.site.extent.width_m, ctx.site.extent.height_m], metresPerTableMm(ctx.site)));
      overlay.edge.setOpacity(picture.cut.length ? alpha : 0);
    }
    if (next >= 0 && (restyle || overlay.shown[1] !== next)) {
      const picture = framePicture(overlay, next);
      overlay.next.setStyle({ colormap: picture.colormap, smooth: false });
      overlay.next.set(picture.frame);
    }
    overlay.next.setStyle({ opacity: next >= 0 ? overlay.props.opacity * alpha * at.blend : 0 });
    overlay.shown = [at.index, next];
  };
  /** Rasters fade in with the rest; after that their style is left alone (#596). */
  const fadeIn = (dt: number) => {
    const fading = [...rasters.values()].some((o) => o.since !== null && env.time() - dt - o.since < FADE_S + 0.1);
    if (fading) {
      const overrides = boundOverrides(env.recipe(), ctx.params).look;
      for (const block of env.recipe().look ?? []) {
        const overlay = rasters.get(block.id);
        if (!overlay || overlay.since === null || env.time() - dt - overlay.since >= FADE_S + 0.1) continue;
        const alpha = fadeOf(overlay);
        const props = rasterProps(block.props, overrides[block.id]);
        overlay.main.setStyle({ opacity: props.opacity * alpha });
        if (overlay.shown[1] < 0) overlay.next.setStyle({ opacity: 0 });
        overlay.edge.setOpacity(props.edge_glow > 0 ? alpha : 0);
      }
    }
  };
  return { rasters, drawRasters, rasterFrame, showFrames, fadeIn };
}

/** The files the motions of a recipe read besides its data: datasets, those only their shapes are read from, and CSV tables. */
function filesNeeded(recipe: Recipe, params: TableContext['params'], isTable: (name: string) => boolean) {
    const datasets = new Set<string>();
    /** Of those, the ones only their shapes are read from (#921). */
    const shapesOnly = new Set<string>();
    const csvs = new Set<string>();
    // The controller may switch the motion (a bound select): the files follow the motion on show.
    const bound = boundOverrides(recipe, params).motion;
    for (const m of recipe.motion ?? []) {
      if (m.block !== 'place') continue;
      const { datasets: d } = placeFiles({ ...(m.props ?? {}), ...(bound[m.id] ?? {}) });
      Object.values(d).forEach((name) => (datasets.add(name!), shapesOnly.add(name!)));
    }
    // A network's links are a table or lines, its series a table, its streets lines (#280).
    for (const m of recipe.motion ?? []) {
      if (m.block !== 'network') continue;
      const f = networkFiles(m.props ?? {});
      if (f.links) (isTable(f.links) ? csvs : datasets).add(f.links);
      if (f.series) csvs.add(f.series);
      if (f.streets) (datasets.add(f.streets), shapesOnly.add(f.streets));
    }
    // Rays aim at a dataset of points (#980).
    for (const m of recipe.motion ?? []) {
      if (m.block !== 'rays' || typeof m.props?.targets !== 'string' || !m.props.targets) continue;
      datasets.add(m.props.targets);
      shapesOnly.add(m.props.targets);
    }
    // Rings that stop at walls and rays that bounce need the buildings (#980, #981).
    if (needsObstacles(recipe)) (datasets.add('buildings'), shapesOnly.add('buildings'));
    // A file another motion reads columns from is read whole.
    for (const m of recipe.motion ?? []) if (m.block === 'network' && networkFiles(m.props ?? {}).links) shapesOnly.delete(networkFiles(m.props ?? {}).links!);
    return { datasets: [...datasets], shapesOnly: [...shapesOnly], csvs: [...csvs] };
}

/** Reads everything a recipe draws from: its data, the streets crowds walk on, and the motions' other files. */
async function loadRecipeFiles(ctx: TableContext, frame: TableFrame, env: { recipe: () => Recipe; networks: () => string[]; placeNeeds: () => ReturnType<typeof filesNeeded> }) {
    const next = new Map<string, Shapes>();
    const nextFields = new Map<string, { frames: FieldFrame[]; labels: string[]; scale: ReturnType<typeof framesScale> | null }>();
    await Promise.all(
      (env.recipe().data ?? []).map(async (data) => {
        // A raster of values (#601) comes from the host already laid on the table's grid.
        if (isRasterData(data, ctx.site)) {
          if (!data.dataset) return;
          try {
            // Every frame of a stack (#979); one file is one frame.
            const { frames, labels } = await loadSiteFrames(ctx.site, data.dataset);
            if (frames.length) nextFields.set(data.id, { frames, labels, scale: frames.length > 1 ? framesScale(frames) : null });
          } catch (error) {
            console.warn(`[custom ${env.recipe().name}] ${data.id}: ${(error as Error).message}`);
          }
          return;
        }
        const url = dataUrl(data, ctx.site);
        if (!url) return;
        try {
          next.set(data.id, readShapes(await loadData(url), frame));
        } catch (error) {
          console.warn(`[custom ${env.recipe().name}] ${data.id}: ${(error as Error).message}`);
        }
      }),
    );
    const nextStreets = new Map<string, Shapes>();
    await Promise.all(
      env.networks().map(async (name) => {
        const url = dataUrl({ id: name, dataset: name }, ctx.site);
        if (!url) return console.warn(`[custom ${env.recipe().name}] the site has no '${name}' dataset for a crowd to walk on`);
        try {
          nextStreets.set(name, await loadGeometry(url, frame));
        } catch (error) {
          console.warn(`[custom ${env.recipe().name}] ${name}: ${(error as Error).message}`);
        }
      }),
    );
    const needs = env.placeNeeds();
    const nextExtra = new Map<string, Shapes>();
    const nextTables = new Map<string, Record<string, unknown>[]>();
    await Promise.all([
      ...needs.datasets.map(async (name) => {
        const url = siteFile(name, ctx.site);
        if (!url) return console.warn(`[custom ${env.recipe().name}] the site has no '${name}' dataset`);
        try {
          nextExtra.set(name, needs.shapesOnly.includes(name) ? await loadGeometry(url, frame) : readShapes(await loadData(url), frame));
        } catch (error) {
          console.warn(`[custom ${env.recipe().name}] ${name}: ${(error as Error).message}`);
        }
      }),
      ...needs.csvs.map(async (name) => {
        const url = siteFile(name, ctx.site);
        if (!url) return;
        try {
          nextTables.set(name, await loadTable(url));
        } catch (error) {
          console.warn(`[custom ${env.recipe().name}] ${name}: ${(error as Error).message}`);
        }
      }),
    ]);
  return { shapes: next, fields: nextFields, streets: nextStreets, extraShapes: nextExtra, extraTables: nextTables };
}

/**
 * What the table shows now, told to the other screens: the network's step, a raster stack's frame,
 * the time on show, the time strip, what is on, a phone's own lists and the one table time. Each is
 * sent only when it changed, at its own pace.
 */
function nowPublisher(ctx: TableContext, tableClock: object, env: { clock: { position: number }; rasters: ReturnType<typeof rasterLooks>; fields: () => Map<string, FieldStack>; looks: () => CompiledLook[]; time: () => number }) {
  const { rasters, rasterFrame, showFrames } = env.rasters;
  const { clock } = env;
  let shownStep = -1;
  let shownTime: string | null = null;
  let sinceBars = 1;
  let shownShare: number | null = null;
  let barsKey = '';
  let sinceOn = 1;
  // The time and play head go to every screen; 5 a second is smooth there and cheap (#919).
  let sinceTime = 1;
  let onKey = '';
  let sincePeriods = 2;
  let periodsKey = '';
  let sinceInstant = 1;
  return (dt: number, network: CompiledLook['network']): void => {
    const time = env.time();
    const looks = env.looks();
    const fields = env.fields();
    // The time the table shows, for the controller, ribbons and dashboards to bind to.
    const step = network ? Math.floor(clock.position) : -1;
    if (step !== shownStep) {
      shownStep = step;
      // The latest change announced (#338): its words stay on the controller until the next one.
      let note: string | null = null;
      for (let k = step; network && k >= 0 && note === null; k--) note = network.notes[k] ?? null;
      ctx.publish({ network_time: network ? (network.labels[step] ?? '') || null : null, network_step: network ? step : null, network_steps: network ? network.steps : null, network_note: note });
    }
    // A raster look's frames (#979) move on with the play head.
    let frameLabel: string | null = null;
    for (const [id, overlay] of rasters) {
      const stack = fields.get(overlay.data);
      if (!stack || stack.frames.length <= 1) continue;
      const at = rasterFrame(id, stack.frames.length);
      showFrames(overlay, at);
      frameLabel ??= stack.labels[at.blend > 0.5 ? at.index + 1 : at.index] ?? null;
    }
    // The year or date on show, for the controller's Now panel (#95).
    const timed = looks.find((look) => look.timeLabel);
    const label = timed ? timed.timeLabel!(time) : frameLabel;
    // Where the play head is in the period, for the time strip's marker (#829), to a tenth of a percent.
    const share = timed?.timeShare ? Math.round(timed.timeShare(time) * 1000) / 10 : null;
    sinceTime += dt;
    if ((label !== shownTime || share !== shownShare) && (sinceTime >= 0.2 || (shownTime === null) !== (label === null))) {
      sinceTime = 0;
      shownTime = label;
      shownShare = share;
      ctx.publish({ time_label: label, ...(share !== null ? { time_share: share } : {}) });
    }
    // The controller's time strip (#829): items per hour by group, night, starts. Worked out
    // again only when the looks or the hour change.
    sinceBars += dt;
    if (sinceBars >= 1) {
      sinceBars = 0;
      const striped = looks.find((look) => look.bars);
      const bars = striped ? striped.bars!({ where: ctx.site.origin, sunAltitude: (ms, lat, lon) => sunPosition(ms, lat, lon).altitude }) : null;
      const key = bars ? JSON.stringify([bars.from, bars.to, bars.starts, bars.groups]) : '';
      if (key !== barsKey) {
        barsKey = key;
        ctx.publish({ time_bars: bars });
      }
    }
    // What is on at the play head (#832): the phones' list, the controller's, the TV's count.
    sinceOn += dt;
    if (sinceOn >= 0.5) {
      sinceOn = 0;
      const listed = looks.find((look) => look.onNow);
      const on = listed ? listed.onNow!(time) : null;
      const key = on ? JSON.stringify([on.label, on.total, on.items.map((i) => [i.id, i.state])]) : '';
      if (key !== onKey) {
        onKey = key;
        ctx.publish({
          whats_on: on,
          on_total: on ? on.total : null,
          on_caption: on ? (on.total === 1 ? `${on.label} · 1 on` : `${on.label} · ${on.total} on`) : null,
          on_groups: on ? on.groups.slice(0, 6).map((g) => ({ label: g.name, value: g.count, ...(g.colour ? { slot: g.colour } : {}) })) : null,
        });
      }
    }
    // A phone's own list (#921): everything on tonight, this weekend and the next 7 days, so a
    // visitor can look ahead without moving the table. Sent again only when a list changes.
    sincePeriods += dt;
    if (sincePeriods >= 2) {
      sincePeriods = 0;
      const listed = looks.find((look) => look.onIn);
      const lists = listed ? Object.fromEntries(OWN_PERIODS.map((p) => [p, listed.onIn!(p, PERIOD_WORDS[p])])) : null;
      const key = lists ? JSON.stringify(Object.values(lists).map((l) => [l.label, l.items.map((i) => [i.id, i.state])])) : '';
      if (key !== periodsKey) {
        periodsKey = key;
        ctx.publish({ whats_on_periods: lists });
      }
    }
    // One table time (#836): the play head's instant moves Sunlight, Cool paths and walkers too.
    sinceInstant += dt;
    if (sinceInstant >= 0.25) {
      sinceInstant = 0;
      const timed = looks.find((look) => look.timeInstant);
      setTableTime(tableClock, timed ? timed.timeInstant!(time) : null);
    }
  };
}

/** Sounds on points (#150): cards on the controller, taps on the table, and steps that play one. */
function soundPoints(ctx: TableContext, frame: TableFrame, env: { looks: () => CompiledLook[]; current: () => LayerManifest | undefined }) {
  type Card = { id: string; label: string; colour: string; at: [number, number]; playing: boolean };
  const cards = (): (Card & { look: CompiledLook; point: number; xy: readonly [number, number] })[] =>
    env.looks().flatMap((look) =>
      (look.sounds?.list() ?? []).map((c) => ({
        id: `${look.id}/${c.point}`,
        label: c.label,
        colour: c.colour,
        at: frame.toLonLat(c.at).map((v) => Math.round(v * 1e6) / 1e6) as [number, number],
        playing: c.playing,
        look,
        point: c.point,
        xy: c.at,
      })),
    );
  /** A step or the controller asked for a sound by name or id; it plays once the sounds are loaded. */
  let wanted = String(ctx.params.play ?? '').trim();
  const playWanted = () => {
    if (!wanted) return;
    const key = wanted.toLowerCase();
    const hit = cards().find((c) => c.id === wanted || c.label.toLowerCase() === key);
    if (!hit) return;
    hit.look.sounds!.cue(hit.point);
    wanted = '';
  };
  /** The sound nearest a place on the table, within `reach` metres. */
  const nearest = (xy: readonly number[], reach: number) => {
    let best: ReturnType<typeof cards>[number] | null = null;
    let bestDistance = reach;
    for (const c of cards()) {
      const d = Math.hypot(c.xy[0] - xy[0]!, c.xy[1] - xy[1]!);
      if (d <= bestDistance) {
        best = c;
        bestDistance = d;
      }
    }
    return best;
  };
  // A tap on a sound point on the table plays it; it goes through the host so every view hears of it.
  const hasSoundTool = () => (env.current()?.tools ?? []).some((t) => t.id === 'sound');
  ctx.pointer.on((sample) => {
    if (sample.phase !== 'down' || !hasSoundTool()) return;
    const reach = Math.max(8, metresPerTableMm(ctx.site) * 8);
    const hit = nearest(sample.point, reach);
    if (hit) ctx.sendTool('sound', { type: 'Point', coordinates: hit.at }).catch(() => {});
  });
  let published = '';
  let sincePublish = Infinity;
  return {
    nearest,
    /** A step or the controller asks for a sound by name or id. */
    want: (name: string) => {
      wanted = name;
    },
    /** Each frame: plays what was asked for once it is loaded, and tells the controller its cards. */
    tick: (dt: number) => {
    playWanted();
    sincePublish += dt;
    if (sincePublish >= 0.25) {
      sincePublish = 0;
      const list = cards().map(({ id, label, colour, at, playing }) => ({ id, label, colour, at, playing }));
      const text = JSON.stringify(list);
      if (text !== published) {
        published = text;
        ctx.publish({ sounds: list.length ? list : null });
      }
    }
    },
  };
}

/** North on the table, a unit vector in table metres, for directions (#982). */
function northOn(site: SiteInfo, frame: TableFrame): [number, number] {
  const o = site.origin;
  const a = frame.toTable([o.lon, o.lat]);
  const b = frame.toTable([o.lon, o.lat + 0.001]);
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
}

/**
 * The legend the looks give (#622), for a recipe written by hand or by a tool: one the
 * author saved in the recipe wins, and is already in the manifest. Set only when it changed.
 */
function legendPublisher(ctx: TableContext, env: { recipe: () => Recipe; rasters: ReturnType<typeof rasterLooks>['rasters']; looks: () => CompiledLook[] }) {
  let legendKey = '';
  return () => {
    const rows = env.recipe().legend?.length
      ? []
      : lookLegend(
          (env.recipe().look ?? []).map((block) => ({
            block,
            rows: block.block === 'raster' ? (env.rasters.get(block.id)?.legend ?? []) : (env.looks().find((look) => look.id === block.id)?.legend ?? []),
          })),
        ).slice(0, 12);
    const key = JSON.stringify(rows);
    if (key === legendKey) return;
    legendKey = key;
    ctx.legend.set(rows);
  };
}

/** What a look's motion is given by the table it plays on. Read when the looks are made, except the functions, which are asked each frame. */
interface MotionEnv {
  ctx: TableContext;
  frame: TableFrame;
  streets: () => Map<string, Shapes>;
  extraShapes: () => Map<string, Shapes>;
  extraTables: () => Map<string, Record<string, unknown>[]>;
  sounds: SoundStage;
  ambience: AmbienceStage;
  pointerAt: () => [number, number] | null;
  sendMix: (parts: { label: string; share: number; colour: string }[]) => void;
  obstaclesNow: () => ViewScene | undefined;
  /** One play head (#969): the timeline follows the network's clock. */
  oneClock: boolean;
  networkOf: () => CompiledLook['network'];
  clockPosition: () => number;
  /** A jump on the time strip while playing (#829), taken once. */
  takeJump: () => number | null;
  placeStage: { revealed: number; since: number };
}

/** Gives a look's motion what it needs from the table: streets to walk on, the sound stages, the buildings in the way, the play heads. */
function wireMotion(motion: ReturnType<typeof motionFor>, env: MotionEnv): void {
  const { ctx, frame } = env;
  if (motion.gravity) motion.gravity = { ...motion.gravity, streets: env.streets().get(String(motion.gravity.network ?? 'streets')) };
  if (motion.sound) motion.sound = { ...motion.sound, stage: env.sounds };
  if (motion.ambience) motion.ambience = { ...motion.ambience, stage: env.ambience, at: env.pointerAt, mix: env.sendMix };
  // Waves and rays meet the buildings (#980, #981); rays aim at targets or follow the pointer.
  const scene = env.obstaclesNow();
  if (scene) motion.obstacles = scene;
  if (motion.rays) {
    const aim = typeof motion.rays.targets === 'string' ? env.extraShapes().get(motion.rays.targets) : undefined;
    motion.rays = { ...motion.rays, aim: aim ? aim.spots.map((s) => s.point) : [], at: env.pointerAt };
  }
  // Through time (#95): the controller's Play and When hold the sweep where it is put.
  if (motion.timeline) {
    // Things that start and end (#828, #829): the controller picks the period and the pace.
    // Show (#917): Now is live through the next days; a stretch plays at a pace that fits it,
    // unless a Present step set its own.
    motion.timeline = {
      ...motion.timeline,
      stretch: () => {
        const chosen = typeof ctx.params.time_period === 'string' && ctx.params.time_period ? ctx.params.time_period : null;
        const set = Number(ctx.params.time_speed);
        const pace = chosen === 'now' ? 1 : set > 1 ? set : chosen ? STRETCH_PACE[chosen] : undefined;
        return { ...(chosen ? { period: chosen === 'now' ? 'next7' : chosen } : {}), ...(pace ? { speed: pace } : {}) };
      },
      position: () => {
        if (env.oneClock) {
          const steps = env.networkOf()?.steps;
          return steps ? Math.min(1, env.clockPosition() / Math.max(1, steps - 1)) : null;
        }
        if (ctx.params.time_play === false) return Number(ctx.params.time_at) / 100;
        // A jump on the time strip while playing: play carries on from there.
        return env.takeJump();
      },
    };
  }
  if (motion.network) {
    const f = networkFiles(motion.network);
    motion.network = {
      ...motion.network,
      inputs: {
        linkShapes: f.links ? env.extraShapes().get(f.links) : null,
        linkRows: f.links ? env.extraTables().get(f.links) : null,
        series: f.series ? env.extraTables().get(f.series) : null,
        streets: f.streets ? env.extraShapes().get(f.streets) : null,
      },
      position: env.clockPosition,
    };
  }
  if (motion.place) {
    const { datasets } = placeFiles(motion.place);
    const shapesOf = (name?: string) => (name ? env.extraShapes().get(name) : undefined);
    motion.place = {
      ...motion.place,
      frame,
      extras: { streets: shapesOf(datasets.streets), buildings: shapesOf(datasets.buildings) },
      stage: () => env.placeStage,
    };
  }
}

/**
 * The table side of a layer drawn by blocks. `current` reads the layer's manifest as it is now;
 * `watch` calls back when it is saved again.
 */
export function recipeModule(current: () => LayerManifest | undefined, watch: (callback: () => void) => () => void): LayerModule {
  return {
    manifest: current()!,
    async table(ctx: TableContext) {
      const frame = tableFrame(ctx.site);
      const surface = mapSurface(ctx.map.addCanvas('drawing'), frame);
      let recipe: Recipe = current()?.recipe ?? { name: '' };
      let shapes = new Map<string, Shapes>();
      /** Rasters of values on the table's grid (#601), by data entry id: every frame of a stack (#979), with their labels and one scale. */
      let fields = new Map<string, { frames: FieldFrame[]; labels: string[]; scale: ReturnType<typeof framesScale> | null }>();
      const rasterKit = rasterLooks(ctx, { recipe: () => recipe, fields: () => fields, time: () => time });
      const { rasters, drawRasters } = rasterKit;
      /** Street networks that crowds walk on, by dataset name. */
      let streets = new Map<string, Shapes>();
      /** Place motions' other files (streets, buildings, targets, CSV tables), by name. */
      let extraShapes = new Map<string, Shapes>();
      let extraTables = new Map<string, Record<string, unknown>[]>();
      /** The buildings as obstacles for waves and rays (#980, #981), made once from their shapes. */
      let walls: { from: Shapes; scene: ViewScene } | null = null;
      const obstaclesNow = (): ViewScene | undefined => {
        const b = extraShapes.get('buildings');
        if (!b) return undefined;
        if (walls?.from !== b) walls = { from: b, scene: obstacleScene(b.areas) };
        return walls.scene;
      };
      const north = northOn(ctx.site, frame);
      /** Where the mouse or a finger last was on the table, for rays from the pointer (#980). */
      let pointerAt: [number, number] | null = null;
      ctx.pointer.on((sample) => {
        if (sample.phase === 'leave' || sample.phase === 'up') return;
        if (sample.phase === 'move' && sample.source !== 'mouse' && !sample.pressed) return;
        pointerAt = [sample.point[0], sample.point[1]];
      });
      const placeNeeds = () => filesNeeded(recipe, ctx.params, isTable);
      const isTable = (name: string) => /\.csv$/i.test(siteFile(name, ctx.site) ?? '');
      const networks = () => [...new Set((recipe.motion ?? []).filter((m) => m.block === 'gravity').map((m) => String(m.props?.network ?? 'streets')))];
      let looks: CompiledLook[] = [];
      // Sounds play on the table itself; the editor's preview shows the rings silently unless
      // the author asked to listen there (#150).
      const sounds = new SoundStage({ audible: hearsSound() });
      ctx.onCleanup(() => sounds.stop());
      // Sound by area (#984): its loops, and the mix last sent to the controller.
      const ambience = new AmbienceStage({ audible: hearsSound() });
      ctx.onCleanup(() => ambience.stop());
      let mixSent = '';
      const sendMix = (parts: { label: string; share: number; colour: string }[]) => {
        const key = JSON.stringify(parts);
        if (key === mixSent) return;
        mixSent = key;
        // As a share per category, for a bars widget or the controller's Now panel.
        ctx.publish({ sound_mix: parts.length ? parts.map((p) => ({ label: p.label, value: p.share, colour: p.colour })) : null, sound_caption: parts.length ? parts.slice(0, 3).map((p) => `${p.label} ${p.share}%`).join(' · ') : null });
      };
      let dataKey = '';
      let styleKey = '';
      /** A jump on the time strip while playing (#829), taken by the next frame. */
      let jump: number | null = null;
      // One play head (#969): a layer with a network and a timeline (not over events) plays both
      // on the network's clock, so a roof lights up in the same hour its flow runs down the street.
      // The timeline's Play and When drive it; the host gives no second Play and Time.
      const oneClock = (() => {
        const motions = recipe.motion ?? [];
        const timelines = motions.filter((m) => m.block === 'timeline');
        return motions.some((m) => m.block === 'network') && timelines.length > 0 && !timelines.some((m) => m.props?.end_column);
      })();
      let time = 0;
      let loading: Promise<void> | null = null;
      /** Where Next is in a place motion that steps (#341), and the time it got there. */
      const placeStage = { revealed: ctx.steps.revealed, since: 0 };
      // This layer's hold on the table time (#836), so it does not follow itself.
      const tableClock = {};
      let placeSteps = '';

      const loadAll = async () => {
        ({ shapes, fields, streets, extraShapes, extraTables } = await loadRecipeFiles(ctx, frame, { recipe: () => recipe, networks, placeNeeds }));
        styleKey = '';
      };

      const motionEnv: MotionEnv = {
        ctx,
        frame,
        streets: () => streets,
        extraShapes: () => extraShapes,
        extraTables: () => extraTables,
        sounds,
        ambience,
        pointerAt: () => pointerAt,
        sendMix,
        obstaclesNow,
        oneClock,
        networkOf: () => networkOf(),
        clockPosition: () => clock.position,
        takeJump: () => {
          const at = jump;
          jump = null;
          return at;
        },
        placeStage,
      };
      // Restyles when the recipe, the control values or the palette changed; reloads only when the data did.
      const refresh = () => {
        const nextData = JSON.stringify([recipe.data ?? [], networks(), placeNeeds()]);
        if (nextData !== dataKey) {
          dataKey = nextData;
          // The credits of the feeds it reads (#831), for the controller's Credits page.
          const credits = feedCredits(recipe, ctx.site.feeds);
          ctx.publish({ source: credits.length ? credits.join(' · ') : null });
          loading = loadAll().then(() => {
            loading = null;
          });
          return;
        }
        if (loading) return;
        // The play head's params are read live (#919): a When drag, Play, Show or a pace must not
        // rebuild the looks, which on Universeum meant 3.5 s of street routing each time.
        const { time_at: _at, time_play: _play, time_period: _period, time_speed: _speed, ...styled } = ctx.params as Record<string, unknown>;
        const key = JSON.stringify([recipe.look, recipe.motion, recipe.controls, styled, ctx.site.palette]);
        if (key === styleKey) return;
        styleKey = key;
        const palette = resolvePalette(ctx.site.palette);
        const mm = metresPerTableMm(ctx.site);
        const overrides = boundOverrides(recipe, ctx.params);
        // "Show only" on the controller (#38): the features each look keeps.
        const filters = boundFilters(recipe, ctx.params);
        const vars = { params: ctx.params as Record<string, unknown>, shared: ctx.shared as Record<string, unknown>, site: ctx.site as unknown as Record<string, unknown> };
        // A category reveal (#1032): Next brings out the categories of one look one at a time.
        const revealing = (recipe.motion ?? []).find((m) => m.block === 'reveal' && m.on);
        let revealTitles: string[] = [];
        looks = (recipe.look ?? [])
          .map((block) => {
            // The table style (Design › Table styles): its pace on the look's motion, its lines and glow on the look.
            const follows = followsStyle(block);
            const paced = follows ? { motion: (recipe.motion ?? []).map((m) => (m.on === block.id ? { ...m, props: styleMotion(m.block, m.props ?? {}, palette.style) } : m)) } : recipe;
            const motion = motionFor(paced, block.id, overrides.motion);
            wireMotion(motion, motionEnv);
            // A look's own worked-out columns and "where" rule (#669), then the controller's "show only".
            const own = applyLookExpressions((block.data && shapes.get(block.data)) || EMPTY, block.props, vars);
            const shown = filterShapes(own, filters[block.id]);
            let drawn = styleLook(block, palette.style);
            if (revealing?.on === block.id) {
              const rows = [...shown.areas, ...shown.paths, ...shown.spots].map((shape) => shape.properties ?? {});
              ({ look: drawn, titles: revealTitles } = revealLook(drawn, rows, palette, placeStage.revealed));
            }
            return compileLook(drawn, shown, palette, mm, { ...motion, table: { width: frame.width, height: frame.height, north } }, overrides.look[block.id]);
          })
          .filter((look): look is CompiledLook => look !== null);
        drawRasters(overrides.look);
        publishLegend();
        if (!(recipe.motion ?? []).some((m) => m.block === 'sound')) sounds.stop();
        // A place motion that steps: Next shows the places, then starts the motion (#341).
        const stepping = (recipe.motion ?? []).find((m) => m.block === 'place' && { ...m.props, ...overrides.motion[m.id] }.reveal === true);
        const titles = stepping ? placeStepTitles(String({ ...stepping.props, ...overrides.motion[stepping.id] }.motion ?? '')) : revealTitles;
        if (JSON.stringify(titles) !== placeSteps) {
          placeSteps = JSON.stringify(titles);
          ctx.steps.define(titles.length, titles);
        }
      };

      const publishLegend = legendPublisher(ctx, { recipe: () => recipe, rasters, looks: () => looks });

      const stop = watch(() => {
        recipe = current()?.recipe ?? recipe;
        refresh();
      });
      ctx.onCleanup(stop);
      refresh();
      await loading;
      refresh();

      const soundCards = soundPoints(ctx, frame, { looks: () => looks, current });

      // ---- A network's play head (#280): one for the layer, paused and scrubbed from the controller ----
      const playParam = oneClock ? 'time_play' : 'network_play';
      const clock = { position: 0, playing: ctx.params[playParam] !== false };
      const networkOf = () => looks.find((look) => look.network)?.network;
      const stepSeconds = () => Number((recipe.motion ?? []).find((m) => m.block === 'network')?.props?.step_s) || 2;
      const seek = () => {
        const at = Number(oneClock ? ctx.params.time_at : ctx.params.network_at);
        const steps = networkOf()?.steps ?? 1;
        // When moves column to column, so its 100 % is the last step, not the end of it.
        const span = oneClock ? Math.max(0, steps - 1) : steps;
        if (Number.isFinite(at)) clock.position = Math.min(steps - 1e-6, Math.max(0, (at / 100) * span));
      };
      let seekWhenLoaded = oneClock ? ctx.params.time_play === false : Number(ctx.params.network_at) > 0;
      const publishNow = nowPublisher(ctx, tableClock, { clock, rasters: rasterKit, fields: () => fields, looks: () => looks, time: () => time });
      ctx.onCleanup(() => setTableTime(tableClock, null));

      ctx.onFrame((dt) => {
        time += dt;
        refresh();
        const network = networkOf();
        // A held moment waits for the network's steps before it can be found.
        if (network && seekWhenLoaded) {
          seekWhenLoaded = false;
          seek();
        }
        if (network && clock.playing) clock.position = (clock.position + dt / stepSeconds()) % Math.max(1, network.steps);
        publishNow(dt, network);
        sounds.audible = hearsSound();
        ambience.audible = sounds.audible;
        const view = surface.begin(time);
        // Fade in unless the author chose Appear: the editor shows Fade in when nothing is set (#1217).
        const alpha = recipe.enter === 'cut' ? 1 : ease(time / FADE_S);
        for (const look of looks) look.draw(view, time, alpha);
        rasterKit.fadeIn(dt);
        soundCards.tick(dt);
      });
      return {
        step: (revealed) => {
          if (revealed === placeStage.revealed) return;
          Object.assign(placeStage, { revealed, since: time });
          // A category reveal draws again with the categories out so far.
          if ((recipe.motion ?? []).some((m) => m.block === 'reveal')) {
            styleKey = '';
            refresh();
          }
        },
        update: (changed) => {
          if (changed.includes('play')) soundCards.want(String(ctx.params.play ?? '').trim());
          if (changed.includes(playParam)) clock.playing = ctx.params[playParam] !== false;
          if (changed.includes(oneClock ? 'time_at' : 'network_at')) seek();
          const events = (recipe.motion ?? []).some((m) => m.block === 'timeline' && m.props?.end_column);
          if (events && changed.includes('time_at') && ctx.params.time_play !== false) jump = Number(ctx.params.time_at) / 100;
          refresh();
        },
        tool: (input) => {
          if (input.tool !== 'sound') return;
          const geometry = input.geometry as { type?: string; coordinates?: number[] } | null;
          if (geometry?.type !== 'Point' || !Array.isArray(geometry.coordinates)) return;
          // A card sends its own point; a phone's tap may land a little off, so take the nearest within 40 m.
          const hit = soundCards.nearest(frame.toTable([geometry.coordinates[0]!, geometry.coordinates[1]!]), 40);
          hit?.look.sounds!.cue(hit.point);
        },
      };
    },
  };
}
