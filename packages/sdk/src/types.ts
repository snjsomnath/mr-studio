// Shared types. These mirror docs/contracts/*.md; change them together.

import type { EntityGlyph } from './draw/glyphs.ts';
import type { PeriodUnit } from './time/period.ts';
import type { Paint } from './recipe/recipe-scales.ts';

import type * as SiteModel from './site-types.ts';

export const PROTOCOL = 1;
export const LAYER_API = 1;

/** `guide` is the guide's phone (#98): it drives tours and reads their notes. */
export type Role = 'table' | 'tv' | 'phone' | 'dev' | 'guide';

// ---- Layer manifest -------------------------------------------------------

interface ControlBase {
  id: string;
  label: string;
  /** One or two sentences on what it does, shown as the control's tooltip in the editor (#64, #88). */
  help?: string;
  /**
   * The editor's time bar (#61) drives this control: `hour` a time of day in hours, `date` the day,
   * `progress` a share of a run (0 to 100), `play` the layer's own play switch.
   */
  clock?: 'hour' | 'date' | 'progress' | 'play';
  /** Phone participants may change it. Default: true for a `primary` control, false otherwise (#335). */
  phone?: boolean;
  /** Show only while other controls have these values. */
  visibleWhen?: Record<string, unknown>;
  /**
   * How prominent it is on the controller (docs/contracts/present.md): `primary` controls are large and
   * come first, `secondary` (the default) sit in a row under them, `more` wait behind "More settings".
   * `state` is never shown: a value the layer keeps for itself in its params, so every surface
   * shares it, such as where a video is (#194).
   */
  tier?: 'primary' | 'secondary' | 'more' | 'state';
  /**
   * Which tab of the layer's Format pane it sits in (docs/authoring-model.md, "Format pane"):
   * `data` what it draws or reads, `look` (the default) how it is drawn, `motion` what moves,
   * `sound` what it plays, `interaction` what a visitor or the guide does with it. A setting an
   * analysis lists (crates/mrs-site/analyses.json `settings`) belongs to the computed data instead.
   */
  tab?: ControlTab;
}
export type ControlTab = 'data' | 'look' | 'motion' | 'sound' | 'interaction';
export interface RangeControl extends ControlBase {
  type: 'range';
  min: number;
  max: number;
  step?: number;
  unit?: string;
  default: number;
  /**
   * A value the layer publishes, shown in place of the number while it has one: a network's
   * Time slider is a share of its series but reads "19:00" (#338).
   */
  shows?: string;
  /**
   * A shared value with a time strip to draw behind the slider (#829): items per hour by group,
   * night shaded, and where items start (`EventBars`). Tapping the strip jumps there.
   */
  bars?: string;
}
export interface SelectControl extends ControlBase {
  type: 'select';
  options: { value: string; label: string }[];
  default: string;
}
export interface ToggleControl extends ControlBase {
  type: 'toggle';
  default: boolean;
}
export interface DateControl extends ControlBase {
  type: 'date';
  default: string;
  /** Days offered as one-tap choices: `MM-DD` in the year shown, or `today`. */
  presets?: { label: string; value: string }[];
}
/**
 * A year, month, day or hour a visitor steps through with ‹ and › (#678): `2024`, `2024-03`,
 * `2024-03-15` or `2024-03-15T14`, kept between `min` and `max`. Layers and panels read it from
 * params like any value; a data query can filter on it.
 */
export interface PeriodControl extends ControlBase {
  type: 'period';
  unit: PeriodUnit;
  default: string;
  min?: string;
  max?: string;
}
export interface ColorControl extends ControlBase {
  type: 'color';
  default: string;
}
export interface TextControl extends ControlBase {
  type: 'text';
  default: string;
  /**
   * The value is the id of a source from the Sources manager (#41) of one of these kinds
   * (`vasttrafik`, `lantmateriet`, `mapbox`, `carto`, `wms`, `wmts`, `arcgis`, `tiles`). The
   * editor offers the sources set up on this computer; the host signs requests with its key.
   */
  sources?: string[];
  /**
   * The value names something the table has (#306): a dataset or a file of one of these kinds.
   * The editor offers a list of them to pick from, and Add media, instead of a box to type in.
   */
  media?: MediaKind[];
  /** With `media`: the value is the dataset's name (the default) or the file's path in the table folder. */
  mediaBy?: 'name' | 'path';
  /** The value is a column of the dataset the layer's control with this id names (#306). */
  columnsOf?: string;
  /**
   * The value is one or more layers (comma-separated) of the map service the layer's other
   * controls name, by id: its address, its kind (`wms` or `arcgis`) and its sign-in (#306).
   */
  serviceLayers?: { url: string; service?: string; source?: string };
  /**
   * The value is the id of a built-in web map (#1097): a list of the catalogue's maps of these
   * kinds, grouped by theme and searchable by name, provider or theme.
   */
  webMaps?: ('wms' | 'wfs')[];
  /** What an empty value means, shown as the first choice of a list (`media`, `columnsOf`), such as "Built-in birdsong". Default "None". */
  none?: string;
}
/**
 * What a table's media are (#306), as `GET /api/media` lists them: `map` (GeoJSON), `table` (CSV),
 * `raster` (GeoTIFF), `drawing` (SVG), `picture`, `video`, `sound`, `model` (the 3D model), `data` (other files).
 */
