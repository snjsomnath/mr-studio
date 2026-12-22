// Written by scripts/site-types.mjs from docs/contracts/site.schema.json (#537, #543). Do not edit.

export interface SiteJson {
  format: number;
  id: string;
  name: string;
  origin: LonLat;
  extent: Extent;
  timezone?: string | null;
  table?: Table | null;
  scene: SceneSpec;
  /** The table's library: every dataset, by id (docs/authoring-model.md, "Data"). */
  data?: Record<string, Data>;
  /** Which dataset is in use for each kind of known data that has more than one version:
   * `{ "buildings": "buildings-2035" }`. A kind left out uses its only dataset, or the one
   * without a variant. */
  known?: Record<string, string>;
  basemap?: Basemap;
  /** Every layer, by id. Each is defined once; everything else refers to it by id. */
  layers?: Record<string, Layer>;
  /** Every layer set, reveal and slideshow, by id. */
  groups?: Record<string, Group>;
  /** Base: drawn under everything (the base map). */
  base?: Member[];
  /** At rest: plays while the table is idle and steps aside when anything opens. */
  at_rest?: Member[];
  /** The controller's list, in rail order. */
  top?: TopItem[];
  /** The labels the controller's list uses, in the order their groups of buttons sit. */
  labels?: Label[];
  /** The table's colours (#93): a built-in set and the slots this table changes. */
  palette?: Palette | null;
  tv?: unknown;
  /** Outside compute the table's layers reach through the host (#278): programs the host
   * starts beside the table (a Python model in its own venv) or addresses it forwards to. */
  services?: Service[];
  /** How the table's surfaces render (#134): `{ "quality": "draft" | "good" | "best", "sounds": 0..1 }`. */
  display?: unknown;
  branding?: Branding;
  /** Where the table's data came from and on what terms (#731): sources, licences, credits
   * and whether a file may travel with the table. See `data_licences.rs`. */
  data_licences?: DataLicence[];
  /** The table's pictures, video and sounds by their path (#1202): the name each is shown by
   * in the editor's Library, New layer and lists, when the author gave one. The file keeps
   * its name, so every layer and slide that shows it keeps working, and Undo takes it back. */
  media?: Record<string, MediaName>;
}

export interface LonLat {
  lon: number;
  lat: number;
}

export interface Extent {
  width_m: number;
  height_m: number;
  /** Bearing of the table's "up" edge, clockwise from north. */
  rotation_deg?: number;
}

export interface Table {
  width_cm: number;
  height_cm: number;
  tile_cm?: number | null;
  /** The edge of the projected image where visitors stand. At-a-glance info goes there first,
   * because for a viewer at the front the model hides what is projected on the far side. */
  front?: TableSide | null;
  /** What the projector's blank space around the model shows, per side (present.md, Ribbon). */
  ribbons?: Ribbons;
  /** A soft glow in the projector's blank space in the model's own colours (#476, present.md, Ambient glow). */
  glow?: Glow | null;
  /** How the projected table opens when it starts and after the controller's Reset: the place
   * building itself from its streets, buildings and trees (the default, #697), the layers fading
   * in one after another, or the zoom in from the city around it (#446). */
  intro?: Intro | null;
  /** The table's mix (docs/authoring-model.md, Sound): master volume, the opening's music,
   * quiet when idle, and how far At rest sounds duck while something is open. */
  sound?: TableSound;
  /** How long the opening lasts (#775): short, normal (the default) or long. The music keeps
   * time with it, so its big moment still lands as the dark lifts. */
  intro_length?: IntroLength | null;
}

/** A side of the projected image. */
export type TableSide = 'top' | 'bottom' | 'left' | 'right';

export interface Ribbons {
  top?: Ribbon | null;
  bottom?: Ribbon | null;
  left?: Ribbon | null;
  right?: Ribbon | null;
}

/** One side's ribbon: `"off"`, `"auto"` (use the free band when there is one) or a size. */
export type Ribbon = RibbonMode | RibbonSize;

export type RibbonMode = 'off' | 'auto';

export interface RibbonSize {
  cm: number;
}

