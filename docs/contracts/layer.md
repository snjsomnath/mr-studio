# Layer contract

A layer is a package: a manifest plus a TypeScript module. Adding a layer touches no core file.

```
packages/layers/sunlight/        (or sites/<id>/layers/<name>/)
  layer.json
  src/index.ts
```

## layer.json

```jsonc
{
  "api": 1,
  "id": "sunlight",
  "name": "Sunlight",
  "description": "Shadows and hours of direct sun",
  "icon": "sun",
  "category": "analysis",
  "analysis": "sunlight",
  "controls": [
    { "id": "mode", "type": "select", "label": "Show", "default": "instant",
      "options": [{ "value": "instant", "label": "Shadows now" }, { "value": "day", "label": "Sun hours" }] },
    { "id": "date", "type": "date", "label": "Date", "default": "2026-06-21" },
    { "id": "hour", "type": "range", "label": "Time", "min": 0, "max": 24, "step": 0.25, "default": 12, "unit": "h", "phone": true },
    { "id": "play", "type": "toggle", "label": "Animate the day", "default": false }
  ],
  "tools": []
}
```

`id` is lowercase letters, digits and dashes, and is the folder name for a core layer.
`category` puts the layer in a group of the composer's palette: `base`, `ambient`, `analysis` (the default) or `media`.
On the controller screen a layer of category `analysis` or `media` is a button, and pressing it opens that layer and closes the others. `base` and `ambient` layers are the map at rest and have no button there.
`sub_steps: "drawing"` says the layer's sub-steps are the phase groups of its drawing (the `dataset` param, else the table's first SVG): the host counts them as the layer turns on, plus one when `finale` is on, unless `reveal` is off. Next, phones and the MCP can then step the layer before any table window has called `ctx.steps.define`; the table's later report with the same count only adds the names (#421). Used by the Masterplan.