export type MediaKind = 'map' | 'table' | 'raster' | 'drawing' | 'picture' | 'video' | 'sound' | 'model' | 'data';
export interface ActionControl extends ControlBase {
  type: 'action';
  /**
   * Pressed with a few words typed first (#462), such as a comment on a sketch mark: `prompt`
   * is the field's placeholder, `max` its length (default 120). The layer's `action` gets them.
   */
  words?: { prompt?: string; max?: number };
}
export type Control = RangeControl | SelectControl | ToggleControl | DateControl | PeriodControl | ColorControl | TextControl | ActionControl;

export interface ToolSpec {
  id: string;
  type: 'point' | 'line' | 'polygon';
  label?: string;
  /** False: inputs from other surfaces play no attention cue on the table (#105). Default true. */
  cue?: boolean;
  /** A line drawn with one stroke of the finger instead of tapped corners (#335): a pen. */
  freehand?: boolean;
}

/**
 * A set of things on the table a visitor can pick and change one by one (#279): the buildings of
 * an energy community, the stops of a line. Each entity is a feature of `dataset`, named by its
 * `key` property, and has its own values for `controls`. The controller shows the picked one's
 * controls under its name; the host keeps the values in `params.entities[set][entity]`.
 */
export interface EntitySet {
  /** The set's id, unique in the layer: `params.entities[id]`. */
  id: string;
  /** A dataset from site.json `data`, or known data by its kind (`buildings`, `streets`…). Name known data the layer cannot do without in `needs`. */
  dataset: string;
  /** The feature property that names each entity: unique, a string or a number. `#` is the feature's place in the dataset. */
  key: string;
  /** The feature property shown as its name. Default `key`. */
  label?: string;
  /** A feature property for changes to many at once, such as the owner: "Apply to all of <owner>". */
  group?: string;
  /** What one entity is called on the controller, such as "Building". Default "Item". */
  name?: string;
  /** Each entity's values. Actions are not allowed; `phone: true` lets phones change it. */
  controls: Exclude<Control, ActionControl>[];
  /**
   * Feature properties the controller shows for the picked entity, read only (#38: a custom
   * layer's "tap to read"). A set may have facts and no controls.
   */
  facts?: (string | EntityFact)[];
  /**
   * One fact read big at the top of the picked one's card (#1045), such as an energy class: a
   * badge in the colour the entity has on the table (`colour`, the look's paint), beside its name.
   */
  headline?: EntityFact & { colour?: Paint };
  /**
   * A log of layers read from another dataset (#602): a well's or a borehole's soil and rock from
   * the top down, drawn as a column on the controller for the picked entity.
   */
  log?: EntityLog;
  /**
   * Small flat bars or rings drawn at each entity on the table and on map panels (#678), from a
   * property, the entity's own control value or a value the layer publishes per entity.
   */
  glyph?: EntityGlyph;
  /** Milliseconds of quiet before the table's `entities` handler runs, for layers that call a model on change. Default 0. */
  debounce_ms?: number;
}

/**
 * A fact read on the controller with its own words (#410): "Noise 48 dB" rather than "Noise db 48".
 * `scale` multiplies a number first (0.31 with scale 100 and unit % reads "31 %").
 */
export interface EntityFact {
  column: string;
  label?: string;
  unit?: string;
  scale?: number;
  /** Decimals for a number. Default: none for whole numbers, else up to two. */
  decimals?: number;
  /**
   * A number compared with every other entity of the set (#1045): the card draws a strip with
   * the range, the middle value and this one, and says how many are lower.
   */
  compare?: boolean;
  /**
   * Yes/no columns read as one fact (#1045): the words of each column that is set (true, 1, yes,
   * ja), joined, such as a building's kinds of ventilation. `column` is then only its name.
   */
  flags?: Record<string, string>;
}

/**
 * Where an entity's log is (#602): rows of another dataset, one per layer, found by the entity's
 * key in `key`, each from a depth to a depth with a material: `{ dataset: "well-logs", key:
 * "BRUNNS_ID", from: "FRANDJUP", to: "TILLDJUP", material: "JORD_BERG" }`.
 */
export interface EntityLog {
  /** A dataset from site.json `data`, or known data by its kind. Name known data the layer cannot do without in `needs`. */
  dataset: string;
  /** The column of the log that holds the entity's key. */
  key: string;
  /** Columns of each layer's top and bottom, as depths. */
  from: string;
  to: string;
  /** The column that says what the layer is: clay, sand, rock. */
  material: string;
  /** A column of remarks shown beside a layer. */
  note?: string;
  /** The depths' unit. Default `m`. */
  unit?: string;
  /** What the column is called on the controller. Default "Layers". */
  title?: string;
}

/** An entity that is picked on the table and the controller: `state.selection`. */
export interface EntitySelection {
  set: string;
  id: string;
}

/** Entities whose values changed, by set: what the table's `entities` handler gets. */
export interface EntityChange {
  set: string;
  ids: string[];
}

/** Palette groups in the scene composer. */
export type LayerCategory = 'base' | 'ambient' | 'analysis' | 'media';

/** A dialog of a layer's settings in the editor (#644), opened from a button in its settings. */
export interface LayerDialog {
  id: string;
  /** The button and the dialog's title, such as "Design the walk". */
  label: string;
  /** A line under the title. */
  lead?: string;
  /** The ids of the controls it holds, in order. */
  controls: string[];
  /** Named actions (`actions` in layer.json) it offers as buttons, such as saving. */
  actions?: string[];
  /** A live preview beside the controls: `phone-spot` is the phone's Mark a spot sheet. */
  preview?: 'phone-spot';
}