/** The ambient glow around the model: the colours along the model's edges, or one colour for all of it. */
export interface Glow {
  on?: boolean;
  /** 0 to 1: how bright the glow is at the model's edge. */
  strength?: number;
  colours?: GlowColours;
}

export type GlowColours = 'edges' | 'one';

/** The projected table's opening (present.md, Opening). */
export type Intro = 'build' | 'fade' | 'zoom';

/** The table's mix (Design › Table sound). Sound plays from the table's speakers; phones stay silent. */
export interface TableSound {
  /** Master volume of every layer's sound, 0 to 1. Default 1. */
  volume?: number | null;
  /** The music the opening plays (#784): the grand reveal (the default), a startup-style bloom,
   * or a sunrise of two chords, or none. Its volume is `display.sounds`. */
  intro?: IntroSound | null;
  /** At rest sounds go silent while the table is idle: since it went home, nobody has opened anything. */
  quiet_when_idle?: boolean;
  /** How loud At rest sounds stay while something is open, 0 to 1. Default 0.25. */
  duck?: number | null;
}

/** The opening's music (present.md, Opening), made live on the table, timed to the build. */
export type IntroSound = 'reveal' | 'bloom' | 'sunrise' | 'none';

/** The opening's length (present.md, Opening): how long the build lasts. */
export type IntroLength = 'short' | 'normal' | 'long';

export interface SceneSpec {
  /** Metres per cell of the scene's grid. */
  cell_m: number;
  /** How known buildings are baked. Their file is the library's known `buildings`. */
  buildings?: Buildings;
  /** How known terrain is baked. */
  terrain?: Terrain;
  mesh?: Mesh | null;
  /** How known trees are baked. */
  trees?: Trees;
  /** Buildings around the table that only shape the wind (#488): footprints reaching past the
   * table's edge. Nothing draws them. */
  context?: WindContext | null;
  /** What covers the ground and the soil under it (#624): where stormwater soaks in, runs fast
   * or drains away. Left out, the site's `streets` and `walkways` are read
   * as OpenStreetMap surfaces; `[]` reads none. */
  surfaces?: SurfaceSource[] | null;
}

/** How the scene bakes the table's known buildings (the library's `known` data holds the file). */
export interface Buildings {
  /** Whether the footprints are raised into the top surface. Turn off when a mesh
   * provides the building shapes and the footprints are only drawn. */
  extrude?: boolean;
}

/** How the scene bakes the table's known terrain. */
export interface Terrain {
  /** The terrain has the buildings raised in it (a surface model, #344): the ground under each
   * footprint, and one cell around it, is set back to the ground beside it when baking. */
  flatten_buildings?: boolean;
}

/** A 3D model of the site's top surface (ground and buildings), rasterised into the dsm.
 * A mesh has no georeference of its own, so the manifest places it. */
export interface Mesh {
  /** An STL (binary or ASCII), OBJ or GLB file. */
  path: string;
  /** Which of the file's axes points up. CAD and 3D printing use Z, glTF and many modelling tools Y. */
  up?: Up;
  /** Whether the model is a mirror image (its X axis is flipped), as some exports are. */
  mirror?: boolean;
  /** A model in map coordinates (#344): this point of the file, in its own units with the
   * up axis made Z, is taken as its origin, so the numbers stay small. The anchor is where it lies. */
  offset?: number[] | null;
  /** Where the mesh's own origin (0, 0) is, after `offset`. */
  anchor: LonLat;
  /** Metres per mesh unit. */
  unit_m?: number;
  /** Compass bearing of the mesh's +Y axis, clockwise from north. +X is 90 degrees clockwise from +Y. */
  bearing_deg?: number;
  /** Elevation of the mesh's z = 0, in the terrain's height datum. */
  base_m?: number;
  /** The mesh's ground never matches the terrain exactly. Cells where the mesh is less
   * than this above the terrain stay ground instead of becoming low obstacles. */
  ground_tolerance_m?: number;
}

/** The up axis of a mesh file. */
export type Up = 'z' | 'y';

/** How the scene bakes the table's known trees. */
export interface Trees {
  crown_radius_m?: number;
}

/** Footprints around the table, for the wind kernel only (#488). */
export interface WindContext {
  /** GeoJSON footprints. Those inside the table are left to `buildings`. */
  path: string;
  /** How far past the table's edge they count, in metres. */
  reach_m?: number;
}