`alongside: true` keeps the layer open when another layer's button is pressed, and lets it open without closing the others. Use it for a tool people keep while they look at something else, such as the sketch layer. Default false.
Any open button layer pauses the map at rest's life on the table, keeping only the base map (#303). `hidesAtRest: true` turns the whole map at rest off while the layer is open, the base map included: every top-level `base` and `ambient` layer stops, and starts again when the layer closes. The host's state does not change, so the controller and editor still show them as on. Picture or video does this, so a picture fills the table on its own (#205). Default false.

A slideshow is not a layer: it is a group in site.json (site.md, Groups), and any layer can be one of its slides. A layer that reveals its parts one at a time declares them with `ctx.steps.define` (or `sub_steps: "drawing"`); a slideshow plays them before its Next moves on.
`legend` and `attract` are proposed in [present.md](present.md); site format 3 already carries them for layers drawn by blocks.
`about` says what the layer is *for*, for people and LLMs designing an experience rather than picking a layer by name (#326): `purpose` (one sentence: what it helps a group see or do), `questions` (the questions it helps a group answer at the table), `pairs_with` (layer ids it works well with) and `limits` (what it cannot do, or what it needs). The MCP server's capability catalogue reads it (`find_capabilities`), and `scripts/check-docs.mjs` fails when a core layer has none. Three more keys are for visitors (#1021), shown under **How this works** on the controller (a button beside Close on the open layer) and on a phone's layer page: `seeing` (what the colours, lines and moving things on the table mean), `method` (how it is worked out, in a sentence or two, including what not to read into it) and `references` (the work it is built on: `{ authors, year, title, venue, doi, url, note }`, cited with a doi.org link). Their words go in `locales/sv.json` like the rest. `limits` stay for authors. Example: `"about": { "purpose": "Shows shadows at any moment…", "questions": ["How does a proposal change sun and shade on squares?"], "pairs_with": ["plan", "swipe"], "limits": ["Shadows fall on the ground; sun on facades is planned"] }`.
`needs` names the **known data** the layer cannot do without (docs/authoring-model.md, "Known data and analyses"), each kind with the columns it must have: `"needs": { "streets": [] }`, `{ "buildings": ["height"] }`. The kinds are `buildings`, `terrain`, `trees`, `streets`, `walkways`, `water` and `table` (every table has its outline); the columns are `height` for buildings and trees. The host refuses to add the layer to a table that lacks one, and the editor greys it out with "Needs streets" and the fix.
`analysis` names the analysis the layer draws: `sunlight`, `wind`, `stormwater`, `coolpaths` or `isovist`. Each analysis declares what it needs, and what it uses when the table has it, in `crates/mrs-site/analyses.json`, the one list the host, the editor and the MCP server read. The layer needs what its analysis needs, so it does not repeat it; the host writes the combined list into the manifest it sends (`needs`). `GET /api/analyses` says for the open table which analyses are ready and what each lacks (`unmet: [{ known, column?, words, fixes }]`). Bringing in known data re-runs the analyses that read it; the import's report lists them (`reruns`).

Control types: `range`, `select`, `toggle`, `date`, `period`, `color`, `text`, `action` (a button, no stored value). A `period` (#678) is a year, month, day or hour a visitor steps through with ‹ and ›: `{ "id": "month", "type": "period", "unit": "month", "label": "Month", "default": "2024-03", "min": "2023-01", "max": "2024-12" }`. Its value is short ISO text that sorts as it reads (`2024`, `2024-03`, `2024-03-15`, `2024-03-15T14`); the host keeps it a real period of its unit and between `min` and `max`. A panel or a data query reads it like any param: `"where": ["in", ["bind", "params.month"], ["get", "date"]]` keeps the rows of that month. A `control` panel shows it too. An action with `words: { prompt?, max? }` (#462) is pressed with a few words typed first (default at most 120 characters); the layer's `action(action, by, words)` gets them. The sketch's "Add to my last mark" is one.
Every control has `id`, `type`, `label` and `default`. `phone: true` lets phone participants change it; a `primary` control is on phones unless it says `phone: false` (#335).

`"phone_switch": false` at the top of layer.json keeps phones from turning the layer on or off, for a layer only the controller should open. Default true.

`"combine": false` keeps the layer from sharing the table with a second open layer (#473): it
always opens alone, and nothing joins it. Picture or video and the video walk say
so, since each fills the table. Default true: hold a layer's button (or Shift-click it) to add it
to the open one, such as Wind over Sunlight. At most two are open; a third replaces the older,
and the controller shows the newest one's controls with a chip to swap to the other.
`help` is one or two sentences on what a control does; the editor shows it as the control's tooltip (#64).
`tab` puts a control in a tab of the layer's Format pane (docs/authoring-model.md, "Format pane"), the same six tabs for every layer: `data` (what it draws or reads: a dataset, a feed, a service address), `look` (the default: colours, widths, opacity, what is shown), `motion` (play, speed, how it comes in), `sound` (what it plays) and `interaction` (what a visitor or the guide does: actions, follow the pointer, what phones mark). The Card tab is the layer's card, never a control. The settings an analysis lists in `crates/mrs-site/analyses.json` (`settings`: Sunlight's date and mode, Wind's speed and direction) are not the layer's: they are kept on the computed data the layer draws (`data.<id>.analysis.settings` in site.md) and edited in that data's Format pane, so two layers drawing the same analysis share them. Every core layer's controls say their tab.
A layer that publishes `whats_on` (`WhatsOn` in the SDK, #832: the play head's label, how many are on by group, and the items on or coming up with their time, place, group colour, free and link) gets a **What's on** list under its controls on phones and the controller, filtered there by kind and Free, details on a tap with `shared.source` as the credit. A `bars` panel item's `slot` may be a CSS colour (`#rrggbb` or `rgb()`), such as a group's.

A `range` with `bars` (#829) names a shared value holding a time strip (`EventBars` in the SDK: bins of items per hour by group, nights and starts); the controller draws it behind the slider, a tap on it jumps there, and a **Next start** button goes to the next item's start. A blocks layer's timeline with `end_column` gets one on its When slider, with `shared.time_share` marking the play head while it plays.

`clock` hands a control to the editor's time bar (#61), which previews any moment without changing the saved value: `"hour"` (a range in hours, 0 to 24), `"date"` (the day), `"progress"` (a range from 0 to 100 through a run, such as Mobility's trips) and `"play"` (the layer's own play switch, paused while the bar scrubs).

A `range` control with `"shows": "network_time"` shows that value, as the layer publishes it, in place of the number while there is one: a network's Time slider is a share of its series but reads "19:00" (#338).
`visibleWhen: { "mode": "day" }` hides a control unless another control has that value; a list, `{ "style": ["light", "dark"] }`, means any of them.

A control that has nothing to act on right now is greyed out with the reason under it (#926): the layer publishes `unavailable: { "<control id>": "why" }`, and the controller, phones and the editor show it so, instead of a switch that does nothing. Public transport does this for Routes and Stops when the table has no `transit` dataset and the vehicles come from a live feed. Publish `{}` when everything works again. `unavailableReason(id, shared)` in the SDK reads it.

A `text` control that names something is never a box to type in (#306); the editor offers a list to pick from, with type-ahead, and refuses a name that is not in it:

- `"sources": ["wms", "arcgis"]`: the id of a source of the Sources manager of one of these kinds.
- `"media": ["map", "table"]`: a dataset or file of the table, of these kinds (as `GET /api/media` names them: `map`, `table`, `raster`, `drawing`, `picture`, `video`, `sound`, `model`, `data`). The value is the dataset's name, or the file's path for a file no dataset names; `"mediaBy": "path"` always stores the path. The list ends with Add media.
- `"columnsOf": "dataset"`: a column of the dataset that the layer's control `dataset` names.
- `"serviceLayers": { "url": "url", "service": "service", "source": "signin" }`: one or more layers (comma-separated) of the map service the layer's controls `url`, `service` (`wms` or `arcgis`) and `signin` name, as the service lists them (`GET /api/wms/layers`).
- `"none": "Built-in birdsong"` names what an empty value means; it is the list's first choice. Default "None".

The controls are the single source of truth for a layer's params:

- The host builds the initial params from the defaults and the site's overrides.
- The TV and phone surfaces generate their UI from them.
- The host validates and clamps every change against them.

`requires` states what the layer needs from the app beyond known data (which is `needs`, above):

- Datasets: the layer loads known data by its kind and any other dataset by its name with `loadSiteData(ctx.site, name)`. A layer that uses data it does not need checks `hasSiteData(ctx.site, name)` and does without when the site has none. A raster dataset (a GeoTIFF, or a folder of one GeoTIFF per hour such as `pet_08.tif` .. `pet_20.tif`) is read laid on the site grid with `loadSiteField(ctx.site, name, hour)`: a field frame of exact values, NaN where the raster has no data, null when a folder has no raster for that hour (`GET /api/data/field?name=&hour=`). A folder is also a stack of frames (#979): `loadSiteFrames(ctx.site, name)` gives `{ labels, frames }`, at most 48, in natural name order (`GET /api/data/frames?name=` and `/api/data/field?name=&frame=`).
- `app`: for a site's own code layer, the oldest MR Studio it runs in, such as `">=0.50"` (#509). `mrstudio layer build` writes the version that built it, since the layer is bundled against that SDK, and never lowers what is there. An older app lists the layer without its code (`needs_app` and `this_app` in the manifest it sends, no `module`), and the layer reports "it needs MR Studio 0.55 or newer, and this computer has 0.50" through layer health instead of failing inside its code. Only the release line counts: a patch is never newer.
- `services`: outside services it calls with `ctx.service(id)`, by their id under `services` in site.json (site.md, Services). The layer still starts when one is missing; its calls are refused, and the host warns.

## TV panels

A layer lists the panels it shows on the TV while it is on. They are data: the layer needs no TV code, and it does not place them.

```jsonc
"panels": [
  { "id": "time", "widget": "stat", "size": "tile", "title": "Time on the table",
    "visibleWhen": { "mode": "instant" },
    "props": { "value": { "bind": "params.hour" }, "format": "hour", "caption": { "bind": "shared.sun" } } }
]
```

Props are literals or bindings: `params.<control>`, or `shared.<key>` for a value the table published with `ctx.publish`.
The widgets, the sizes and the density budget every panel must fit are in [dashboard.md](dashboard.md) and [../DASHBOARD.md](../DASHBOARD.md).
A panel that breaks a rule is not shown.

## Tools

Tools are spatial inputs a layer accepts: `point`, `line`, `polygon`. Each is `{ "id", "type", "label" }`. A `line` with `"freehand": true` is drawn with one stroke of the finger and sent when it lifts, like a pen (#335). The input system (touch, phone) delivers them as `ToolInput` with coordinates in WGS84:

```ts
interface ToolInput {
  layer: string;
  tool: string;                                   // the tool's id
  geometry: ToolGeometry;                         // GeoJSON Point, LineString or Polygon, checked by the host
  from: number;                                   // the sending surface
  participant?: { slot: number; colour: string; avatar?: string; name?: string | null }; // when it came from a phone
}
```

A phone shows a layer's tools on its map as soon as the manifest declares them; the layer writes no phone code. The map has a light base map, the buildings and the table's edge; two fingers pan and zoom, Fit table goes back to the whole table, and it opens full screen (#335). A layer's action controls marked `"phone": true` sit under the map. On the table the attention cue shows the phone's animal in its colour (#423).
`packages/layers/sketch` is the reference for a layer with tools.

## Entities

Entities are things on the table a visitor picks and changes one by one (#279): the buildings of
an energy community, the stops of a line. A layer declares the sets it has; the runtime does the
picking on the table and the controls on the controller, so the layer writes no UI code.

```jsonc
"needs": { "buildings": [] },
"entities": [
  { "id": "buildings", "dataset": "buildings", "key": "id", "label": "name", "group": "owner",
    "name": "Building", "debounce_ms": 800,
    "controls": [
      { "id": "in", "type": "toggle", "label": "In the energy community", "default": true, "phone": true },
      { "id": "pv", "type": "range", "label": "Solar on the roof", "min": 0, "max": 80, "step": 5, "unit": "%", "default": 0 }
    ] }
]
```

- `dataset` is a dataset of the site (the scene's `buildings` counts); each feature is one entity,
  named by its `key` property. `label` is the property shown as its name (default `key`), `group`
  a property for changing many at once, `name` what one is called on the controller. `key`,
  `label`, `group` and `facts` may name a nested property by a dotted path, `ecom.name` (#373).
- `controls` are layer controls without actions. They are checked by the host like the layer's own.
- `facts` (#38) lists properties shown on the controller for the picked entity, as a short list
  of names and values. A set needs `controls`, `facts` or both. `key` may be `#`: the feature's
  place in the file, for data with no id column. A fact is a property name, read with its name
  tidied (`floor_area` reads "Floor area"), or an object `{ column, label?, unit?, scale?,
  decimals? }` (#410): `label` is its own name, `unit` is written after the number (`dB`, `%`),
  `scale` multiplies it first (100 turns a 0 to 1 share into a percentage) and `decimals` fixes
  how many show (default: up to two). Numbers follow the visitors' language; a whole number from
  1000 to 2200 in a column named for a year (`construction_year`) reads as a year.
- The picked one's **card** (#1045) is short, not a data sheet. `headline` is one fact read big
  (`{ column, label?, unit?, colour? }`): a badge beside the name, in `colour` (a look's paint,
  so the badge has the colour the entity has on the table). A fact with `compare: true` on a
  number is drawn as a strip from the lowest to the highest of the set, with the middle value
  marked and "Higher than 72 % of the 289 others on the table" under it. Neither repeats among
  the plain facts. A new pick slides the card in. A fact with `flags` (`{ "<yes/no column>":
  "<words>" }`) reads several yes/no columns as one: the words of those that are set (true, 1,
  yes, ja), joined with " + ", such as a building's kinds of ventilation. A set with no controls
  is only read: it is picked on the table, and the card has no list of its own.
- **On the table**, a tap on an entity picks it for every surface; the picked one is outlined
  and breathes, and entities with changed values get a dashed outline.
- **On the controller**, the layer's stage shows the picked entity's name and controls above the
  layer's own, a list to pick one without the table, Back to default, and "Apply to all of
  <group>" (the picked one's values to every entity of its group).
- **The host** keeps only changed values, in `params.entities[set][entity][control]`, and
  the pick in the layer state's `selection` (`{ set, id }`, cleared when the layer goes off).
  Requests: `layer.select { layer, set, id | null }` and
  `layer.entity { layer, set, ids, values }` or `{ layer, set, ids, reset: true }`. Phones may
  change only controls marked `phone`. Reset on the controller puts the saved values back.
- **Saved and undone** like any param: `scene.set { layer, params: { entities } }` (the editor,
  the MCP's `set_params`) writes them to site.json as one step of the history.
- **In the layer**, `ctx.entity(set, id)` gives one entity's values (defaults with the changes on
  top), `ctx.setEntity` and `ctx.select` change them, and `ctx.selection` is the pick. The
  table's `entities(changed)` handler names what changed, by set, once the set's `debounce_ms`
  has passed with no change, so a layer that asks a model asks once per gesture; `select` runs
  when the pick changes. `entityFeatures`, `pickEntity` and `entityValues` in the SDK do the
  same reading for a layer's own drawing.

### Bar glyphs on entities (#678)

A set's `glyph` draws small flat bars, or rings, at each of its entities on the table and on map
panels whose `entities` is that set: a value per building read at a glance, with no words.

```jsonc
"glyph": { "kind": "bars", "size_m": 24, "values": [
  { "property": "pv_kwp", "max": 60, "color": "data-3" },   // a property of the dataset
  { "entity": "share", "max": 100 },                         // the entity's own control value
  { "shared": "self_use", "max": 1, "color": "#80ed99" }     // published as { "<entity id>": value }
] }
```

- `kind` is `bars` (one to four, side by side beside the entity, on a dark plate) or `rings` (one
  to three, around its middle, filling clockwise from twelve o'clock).
- Each value reads one of `property`, `entity` (one of the set's controls) or `shared` (a key the
  layer publishes as a map from entity id to number), as a share of `max`. A missing value leaves
  an empty track. `color` is `#rrggbb` or `data-1` to `data-8`, the palette's slots; by default
  the slots in turn.
- `size_m` is a full bar's height, or the outer ring's width, on the model (4 to 200, default 24).
- It redraws when entity values or the published map change. A glyph that breaks these rules is
  left off, with the reason in the console.

`samples/service-example` has a layer with entities that asks a model again when a building changes.

### ECOM-style pieces that were already there (#678)

- **A staged introduction**: give the layer steps of its own (`ctx.steps.define`, present.md, Steps), or put the
  layers in a slideshow group; controller pages can follow each step (dashboard.md, Pages that follow
  the table).
- **An optimiser with a progress bar**: run it as a service job (#278, `ctx.service(id).job`, as `samples/service-example` does); the layer
  publishes the job's progress as a shared value, and a `gauge` or `stat` panel bound to it shows
  the bar.

## Editor dialogs

Settings that need room can open in a dialog of their own in the editor (#644), from one button
in the layer's settings. The Field walk's walk designer is one:

```jsonc
"dialogs": [{
  "id": "design",
  "label": "Design the walk",                 // the button ("Design the walk…") and the title
  "lead": "What visitors pick and say at each spot.",
  "controls": ["kinds", "feeling", "media"],  // the layer's own controls, in order
  "actions": ["save"],                        // named actions (see below), as buttons
  "preview": "phone-spot"                     // optional: the phone's Mark a spot sheet, live
}]
```

In the editor, the listed controls live only in the dialog, so each setting has one home there.
The controller lists them as it would without the dialog. Every control and action must be the
layer's own; the host refuses the layer otherwise.

## The controller stage

A layer can have its own app in the controller's centre (#283), such as a map to choose on, whose
actions start something on the table. The table stays the picture: the stage is for choosing and
controlling.

```jsonc
"stage": "custom",
"tools": [{ "id": "route", "type": "line", "cue": false }],
"actions": [{ "id": "travel", "label": "Send a traveller" }]
```

- `stage: "custom"` gives the centre under the layer's name to the module's `stage(ctx, el)`, which
  draws what it likes into `el` and may return `{ update() }`, called when params or shared values
  change. The rails, the step strip, the entity inspector and the layer's controls stay; the TV's
  panels keep a strip under it.
- `actions` are named actions without a button of their own. The stage (or a hero or panel)
  presses one with `ctx.action(id)`, and every view of the table gets it in `action(id)`. Phones
  cannot press them.
- `ctx.sendTool(tool, geometry)` sends a tool input from the controller as a phone would; every
  view of the table gets it in `tool(input)`.
- `controllerMap(el, ctx, options)` from the SDK is a ready map of the site: the table's outline,
  upright as it stands, with its `streets` and `buildings` (or the datasets in `data`), in the
  controller's theme. `mode: 'pick'` calls `onPick(at)` on a tap; `'line'` and `'polygon'` place
  corners and call `onDraw(geometry)` when `points` are placed or on `finish()`. `draw(g, map)`
  adds the layer's own visual, with `map.project(lonLat)`. `StreetGraph.route(from, to)` gives the
  shortest way along the streets.

### A stage made of panels, with no code

`stage` can instead be a layout of dashboard panels (#357): the same widgets, sizes, bindings and
density budget as the TV, including the map, gauge and control widgets and the layer's own team
widgets. No module code is needed.

```jsonc
"stage": {
  "controls": false,
  "panels": [
    { "id": "pick", "widget": "map", "size": "block", "title": "Pick a building",
      "props": { "entities": "buildings", "hint": "Tap a building to change it" } },
    { "id": "grid", "widget": "grid-link", "size": "tile", "props": { "value": { "bind": "shared.import_kw" } } },
    { "id": "share", "widget": "control", "size": "wide", "props": { "control": "share" } },
    { "id": "run", "widget": "control", "size": "tile", "props": { "control": "optimise" } }
  ]
}
```

- Panels without `at` are packed in the order given, like a layer's TV panels; give every panel an
  `at` to place them by hand on the 12 by 6 grid. Either way they pass the dashboard rules.
- `controls: false` (the default) leaves the layer's generated control rows out, since the panels
  carry the controls the layer wants. `controls: true` keeps them under the panels.
- The entity inspector, the step strip and the rails stay. The TV's own panels keep the strip under
  the stage; if the stage leaves too little room for them, that strip stays blank.

### Shared looks for a hero (#708)

A hero's own buttons and cards use the controller's shared classes, so every layer's panel looks
like Sunlight's, not like a web form:

| Class | For |
| --- | --- |
| `mrs-button` | An action: a glass button with a light edge. |
| `mrs-button is-danger` | An action that deletes something. It is red, and filled while `data-armed="true"` (press again to confirm). |
| `mrs-glass` | A card or round button over a picture or a sky. |
| `mrs-empty` | "Nothing yet": a centred title in `<b>`, with a quieter line under it. |

### A map stage, with no code (#374)

`stage` can be a map that fills the centre under the layer's name, with a few panels along its
bottom edge:

```jsonc
"stage": {
  "map": {
    "entities": "buildings",
    "fill_by": { "entity": "use", "categories": { "housing": 1, "offices": 2, "shops": 3 } },
    "hint": "Tap a building to change its use"
  },
  "panels": [
    { "id": "target", "widget": "control", "size": "tile", "title": "Homes goal", "props": { "control": "target" } }
  ]
}
```

- `map` takes the map panel's props (dashboard.md, A map on a panel): datasets, an entity set or
  a tool or a named action for taps, shapes, a hint, `fill_by`, `stroke_by` and `labels`. Drag and
  pinch zoom it (`"zoom": false` turns that off); Reset frames the table again.
- `panels` are optional here: at most 4, chip or tile only, in a strip along the map's bottom edge.
  As with panels, `controls: true` adds the generated control rows under the stage.
- `samples/map-stage-example` colours buildings by the use visitors give them.

`samples/controller-map-example` is a route planner: two taps on the controller's map make a
route along the streets on the table, and a button sends a light along it.

## Module

```ts
import { defineLayer } from '@mrstudio/sdk';
import manifest from '../layer.json';

export default defineLayer({
  manifest,

  // Runs on the table when the layer is turned on.
  async table(ctx) {
    const overlay = ctx.map.addField('sunlight', { colormap: colormaps.daylight });
    const stream = await ctx.engine.open('sunlight', kernelParams(ctx), ['shadow']);
    stream.on('shadow', (frame) => overlay.set(frame));
    return {
      update(changed) { stream.set(kernelParams(ctx)); },  // params changed
      action(id, by) {},                                    // an action control was pressed; by: the phone that pressed it (#335)
      tool(input) {},                                       // a spatial input arrived
    };
  },

  // Only for `custom` panels: draws inside a panel declared in layer.json.
  panel(ctx, el) {
    el.textContent = '...';
    return { update() {} };                                 // params or shared values changed
  },

  // Optional: fetch what the layer will show before it is shown (see below).
  async prefetch(site, params) {},

  // Optional: the layer's own widgets (#353), named `<layer>/<type>` on the site.
  widgets: [gridLink],
});
```

`widgets` brings the layer's own kinds of panel (#353), made with `defineWidget` from `@mrstudio/sdk`.
They are known on the site as `<layer id>/<type>` (TV pages, other layers), and the layer's own
`panels` may name them by `type` alone. They keep the core widgets' contract (contracts/dashboard.md,
Adding a widget): the sizes they take, a label on every prop, bindings, the theme's tokens only, and
an honest cost in reads. A widget with problems is skipped and reported in the window's console; one
that throws breaks only its own panel. The model-runs sample (`samples/service-example`) has one,
`grid-link`.

The module is loaded on every surface. `table` runs only on the table surface and `panel` only on the TV, once for each `custom` panel in the manifest. Phones need no code.
State lives in the closure, so a layer has no module-level variables and no explicit teardown:
overlays and streams opened through `ctx` are released when the layer is turned off.
`prefetch(site, params)` runs on the table when a slideshow that shows the layer opens, with the layer's settings. A layer that loads something slow, such as a map picture from a service, fetches it there, so stepping to it does not wait. What the host fetches it also keeps, for venues without a connection. Errors are ignored. The Web map layer (`packages/layers/wms`) is the example.
`loudness(params)` says how loud the layer's sound is now, 0 to 1, for a layer whose site.json `sound` has `when: "value"` (site.md, Layers): the wind's speed, the rain. The table plays the sound file itself, at that loudness times the layer's and its place's volume; the layer has no audio code. Wind and Stormwater use it.

`packages/layers/sunlight` is the reference to copy. `coolpaths` shows a layer that combines a kernel with site data, `mobility` one that only plays site data, and `packages/layers/wind` a running simulation with a flow overlay.

## Context

```ts
interface TableContext<P> {
  readonly site: SiteInfo;              // id, origin, extent, grid, timezone
  readonly params: Readonly<P>;         // current params, host-authoritative
  setParams(patch: Partial<P>): void;   // request a change (goes through the host)
  readonly shared: Readonly<Record<string, unknown>>;  // values published by the table
  publish(values: Record<string, unknown>): void;      // derived values for panels
  readonly engine: EngineClient;        // open kernel streams
  readonly map: MapHandle;              // field overlays
  readonly model: ModelHandle;          // the 3D model: fields, lights, materials, focus, pick (see model.md)
  readonly pointer: TablePointer;       // mouse, touch and pen on the table surface
  sendTool(tool: string, geometry: ToolGeometry): Promise<void>;  // send a tool input through the host, as a phone does; every view of the table gets it
  cue(at: ToolGeometry, options?: { colour?: string }): void;     // play the attention cue at a change (#105); tool inputs from other surfaces get one automatically
  readonly steps: LayerSteps;           // sub-steps that the controller's Next reveals one at a time
  readonly reveal: LayerReveal;         // where the members of the reveal it draws show, for a layer with "reveals": true (see Reveals)
  readonly sound: LayerSound | undefined; // its Sound tab as it is now; a built-in sound ({ play: { builtin } }) is the layer's to play, at sound.volume
  readonly members: readonly LayerMember[]; // a set's main layer: the layers under it; a reveal's drawing: its members. { id, use, active }, live (#623)
  readonly view: LayerView;             // a picture for this layer's own controller: send(canvas) here, watch(cb) in its hero (#351)
  readonly clock: TablePlayHead;        // the shared play head (#373): set(value, rate) here, now() on every view (see Play head)
  random(): number;                     // 0 to 1, like Math.random, but the same series in every view and in a recording's playback (#523)
  onFrame(cb: (dt: number) => void): void;   // every animation frame while the layer is on
  onCleanup(cb: () => void): void;      // extra teardown
}
interface LayerSteps {
  define(count: number, titles?: string[]): void;  // say how many parts Next reveals; call it when the layer starts
  readonly revealed: number;            // how many are revealed now, 0 (the overview) to count
  readonly state: StepState | undefined;  // the layer's steps as the host has them
}
// TableHandlers also has step?(revealed: number), called when Next or Previous changes `revealed`.


// PanelContext has site, params, setParams, shared, clock (read only), onCleanup and `panel`, the id of the custom panel being drawn.

### The same every time (#523)

A layer that scatters things at random (wind particles, a crowd, sparkles) uses `ctx.random()`
instead of `Math.random()`. It is seeded from the session's `seed` and the layer's id, so the
table, the controller and a recording's playback start from the same series, and a played back
session starts as it did. `Date.now()` in a layer is the host's time, and in playback the
recording's own time, so a layer that shows the time of day or the next tram shows the moment
being played.

A layer that cannot be played the same again (a live camera, a video that is not in the
table, a simulation that runs on its own) says `"replay": false` in its `layer.json`. While it
is on, the playback room shows the table's kept picture over the replay, and says why.

### Play head

A layer that plays through time (the day in Sunlight, a run of trips in Mobility) keeps one play head that every view reads (#373). The table runs the time itself and tells the host with `ctx.clock.set(value, rate)`: where the time is, in the units of the layer's `clock: hour` or `clock: progress` control, and how many of those units a second it moves (0 stands still). The host stamps it with its own time and keeps it as the layer's `clock { value, rate, at }`. Every view works out the time between updates, so the table may call it every frame: the runtime sends it on only when play starts, stops, jumps or changes pace by more than a few per cent, which the other views could not work out for themselves.

`ctx.clock.now()` gives the time now on any view: the play head while it runs (a time of day wraps at midnight, a run stops at its end), otherwise the time control as set. `ctx.clock.running` says whether it moves. While it runs, the controller's and the phones' time slider, the controller's stage and hero, and TV panels bound to the time control (`params.hour`) follow it about ten times a second; a slider under a finger stays put. When play stops, the view that paused it sends the time control's value at the play head with `play: false`, and every view holds the time there at once (#403); a play stopped some other way has the table set the time control to where it stopped. Either way the setting and the play head agree. Scrubbing sets the time control as before; the table follows it and moves the play head.

**One table time (#836).** A layer drawn by blocks whose timeline has an `end_column` (an Events layer) sets the table time on the projected table: the instant at its play head. While it does, every other layer that is on and has a `clock: hour` control (Sunlight, Cool paths) is set to that hour, and to that day when it has a `clock: date` control, in the table's time zone, with its own `clock: play` switched off. The table sets a layer when it comes on and again each time the table time has moved 3 minutes, so a guide can still set Sunlight's hour by hand while the events stand still. The first layer to set the table time keeps it while it does; it lapses 1.5 s after that layer stops drawing.

```ts
ctx.onFrame((dt) => {
  if (ctx.params.play) time += dt * rate;
  ctx.clock.set(time, ctx.params.play ? rate : 0);   // sent on only when the views could not work it out; see packages/layers/mobility
});
```

interface TablePointer {
  on(cb: (sample: PointerSample) => void): void;   // released with the layer
}

// One sample of one pointer, in table metres (x right, y down from the extent's top left).
interface PointerSample {
  id: string;                                // one mouse, finger, phone or token: 'mouse:1', 'touch:7', 'phone:3'
  source: 'mouse' | 'touch' | 'pen' | 'phone' | 'token' | 'script';
  phase: 'move' | 'down' | 'up' | 'leave';
  point: [number, number];
  lonLat: [number, number];
  pressed: boolean;
  time: number;                              // seconds
  rotation?: number;                         // radians, for tokens and dials
  owner?: number;                            // the participant behind a phone pointer
}

interface EngineClient {
  open(kernel: string, params: object, fields: string[], opts?: { encoding?: 'u8' | 'f32'; maxHz?: number; maxCells?: number }): Promise<FieldStream>;
}

interface FieldStream {
  set(params: object): void;                 // coalesced: only the latest values are sent
  on(field: string, cb: (frame: FieldFrame) => void): void;
  onStatus(cb: (status: StreamStatus) => void): void;   // state, progress and kernel info
  close(): void;
}

interface MapHandle {
  addField(id: string, style: FieldStyle & { colormap: Colormap }): FieldOverlay;
  addFlow(id: string, style: FlowOverlayStyle & { colormap: Colormap }): FlowOverlay;   // a vector field as moving tracers
  addCanvas(id: string, style?: { opacity?: number }): CanvasOverlay;      // a canvas above the scene, in CSS pixels, with a projection
  addShapes(id: string, style?: { opacity?: number }): ShapeOverlay;   // points, lines and areas
  addDrawing(id: string, options?: { opacity?: number; resolution?: number; under?: boolean }): DrawingOverlay;   // still pictures; not for things that move every frame. `under`: a revealing layer's drawing under the layers it reveals (an X-ray's cover)
  addSprites(id: string, images: SpriteImage[], style?: SpriteStyle): SpriteOverlay;   // many small moving pictures, on the GPU (#609)
  addStrokes(id: string, style?: { opacity?: number }): StrokeOverlay;               // lines that change every frame, on the GPU (#609)
  addPictures(id: string, style?: { opacity?: number }): PictureOverlay;             // large still pictures moved and faded on the GPU (#1150)
  addPicture(): TablePicture;       // a copy of what the table shows now, for a magnifier (#287)
  addDetail(render: (g: CanvasRenderingContext2D, scale: number) => void): void;  // draw this layer again sharply for a magnifier, in table metres (#351)
  setGlow(glow: 'off' | string | null): void;  // the ambient glow while this layer is on: off, a fixed '#rrggbb', or null for the model's own colours (#476)
  detail(centre: [number, number], radius_m: number, size: number): HTMLCanvasElement | null;  // the other layers' sharp pictures of a square, size px across
}

// What the table shows, copied each frame after the map has drawn: the base map and every
// layer's canvases except this layer's own. `want(rect)` names the part (CSS pixels of the
// table view) to copy at the next frame; `canvas` holds it once `taken` is true.
interface TablePicture {
  want(rect: PixelRect | null): void;
  readonly canvas: HTMLCanvasElement;
  readonly taken: boolean;
  readonly revision: number;          // goes up with every copy
  remove(): void;
}

// A 2D drawing inside the scene's draw order, for layers that draw shapes themselves:
// base maps, ambient animation, media. One unit is one metre, origin top left.
interface DrawingOverlay {
  readonly ctx: CanvasRenderingContext2D;   // already scaled to metres
  readonly width: number;                    // table size in metres
  readonly height: number;
  readonly scale: number;                    // canvas pixels per metre
  clear(): void;
  commit(): void;                            // show what was drawn; nothing is uploaded until then
  setOpacity(opacity: number): void;
  remove(): void;
}

// Many small pictures stamped by the graphics card in one instanced draw, from one mipmapped atlas
// of `images` (canvases, images or bitmaps the layer draws once): lights along streets, cars,
// people, tree crowns, lit windows. Each frame costs a small buffer upload, not a picture of the table.
type SpriteImage = HTMLCanvasElement | HTMLImageElement | ImageBitmap | OffscreenCanvas;
const SPRITE_FLOATS = 7;   // per sprite: x, y (table metres), width, height (metres), angle (radians, clockwise), image index, alpha (0 hides it)
interface SpriteStyle { opacity?: number; blend?: 'over' | 'add' }   // 'add' adds light (glows, lamps); default 'over'
interface SpriteOverlay {
  set(sprites: Float32Array, count?: number): void;   // count defaults to every sprite in the buffer
  setImages(images: SpriteImage[]): void;
  setOpacity(opacity: number): void;
  remove(): void;
}

// Lines that change every frame (trails, wakes), each one strip with a width and alpha per point.
interface Stroke { points: [number, number][]; colour: string; width: number | number[]; alpha: number | number[] }   // metres
interface StrokeOverlay {
  set(strokes: Stroke[]): void;   // replaces every line
  setOpacity(opacity: number): void;
  remove(): void;
}

interface ShapeOverlay {
  set(shapes: { geometry: ToolGeometry; colour?: string }[]): void;   // replaces what it shows
  setOpacity(opacity: number): void;
  remove(): void;
}

interface FieldStyle {
  colormap?: Colormap;
  opacity?: number;
  smooth?: boolean;                 // interpolate between cells, default true
  soften?: number;                  // blur radius in cells, for soft edges
  glide?: number;                   // seconds a new frame takes to ease in, so stepped results move smoothly
}

interface FieldOverlay {
  set(frame: FieldFrame): void;     // uploads the frame as a texture, coloured on the GPU
  setStyle(style: FieldStyle): void;
  remove(): void;
}

// A 2D canvas locked to the table, for vectors: networks, routes, moving markers.
interface CanvasOverlay {
  readonly context: CanvasRenderingContext2D;   // one unit is one CSS pixel
  readonly width: number;                       // CSS pixels
  readonly height: number;
  readonly pixelsPerMetre: number;              // so marks can keep a physical size
  readonly revision: number;                    // raised when the size or view changes; the canvas is then blank
  project(lonLat: [number, number]): [number, number];   // WGS84 to canvas pixels
  clear(): void;
  setOpacity(opacity: number): void;
  remove(): void;
}

// Line widths and mark sizes are table millimetres (#850, visualisation.md E5), never fixed pixels or
// ground metres: a projector spreads about the same pixels over any table, so a 1.5 px line is three
// times thicker on a 3.2 m table than on a 1 m one.
tableMmPx(canvas, ctx.site, 0.8);   // 0.8 mm on the table, in this canvas's pixels
tableMm(ctx.site, 0.8);             // the same in ground metres, for addDrawing and addStrokes

// A vector field drawn as moving tracers: ribbons or particles.
interface FlowOverlay {
  set(u: FieldFrame, v: FieldFrame): void;   // components towards the right and the bottom of the table
  setStyle(style: FlowOverlayStyle): void;
  remove(): void;
}

interface FlowOverlayStyle {
  colormap?: Colormap;               // colours tracers by the local magnitude
  max?: number;                      // magnitude at the top of the colormap; default the frames' max
  mode?: 'ribbons' | 'particles';    // long tapering trails, or short streaks
  count?: number;                    // tracers, default 500
  rate?: number;                     // share of the extent's longer side travelled per second, per field unit
  opacity?: number;
}
```

Use `addDrawing` for what stays still and `addSprites` or `addStrokes` for what moves (#609). A drawing is a picture of the whole table: in WebKit (macOS) it is drawn on the processor, and each `commit` uploads all of it, so a drawing redrawn every frame cost the Mac table most of its frame rate. Sprites and strokes are cut at the table's edge in the shader, and they answer the editor's clicks on the map (#425) like a drawing does. Street glow, cars, trees, building lights, street life and transit draw their moving parts this way; `packages/layers/street-glow` uses both a drawing (the streets) and sprites (the lights).

A picture as large as the table that only fades, turns into another or grows in inside a circle is not something that moves, but repainting it into a drawing costs the same as if it did. Give such pictures to `addPictures` (#1150): `setImages` sends each one to the graphics card once, and each frame `draw` lists what shows, in order, each with its `place` (the picture's unit square to table metres, as a canvas `transform`), `alpha`, an optional `circle` to show it only inside, and `blend: 'add'` to add its light. A `ring` item draws a line round a circle with a soft glow, as a canvas `shadowBlur` would. Keep the pictures open while they show. The plan layer draws its parts, its colour version and the ring of a phase growing in this way, and only its trace on a drawing.

Fields, flows, shapes, drawings, sprites and strokes are drawn at the layer's place in the scene: above the layers before it in `site.json` and below those after it.
A layer can be in a scene more than once. Each copy runs `table` on its own, with its own params, so state must live in the closure.

Helpers in `@mrstudio/sdk` for drawing layers: `tableSpace(site)` turns WGS84 into table metres, `readSiteData(site, name)` and `siteDataUrl(site, name)` read a named dataset, `geojsonLines`, `geojsonPolygons` and `geojsonPoints` convert GeoJSON, `streetLines(site)` gives the `streets` (none when the site has none: nothing is made up), `readStreetGraph(site, spec)` and `readWalkNetwork(site, name)` give street graphs built in the data worker and kept per file (#484), `track`, `along` and `nearestAlong` move things along a polyline, and `seededRandom` keeps "random" scenes the same on every table.
`packages/layers/trees` is the smallest animated example and `packages/layers/basemap` the smallest static one.

Canvases (`addCanvas`) sit above the whole scene, in the order they were added, on a flat table; through a projector calibration they go inside the map at the layer's place.
`addCanvas` is the drawing surface for anything placed geographically in screen pixels: it brings the projection, the scale and the redraw signal.
Everything a layer draws goes through the projector calibration (#1042, [output.md](output.md)). A layer has no way to put a page element on the table: there is no `addElement`, and anything a layer appends to the page itself is never shown on the projected table.
A layer draws on a canvas from `ctx.onFrame`: every frame for moving things, or only when `revision` or its own data changed.
`siteProjection(ctx.site)` from the SDK converts WGS84 to local metres and to grid cells, for measuring distances and for reading a field frame at a place.

`addFlow` is how any layer shows movement (wind now, water later). The surface animates the tracers itself between frames,
so the kernel only has to deliver the field a few times a second. Cells where both components are zero are obstacles: tracers never enter them.
The tracer logic is `FlowField` and `Tracers` in `@mrstudio/sdk`, which are plain and tested, for a layer that wants to draw its own.
`stretch(colormap, fraction)` gives a legend that ends below the field's own maximum.

Rules for layers:

1. No solver code. Heavy computation is a kernel or a service. Light work on the layer's own data, such as a route search over a site's path network, may stay in the layer as a module with its own tests.
2. No site paths or coordinates in code. Use `ctx.site`, the known data declared in `needs`, and datasets named in settings.
3. No direct communication between surfaces. Use `setParams` and `publish`.
4. Clean up is automatic for everything opened through `ctx`. Anything else is released with `ctx.onCleanup`.
5. `update` must be cheap. Send params to the stream and return; frames arrive asynchronously.

## Languages

Visitors read the controller, the phones and the table's ribbons in English or Swedish (#80); the editor stays in English. Everything is written in English and looked up by that English text, so a missing translation shows in English rather than breaking.

- **A layer's words** are in its package, `locales/sv.json`: one object from English to Swedish, `{ "Sunlight": "Solljus", "Time of day": "Tid på dagen" }`. The host reads it with layer.json and sends it in the manifest as `locales: { sv: {...} }`. It covers the words in layer.json (name, description, control labels and choices, tool labels, legend, panel titles and captions) without any code.
- **Words the layer makes as it runs** (a status, a caption, a hero's labels) go through `ctx.say(text, vars?)`: `ctx.say('Sunrise {time}', { time })` looks up `Sunrise {time}` and fills `{time}`. `ctx.language` is `en` or `sv`, for dates and numbers. A published text that matches an entry exactly (`'Shade'`) is said in the visitor's language on the TV's panels and the controller's legend without `ctx.say`.
- Every core layer has `locales/sv.json`; a host test checks that every core layer's name, control labels and choices have Swedish.
- The site's own words (title, welcome line, button names, slide titles) are in site.json, `branding.translations` (site.md).

## Sound voices

A layer can carry a sound bed in layer.json, `sound`, with no audio code (#282). It is up to four
slow, continuous voices whose level and colour follow what the layer publishes or a control's value:

```json
"sound": [
  { "id": "grid", "kind": "noise", "width": 1.2, "glide_s": 3,
    "level":  { "bind": "shared.import_kw", "from": [0, 400], "to": [0, 0.6], "curve": "sqrt" },
    "centre": { "bind": "shared.import_kw", "from": [0, 400], "to": [260, 900] } },
  { "id": "hum", "kind": "hum", "frequency": 100, "harmonics": 4,
    "level":  { "bind": "shared.import_kw", "from": [50, 400], "to": [0, 0.35] } }
]
```

- `kind`: `noise` (white noise through a band, `centre` Hz and `width` octaves), `hum` (a pitch with
  up to 6 `harmonics`) or `tone` (a plain sine at `frequency`).
- Each of `level` (0 to 1), `centre`, `width` and `frequency` is a number, or a binding
  `{ "bind": "shared.<key>" | "params.<control id>", "from": [a, b], "to": [c, d], "curve" }` that maps
  the value's range to the voice's, holding at the ends. `curve` is `linear` (default), `sqrt` or
  `square`. A value that is missing gives the low end, so a bed is silent until there is data.
- The rules from the ECOM learnings (docs/visualisation.md): the voices share one level ceiling, so
  more voices are never louder; every change glides over `glide_s` seconds (2 by default, at least
  0.5); there are no repeating events.
- Voices play on the table only, start and stop with their layer, and fade out while the controller's
  **Sound** switch (under Map controls) mutes the table for the session (`session.sound {on}`, which
  also silences sound on points). The host refuses a layer.json whose `sound` breaks these rules.
- From code, `VoiceBed`, `voiceTargets` and `checkVoices` are in `@mrstudio/sdk` (voices.ts).

## Reveals: X-rays, magnifiers and reveal lines

A layer with `"reveals": true` in layer.json is the drawing of a reveal group (site.md, Groups): it shows the
reveal's members only where it says, with `ctx.reveal.set(shape)` (#287, #288):

```ts
type RevealShape =
  | { kind: 'circle'; centre: [number, number]; radius_m: number }               // a glass
  | { kind: 'side'; axis: 'x' | 'y'; at_m: number; keep: 'before' | 'after' }  // one side of a line
  | { kind: 'none' };                                                          // nowhere
ctx.reveal.set(shape | null);   // null: everywhere, as without a revealer
ctx.reveal.item(index, shape | null | undefined);  // one item (0 is the first) gets a shape of its own; undefined hands it back
```

A reveal group (site.md, Groups) has a member on top: `settings.top` names the surface, which
shows everywhere the shape is not, and the other shows through the shape (`revealComplement(shape)`:
around a glass, `{ kind: 'circle', ..., outside: true }`, or the far side of a line). A layer needs
no code for this.

`otherSide(shape)` turns a side round, for a Reveal line with `split` on: its first item shows on one
side and its second on the other, then and now (#349).

Places are table metres. Until the layer sets a shape the reveal's members show nowhere. The runtime does the
clipping, so the items need no code of their own: drawings (`addDrawing`) are composed through the
shape, canvases (`addCanvas`) get a clip that follows the map, and
fields (`addField`) are cut in their shader. Sprites and strokes (`addSprites`,
`addStrokes`) are cut in their shaders too (#619). Shapes (`addShapes`), flows (`addFlow`) and fields on the
model are not clipped yet. `revealPath(g, shape, w, h)` traces the same shape on a canvas, for a cover
under the items or a rim. The Magnifier (`packages/layers/lens`) and the Reveal line
(`packages/layers/swipe`) are the reference layers.

## Building blocks and interactions

Layers are composed from the primitives in `@mrstudio/sdk` (`packages/sdk/src/blocks/`): data sources,
scales, visual blocks, staging and interaction behaviours. The catalogue is [../blocks.md](../blocks.md).

Table pointers are local to the table surface and do not pass through the host. Phone tools arrive
through `tool(input)`; `fromToolInput(input, frame)` turns a point input into the same `PointerSample`,
so a layer routes both to the same behaviours. What other surfaces need goes out with `setParams` or `publish`.
When a pick made with the pointer has to reach every view of the table (the projector window and the
editor's live table run the layer separately), the layer sends it on with `ctx.sendTool(tool, geometry)` and
handles it where it arrives, in `tool(input)`. `packages/layers/coolpaths` is the reference: a click sets the
walk's start or end and dragging A or B moves it.

## Site layers

A site can carry layers of its own, with code, without changing or forking the core (#277). They are packages
like core layers, in the site's `layers/` folder, and the installed app loads them:

```
sites/lindholmen/layers/energy-flows/
  layer.json        as above
  src/index.ts      table(), panel(), hero(), stage() as above, importing from '@mrstudio/sdk'
  locales/sv.json
  build.mjs         bundles src/ into dist/index.js
  dist/index.js     what the app loads; commit it, so the table's computer needs no Node
```

- `mrstudio layer new energy-flows --site sites/lindholmen` writes a working package: rings where the table is
  tapped (`ctx.pointer`, `ctx.sendTool`, `tool`), a primary action on the controller, a stat panel bound to
  `ctx.publish` and a custom panel.
- `mrstudio layer build [id] --site <site> [--watch]` bundles each package with esbuild (it runs `npm install` the
  first time). Building needs Node 20 or newer on the developer's computer; running needs nothing.
- Both commands write `types/mrstudio-sdk.d.ts` into the package: every declaration of `@mrstudio/sdk` as the installed app has it (#508). The package's `tsconfig.json` includes it, so an editor completes and checks `ctx` calls, and `npm run typecheck` (`tsc`) checks the layer, in a repository that holds nothing of MR Studio. The SDK is not on npm; its code comes from the app that loads the layer. In this repository the file is generated from `packages/sdk` (`pnpm --filter @mrstudio/sdk types`), and CI fails when it is out of date or when the template does not type-check on its own.
- `@mrstudio/sdk` is not bundled: the build turns its imports into reads of `globalThis.MRStudio.sdk`, the SDK of
  the app the layer runs in. A layer therefore always runs against the app's SDK, and `api` in layer.json says
  which contract it was written for; the app refuses a layer of another `api`.
- The host lists every package in `layers/` in the composer's palette, whether or not the scene uses it; a scene
  uses one as `{ "use": "./layers/energy-flows" }`. A package that does not load is left out with a warning,
  unless the scene uses it, in which case the table does not open and says why.
- The host adds `module` to the package's manifest when `dist/index.js` exists (`/site/layers/<id>/dist/index.js?v=<time>`),
  and every surface but the phones imports it before it starts layers. A rebuilt layer is picked up when the
  surface reloads. Without a build the layer is still listed and draws nothing.
- A site layer's code is a program on the computer that opens the table, so the desktop app asks before it runs
  (#506, see "Asking first" in site.md). Opened without it, the manifest carries `held: true` and no `module`,
  and the layer reports that it is not running.
- A `.mrstable` export carries the packages with their `dist/`, without `node_modules`.

### Who changes what (#977)

A site layer's package and a site's services are made in code, by whoever keeps them (often in the table's
repository), and change only there. The editor and the host never write to `layers/<id>/` or `services/<id>/`.

| What | Where it lives | Changed by |
| --- | --- | --- |
| The package: `layer.json` (controls, entities, panels, stage, sound, requires), `src/`, `dist/` | `layers/<id>/` | Its developers, in code (or the MCP's developer tools `create_layer`, `build_layer`). Never the editor |
| A service's code and data | `services/<id>/` | Its developers, in code. Never the editor |
| A service entry (`run`, `url`, `secrets`…) | `services` in site.json | Its developers (by hand, or the MCP's `add_service`). The editor has no place for it |
| The layer on this table: its `settings` (values of the package's own controls), `card`, `hide_controls`, `sound`, and where it is placed (`top`, groups, `base`, `at_rest`) | `layers` and the places in site.json | The editor and `edit_layer`, as for any layer: this is the table's arrangement, not the layer's code |
| TV pages that show its panels | `tv.pages` in site.json | The editor's Pages, as for any layer. A page names a panel; the panel itself stays in `layer.json` |

`design_look` makes layers drawn by blocks (no package) and never touches a site layer's code.

On a table kept in git ("Update from the repository", #776), the table is authored on one computer and the others take updates; nothing is ever merged. When the table was changed on the computer being updated (its arrangement in site.json, say), Update asks what to keep: **Keep mine as a separate table, and take the repository's here**, or **Take the repository's, and set mine aside** (guide 12-git). A change to a package or a service that was made by hand on a table computer, outside the repository, is handled the same way. It also changes the programs, so the app asks "Run them" again (#506).

### Plain JavaScript, with no build (#680)

A package may be plain JavaScript instead, for a computer with no Node (the managed studio PC):

```
sites/lindholmen/layers/rings/
  layer.json        as above
  index.js          an ES module, loaded as it is; it may import .js files beside it ('./draw.js')
  locales/sv.json
```

- `mrstudio layer new rings --plain --site <site>` (MCP `create_layer` with `plain: true`) writes one. There is
  nothing to build: edit `index.js` and reload the table.
- The SDK is `globalThis.MRStudio.sdk`, the same functions `@mrstudio/sdk` exports:
  `const { withAlpha, defineWidget } = globalThis.MRStudio.sdk;`. A bare import (`'@mrstudio/sdk'`, an npm
  package) cannot load in the browser, and `check_layer` says so.
- The module default-exports the layer: `export default { table(ctx) { … }, panel(ctx, el) { … } }`. It may leave
  out `manifest`; layer.json is the manifest.
- The host serves it as `module` when there is no `dist/index.js` (a built module wins). The app asks before it
  runs, as for built code: the question's fingerprint covers `index.js` and the scripts beside it (#506).
- Bundling TypeScript inside the app, so typed packages also build with no Node, is #768.

The rules for layers above apply to site layers too. Anything a site layer needs from the core that the SDK does
not offer is a development request (MCP `draft_development_request`, kind `sdk-runtime`), not a copy of core code.

The MCP server walks a developer through this: `create_layer`, `sdk_reference` (the SDK's exports read from its source), `check_layer` (the rules in this document), `build_layer`, `preview_layer` and `add_service`, and the prompts `build_code_layer` and `build_controller_app` (docs/MCP.md).

## Dev mode

`mrstudio dev --site sites/sample` serves the runtime with the layer loaded against the sample site.
`pnpm dev` runs the host and the web dev server together.
`/dev` shows the table view with the generated controls beside it and a small preview of the TV dashboard under it, in a normal browser, with hot reload.
`/dev` opens with the workbench beside the live table; the **Workbench** button at its foot closes and reopens it beside the live table (#358). It is the same page the editor opens with **Open in a window > Developer**:

- **Widgets:** every widget, core and the site's team widgets, at every size it takes with its made-up `example` props, what each size costs in reads against its budget, and the name to put in `"widget"`. The map and control widgets are shown on a layer that is on.
- **Live values:** each layer's `shared` values and `params` as they change. A click copies the binding (`{"bind":"shared.import_kw"}`) for a panel.
- **Controller:** the controller as the 46-inch screen shows it (1920 by 1080), scaled to fit, so a tap there and its answer on the table are both in view. It shows a stage of panels or a custom one alike.
- **Action log:** this window's requests with their round trip, and what the host sent: actions, tool inputs, param and entity edits from any controller or phone.
- **Problems:** panels the rules refused, bindings to values a layer has not published, and what layers and widgets complained about.

`/edit` (the editor) adds the layer from Insert › New layer, shows it on the map and the controller, and generates its settings in the Format pane.
No table, projector or calibration is needed.