/** A kind of known data (docs/authoring-model.md): data that describes the place itself, one slot each. */
export type KnownKind = 'buildings' | 'terrain' | 'trees' | 'streets' | 'walkways' | 'water' | 'table';

/** What an analysis or a layer needs: each kind of known data, with the columns it must have, such as `{ buildings: ['height'] }`. */
export type Needs = Partial<Record<KnownKind, string[]>>;

/** The kinds of known data a layer needs, the table's outline left out (every table has it). */
export function knownNeeds(manifest: { needs?: Needs }): KnownKind[] {
  return (Object.keys(manifest.needs ?? {}) as KnownKind[]).filter((k) => k !== 'table');
}

/** The analyses the app runs (crates/mrs-site/src/analysis.rs). */
export type AnalysisKind = 'sunlight' | 'wind' | 'stormwater' | 'coolpaths' | 'isovist';

/** One need a table does not meet yet, as `GET /api/analyses` names it. */
export interface Unmet {
  known: KnownKind;
  /** The missing column, when the data itself is there. */
  column?: string;
  /** "Needs building footprints". */
  words: string;
  /** Ways to meet it, in the editor's words. */
  fixes: string[];
}

/** An analysis as one table sees it (`GET /api/analyses`). */
export interface AnalysisReadiness {
  kind: AnalysisKind;
  name: string;
  /** The question it answers, for New layer's "from a question". */
  question: string;
  needs: Needs;
  /** Known data it reads when the table has it. */
  uses: KnownKind[];
  kernel?: string;
  ready: boolean;
  unmet: Unmet[];
}

/** A publication or project a layer is built on (#1021). */
export interface LayerReference {
  /** As they are cited: "Deepank Verma, Olaf Mumm and Vanessa Miriam Carlow". */
  authors: string;
  year?: number;
  title: string;
  /** Journal, volume and article or pages: "City and Environment Interactions 30, 100349". */
  venue?: string;
  doi?: string;
  url?: string;
  /** How this layer uses or changes it: "Gothenburg adaptation: …". */
  note?: string;
}

export interface LayerManifest {
  api: number;
  id: string;
  name: string;
  description?: string;
  icon?: string;
  /** Where the composer's palette lists the layer. Default `analysis`. */
  category?: LayerCategory;
  /** The layer stays open when another layer's button is pressed on the controller. Default false. */
  alongside?: boolean;
  /** While the layer is open, the map at rest (its `base` and `ambient` layers) is turned off on the table, and comes back when it closes. The slideshow does this (#205). Default false. */
  hidesAtRest?: boolean;
  /** Phones may turn the layer on and off (#335). Default true; false for a layer only the controller should open. */
  phone_switch?: boolean;
  /** The layer may share the table with a second open layer (#473). Default true; false for one that fills the table, such as the slideshow. */
  combine?: boolean;
  /** `app` (#509): for a site layer, the oldest MR Studio it runs in, such as `">=0.50"`; `mrstudio layer build` writes it. `services`: outside services it calls with `ctx.service(id)`. */
  requires?: { services?: string[]; app?: string };
  /** The known data the layer needs, each kind with the columns it must have: `{ "streets": [] }`. The host refuses to add the layer to a table that lacks one. */
  needs?: Needs;
  /** The analysis the layer draws (`sunlight`, `wind`, `stormwater`, `coolpaths`, `isovist`): the layer needs what the analysis needs. */
  analysis?: AnalysisKind;
  /** For people choosing layers, read by the MCP server's find_capabilities: what it is for, the questions it answers, what it goes well with and its limits. */
  about?: {
    purpose?: string;
    questions?: string[];
    pairs_with?: string[];
    limits?: string[];
    /** How it is computed, in a sentence or two for visitors (#1021): "A 2D lattice Boltzmann model…". */
    method?: string;
    /** What the colours, lines and moving things on the table mean (#1021). */
    seeing?: string;
    /** The work it is built on (#1021), shown with the method on the controller and phones. */
    references?: LayerReference[];
  };
  controls?: Control[];
  tools?: ToolSpec[];
  /**
   * The controller's centre for this layer. `custom` gives it to the module's `stage(ctx, el)`, such
   * as a map app of the layer's own (#283). A layout (#357) builds it from panels with no code: any
   * widget, its controls, a map. Default: the generated controls only.
   */
  stage?: 'custom' | StageLayout;
  /**
   * Named actions without a button of their own (#283), pressed from the layer's stage, hero or
   * panels with `ctx.action(id)`, and handled on the table in `action(id)`.
   */
  actions?: { id: string; label?: string }[];
  /** Things a visitor picks on the table and changes one by one on the controller (#279). */
  entities?: EntitySet[];
  /** A sound bed of up to four voices that follow the layer's values (#282, voices.ts). Plays on the table only. */
  sound?: import('./sound/voices.ts').VoiceSpec[];
  /** TV panels the layer contributes while it is on. Rules in docs/contracts/dashboard.md. */
  panels?: PanelSpec[];
  /**
   * Larger panels for the editor (#644): a button in the layer's settings opens a dialog with these
   * controls and actions, so settings that need room (a walk's design) get it. In the editor they live
   * only there; the controller lists them as usual.
   */
  dialogs?: LayerDialog[];
  /** The layer draws a reveal: the reveal's members show through a shape it sets with `ctx.reveal` (the Magnifier, the Reveal line, #287). Default false. */
  reveals?: boolean;
  /**
   * For a site's own code layer (#277): the address its built module is imported from, set by the
   * host when `layers/<name>/dist/index.js` exists. Absent for core layers, which are bundled.
   */
  module?: string;
  /**
   * For a site's own code layer whose code is not run on this computer (#506): the table was
   * opened without its programs. There is no `module` then; the layer draws nothing and says why.
   */
  held?: boolean;
  /** Set by the host on a site layer built for a newer MR Studio than this one: the version it needs. It comes without `module`. */
  needs_app?: string;
  /** With `needs_app`: this computer's version. */
  this_app?: string;
  /** For a layer drawn by blocks (no package): the recipe the runtime draws, which the host makes from the layer. Absent for a code layer. */
  recipe?: Recipe;
  /** Rows of the layer's legend on the controller (docs/contracts/present.md). */
  legend?: LegendItem[];
  /** The effect behind the layer on the controller's attract loop (docs/contracts/present.md). */
  attract?: { effect: string };
  /**
   * The layer's words in other languages (#80), from its package's `locales/<language>.json`:
   * by language, then by the English text. Read by the visitors' screens; see docs/contracts/layer.md.
   */
  locales?: Record<string, Record<string, string>>;
  /**
   * False when the layer cannot be played back from a recording (#523): it depends on something
   * the recording does not keep, such as a live camera. The playback room then shows the
   * pictures kept while it was recorded for the time it was on. Default true.
   */
  replay?: boolean;
}