/** One source of ground surfaces or soils (#624). Exactly one of `data` and `path`. */
export interface SurfaceSource {
  /** A dataset of the site, by its name in `data` (or `buildings`, `trees`… of the scene). */
  data?: string | null;
  /** Or a file in the site folder: GeoJSON, or a GeoTIFF of class codes. */
  path?: string | null;
  /** How to read it. Default `osm`. */
  classes?: SurfaceClasses;
  /** The property that names the surface or soil, for `kind` (default `kind`) and `soil`
   * (default: SGU's `jg2_tx`, else the first text property that names a soil). */
  property?: string | null;
  /** How wide a point is on the ground, metres. Default by surface: a drain 1, a rain garden 4, else 3. */
  size_m?: number | null;
  /** `EPSG:<code>` of a GeoTIFF that does not name its coordinate system itself. */
  crs?: string | null;
}

/** How a surface source names what is on the ground (#624). */
export type SurfaceClasses = 'osm' | 'nmd' | 'soil' | 'kind';

/** One dataset of the library, `data.<id>` in site.json. */
export interface Data {
  /** Its name for people. Default: its id. */
  name?: string | null;
  source: DataSource;
  /** For `file`: the path in the site folder (GeoJSON, GeoTIFF, CSV, SVG, a picture, a video, a sound). */
  path?: string | null;
  /** For `feed`: the web feed the host fetches on a timer (#820). */
  feed?: Feed | null;
  /** For `service`: a WMS map. */
  wms?: Wms | null;
  /** For `service`: an XYZ tile URL template with `{z}`, `{x}` and `{y}`. */
  tiles?: string | null;
  /** Which kind of known data it is, when the table knows what its content means. */
  known?: KnownKind | null;
  /** For known data with more than one version: which one this is, such as `2035`. The
   * site's `known` picks the version in use. */
  variant?: string | null;
  /** For known buildings and trees: where each one's height comes from. */
  height?: Height | null;
  /** `EPSG:<code>` of a GeoTIFF that does not name its coordinate system itself. */
  crs?: string | null;
  /** For raw little-endian f32 terrain (`.f32`): its columns and rows, covering the extent,
   * row 0 at the top. A GeoTIFF carries its own size and place. */
  cells?: Cells | null;
  /** It stays on this computer: never in a shared table, a copy or a recording's export. */
  local?: boolean;
  /** For `visitors`: how long what visitors make is kept. Default `always`. */
  keep?: Keep | null;
  /** For `analysis`: the calculation that makes it and its settings. */
  analysis?: Analysis | null;
  /** Who made it, shown by every layer that draws it. */
  credit?: string | null;
  licence?: string | null;
  /** What the data is expected to hold (#985): the columns a handover promises, their kind,
   * unit, range and allowed values, ids that must match another dataset, and for a GeoTIFF or a
   * folder of frames the range of its values. `mrstudio validate` and `check_table` warn about
   * every miss; the table still opens. */
  expects?: Expects | null;
}

/** Where a dataset comes from. */
export type DataSource = 'file' | 'feed' | 'service' | 'visitors' | 'analysis';

/** A dataset from a web feed (#820). Contract in docs/contracts/site.md, "Feeds". */
export interface Feed {
  /** Its name for people. Default: the dataset's name. */
  name?: string | null;
  /** The connection in Sources it is fetched through (its id), which holds the server and any key. */
  source: string;
  /** The address on that server: a path such as `/v1/events?lang=en`, added to the
   * connection's address, or a whole address on the same server. */
  path?: string;
  /** Where the list of items is in a JSON answer, as dotted keys (`events`, `data.items`).
   * Needed for paging; pages' lists are joined into one answer. */
  list?: string | null;
  /** How to ask for the next page. Without it, one request. */
  pages?: FeedPages | null;
  /** Minutes between fetches. Default 60; at least 5. */
  every_min?: number | null;
  /** The ready-made reading this feed was set up with (`goteborg-co`), for the editor. */
  preset?: string | null;
  /** The table's venue list for this feed (#825), a CSV in the site folder (`name`, `aliases`,
   * `lon`, `lat`): items without coordinates take their venue's spot. */
  venues?: string | null;
  /** Which field fills each role of an item (#822): `{ "title": "title.rendered", "dates":
   * "information.dates", "lat": "...", "keep": ["pricing.free"] }`. Guessed when left out. */
  mapping?: FeedMapping | null;
  /** The category map (#826): the provider's categories folded into groups, tried in order. */
  groups?: FeedGroup[];
  /** The credit the source asks for (#831), shown while a layer reading this feed is on:
   * "Source: goteborg.com/Göteborg & Co". */
  credit?: string | null;
  /** Its licence, named beside the credit: "CC BY 4.0". */
  licence?: string | null;
  /** The group of items no group takes. Default "Other". */
  other_group?: string | null;
  /** Its colour: a palette slot or `#rrggbb`. Default `@neutral`. */
  other_colour?: string | null;
}

