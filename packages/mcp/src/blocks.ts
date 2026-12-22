// The building blocks layers are composed from (principle 7 in docs/ARCHITECTURE.md).
// Each block names a pattern that proves it exists in the core source; the status is
// worked out from the code at load time, so this list never claims more than is built.

export type BlockGroup = 'visual' | 'data' | 'interaction' | 'tv';

export interface BlockDef {
  id: string;
  group: BlockGroup;
  name: string;
  description: string;
  /** How a layer uses it, once built. */
  usage: string;
  /** A regular expression matched against the SDK, runtime and dashboard sources. */
  detect: string;
  /** Roadmap layers that are waiting for it. */
  unlocks?: string[];
}

export const BLOCKS: BlockDef[] = [
  // Visual
  {
    id: 'field-overlay', group: 'visual', name: 'Field overlay',
    description: 'A kernel field drawn over the table with a colormap, soft edges and frames that glide in.',
    usage: "ctx.map.addField(id, { colormap, opacity, soften, glide }) then overlay.set(frame)",
    detect: 'addField\\(',
  },
  {
    id: 'colormaps', group: 'visual', name: 'Colormaps',
    description: 'Named colour ramps for fields and legends.',
    usage: "import { colormaps } from '@mrstudio/sdk'",
    detect: 'export const colormaps',
  },
  {
    id: 'table-drawing', group: 'visual', name: 'Table drawing',
    description: 'A canvas in table metres at the layer\'s place in the scene, for what a layer draws itself, such as the sun path. Like everything a layer draws, it goes through the projector calibration.',
    usage: "ctx.map.addDrawing(id) then draw on drawing.ctx and drawing.commit()",
    detect: 'addDrawing\\(',
  },
  {
    id: 'particles', group: 'visual', name: 'Particles and flow lines',
    description: 'Tracers that follow a vector field (wind, water), drawn as ribbons or dots.',
    usage: 'ctx.map.addFlow(...) with a FlowField built from u and v fields',
    detect: 'class Tracers|interface FlowOverlay',
    unlocks: ['Wind comfort', 'Air quality plumes', 'Rain and stormwater', 'Mobility flows'],
  },
  {
    id: 'sprites', group: 'visual', name: 'Moving sprites',
    description: 'Many small pictures (lights, vehicles, people, crowns) stamped by the graphics card each frame; the fast way to animate thousands of things on the table.',
    usage: "ctx.map.addSprites(id, images, { blend: 'add' }) then sprites.set(buffer) with SPRITE_FLOATS numbers per sprite",
    detect: 'interface SpriteOverlay',
    unlocks: ['Traffic and transit', 'Flowing street lights', 'Crowds'],
  },
  {
    id: 'strokes', group: 'visual', name: 'Moving lines',
    description: 'Lines that change every frame (trails behind vehicles, wakes), each with a width and alpha per point, drawn by the graphics card.',
    usage: 'ctx.map.addStrokes(id) then strokes.set([{ points, colour, width, alpha }])',
    detect: 'interface StrokeOverlay',
    unlocks: ['Transit trails', 'Ferry wakes', 'Tracks behind moving things'],
  },
  {
    id: 'pictures', group: 'visual', name: 'Large pictures on the graphics card',
    description: 'Whole pictures (a plan and its phases, a picture in colour) uploaded once, then moved, faded, cut to a growing circle or lit without repainting; soft glowing rings too.',
    usage: "ctx.map.addPictures(id) then pictures.setImages(images) once and pictures.draw([{ image, place, alpha, circle?, blend? }, { ring, width, blur, colour, alpha }]) per frame",
    detect: 'interface PictureOverlay',
    unlocks: ['Drawing reveals', 'Masterplan phases', 'Then and now cross-fades'],
  },
  {
    id: 'canvas-overlay', group: 'visual', name: 'Canvas overlay',
    description: 'A projected canvas in site coordinates for custom drawing of geometry from site data.',
    usage: 'ctx.map.addCanvas(...)',
    detect: 'interface CanvasOverlay',
  },
  {
    id: 'shapes', group: 'visual', name: 'Shapes and markers',
    description: 'Points, lines and polygons in WGS84 drawn on the table, for pins, rings and phone drawings.',
    usage: 'ctx.map.addShapes(...)',
    detect: 'interface ShapeOverlay',
    unlocks: ['Annotations', 'Social layers (surveys, phone pins)', 'Live city pulse'],
  },
  {
    id: 'animated-paths', group: 'visual', name: 'Animated paths',
    description: 'Things moving along lines: cars, buses, people, from site data or generated paths.',
    usage: 'pathHeads(paths, time) from @mrstudio/sdk; Traffic, Public transport and Street life use it',
    detect: 'AnimatedPaths|addPaths\\(|export function pathHeads',
    unlocks: ['Traffic', 'Public transport', 'Ambient cars, people'],
  },
  {
    id: 'choropleth', group: 'visual', name: 'Choropleth',
    description: 'Polygons from a dataset filled by a property through a colormap, with a legend.',
    usage: "a Look block of a layer drawn by blocks: zones coloured by a column, with class breaks (design_look)",
    detect: 'addChoropleth|Choropleth|export function paintScale',
    unlocks: ['Building heights and age', 'Green and blue areas', 'Carbon and materials'],
  },
  {
    id: 'lit-buildings', group: 'visual', name: 'Lit buildings',
    description: 'Light and colour on roofs and walls of the physical model, from the model surface.',
    usage: 'planned (ctx.model, docs/contracts/model.md)',
    detect: 'ctx\\.model|interface ModelHandle',
    unlocks: ['Building lights', 'Facade daylight', 'Night light and light pollution'],
  },
  {
    id: 'legend', group: 'visual', name: 'Legend',
    description: 'A colour ramp with units, on the table or as a TV panel.',
    usage: "TV: a 'ramp' panel; table: draw the ramp on ctx.map.addDrawing()",
    detect: "cssGradient|type: 'ramp'",
  },

  {
    id: 'marks', group: 'visual', name: 'Marks, icons and arrows',
    description: 'Point shapes (circle, square, diamond, triangle, ring, icon), a built-in icon set, and arrows at line ends or along lines.',
    usage: "a Look block of a layer drawn by blocks (design_look), or traceShape/fillIcon/arrowMarks from @mrstudio/sdk",
    detect: 'export function traceShape',
  },
  {
    id: 'place-motions', group: 'visual', name: 'Place motions',
    description: 'A gallery of 27 looping animations for a list of places, each from only a location, a value (weight) and an optional label (#1149: no activity, flows or links tables): pulses, circular waves, the original Cultural Gravity (halos and a crowd falling in; reveal: true steps it, places first), lit blocks, and eight cinematic ones (spotlight, shockwave, dusk, fog, long-exposure, focus, ink, heartbeat), plus seven event effects (#830: light-cones, paint, snow, crowd-wave, festoon, tours, and event-mix with effects {kind: effect} by effects_by) that follow a Time motion with start and end: a prelude while an event is coming up, a start moment and a wind-down.',
    usage: "a Motion block of a layer drawn by blocks, or placeMotion(id) from @mrstudio/sdk",
    detect: 'export const PLACE_MOTIONS',
  },
  {
    id: 'network-flows', group: 'visual', name: 'Network of flows',
    description: 'Nodes joined by links whose flows follow a time series (#280): links widen and carry travelling lights as busy as the flow, rings travel out of nodes that give and into nodes that take, gauges fill from a level series, and links without a line of their own follow the streets. One shared play head walks the series; the controller gets Play and Time. Fits energy communities, district heating, stormwater pipes and commuter flows.',
    usage: "a 'network' motion of a layer drawn by blocks on a points look (props links, series, streets, flow, gauge, step_s, width_mm, heads, speed_mm, rings, gauges; design_look), or networkData + networkLook from @mrstudio/sdk. Data: links CSV from,to; series CSV time,id or from,to, flow, level; or, with no series, a list of flows on each link named by flow (e.g. flow_hourly: [3,5,2]) plays one step each. The builder's 'Energy network' test data shows the shape",
    detect: 'export function networkData',
    unlocks: ['Energy communities (ECOM, #192)', 'District heating and pipe networks', 'Commuter flows between places'],
  },
  {
    id: 'team-widgets', group: 'visual', name: 'Team widgets',
    description: "A layer package's own kinds of dashboard panel (#353), held to the core widgets' contract: sizes, labelled props, bindings to published values, theme tokens and an honest read cost in the density budget. Known on the site as <layer>/<type>.",
    usage: "defineWidget from @mrstudio/sdk, listed in the layer module's widgets; panels name it by type (own layer) or <layer>/<type> (TV pages). checkWidget says what is wrong. See docs/contracts/dashboard.md, Adding a widget",
    detect: 'export function defineWidget',
    unlocks: ['Panels no core widget covers, such as an energy community grid link', 'Trying a widget in one site before it moves into core'],
  },
  {
    id: 'sound-voices', group: 'visual', name: 'Sound voices',
    description: 'A sound bed of up to four slow voices (filtered noise, a hum with harmonics, a tone) declared in layer.json, whose level and colour follow published values or controls (#282). One level ceiling for the whole bed, slow glides, table only, muted by the controller Sound switch.',
    usage: "layer.json 'sound': [{ id, kind noise|hum|tone, level, centre, width, frequency, harmonics, glide_s }], each value a number or { bind: 'shared.<key>' or 'params.<id>', from, to, curve }. Or VoiceBed from @mrstudio/sdk. See docs/contracts/layer.md, Sound voices",
    detect: 'export class VoiceBed',
    unlocks: ['Hearing grid import in an energy community (ECOM, #192)', 'Traffic noise that follows a scenario', 'Calm ambient beds for exhibitions'],
  },
  {
    id: 'palette', group: 'visual', name: 'Table palette',
    description: "The table's named colour slots (accent, warm, cool, categories) that every layer and the custom builder colour from, with a warning for colours a projector washes out.",
    usage: "site.json 'palette' (table_settings), resolvePalette(site.palette) in a layer",
    detect: 'export const PALETTE_SLOTS',
  },
  {
    id: 'custom-layer', group: 'visual', name: 'Recipe of a layer drawn by blocks',
    description: "A layer made without code: data, look (points, lines, zones, rasters coloured by data), motion and interaction blocks, saved in the site and played by the runtime.",
    usage: "design_look, which saves a layer drawn by blocks and puts it on the controller (docs/contracts/site.md, Layers)",
    detect: 'export function compileLook',
  },
  {
    id: 'expressions', group: 'data', name: 'Safe expressions',
    description: "A small formula language in JSON (#669), no code: work out a value from a feature's columns or the layer's live values (\"kWh per m²\", \"newer than the year on the slider\"), pick a colour by thresholds, or keep only some features. Panels take { \"expr\": [...] } wherever a value can be bound; looks of layers drawn by blocks take 'columns' and 'where'.",
    usage: "panel props { \"expr\": [\"/\", [\"bind\", \"shared.kwh\"], [\"bind\", \"site.area\"]] }; look props columns { name: expr } and where: expr (docs/contracts/expressions.md); evaluateExpression() in a layer",
    detect: 'export function compileExpression',
  },
  {
    id: 'dataset-panels', group: 'data', name: 'Panels from a dataset',
    description: "A TV or controller panel that reads a table dataset (CSV or GeoJSON) and reduces it (#670), with no layer and no code: a sum, average, min, max, count or the latest value, filtered by an expression, grouped into a list for bars, a list or a donut, and following the shared play head through a time column.",
    usage: "panel props { \"data\": \"energy\", \"sum\": \"kwh\", \"where\": expr, \"group_by\": \"building\", \"time\": \"hour\", \"at\": [\"bind\", \"params.hour\"] } (docs/contracts/dashboard.md, Panels from a dataset); runDataQuery() in a layer",
    detect: 'export function runDataQuery',
  },
  {
    id: 'text-values', group: 'data', name: 'Text with live values',
    description: "A note panel that writes live numbers into a sentence (#671): \"The roofs made {{kwh}} today, {{delta}} more than last year\", with units, decimals, percent and the visitors' number style. **Bold** and an accent colour for emphasis; the box size caps the words.",
    usage: "panel { widget: 'text', props: { body: '... {{kwh}} ...', values: [{ name: 'kwh', value: { bind: 'shared.kwh' }, unit: 'kWh', accent: true }] } } (docs/contracts/dashboard.md, Text boxes with live values)",
    detect: 'export function parseTemplate',
  },
  {
    id: 'panel-tones', group: 'visual', name: 'Panel colour and visibility by rule',
    description: "A panel's colour follows thresholds (#672): green under 80 %, amber above, red over 100 %, from the theme's good/warn/bad/accent/muted/data slots, never raw colours. showIf holds a panel back while a rule is false and keeps its cell, so the page never moves. Authors set both, with Hide when empty and Linked with the table, under a panel's Rules in Design › Controller pages… (#788).",
    usage: "panel { tone: { expr: ['step', ['bind', 'shared.load'], 'good', 0.8, 'warn', 1, 'bad'] }, showIf: { expr: ['>', ['bind', 'shared.kw'], 0] } } (docs/contracts/dashboard.md, Colour and visibility by rule)",
    detect: 'export function panelTone',
  },
  {
    id: 'svg-panel', group: 'visual', name: 'Drawing panel (SVG)',
    description: "An SVG from the table folder on a TV or controller panel (#673): data-bind writes a live value in, data-bind-<attr> moves a shape, data-fill/data-stroke take a theme colour by rule, data-rotate/data-opacity/data-show follow expressions, its own CSS or SMIL animation plays (play prop pauses it), and shapes with data-action or data-param=\"id=value\" are buttons on touch screens. Checked against the safe list: no script, handlers, links out, images, filters, glows or blur, at most 200 kB.",
    usage: "put the .svg under data/media/ (or use the editor's + in the Drawing panel), then a panel { widget: 'svg', props: { path: 'data/media/dial.svg' } }; get_table (part files) shows a drawing's problems (docs/contracts/dashboard.md, Drawings)",
    detect: 'export function svgProblems',
  },
  {
    id: 'icon-files', group: 'visual', name: "The table's own pictograms",
    description: "SVG files in the table folder (data/media/icons/*.svg) used as point pictograms on the table (#674), beside the 12 built-in ones. Checked against the drawings' safe list, drawn once into a mask and tinted by the look's colour, so they follow the palette and cost one image draw per point. The styler's Pictogram row lists them. An SVG with {{column}} placeholders is a marker template: filled per point (as escaped text), {{color}} is the look's colour, drawn once per distinct filling.",
    usage: "a look 'points' with shape 'icon' and icon 'data/media/icons/bench.svg'",
    detect: 'export function drawIconFile',
  },
  {
    id: 'chart-spec', group: 'visual', name: 'Chart from a description',
    description: "A chart panel from JSON (#675): a Vega-Lite subset of marks (bar, line, area, point, rule, arc, rect heat cells) and encodings (x, y, color, theta with field, type and aggregate), up to three layered marks, drawn in the theme's type and data colours by our own renderer. Rows are bound or listed; raw colours and fonts are refused; the spec sets its reading cost.",
    usage: "panel { widget: 'chart', props: { rows: { bind: 'shared.hourly' }, spec: { mark: 'bar', encoding: { x: { field: 'hour', type: 'ordinal' }, y: { field: 'kwh' } } } } } (docs/contracts/dashboard.md, Charts from a description)",
    detect: 'export function chartProblems',
  },
  {
    id: 'linked-panels', group: 'interaction', name: 'Panels linked with the table',
    description: "Bars, a list, a donut or a chart whose items stand for the layer's entities (#676): tapping one picks that building on the table (outlined, with the attention cue) for every surface, and a pick on the table lights it up in every linked panel and dims the rest. A dataset prop can follow the pick, so a headline shows the picked building's number.",
    usage: "panel \"link\": \"<entity set id>\"; items with \"id\", or a data query with \"group_by\": \"id\", \"label_by\": \"name\"; \"follow_pick\": \"id\" in a data query; [\"bind\", \"pick.id\"] in expressions (docs/contracts/dashboard.md, Panels linked with the table)",
    detect: 'export function panelLink',
  },
  {
    id: 'pages-follow-table', group: 'interaction', name: 'Controller pages that follow the table',
    description: "A hand-made controller page comes up by itself when its layer turns on or a slideshow reaches its step, and stays while the table is there (#677). Pages without a rule take turns. The guide's phone pins any page.",
    usage: "tv.pages[] \"follows\": { \"layer\": \"<instance id>\" } or { \"layer\": \"<slideshow id>\", \"step\": n }; session.page { page } to pin (docs/contracts/dashboard.md, Pages that follow the table)",
    detect: 'export class PageChooser',
  },
  {
    id: 'artistic-pages', group: 'visual', name: 'Artistic controller pages',
    description: "A controller page that reads like a poster (#679): a picture from the Media tab behind it, held soft enough that the numbers still read (the theme decides how strong), panels with no card or title sitting straight on it, and decorative shapes (rings, arc, dots, waves, stripes, a circle or a line) in the theme's colours.",
    usage: "tv.pages[] \"artwork\": { \"picture\": \"data/media/<file>\", \"fit\"?: \"cover\" | \"contain\", \"opacity\"? } (or tv.artwork for every page); panel \"frame\": \"none\"; widget \"decor\" { \"shape\", \"tone\"?, \"strength\"?, \"stretch\"? } (docs/contracts/dashboard.md, Artistic pages)",
    detect: 'export function applyArtwork',
  },
  {
    id: 'period-control', group: 'interaction', name: 'Period picker',
    description: "A year, month, day or hour visitors step through with ‹ and › on the controller, a phone or a control panel (#678). Panels and data queries read it like any param, so a chart or a headline shows that month.",
    usage: "control { \"type\": \"period\", \"unit\": \"month\", \"default\": \"2024-03\", \"min\"?, \"max\"? }; a query's \"where\": [\"in\", [\"bind\", \"params.month\"], [\"get\", \"date\"]] (docs/contracts/layer.md, Control types)",
    detect: 'export function stepPeriod',
  },
  {
    id: 'entity-glyphs', group: 'visual', name: 'Bar glyphs on buildings',
    description: "Small flat bars or rings at each building of an entity set, on the table and on map panels (#678): solar, share or a published KPI per building read at a glance, from a property, the building's own control value or a value the layer publishes per building.",
    usage: "entities[].glyph { \"kind\": \"bars\" | \"rings\", \"values\": [{ \"property\" | \"entity\" | \"shared\": name, \"max\": n, \"color\"? }], \"size_m\"? } (docs/contracts/layer.md, Bar glyphs on entities)",
    detect: 'export function drawGlyph',
  },
  {
    id: 'raster-look', group: 'visual', name: 'Raster look with clip sliders',
    description: 'A GeoTIFF of values (soil depth, rock surface, noise) coloured by value on the table grid, with cut-offs a slider moves so the ground peels away, and a glow along the cut.',
    usage: "a look block 'raster' on a data:<name> GeoTIFF; bind a range control to look.<id>.hide_below (Clip from lowest) or hide_above (Clip from highest)",
    detect: 'export function rasterPicture',
  },
  {
    id: 'raster-frames', group: 'visual', name: 'Raster frames',
    description: 'A folder of GeoTIFFs (01_today.tif, 02_upgrade.tif, or one per hour, height or scenario) played in name order on one shared colour scale, blending or cutting between frames (#979). The controller shows the frame name with Play and When. Coverage maps per scenario, noise by hour, flood depth over time, soil moisture by depth.',
    usage: "data { dataset: <folder> } + look 'raster' + motion { block: 'timeline', props: { duration_s: 12, hold_s: 3, blend: true } }; GET /api/data/frames?name= lists the frames, /api/data/field?name=&frame=<n> reads one; loadSiteFrames, framesScale, framesAt",
    detect: 'export function framesAt',
  },
  {
    id: 'blocked-rings', group: 'visual', name: 'Rings stopped by buildings',
    description: "A pulse on points whose rings stop at walls, so buildings cast a shadow and a faint ring carries on through it (leak) (#981). How a signal, a sound or a blast spreads around blocks rather than through them, from the table's own buildings.",
    usage: "motion { block: 'pulse', on: <points look>, props: { blocked: true, leak: 0.12 } }; openReach(obstacles(areas), origin, reach), drawBlockedRings",
    detect: 'export function openReach',
  },
  {
    id: 'direction-wedges', group: 'visual', name: 'Direction wedges',
    description: 'A soft wedge from each point along a bearing (degrees from north), as wide and long as fixed or by columns; a list such as 30,150,270 gives a wedge for each (#982). Wedges stop at the building walls (#1002). Antenna sectors and beams, loudspeakers, cameras, views, wind from a station.',
    usage: "points look props { direction: '<bearing column>', direction_width: 30 | '<column>', direction_reach_m: 80 | '<column>' }; drawWedge, bearings, bearingAngle",
    detect: 'export function drawWedge',
  },
  {
    id: 'cast-rays', group: 'visual', name: 'Rays that bounce',
    description: "Rays leave each point (or the pointer) and reflect off the table's buildings up to three times, fainter at each bounce, with lights travelling along them; aimed at a dataset of targets, only the paths that reach one are kept (#980). How a radio signal, a sound or light gets to a place. A teaching picture, not a simulation: real ray-tracer paths come in as a lines dataset.",
    usage: "motion { block: 'rays', on: <points look>, props: { rays: 48, bounces: 2, reach_m: 300, keep: 0.6, targets: <data id> | null, speed_mm: 30, width_mm: 0.5, source: 'points' | 'pointer' } }; castRays, drawRays",
    detect: 'export function castRays',
  },
  {
    id: 'area-sound', group: 'visual', name: 'Sound by area',
    description: "A looping sound per category of an areas dataset (land use: park, road, water), mixed by how much of each lies within radius_m of a listener, the mouse or a finger on the table or the middle (#984). Moving the pointer moves through the soundscape; a ring shows what is heard. The mix is published as sound_mix and sound_caption for the controller.",
    usage: "motion { block: 'ambience', on: <fill look>, props: { column: 'landuse', sounds: { park: 'birds.mp3', road: 'traffic.mp3' }, radius_m: 60, volume: 0.8, listener: 'pointer' | 'centre', ring: true } } (sounds in data/sounds/); areaShares, AmbienceStage",
    detect: 'export class AmbienceStage',
  },
  {
    id: 'entity-card', group: 'interaction', name: 'Picked-feature card on the controller',
    description: 'Tap a feature on the table and the controller opens a short card: one value read big as a badge in the colour the feature has on the table (an energy class), and numbers set on a strip against all the others ("Higher than 72 % of the 289 others on the table"), then a few plain facts (#1045). The table stays free of words.',
    usage: "tap-info props { label: '<name column>', headline: { column, label? }, facts: [{ column, label?, unit?, compare: true }, { column, label, flags: { '<yes/no column>': '<words>' } }, '<column>'] } (docs/contracts/site.md)",
    detect: 'export interface EntityComparison',
  },
  {
    id: 'entity-log', group: 'interaction', name: 'Log of layers on the controller',
    description: "Tap a well or borehole and the controller draws its layers top down from another dataset, coloured by material (clay, sand, rock).",
    usage: "tap-info props.log { data, key, from, to, material, note } (docs/contracts/site.md)",
    detect: 'export function logLayers',
  },
  {
    id: 'category-schemes', group: 'visual', name: 'Category colour schemes',
    description: 'Colour schemes for categories (land use, building kinds) that match the table palette.',
    usage: 'categoryScheme(name) / schemeFor(values) from @mrstudio/sdk',
    detect: 'export function categoryScheme',
  },
  {
    id: 'hero', group: 'visual', name: 'Controller hero',
    description: "The big picture at the top of a layer's controller stage: a timeline, a compass dial, a speed band.",
    usage: "timelineHero(el, ...) in a layer's panel; layer.json 'hero'",
    detect: 'export function timelineHero',
  },
  {
    id: 'ribbons', group: 'visual', name: 'Table ribbons',
    description: "At-a-glance strips in the projector's blank space around the model, on any side, sized from the table and the projector.",
    usage: "site.json 'table.ribbons' and 'table.front' (table_settings); panels as for the TV",
    detect: 'export function ribbonBands',
  },

  // Data
  {
    id: 'site-scene', group: 'data', name: 'Site scene',
    description: 'Terrain, buildings and trees baked once to a grid and shared by every kernel.',
    usage: "site.json 'scene'; kernels read it, layers never do",
    detect: 'interface Grid',
  },
  {
    id: 'kernel-stream', group: 'data', name: 'Kernel stream',
    description: 'Open a kernel with params and receive its fields as frames.',
    usage: "await ctx.engine.open(kernel, params, fields)",
    detect: 'class EngineClient',
  },
  {
    id: 'site-datasets', group: 'data', name: 'Site datasets',
    description: 'GeoJSON or JSON files in the site folder, declared by the layer and loaded by name.',
    usage: "needs in layer.json for known data, loadSiteData(ctx.site, name)",
    detect: 'export async function loadSiteData',
  },
  {
    id: 'projection', group: 'data', name: 'Site projection',
    description: 'Convert between WGS84, local metres and table coordinates.',
    usage: "siteProjection(ctx.site), tableToLonLat, lonLatToTable",
    detect: 'export function siteProjection|export function tableToLonLat',
  },
  {
    id: 'live-feed', group: 'data', name: 'Live feed',
    description: 'A polled or streamed external source (transit positions, sensors) relayed by the host.',
    usage: 'liveSource(url, { every_s }) from @mrstudio/sdk; keys for services such as Västtrafik are set in the app under Sources and keys, and the host signs the requests',
    detect: 'LiveFeed|openFeed\\(|export function liveSource',
    unlocks: ['Public transport', 'Live city pulse'],
  },
  {
    id: 'service', group: 'data', name: 'Service gateway',
    description: "A model or API beside the table (a Python optimiser in its own venv) or elsewhere, started and kept running by the host (#278): quick calls, long jobs with progress, and the last answer kept for when it is down.",
    usage: "site.json 'services' (run or url); in the layer, requires.services and ctx.service(id).get/post/job; publish 'busy' while it works (samples/service-example)",
    detect: 'export function serviceClient',
    unlocks: ['Energy and solar flows (ECOM generalised)', 'Flood or noise models run on demand', 'Street-level walk-through'],
  },

  {
    id: 'site-model', group: 'data', name: '3D model of the place',
    description: "An imported model (OBJ, glTF, STL) placed on the site and snapped to the buildings; the engine casts its shadows, the table stays 2D.",
    usage: "the editor's 3D model row (guide's Data step, or Data › 3D model…); parseTwin from @mrstudio/sdk reads the model's surfaces",
    detect: 'export function parseTwin',
  },
  {
    id: 'engine-probe', group: 'data', name: 'Point questions to a kernel',
    description: 'Ask a kernel about one spot (how many sun hours here, in each season) without streaming a whole field.',
    usage: "ctx.engine.probe(kernel, params, [lon, lat])",
    detect: 'probe<T',
  },
  {
    id: 'street-network', group: 'data', name: 'Street network',
    description: 'OSM streets as a graph by road class, for routing walkers, cyclists, cars and buses, and points along streets.',
    usage: 'new StreetGraph(lines) from @mrstudio/sdk',
    detect: 'export class StreetGraph',
  },
  {
    id: 'thermal-comfort', group: 'data', name: 'Thermal comfort (PET)',
    description: 'Physiological equivalent temperature from sun, shade, wind and air temperature, with its colour scale and words.',
    usage: 'pet(...), petColormap(), petFeeling(value) from @mrstudio/sdk',
    detect: 'export function pet\\(',
  },
  {
    id: 'view-analysis', group: 'data', name: 'Isovist and view',
    description: 'What a person standing at a spot can see, from the site buildings and tree crowns, and the green share of the view.',
    usage: 'viewScene(buildings), isovist(scene, ...) from @mrstudio/sdk',
    detect: 'export function isovist\\(',
  },

  // Interaction
  {
    id: 'controls', group: 'interaction', name: 'Generated controls',
    description: 'range, select, toggle, date, color, text and action controls declared in layer.json; the TV and phone UIs are generated from them.',
    usage: "layer.json 'controls'; set 'phone': true to let phones change one",
    detect: 'interface RangeControl',
  },
  {
    id: 'unavailable-controls', group: 'interaction', name: 'Greyed-out controls with a reason',
    description: "A control that has nothing to act on right now is greyed out on the controller, phones and in the editor, with the reason under it, instead of a switch that does nothing (#926). Public transport does this for Routes and Stops when the vehicles come from a live feed and the table has no transit dataset.",
    usage: "ctx.publish({ unavailable: { <control id>: 'why' } }); publish {} when it works again; unavailableReason(id, shared) reads it",
    detect: 'export function unavailableReason',
  },
  {
    id: 'entities', group: 'interaction', name: 'Entity inspector',
    description: "Things on the table a visitor picks and changes one by one (#279), such as the buildings of an energy community: a tap on the table picks one, the controller shows its own controls under its name, with Back to default and Apply to all of a group. The host checks and keeps the values; no layer code for the picking or the controls.",
    usage: "layer.json 'entities' (id, dataset, key, label, group, name, controls, debounce_ms); read with ctx.entity(set, id), react in the table's entities(changed) handler; ctx.selection / ctx.select for the pick",
    detect: 'export function entityValues',
    unlocks: ['Energy and solar flows (ECOM generalised)', 'Per-building scenarios and what-ifs'],
  },
  {
    id: 'controller-stage', group: 'interaction', name: 'Controller stage and map',
    description: "A layer's own app in the controller's centre (#283): a map of the site in the table's orientation with its buildings and streets, where taps become points, routes or areas sent to the table as tool inputs, and buttons press named actions that start animations on the table. Routes can follow the streets (StreetGraph.route).",
    usage: "layer.json stage: { panels: [...], controls? } for a no-code stage of dashboard panels (map, control, gauge, team widgets; #357), or stage: 'custom' and 'actions'; the module's stage(ctx, el) with controllerMap(el, ctx, { mode, points, onPick, onDraw, draw }); ctx.sendTool and ctx.action reach the table's tool() and action() handlers (samples/controller-map-example)",
    detect: 'export function controllerMap',
    unlocks: ['Custom map apps on the controller', 'Route and journey planners'],
  },
  {
    id: 'time-control', group: 'interaction', name: 'Time control',
    description: 'Date, hour and play controls with site-timezone conversion.',
    usage: "date + range(hour) + toggle(play) controls, zonedTimeToUtc(date, hour, ctx.site.timezone)",
    detect: 'export function zonedTimeToUtc',
  },
  {
    id: 'row-readers', group: 'data', name: 'Row readers',
    description: "Turns a file or a web feed's answer into flat rows whatever its format (#821): JSON (a list found by dotted keys, or the longest), GeoJSON, CSV, iCal calendars (VEVENT with zoned times, GEO, RRULE kept) and schema.org Event JSON-LD such as Visit Sweden's. Nested objects become dotted keys, so field mapping can point at any value.",
    usage: "readRows(text, { format?, list?, contentType?, name? }) → { format, rows, lists?, list? }; detectFormat(text, { contentType, name }); readIcal(text); readJsonLdEvents(value)",
    detect: 'export function readJsonLdEvents',
  },
  {
    id: 'occurrences', group: 'data', name: 'Occurrences',
    description: "Turns an event with several dates, an iCal RRULE (daily, weekly, monthly; COUNT, UNTIL, BYDAY, EXDATE) or weekly opening hours (\"Tue–Sun 11–17\", Swedish too) into one row per time it is on within a window, keeping the parent id (#824). A feed's points are already expanded this way; wall-clock times hold across summer time.",
    usage: "occurrencesOf({ id, start, end, dates?, repeat? }, { from, to, zone }) → [{ parent, id, start, end }]; readOpeningHours(text); rruleStarts(first, rule, { to, zone, max })",
    detect: 'export function occurrencesOf',
  },
  {
    id: 'venues', group: 'data', name: 'Place finder',
    description: "Gives feed items without coordinates the spot of a venue they name (#825), from the feed's venue list (a CSV kept with the table: name, aliases, lon, lat). Matching ignores case, accents and punctuation, and tries the place, the address and its street part. Places no venue matches are listed for the person to place once (Data › From a web address › Places, or add_feed venues); positions are never guessed.",
    usage: "readVenues(csv); placeItems(items, venues) → { items, unknown }; findVenue(venues, place, address); readPosition('57.70, 11.97' or a map link); feedToGeojson(feed, text, type, window, venues)",
    detect: 'export function placeItems',
  },
  {
    id: 'web-maps', group: 'data', name: 'Web maps catalogue',
    description: "Open map services built in (#1097): each entry is a WMS picture (Web map layer, params.map = its id) or WFS features (brought in as data around the table: POST /api/data/import?target=data:<name>&source=wfs&url=<url>&feature=<layers>). Every entry needs no key and was tested with a real request; grouped by theme (aerial, maps, terrain, property, water, geology, nature, forest, heritage, population, streets), with provider, credit, licence and area.",
    usage: "WEB_MAPS (id, kind wms|wfs, title, sv, theme, provider, url, layers, credit, licence, area); WEB_MAP_THEMES; webMap(id)",
    detect: 'export const WEB_MAPS',
  },
  {
    id: 'feed-groups', group: 'data', name: 'Category map',
    description: "Folds a feed's own categories into a few groups the table shows (#826), set in site.json data.<name>.feed.groups: tried in order, each with a colour (palette slot or hex) and an optional season (MM-DD/MM-DD, wrapping the new year) outside which its items fall to the next group or the other group. Points carry group and group_colour; a category paint by group uses those colours, and effects and filters key on group.",
    usage: "groupOf(categories, groups, at, zone) → group | null; inSeason('11-15/01-06', ms); categoryCounts(items); itemsToGeojson(items, window, { groups, other_group, other_colour }); add_feed groups",
    detect: 'export function groupOf',
  },
  {
    id: 'spread', group: 'visual', name: 'Spacing at one spot',
    description: "Points on at the same time that share a spot (or touch) move apart evenly around it, each with a thin arrow from the true spot, and glide back when the overlap ends (#827). Nothing is merged; each keeps its side by its id, so scrubbing time doesn't shuffle them. A points look turns it on with spread: true (builder: Space out at one spot).",
    usage: "points look props { spread: true }; spreadPoints(points [{ key, x, y, r }], room) → offsets; new Spreader().frame(points, room, time)",
    detect: 'export function spreadPoints',
  },
  {
    id: 'edge', group: 'visual', name: 'Nearby, off the table',
    description: "Points off the table but within edge_m metres come in to just inside the nearest edge, with a small chevron pointing their way; farther ones are left out. What's on gives each its distance (away_m, \"300 m off the table\"). The ready-made events layer uses 500 m (#834). Builder: Nearby, off the table in the Look.",
    usage: "points look props { edge_m: 500 }; edgeSpots(spots, reachMm, { width, height }, insetMm)",
    detect: 'export function edgeSpots',
  },
  {
    id: 'event-time', group: 'visual', name: 'Time settings for things that start and end',
    description: "A timeline motion with end_column (#828) shows items by start and end: faint while coming up (lead_min), a start moment (start_s), on, then winding down (tail_min); items longer than long_h hours sit at long_level. period picks the stretch: tonight, weekend, next7, rolling (rolling_h), custom (from, to) or all. Strength is a pure function of the play head's time, so scrubbing gives the same picture; works on a feed or any CSV/GeoJSON with start and end. The controller gets a time strip on When that is the scrubber (items per hour by group, night, drag to move, Next start, #829) and Show (time_period: now, tonight, weekend, next7 or the layer's own; each stretch plays at a pace that fits it, #917). time_speed is a hidden param a Present step can set (0 follows Show). min_view_s (default 10) keeps each item on that many viewer seconds at a fast pace.",
    usage: "motion { block: 'timeline', props: { column: 'start', end_column: 'end', period: 'weekend', lead_min: 60, tail_min: 20, long_level: 0.5 } }; eventStrength(start, end, at, props, pace); periodRange(period, now, props, zone)",
    detect: 'export function eventStrength',
  },
  {
    id: 'table-time', group: 'interaction', name: 'One table time',
    description: "While a layer with an end_column timeline (an Events layer) is on, the instant at its play head is the table's time (#836): Sunlight and Cool paths that are on move to that day and hour, with their own play switched off. The guide scrubs one strip and everything on the table moves together; Sunlight's hour can still be set by hand while the events stand still. Any layer with clock: hour (and clock: date) controls follows it.",
    usage: "No code: put an Events layer (timeline with end_column) on with Sunlight or Cool paths. A site layer follows by giving its hour control clock: 'hour' and its date control clock: 'date'.",
    detect: 'export function followTableTime',
  },
  {
    id: 'feed-mapping', group: 'data', name: 'Field mapping for feeds',
    description: "Which field of a feed's rows fills each role of an item on the table (#822): id, title, start, end, dates (a list with its own starts and ends), lon, lat, place, address, category, link, free, plus fields to keep. Guessed from names and values in English and Swedish, set with pickers in Data › From a web address or by add_feed, and saved in site.json data.<name>.feed.mapping. Mapped rows become GeoJSON points with ISO start and end, so every points layer and Through time shows a feed. Picture fields are never offered or kept.",
    usage: "guessMapping(rows); mapRows(rows, mapping, { zone }) → items; itemsToGeojson(items); feedToGeojson(feed, text) (what the table does for a recipe's feed dataset); add_feed in the MCP",
    detect: 'export function guessMapping',
  },
  {
    id: 'time-reader', group: 'data', name: 'Time reader',
    description: "Reads every common way data writes a time (ISO with or without a zone, iCal, day- or month-first dates, Swedish and English month and day names, 19.30 / kl 19 / 7pm, Unix seconds or ms, Excel days) into one instant, the same on Mac and Windows. Times without a zone are the table's time zone, summer time included. Also reads ranges (\"30 nov – 28 mar\", \"19:00–21:00\"), joins a date and a time column, and reports a column's day order and the rows that didn't read (#823).",
    usage: "readTime(text, { zone? }) → { value, kind: 'instant'|'date'|'time'|'year'|'number' } | null; readTimeRange(text); combineDateTime(date, time); readTimeColumn(values); describeTime(read, { lang })",
    detect: 'export function readTimeRange',
  },
  {
    id: 'sun-position', group: 'interaction', name: 'Sun position',
    description: 'Azimuth and altitude of the sun for a time and place.',
    usage: "sunPosition(utcMs, lat, lon)",
    detect: 'export function sunPosition',
  },
  {
    id: 'step-transitions', group: 'interaction', name: 'Step transitions',
    description: 'How a slideshow or sequence moves from one step to the next: a cut, a fade or a dip to black, with its length.',
    usage: "edit_layer action group: a slideshow's settings.transition, or a member's place.transition; stepTransition(group, index) from @mrstudio/sdk",
    detect: 'export function stepTransition',
  },
  {
    id: 'scenario-switch', group: 'interaction', name: 'Scenario switch',
    description: 'A select control whose options swap the dataset or params a layer uses.',
    usage: "a 'select' control; the layer maps each option to data or params",
    detect: 'interface SelectControl',
  },
  {
    id: 'phone-tools', group: 'interaction', name: 'Phone tools',
    description: 'Tap a point, draw a line or polygon on a phone; the layer receives it in WGS84.',
    usage: "layer.json 'tools': [{ id, type: 'point' | 'line' | 'polygon', label }], handled in tool(input)",
    detect: 'export type ToolGeometry',
  },
  {
    id: 'table-pointer', group: 'interaction', name: 'Table pointer',
    description: 'A mouse or touch pick on the table map (or in the editor) that reaches the layer as a point, driving a person marker, view cone or route end.',
    usage: "layer.json 'tools' with a point tool; picks on the table reach the layer through ctx.sendTool (Cool paths and Isovist use it)",
    detect: 'TablePointer|onPointer\\(',
    unlocks: ['Isovist and view sheds', 'Street-level walk-through', 'Acoustic listener', 'Walk and cycle isochrones'],
  },

  {
    id: 'sound', group: 'interaction', name: 'Sound',
    description: 'Sound cards on the controller, a step that plays a sound, and soundscapes mixed from the view.',
    usage: 'SoundStage and Soundscape from @mrstudio/sdk; sound files in site data',
    detect: 'export class SoundStage',
  },
  {
    id: 'languages', group: 'interaction', name: 'Languages',
    description: "Visitors switch between English and Swedish; the site's own words are translated in site.json.",
    usage: "site.json 'branding.languages' and 'branding.translations'; a layer's words in its locales/ folder",
    detect: 'export function setLanguage',
  },
  {
    id: 'guided-tour', group: 'interaction', name: 'Guided tour',
    description: "A slideshow of layers with presenter notes on each step, driven from the guide's phone; visitors never see the notes.",
    usage: "edit_layer action set: card.notes on each slide of a slideshow",
    detect: "guide's phone",
  },
  {
    id: 'attract-loop', group: 'interaction', name: 'Attract loop and idle reset',
    description: 'While nobody touches the controller, the table loops through its layers; after a quiet spell it goes back home.',
    usage: "layer.json 'attract' and the scene's buttons; nothing to code",
    detect: 'export class AttractLoop',
  },

  // TV
  {
    id: 'tv-panels', group: 'tv', name: 'TV panels',
    description: 'Declarative dashboard panels (stat, gauge, bars, list for a short ranking, donut for shares of a whole, media for a picture or video, legend, compare for scenarios side by side, balance for where a quantity comes from and goes to, control for one of the layer sliders, toggles, choices or buttons on a panel, map for the site map where a tap picks an entity or sends a point, series, ramp, timeline, text) on a 12 by 6 grid with a density budget; chip and wide panels also go in the table ribbon.',
    usage: "layer.json 'panels' or site.json 'tv.pages' (docs/contracts/dashboard.md)",
    detect: 'interface PanelSpec',
  },
  {
    id: 'tv-custom-panel', group: 'tv', name: 'Custom TV panel',
    description: 'A layer module may draw its own TV panel with panel(ctx, el).',
    usage: 'panel(ctx, el) in the layer module',
    detect: 'interface PanelHandlers',
  },
];