// ---- Site format 3 (docs/contracts/site.md) --------------------------------

/**
 * A layer's controller centre made of panels (#357), on the dashboard's grid: the same panel format
 * as a site's TV pages, so one editor edits both. Panels with `at` stay where they are put; panels
 * without are laid out in order.
 */
export interface StageLayout {
  /**
   * A map that fills the centre under the layer's name (#374), with the map widget's props
   * (`data`, `entities`, `tool`, `tap_action`, `shapes`, `hint`, `fill_by`, `stroke_by`, `labels`).
   * It zooms with drag and pinch. `panels` then sit along its bottom edge: up to 4, chip or tile.
   */
  map?: Record<string, unknown>;
  /** The stage's panels; with a `map`, the ones along its edge. Without a map, at least one. */
  panels?: PanelSpec[];
  /** Also show the layer's generated control rows under the panels. Default false: the panels are the view. */
  controls?: boolean;
}

export interface LegendItem {
  id: string;
  label: string;
  color?: string;
  shape?: 'line' | 'fill' | 'point' | string;
  /** A heading over this row and the ones after it with the same group (#622): which scale the rows belong to. */
  group?: string;
}

/**
 * What the recipe player draws for a layer drawn by blocks: the host makes it from the layer (its
 * card, the data it draws, its blocks), and the SDK's ready-made layers (Events) start as one.
 */
export interface Recipe {
  name: string;
  description?: string;
  icon?: string;
  category?: LayerCategory;
  data?: RecipeData[];
  look?: RecipeBlock[];
  motion?: RecipeBlock[];
  interaction?: RecipeBlock[];
  enter?: 'cut' | 'fade';
  controls?: (Control & { bind?: string })[];
  legend?: LegendItem[];
  attract?: { effect: string };
}

/** One source of a recipe: exactly one of dataset, path, wms and tiles. */
export interface RecipeData {
  id: string;
  dataset?: string;
  path?: string;
  wms?: { url: string; layers: string; styles?: string; format?: string; source?: string };
  tiles?: string;
}

export interface RecipeBlock {
  id: string;
  block: string;
  data?: string;
  on?: string;
  props?: Record<string, unknown>;
}

// ---- TV panels ------------------------------------------------------------
// The shapes only. The rules (grid, budget, widgets) live in @mrstudio/dashboard.

/** The closed set of panel sizes on the TV grid. */
export type PanelSize = 'chip' | 'tile' | 'wide' | 'tall' | 'block' | 'hero' | 'band' | 'strip';

/** A live value: `params.<control>`, `shared.<key>` or `site.<field>` of the panel's layer. */
export interface Binding {
  bind: string;
}