/** How a feed asks for its pages (#820). */
export interface FeedPages {
  /** `page` (1, 2, 3…), `offset` (0, size, 2 × size…) or `next` (an address in the answer). */
  by: FeedPaging;
  /** The query parameter that carries the page or offset (`page`, `offset`, `start`). */
  param?: string | null;
  /** The query parameter for the page size (`per_page`, `limit`), and the size asked for. */
  size_param?: string | null;
  size?: number | null;
  /** With `by: next`, where the next page's address is in the answer, as dotted keys (`links.next`). */
  next?: string | null;
  /** The most pages fetched. Default and most: 50. */
  max?: number | null;
}

export type FeedPaging = 'page' | 'offset' | 'next';

/** Which field of a feed's rows fills each role (#822). Fields are dotted paths in the rows. */
export interface FeedMapping {
  id?: string | null;
  title?: string | null;
  start?: string | null;
  end?: string | null;
  /** A list of dates, each with its own start and end. */
  dates?: string | null;
  /** When it repeats (#824): an iCal RRULE or weekly opening hours such as "Tue–Sun 11–17". */
  repeat?: string | null;
  lon?: string | null;
  lat?: string | null;
  place?: string | null;
  address?: string | null;
  category?: string | null;
  link?: string | null;
  free?: string | null;
  /** Other fields to carry onto the table. Pictures never are (their rights are the photographer's). */
  keep?: string[];
}

/** A group of a feed's category map (#826). */
export interface FeedGroup {
  name: string;
  /** A palette slot (`@cat1`) or `#rrggbb`. */
  colour?: string | null;
  /** The provider's categories it takes, compared without case, accents or punctuation. */
  match?: string[];
  /** Only in this season, `MM-DD/MM-DD`; it may wrap the new year (`11-15/01-06`). */
  season?: string | null;
}

/** A WMS map. Sign-in, when the service needs it, comes from the app's Sources manager by
 * `source`; nothing secret is in the site. */
export interface Wms {
  url: string;
  layers: string;
  styles?: string | null;
  format?: string | null;
  source?: string | null;
}

/** A kind of known data. */
export type KnownKind = 'buildings' | 'terrain' | 'trees' | 'streets' | 'walkways' | 'water' | 'table';

/** Where each building's or tree's height comes from. With none of the three, a column named
 * `height`, else the kind's usual height (12 m a building, 8 m a tree). */
export interface Height {
  /** The column with each one's height in metres. */
  column?: string | null;
  /** Or the column with each building's storeys (OpenStreetMap's `building:levels`), at
   * [`STOREY_M`] each. */
  storeys?: string | null;
  /** The height, in metres, of one that has none in its column, or of every one when there is no column. */
  metres?: number | null;
}

/** The size of a raw grid of values. */
export interface Cells {
  columns: number;
  rows: number;
}

/** How long visitor data is kept. */
export type Keep = 'visit' | 'always';

/** A calculation the engine runs on known data (sunlight, wind, stormwater). */
export interface Analysis {
  kind: string;
  settings?: Record<string, unknown>;
}

/** A dataset's data contract (#985): what a handover says it holds. */
export interface Expects {
  /** For GeoJSON and CSV: the columns, by name. */
  columns?: Record<string, ColumnExpects>;
  /** For a GeoTIFF or a folder of frames: the unit of its values, as people write it (`dBm`). */
  unit?: string | null;
  /** For a GeoTIFF or a folder of frames: the lowest and highest plausible value. */
  min?: number | null;
  max?: number | null;
}