/** One panel: a widget of a fixed size. Plain JSON, so an editor can write it. */
export interface PanelSpec {
  /** Unique within the layer or page. */
  id: string;
  /** A widget type from the registry: `stat`, `bars`, `series`, `ramp`, `timeline`, `text`, `custom`. */
  widget: string;
  size: PanelSize;
  title?: string;
  /** The widget's props. Values may be literals or bindings, as the widget's schema allows. */
  props?: Record<string, unknown>;
  /** Show only while the layer's params have these values. A list means any of those values. */
  visibleWhen?: Record<string, unknown>;
  /** Leave the panel out while its main value (its first required bindable prop) is empty, missing or zero (#752). */
  hideWhenEmpty?: boolean;
  /**
   * The panel's colour from the theme (#672): `good`, `warn`, `bad`, `accent`, `muted` or `data-1`
   * to `data-6`, or `{ "expr": … }` that works one out, such as `["step", value, "good", 0.8, "warn"]`.
   * Never a raw colour.
   */
  tone?: string | import('./data/expression.ts').ExpressionValue;
  /**
   * Shown only while this expression is true (#672), such as `{ "expr": [">", ["bind", "shared.kw"], 0] }`.
   * A hidden panel keeps its place, so nothing on the canvas moves.
   */
  showIf?: import('./data/expression.ts').ExpressionValue;
  /** Higher is placed first by the automatic layout. Default 0. */
  priority?: number;
  /** Fixed position on the grid, 1-based. Only in a site's pages; layers never choose positions. */
  at?: { col: number; row: number };
  /** In a site's pages: the layer whose params and shared values the bindings read. */
  layer?: string;
  /**
   * Drawn on the table's ribbon, the projector's blank space beside the model (#78), instead of the TV.
   * Only small sizes (`chip`, `tile`, `wide`); rules in docs/contracts/present.md, Ribbon.
   */
  ribbon?: boolean;
  /**
   * Links the panel with the table (#676): the id of one of the layer's entity sets. Tapping a bar,
   * row or part whose `id` is an entity picks it on the table; a pick on the table or another panel
   * lights up its bar here. Only widgets that list things link (bars, list, donut, chart).
   */
  link?: string;
  /** `none` (#679): no card and no title, the widget straight on the page, for an artistic page. */
  frame?: 'card' | 'none';
}

/** `tv` in site.json. */
/**
 * How finely the table is drawn (#134): `draft` is light on a slow machine, `good` suits most, and `best` uses the
 * screen's full pixel density and the finest sun shadows.
 */
export type DisplayQuality = 'draft' | 'good' | 'best';

/** A site's hand-made controller page. */
export interface TvPage {
  id: string;
  title?: string;
  panels: PanelSpec[];
  /** When the page comes up by itself (#677). Pages without it take turns while no rule matches. */
  follows?: PageFollow;
  /** A picture or SVG behind the page's grid (#679), soft enough that the numbers still read. */
  artwork?: TvArtwork;
}

/** Artwork behind a controller page (#679): a file of the table folder. */
export interface TvArtwork {
  picture: string;
  fit?: 'cover' | 'contain';
  /** 0 to 1, default 0.15; held down to what the theme's text allows. */
  opacity?: number;
}

/**
 * What a page follows on the table (#677): a layer instance while it is on, or with `step` one step
 * of a sequence (a slideshow), counted from 1. The page stays up while it matches; the rule that
 * matched last wins. A guide's pin (`session.page`) beats every rule.
 */
export interface PageFollow {
  layer: string;
  step?: number;
}

export interface TvConfig {
  layout?: string;
  /** Where the controls sit. Default `left`. */
  rail?: 'left' | 'right' | 'none';
  /** Style tokens the site overrides. */
  theme?: Record<string, string>;
  /** Hand-made pages. Without them the active layers' panels are laid out automatically. */
  pages?: TvPage[];
  /** Artwork behind every page that has none of its own (#679). */
  artwork?: TvArtwork;
  /** Seconds each page stays up when there is more than one. Default 12; pages that follow the table stay while they match (#677). */
  rotate_s?: number;
  /** How the controller's layer buttons look: `icons` (a square icon with a short name under it, the default) or `labelled` (icon and name side by side, in a wider rail). */
  rail_style?: 'icons' | 'labelled';
  /** The built-in theme `theme` was taken from, if any (see `THEMES` in @mrstudio/dashboard). */
  theme_name?: string;
  /** The About page the controller's About button opens. Without it there is no About button. */
  about?: TvAbout;
  /** Seconds with no touch before the controller goes home, as Reset does. Default 180; 0 never. */
  idle_reset_s?: number;
  /** Seconds each layer stays up on the home screen's attract loop. Default 4. */
  attract_s?: number;
  /**
   * The controller's Map controls group (#198): Reset view, Full screen and Calibrate, for
   * whoever runs the table. Default true; false leaves only Reset, for a table visitors run alone.
   */
  map_controls?: boolean;
  /**
   * Phones may turn layers on and off (#335). Default true. Phones never switch layers while a
   * slideshow or tour is showing, whatever this says.
   */
  phone_switch?: boolean;
  /**
   * A second layer can join the open one (#473): hold its button, or Shift-click it. At most two;
   * the controller shows the newest one's controls. Default true.
   */
  two_layers?: boolean;
  /**
   * Opening a layer shows its "How this works" under its controls on the controller, and open on
   * a phone's layer page (#1023), without pressing How this works. Default true; false keeps
   * it behind the How this works button.
   */
  show_how?: boolean;
}

/** The site's About page on the controller: a title, a few lines, and who made it. */
export interface TvAbout {
  title?: string;
  text?: string;
  credits?: { role?: string; name: string; note?: string }[];
  /** Logos along the top of the Credits page: images in the site folder, with the name each stands for. Without them, `branding.logo`. */
  logos?: { path: string; name?: string }[];
}

// ---- Site and session -----------------------------------------------------

export interface Grid {
  width: number;
  height: number;
  cell_m: number;
  rotation_deg: number;
}

export interface SiteInfo {
  id: string;
  name: string;
  origin: { lon: number; lat: number };
  extent: { width_m: number; height_m: number; rotation_deg: number };
  grid: Grid;
  /** Extent corners as [lon, lat]: top left, top right, bottom right, bottom left. */
  corners: [[number, number], [number, number], [number, number], [number, number]];
  timezone: string | null;
  table: {
    width_cm: number;
    height_cm: number;
    tile_cm?: number;
    /** The edge of the projected image where visitors stand. Default bottom. */
    front?: 'top' | 'bottom' | 'left' | 'right';
    /** What the projector's blank space shows per side: off, auto, or a size in cm (docs/contracts/present.md). */
    ribbons?: Partial<Record<'top' | 'bottom' | 'left' | 'right', 'off' | 'auto' | { cm: number }>>;
    /** The ambient glow in the projector's blank space, in the model's own colours (#476). */
    glow?: { on?: boolean; strength?: number; colours?: 'edges' | 'one' };
    /** How the projected table opens, at start and after Reset: the place building itself (the default, #697), the layers fading in, or the zoom in (#446). */
    intro?: 'build' | 'fade' | 'zoom';
    /** The table's mix (Design › Table sound): master volume, the opening's music (#784), At rest ducking. */
    sound?: import('./sound/sound.ts').TableSound;
    /** How long the opening lasts (#775, #816): a 3.3 s, 5.5 s (the default) or 8 s build. */
    intro_length?: 'short' | 'normal' | 'long';
  } | null;
  basemap: { background: string; style: string | null };
  /** Table settings (#73): the controller's title, logo and the welcome line under the title. */
  branding: {
    title: string | null;
    logo: string | null;
    welcome?: string | null;
    /** The languages visitors can switch between (#80), the first the table starts in. */
    languages?: string[];
    /** The site's own words in other languages, by language and then by the English text. */
    translations?: Record<string, Record<string, string>>;
  };
  /** The calibrated table view, when the site has a calibration.json. */
  calibration: {
    center: { lon: number; lat: number };
    zoom: number;
    bearing: number;
    window?: { width_px: number; height_px: number };
  } | null;
  /** Datasets layers may read, by name: site-relative paths served under `/site/`. */
  data: Record<string, string>;
  /** Datasets from web feeds (#820), by name: fetched by the host through Sources, read at `/api/feeds/<name>`. */
  feeds?: Record<string, SiteFeed>;
  tv?: TvConfig | null;
  /** How the table's surfaces render (#134). Without it, `good`. */
  /** How the table renders (#134) and its interface sounds' volume, 0 to 1 (#703). */
  display?: { quality?: DisplayQuality; sounds?: number } | null;
  /** The table style (#93, Design › Table styles): a built-in set, the slots it changes and its variants. Resolve with `resolvePalette`. */
  palette?: { set?: string; slots?: Record<string, string>; lines?: number; glow?: number; backdrop?: number; pace?: number } | null;
  /** The 3D model of the site (`scene.mesh`, docs/contracts/site.md), and whether footprints are raised beside it. */
  mesh?: SiteMesh;
  /** The credit lines the table's data asks for (#731), each once, for the Credits page. */
  attributions?: string[];
}

/** A dataset from a web feed (#820), as site.json writes it. */
export interface SiteFeed {
  name?: string;
  /** The connection in Sources it is fetched through. */
  source: string;
  path?: string;
  /** Where the list of items is in a JSON answer, as dotted keys. */
  list?: string;
  pages?: { by: 'page' | 'offset' | 'next'; param?: string; size_param?: string; size?: number; next?: string; max?: number };
  every_min?: number;
  preset?: string;
  /** Which field fills each role of an item (#822). Guessed when left out. */
  mapping?: import('./feeds/feed-map.ts').FeedMapping;
  /** The venue list (#825): a CSV in the table's folder (name, aliases, lon, lat) giving items without coordinates a spot. */
  venues?: string;
  /** The category map (#826): provider categories folded into groups, tried in order. */
  groups?: import('./feeds/feed-groups.ts').FeedGroup[];
  /** The credit the source asks for (#831), shown while a layer reading the feed is on, and its licence. */
  credit?: string;
  licence?: string;
  /** The group of items no group takes, and its colour. Default `Other`, `@neutral`. */
  other_group?: string;
  other_colour?: string;
}

/** Where a site dataset is read from: a file under `/site/`, or a feed at `/api/feeds/<name>` (#820). Null when the site has neither. */
export function datasetUrl(site: Pick<SiteInfo, 'data' | 'feeds'>, name: string): string | null {
  if (site.feeds?.[name]) return `/api/feeds/${encodeURIComponent(name)}`;
  const path = site.data?.[name];
  return typeof path === 'string' ? `/site/${path}` : null;
}

/** A placed 3D model: a file in the site folder and the numbers that put it on the ground. */
export interface SiteMesh {
  path: string;
  anchor: { lon: number; lat: number };
  unit_m: number;
  bearing_deg: number;
  base_m: number;
  /** Which axis of the file points up. Default z. */
  up?: 'z' | 'y';
  mirror?: boolean;
  /** For a model in map coordinates: the point of the file (Z up) taken as its origin (#344). */
  offset?: [number, number];
  ground_tolerance_m: number;
  /** False when the model, not the footprints, gives the buildings their shape. */
  extrude: boolean;
}

export type Params = Record<string, unknown>;