/** One column of a data contract. Every column is required unless `optional`. */
export interface ColumnExpects {
  /** What its values are. Numbers written as text are warned about under `number`. */
  type?: ColumnKind | null;
  /** Its unit, as people write it (`dBm`, `m`); said in the warnings. */
  unit?: string | null;
  /** The lowest and highest plausible value. */
  min?: number | null;
  max?: number | null;
  /** The only values it may hold. */
  values?: string[];
  /** Every value is an id in another dataset's column, as `<dataset>.<column>`: `antennas.id`. */
  matches?: string | null;
  /** It may be missing from the file. */
  optional?: boolean;
}

/** What a column's values are. */
export type ColumnKind = 'number' | 'text' | 'time';

export interface Basemap {
  background?: string;
  /** A MapLibre style URL, or null for no basemap. */
  style?: string | null;
}

/** `layers.<id>` in site.json. Its look is made by code (`package`: a core layer or a
 * layer package in the site) or by blocks (`look`, `motion`, `interaction`), never both. */
export interface Layer {
  /** The code behind its look: a core layer id (`sunlight`) or a path to a layer package
   * in the site (`./layers/ecom`). Without it, the blocks draw it. */
  package?: string | null;
  /** The package's settings, as its layer.json declares them (today's controls' values). */
  settings?: Record<string, unknown>;
  /** The datasets it draws, by data id. They move and are controlled together. */
  draws?: string[];
  /** Datasets it only reads (lookups such as well logs behind tap info), by data id. */
  inputs?: string[];
  /** How each dataset is drawn (2D only). A block's `data` names a data id. */
  look?: RecipeBlock[];
  /** What moves: reveals, pulses, particles, attractors, time. */
  motion?: RecipeBlock[];
  /** What a visitor can do: tap, step, pointer. */
  interaction?: RecipeBlock[];
  /** Controls, as in layer.json; a control's `bind` names the block prop it drives. */
  controls?: unknown[];
  legend?: LegendItem[];
  /** How it comes onto the table and leaves it. */
  enter?: Transition | null;
  /** The effect behind it on the controller's attract loop. */
  attract?: Attract | null;
  /** Ids of its controls that the controller and phones do not show. The editor still does. */
  hide_controls?: string[];
  /** It covers the whole table (a picture, a video, an aerial photo): Base hides under it. */
  covers_map?: boolean;
  /** What it plays: its Sound tab (docs/authoring-model.md, Sound). */
  sound?: Sound | null;
  card?: Card;
}

/** One block of a layer drawn by blocks. The block names are the SDK's (docs/blocks.md). */
export interface RecipeBlock {
  /** Names the block so controls and other blocks can refer to it. */
  id: string;
  /** Which block: `points`, `lines`, `fill`, `raster`, `glow`, `pulse`, `particles`, `tap-info`… */
  block: string;
  /** The data it draws or reads, by `data[].id`. */
  data?: string | null;
  /** For motion and interaction: the look block it acts on. */
  on?: string | null;
  props?: Record<string, unknown>;
}

/** One row of a layer's legend on the controller (present.md, Stage). */
export interface LegendItem {
  id: string;
  label: string;
  color?: string | null;
  shape?: string | null;
  /** A heading over this row and the ones after it with the same group (#622): which scale the rows belong to. */
  group?: string | null;
}

export type Transition = 'cut' | 'fade';

/** The effect behind a layer on the controller's attract loop (present.md, Button). */
export interface Attract {
  effect: string;
}

/** A layer's sound. The table plays a file itself; a column or built-in is played by the layer's code. */
export interface Sound {
  play: SoundPlay;
  /** When it plays. Default `showing`. */
  when?: SoundWhen | null;
  /** 0 to 1. Default 0.6. */
  volume?: number | null;
  /** For point sounds: how far from a point it is heard, in metres. */
  reach_m?: number | null;
}

/** What a layer plays: a sound file (a path in the table, `data/sounds/…`), a column of the data
 * it draws naming a file per feature, or a built-in sound of its package. */