export interface LayerState {
  /** The layer package this instance runs. */
  layer: string;
  active: boolean;
  /** How strongly the layer is drawn on the table, 0 to 2. 1 is as the layer intends. Applied by the runtime. */
  intensity: number;
  params: Params;
  shared: Record<string, unknown>;
  /** How the site offers the layer on the controller. What is left out comes from the layer package. */
  button: LayerButton;
  /** Ids of the controls the controller and phones leave out. The editor still shows them. */
  hide?: string[];
  /** The group showing it now (a set, a reveal or a slideshow). Absent while it shows on its own. */
  by?: string;
  /** The settings of the place it shows in now (opacity, volume, the table time). */
  place?: SiteModel.Place;
  /** Where it sits at rest: in Base, always under, or At rest, which steps aside when anything opens. It has no button there. */
  rest?: 'base' | 'at_rest';
  /** It is in the controller's list (`top`). */
  top?: true;
  /** The drawing of a reveal (its lens or line): that reveal's id. */
  shape_of?: string;
  /** It covers the whole table: Base hides under it. */
  covers_map?: true;
  /** Where Next is in the layer's own steps (a masterplan's phases), while it is on. */
  step?: StepState;
  /** The entity picked on the table or the controller (#279), shared by every surface. */
  selection?: EntitySelection | null;
  /**
   * Trouble while the layer is on (#259): it could not start or lost its data. Absent while it
   * runs as it should. The runtime reports it from the table; the editor and controller show it.
   */
  health?: LayerHealth;
  /** The layer's play head (#373), kept by the host: read it with `ctx.clock.now()`. Absent until the table sets one. */
  clock?: LayerClock;
  /** What the layer plays (its Sound tab). The table plays a file sound itself; see `LayerModule.loudness`. */
  sound?: import('./sound/sound.ts').LayerSound;
}

/**
 * Where a layer's time is (#373): `value`, in the units of its `clock` time control, at the host's
 * moment `at` (ms since 1970), moving `rate` units a second (0 while it stands still).
 */
export interface LayerClock {
  value: number;
  rate: number;
  at: number;
}

/** A layer that is on but not running as it should (#259). */
export interface LayerHealth {
  /** `retrying`: starts again by itself in `retry_in` seconds. `failed`: waits for Retry. */
  status: 'retrying' | 'failed';
  /** What went wrong, in words. */
  reason: string;
  retry_in?: number;
}

/**
 * Where Next is in a layer's own steps (docs/contracts/present.md, Steps): a masterplan's
 * phases, reported by the table with `layer.steps { layer, count, titles? }`. Moved with
 * `layer.step { layer, to: 'next' | 'previous' | 'first' | 'skip' | 'all' | number }`;
 * `index` is how many are revealed, from 0 to `count`.
 */
export interface StepState {
  index: number;
  count: number;
  /** Played one after another by themselves. */
  playing: boolean;
  /** What each step is called, for the controller's legend. */
  titles?: string[];
}

/**
 * A group as it plays (docs/authoring-model.md): a set, a reveal or a slideshow. Opened with
 * `group.activate { group, active }`; a slideshow moves with `group.step { group, to }` and
 * plays with `group.play { group, playing }`; a set's supporting member switches with
 * `group.switch { group, ref, on }`; a reveal's live settings change with `group.set { group, settings }`.
 */
export interface GroupState {
  kind: SiteModel.GroupKind;
  active: boolean;
  /** Its members, by layer or group id, in order. */
  members: string[];
  /** The settings of each member's place, in the same order. */
  places: SiteModel.Place[];
  /** Its own settings, as site.json has them (`advance`, `loop`, `shape`, `top`…). */
  settings?: Record<string, unknown>;
  /** How the controller offers it, from its card and its place in the controller's list. */
  button: LayerButton;
  /** The guide's notes about it (#98). */
  notes?: string;
  /** The slideshow showing it, for a group inside one. */
  by?: string;
  /** It is in the controller's list. */
  top?: true;
  /** A slideshow's place: which member shows, and how far Next has gone in that member's own steps. */
  step?: GroupStep;
  /** A set's supporting members switched on or off live, by id. */
  on?: Record<string, boolean>;
}

/** Where a slideshow is: member `index` of `count` shows; `own` is that member's own steps. */
export interface GroupStep {
  index: number;
  count: number;
  own?: { index: number; count: number };
  /** Moving on by itself on its timer. */
  playing: boolean;
  /** The showing member's own steps' names, for the controller's legend. */
  titles?: string[];
}

/** The button that opens a layer on the controller, as the site's author set it. */
export interface LayerButton {
  name?: string;
  description?: string;
  /** An icon name, such as `sun` or `route`. */
  icon?: string;
  side?: 'left' | 'right';
  /** The group of buttons it sits in on its rail, such as "Simulations". */
  group?: string;
  /** Its place in the rail; lower first. */
  order?: number;
  /** Kept off the controller and phones, without taking the layer out of the table (#58). */
  hidden?: boolean;
  /** Who made what the layer shows, one line under its name on the controller (#659). */
  credit?: string;
  /**
   * How the controller shows the layer's legend (#660): `auto` (the default) fits every row in the
   * centre without scrolling, in more columns or smaller as it needs; `full` lists them one under the
   * other; `compact` always uses small swatches in columns; `off` shows no legend.
   */
  legend?: 'auto' | 'full' | 'compact' | 'off';
  /**
   * "How this works", written for this table (#1024): up to 6 boxes of a heading, such as "What
   * you are seeing", "How it is worked out" or "Built on", and Markdown text. When there are any
   * they replace the layer's own `about.seeing`, `method` and `references`.
   */
  info?: InfoBox[];
}

/** One box of a layer's "How this works" (#1024). */
export interface InfoBox {
  /** At most 60 characters. */
  title: string;
  /**
   * At most 1200 characters of Markdown: paragraphs, `-` and `1.` lists (an indented line
   * continues an item), `**bold**`, `*italic*`, `[words](https://…)`; bare links and `doi:10.…`
   * become links. Never HTML.
   */
  text: string;
}

export interface Participant {
  /** The surface in the slot. It changes when the phone reconnects; the slot does not. */
  surface: number;
  slot: number;
  colour: string;
  /** False while the slot is held for a phone that dropped. */
  connected: boolean;
  /** The phone's animal (#339): fox, octopus, owl, frog, turtle, penguin, butterfly, unicorn, otter, hedgehog, whale or bee. */
  avatar?: string;
  /** With the animal, the fun name: `sunny` and `fox` make "Sunny Fox". */
  mood?: string;
  /** The name the visitor gave themselves, if any. */
  name?: string | null;
}

export interface SessionState {
  protocol: number;
  /** `join_url` is what the TV's QR code points at; null when phones cannot reach the host. */
  session: { id: string; code: string; port: number; join_url: string | null; /** The seed of every layer's `ctx.random` this session (#523); a recording keeps it. */ seed?: number; /** The visitors' language now (#80). */ language?: string; /** False while the controller's sound switch mutes the table (#282). */ sound?: boolean; /** The layer whose ribbon the controller chose (#231); absent or null is Auto. */ ribbon?: string | null; /** The frame meter shows on the table and controller (#262). */ performance?: boolean; /** The operator paused the phones (#335): they look but change nothing. */ phones_paused?: boolean; /** The controller page a guide pinned (#677), by its id in `tv.pages`; absent or null lets the pages follow the table. */ page?: string | null; /** How many views draw the table and run its layers (#412); 0 means no live values. */ tables?: number; /** The session being recorded (#522): the controller shows a red dot and its time. Start is Unix milliseconds; chapter times are milliseconds since the start. */ recording?: { id: string; name: string; started: number; chapters: { t: number; title?: string }[]; /** Phones are asked first (#530): they see a notice and pick Join or Just watch. */ consent: boolean; /** The organiser's own words for that notice. */ notice?: string; /** Who is responsible and how to reach them (#530). */ contact?: string; /** Kept until this day, YYYY-MM-DD. */ keep_until?: string; /** The version of the notice's standard words. */ consent_version?: number; /** Whether the names people type are kept. */ keep_names?: boolean } | null; /** The recording this host plays back (#526): read only, and phones cannot join. Length in milliseconds. */ playback?: { id: string; name: string; date: string; length: number } };
  site: SiteInfo;
  /** Layer ids in draw order, bottom first: Base, At rest, then the controller's list with each group's members (a reveal's drawing over them). */
  scene: string[];
  /** The layers that play, by id. */
  layers: Record<string, LayerState>;
  /** The groups, by id. */
  groups: Record<string, GroupState>;
  /** The controller's list, in rail order. */
  top: SiteModel.TopItem[];
  /** Base: always under everything. */
  base: SiteModel.Member[];
  /** At rest: plays while the table is idle and steps aside when anything opens. */
  at_rest: SiteModel.Member[];
  /** The labels that put the controller's buttons on rails. */
  labels: SiteModel.Label[];
  /** Everything site.json holds, placed or not, as it has them: what the editor edits. */
  library: { data: Record<string, SiteModel.Data>; layers: Record<string, SiteModel.Layer>; groups: Record<string, SiteModel.Group> };
  participants: Participant[];
}

/** A `[lon, lat]` position in WGS84. */
export type Position = [number, number];

/** The GeoJSON geometry a tool produces: `Point` for point, `LineString` for line, `Polygon` for polygon. */
export type ToolGeometry =
  | { type: 'Point'; coordinates: Position }
  | { type: 'LineString'; coordinates: Position[] }
  | { type: 'Polygon'; coordinates: Position[][] };

export interface ToolInput {
  layer: string;
  tool: string;
  /** Checked by the host: the tool's kind, in WGS84, polygon rings closed. */
  geometry: ToolGeometry;
  /** The surface that sent it. */
  from: number;
  /** Present when it came from a phone, with its animal (#423). */
  participant?: Sender;
  /** A pen's pressure at each position of a line, 0 to 1 (#1016): an Apple Pencil or a stylus. Absent for a finger or a mouse. */
  pressure?: number[];
}

/** The phone that sent a tool input or pressed an action. */
export interface Sender {
  slot: number;
  colour: string;
  /** The phone's animal (#339), an id from the runtime's animal list. */
  avatar?: string;
  name?: string | null;
}

// ---- Engine ---------------------------------------------------------------

export interface FieldFrame {
  stream: number;
  /** Index into the stream's `fields`. */
  field: number;
  width: number;
  height: number;
  revision: number;
  min: number;
  max: number;
  progress: number;
  /** Quantised over [min, max] when Uint8Array. Row-major, row 0 at the top. */
  data: Uint8Array | Float32Array;
}

export interface StreamStatus {
  stream: number;
  state: 'running' | 'done';
  progress: number;
  revision: number;
  info: Record<string, any>;
}