export type SoundPlay = {
  file: string;
} | {
  column: string;
} | {
  builtin: string;
};

export type SoundWhen = 'showing' | 'value' | 'motion' | 'tap';

/** What people read about a layer or a group. Where the item sits decides how it is used:
 * at the top level it is the controller button; inside a slideshow, the slide's title,
 * caption and source; inside a set or reveal, the name on the visitor's switch. */
export interface Card {
  name?: string | null;
  description?: string | null;
  /** An icon name from the editor's set, such as `sun` or `route`. */
  icon?: string | null;
  /** Who made what it shows, one line under its name (#659). */
  credit?: string | null;
  /** Where what it shows comes from, as a slide's source line. */
  source?: string | null;
  /** What the guide says about it (#98): the guide's phone and the editor only. */
  notes?: string | null;
  /** How the controller shows its legend (#660). Without it, `auto`. */
  legend?: LegendMode | null;
  /** "How this works" (#1024): boxes of a heading and text, such as "What you are seeing" or
   * "Built on". When there are any, they replace the package's own. */
  info?: InfoBox[];
}

/** How much of a layer's legend the controller shows (#660). */
export type LegendMode = 'auto' | 'full' | 'compact' | 'off';

/** One box of a layer's "How this works" (#1024): a heading and plain text, where links and
 * DOIs become links. */
export interface InfoBox {
  title: string;
  text: string;
}

/** `groups.<id>` in site.json. */
export interface Group {
  kind: GroupKind;
  members: Member[];
  /** The kind's settings. Slideshow: `advance` (`tap` or `timer`), `loop`, `transition`,
   * `transition_s`, `then` (`stop` or `then-next`). Reveal: `shape` (`lens` or `line`),
   * `top` (the member shown on top, by ref) and the drawing settings of that shape. Set: none. */
  settings?: Record<string, unknown>;
  card?: Card;
}

export type GroupKind = 'set' | 'reveal' | 'slideshow';

/** A place in a group, Base or At rest: what it shows, and the settings of the place. */
export interface Member {
  /** A layer id or a group id. */
  ref: string;
  place?: Place;
}

/** Settings that belong to where an item sits, never to the item. */
export interface Place {
  /** In a set, Base or At rest: whether it starts on. Default on. */
  on?: boolean | null;
  /** In a set: how opaque a supporting layer is, 0 to 1. */
  opacity?: number | null;
  /** In a slideshow: how long it stays up when the slideshow runs on a timer. */
  seconds?: number | null;
  /** In a slideshow: how it comes in, unless the slideshow says otherwise. */
  transition?: StepTransition | null;
  transition_s?: number | null;
  /** In a slideshow: what Next does after its own steps, unless the slideshow says otherwise. */
  then?: Reveal | null;
  /** How loud its sound plays here, 0 to 1. */
  volume?: number | null;
  /** In a slideshow: the table time it sets as it comes in (a slide at nine in the morning). */
  time?: TableTime | null;
  /** In a set: visitors may switch it on and off from their phones. */
  switchable?: boolean;
}

/** How a sequence goes from one step to the next (#43). `Fade` cross-fades the two layers;
 * `Dip` fades the old one out to the empty map, then the new one in. */
export type StepTransition = 'cut' | 'fade' | 'dip';

export type Reveal = 'stop' | 'then-next';

/** The table's time: its date and hour, which layers with a date or hour clock follow. */
export interface TableTime {
  /** `YYYY-MM-DD`. */
  date?: string | null;
  /** Hours from midnight in the table's time zone, 0 to 24. */
  hour?: number | null;
}

/** One entry of `top`, the controller's list, in rail order. */
export interface TopItem {
  /** A layer id or a group id. */
  ref: string;
  labels?: string[];
  /** For an item with no label: the rail it sits on. */
  side?: ButtonSide | null;
  /** Kept off the controller and phones without taking it out of the table (#58). */
  hidden?: boolean;
}

export type ButtonSide = 'left' | 'right';

/** One entry of `labels` in site.json. */
export interface Label {
  name: string;
  /** The rail its buttons sit on. Without it, the controller shares the rails out. */
  side?: ButtonSide | null;
}

/** The table style (Design › Table styles): one of the built-in sets the SDK knows (`night`
 * when missing), the slots this table overrides, by slot name, as `#rrggbb`, and the style's
 * variants where this table changes them. Layers refer to slots (`@accent`, `@cat3`), so
 * changing the palette recolours them all; every look that follows the style takes the
 * variants (`packages/sdk/src/draw/table-style.ts`). */
export interface Palette {
  set?: string | null;
  slots?: Record<string, string>;
  /** Line widths, point sizes and outlines, a factor from 0.5 to 2. */
  lines?: number | null;
  /** Glows, a factor from 0 (none) to 2. */
  glow?: number | null;
  /** How far Base dims while a layer is open, 0 (not at all) to 0.8. */
  backdrop?: number | null;
  /** How fast things move, a factor from 0.5 to 2. */
  pace?: number | null;
}

/** One outside service (#278). Exactly one of `run` and `url`. Contract in docs/contracts/site.md. */
export interface Service {
  /** What layers call it by: `requires.services` and `ctx.service(id)`. */
  id: string;
  /** Its name for people, in the operator's view. Default: the id. */
  name?: string | null;
  /** A program the host starts with the table and keeps running. */
  run?: ServiceRun | null;
  /** A service that runs elsewhere, such as `https://ecom.example.org`. The host forwards to it. */
  url?: string | null;
  /** The path that answers 200 when the service is ready. Default `/`. */
  health?: string | null;
}

/** How the host starts a service of this site. */
export interface ServiceRun {
  /** Its folder, relative to the site, for example `services/ecom`. */
  cwd: string;
  /** The program and its arguments. `{port}` is the port the host picked for it, and
   * `{python}` the Python of `venv` (or of this computer when there is none). */
  command: string[];
  /** A virtual environment, relative to `cwd`, for example `.venv`. The host makes it on the
   * first start when it is missing, and installs `requirements` into it. */
  venv?: string | null;
  /** A requirements file, relative to `cwd`, installed when the venv is made or the file changed. */
  requirements?: string | null;
  /** Extra environment variables. `{port}` is filled in here too. Keys go in Sources and keys, never here. */
  env?: Record<string, string>;
  /** Environment variables filled from Sources and keys when the service starts (#972): the
   * variable, then the source's id for its key, or `<id>.user` for its user name. For example
   * `{ "GRB_WLSACCESSID": "gurobi.user", "GRB_LICENSEID": "gurobi" }`. The key stays on
   * the computer that runs the table; site.json only names it. */
  secrets?: Record<string, string>;
  /** Seconds the service may take to answer its health path after it starts. Default 60. */
  start_s?: number | null;
}

export interface Branding {
  title?: string | null;
  logo?: string | null;
  /** The line under the title on the controller's home screen, for visitors (#73). */
  welcome?: string | null;
  /** The languages visitors can switch between (#80), the first the table starts in:
   * `["en", "sv"]`. Empty or one language: no switch. */
  languages?: string[];
  /** The site's own words in other languages, by language and then by the English text:
   * `{ "sv": { "Sample district": "Exempelstadsdelen" } }`. Titles, the welcome line, button
   * names, slide titles and the like. A layer's own words are in its package (`locales/`). */
  translations?: Record<string, Record<string, string>>;
}

/** A `site.json` `data_licences` entry: the terms of some of the table's files. */
export interface DataLicence {
  /** Site-relative paths. A path ending in `/` or `*` covers everything under it. */
  files: string[];
  /** Who it came from, such as "Lantmäteriet" or "SGU". */
  source: string;
  /** The licence, such as "CC0", "ODbL-1.0", "CC BY 4.0" or "FUK". */
  licence?: string | null;
  /** The credit to show, such as "© Lantmäteriet". */
  attribution?: string | null;
  /** Whether it may travel with the table. Worked out from the licence when left out. */
  share?: Share | null;
  note?: string | null;
}

/** Whether a file may leave this computer with the table. */
export type Share = 'open' | 'attribution' | 'restricted';

/** A `site.json` `media` entry (#1202). */
export interface MediaName {
  /** The name it is shown by, such as "Aerial photo 1990". */
  name: string;
}
