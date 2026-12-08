# Dashboard contract

The TV's dashboard canvas: what a panel is, how layers and sites supply panels, and the API of `@mrstudio/dashboard`.
The reasoning and the full tables of rules are in [../DASHBOARD.md](../DASHBOARD.md). The numbers live in `packages/dashboard/src/rules.ts`.

## Panel

```ts
interface PanelSpec {
  id: string;                      // lower-case letters, digits, dashes; unique in its layer or page
  widget: string;                  // stat | gauge | bars | list | donut | compare | balance | control | buttons | map | media | legend | series | ramp | timeline | text | svg | chart | custom, or a team's <layer>/<type>
  size: PanelSize;                 // chip | tile | wide | tall | block | hero | band | strip
  title: string;                   // required, at most 28 characters
  props?: Record<string, unknown>; // per the widget's schema; literals or bindings
  visibleWhen?: Record<string, unknown>;   // as for controls, against the layer's params
  hideWhenEmpty?: boolean;         // left out while its main value is missing, empty, 0 or [] (#752)
  tone?: Tone | { expr: Expression };      // a theme colour by threshold (#672)
  showIf?: { expr: Expression };   // held back while false; its cell stays empty (#672)
  priority?: number;               // automatic layout: higher is placed first
  ribbon?: boolean;                // on the table's ribbon instead of the TV (#78): chip, tile or wide only, at most 4 panels and 10 reads; see present.md, Ribbon
  at?: { col: number; row: number };       // site pages only, 1-based
  layer?: string;                  // site pages only: whose params and shared values the bindings read
}

type Binding = { bind: string };   // params.<control> | shared.<key> | site.<field>
// A bindable prop may also be { expr: … } (expressions.md) or { data: …, sum: … } (below).
```

A panel is plain JSON. Unknown fields and unknown props are errors.

### Panels from a dataset (#670)

A prop that can be bound may instead read one of the table's datasets and reduce it, with no layer on and no code.
`data` names a dataset in site.json `data`, or a `.csv`, `.geojson` or `.json` file in the site folder; a GeoJSON
file's rows are its features' properties.

```jsonc
{ "data": "energy", "sum": "kwh" }                                        // one number
{ "data": "energy", "average": "kwh", "where": [">=", ["get", "year"], ["bind", "params.year"]] }
{ "data": "energy", "sum": "kwh", "group_by": "building" }                // a list for bars, list or donut
{ "data": "energy", "latest": "kwh", "time": "hour", "at": ["bind", "params.hour"] }  // follows the play head
```

| Field | Meaning |
| --- | --- |
| `sum`, `average`, `min`, `max` | A column, reduced. Exactly one reduction is given. Cells that are not numbers are skipped; an empty sum is 0, an empty average, min or max has no value |
| `count` | `true` counts the rows; a column counts the rows where it has a value |
| `latest` | The column's value in the last row, or with `time`, in the row with the greatest time at or before `at` |
| `where` | An [expression](expressions.md): only rows for which it is `true`. `["get", "col"]` reads the row, `["bind", …]` the panel's live values |
| `group_by` | One value per distinct value of this column: `[{ label, value }]`, cut to the panel's list limit. A list prop needs it. A single value or a series reads the first value or all values in order |
| `order` | With `group_by`: `highest` (the default), `lowest` or `name` (numbers in names sort as numbers) |
| `label_by` | With `group_by`: a column that names each group on screen (a building's `name` when `group_by` is its `id`). Each item keeps the group's value as its `id`, which links it to the table (#676) |
| `follow_pick` | A column holding an entity id: while an entity is picked on the table or a linked panel, only its rows count; with nothing picked, all rows do (#676) |
| `time`, `at` | Together: a time column, and an expression for where the time is now. Only rows at or before `at` count. `["bind", "params.hour"]` follows the shared play head while it runs (#373) |

The file is read once per controller, in the SDK's data worker when there is one (`rowsInWorker`), and the panel shows
nothing until it has arrived. Reducing it is one pass over the rows on the page, kept until a value it reads changes.
`runDataQuery(rows, query, vars)` and `dataQueryProblems(query)` are in the SDK for layers that want the same.

**Empty cards (#752).** A panel with `"hideWhenEmpty": true` is left out of the layout, the ribbon and the
map stage while its widget's main prop (the first required prop that can be bound: a stat's `value`, a
list's `items`) is missing, empty, zero or an empty list. The others move up, so the canvas never shows a
card that says nothing, such as Sketch's Marks before anyone has drawn.

### Panels linked with the table (#676)

A layer's bars, list, donut or chart panel may set `"link"` to one of the layer's entity sets (layer.md, Entities).
Each item whose `id` is an entity's key then stands for it:

```jsonc
{ "id": "tallest", "widget": "bars", "size": "block", "title": "Tallest buildings", "link": "buildings",
  "props": { "items": { "data": "buildings", "max": "height", "group_by": "id", "label_by": "name" }, "unit": "m" } }
{ "id": "height", "widget": "stat", "size": "tile", "title": "Height",
  "props": { "value": { "data": "buildings", "max": "height", "follow_pick": "id" }, "unit": "m" } }
```

- **Panel to table.** Tapping a bar, row or part picks its entity for every surface (`layer.select`): the table outlines
  it and plays the attention cue (#105), and the controller shows it in the layer's stage. Tapping it again lets it go.
  On the table's ribbon a linked panel only shows the pick.
- **Table to panel.** A pick on the table, the controller's list or another panel lights up the matching item in every
  linked panel and dims the rest; a donut fades the other parts.
- **Following the pick.** A data query with `follow_pick` counts only the picked entity's rows, and `["bind", "pick.id"]`
  (or `pick.set`) reads the pick in any expression or binding.

There is one pick per layer, kept by the host, so the TV, the controller and the table always agree. A layer made only
of `layer.json` (entities and panels, no code) is picked and marked on the table too. Literal items may carry an `id`. A chart's bars and
points stand for the entity in their row's `id`, else their `x` value.

## Where panels come from

**Layers** list panels in `layer.json` under `panels` (see [layer.md](layer.md)). They may not set `at` or `layer`. While the layer is on, its panels are laid out automatically.
A layer that has a `panel` function but no `panels` gets one `custom` tile.

**Sites** may set `tv` in `site.json`:

```jsonc
"tv": {
  "rail": "left",                  // left | right | none. The side a layer's button sits on unless the layer says otherwise; none hides the buttons
  "rail_style": "icons",           // icons (square icon, short name under it; default) | labelled (icon and name side by side, wider rail)
  "about": {                       // optional: the controller's About button and page. Without it there is no About button
    "title": "About this table", "text": "A few lines on what the table is.",
    "logos": [ { "path": "media/logo.png", "name": "Who it stands for" } ],   // site-relative images; default branding.logo
    "credits": [ { "role": "Development lead", "name": "…", "note": "optional line" } ]
  },
  "map_controls": true,            // Reset view, Full screen and Calibrate on the controller (default); false leaves Reset alone
  "phone_switch": true,            // visitors' phones turn layers on and off (default; never while a slideshow shows); false: phones only change controls (#335)
  "two_layers": true,              // hold a layer button (or Shift-click) to add it to the open one, two at most (default); false: one at a time (#473)
  "show_how": true,                // opening a layer shows How this works under its controls (its first box, the rest one tap away), and open on phones (default); false: behind its button (#1023)
  "theme": { "color.accent": "#c2410c", "shape.radius": "none" },   // style tokens only
  "theme_name": "palette",         // the theme picked in the editor; "palette" follows the table palette (#93): accent and data colours from its slots
  "rotate_s": 12,                  // seconds per page, 6 to 60
  "pages": [                       // optional: replaces the automatic layout
    { "id": "energy", "title": "Community energy", "follows": { "layer": "energy" }, "panels": [
      { "id": "solar", "widget": "stat", "size": "tile", "title": "Solar now", "layer": "energy",
        "at": { "col": 1, "row": 1 }, "props": { "value": { "bind": "shared.solar" }, "unit": "kW" } }
    ] }
  ]
}
```

On a site page every panel needs `at`. A panel with `layer` is up only while that layer is on.
The host passes `tv` to surfaces unchanged in `SiteInfo.tv`; the TV validates it.

The editor makes pages in **Design › Controller pages…** (#155) and saves them with
`site.tv { tv: { pages, rotate_s } }`. The host keeps the shape in bounds (12 pages, 8 panels each,
an id, widget, size and `at` on every panel, 64 KB); the grid, the sizes and the budget are checked
by the editor and again by the controller, with `validatePage`. A controller starts again when its
pages or their time change.

### Pages that follow the table (#677)

A page with `follows` comes up by itself: `{ "layer": "<instance id>" }` while that layer is on, or
`{ "layer": "<slideshow id>", "step": n }` while the slideshow is at step n, counted from 1 as the
controller shows it (for a layer that is not a sequence, n is how many of its sub-steps are out).
The page stays up while the table is there, without turning. When more than one rule matches, the
one that matched last wins, and at the same moment a step beats its layer. While no rule matches,
the pages without one take turns every `rotate_s` (all the pages, if every page has a rule).

A guide pins a page from their phone, under **Controller page**: `session.page { page }` (the page's
id, or null to follow the table again; see session.md). A pin beats every rule, and going home
(Reset or the idle reset) lets go of it. The editor sets the rule in **Controller pages… › Comes
up**, and the page list shows what each page follows. A rule naming a layer that is not on the
table is a warning on the controller, and that page takes no turns.

### Artistic pages (#679)

A page can read like a poster rather than a grid of cards. Three pieces, each optional:

- **Artwork behind the page.** `"artwork": { "picture": "data/media/<file>", "fit": "cover", "opacity": 0.15 }`
  on a page, or `tv.artwork` for every page that has none of its own (in automatic mode too). `fit`
  is `cover` (the default) or `contain`. The picture is blended over the page background, never
  over the panels' text. Its strength is capped per theme: `artworkLimit(theme)` is the most opacity
  at which every text token still passes its contrast check against the background blended with
  pure white and pure black, so a busy picture can never make the numbers unreadable. Asking for
  more shows a warning and draws at the cap (0.17 with the default dark theme).
- **Panels with no card.** `"frame": "none"` on a panel drops its box and its title, so the widget
  sits straight on the page and its artwork. The title is still required and is read out by screen
  readers (`aria-label`).
- **Decorative shapes.** The `decor` widget draws `circle`, `rings`, `arc`, `dots`, `waves`,
  `stripes` or `line` in a theme tone (`accent`, `good`, `warn`, `bad`, `muted`, `data-1` to
  `data-6`), at a `strength` from 0.1 to 1, kept square unless `stretch` is true. It reads no values
  and costs 0 reads, so it never eats the page's density budget, but it still counts as a panel.

The editor sets these in **Controller pages…**: **Artwork behind** picks a picture from the Media
tab, and **No card, straight on the page** is a tick on each panel. Decoration is a widget in the
Add panel list.

## Rules

| Rule | Check |
| --- | --- |
| `size` | The size exists and the widget comes in it |
| `schema` | Props match the widget's schema; no unknown fields |
| `binding` | Only bindable props are bound, worked out by an expression (`{ "expr": … }`, [expressions.md](expressions.md), #669) or read from a dataset (`{ "data": … }`, below, #670), to `params.`, `shared.` or `site.` paths. A `list` prop may always be bound as a whole: its items are held to the item schema and the list limit as they arrive (#373) |
| `text` | Titles, labels, captions, units and values within their character limits; theme contrast |
| `budget` | The panel's reads fit its size; lists within their limits. A bound list is charged in full |
| `grid` | Site pages: inside 12 by 6, no overlap, a position for every panel. Layers: no position |
| `screen` | Site pages: at most 24 reads and 8 panels |
| `overflow` | Measured on screen (#681): nothing in a panel reaches past its edge, and no box inside it clips its content, except text cut short with an ellipsis or a line clamp |

A panel that fails is not mounted. The automatic layout never fails on `screen`: it adds pages.

**Short canvases.** The unit is 1% of the canvas height, but a host may set `--mrs-u-floor` on the canvas so text never gets smaller than that (the controller sets 0.8% of the screen height). A canvas too short for six rows then gets fewer rows (#137). They are as tall as a full screen's (at least 14 units; a full screen's are 14.4), so every panel gets the room it was designed for (#715), unless that would split the panels that are up over pages: then the fewest rows that keep them on one page, down to 8 units (so a tile still holds its title, number and caption). The automatic layout packs into the rows there are, turns pages for the rest, and leaves out a panel taller than the canvas. A site's hand-made page keeps the rows down to its lowest panel; on a canvas too short for them its rows are shorter, and the overflow check says which panels no longer fit. The canvas's margin is `--mrs-margin` (3 units; the controller sets 1.5, the same as the gap between panels, so a 1080p controller has four full rows under a layer's hero). Set `font-size` on what the canvas holds, never on the canvas itself: there, the unit's container units measure the screen, not the canvas.
A `custom` panel's drawing starts under its title and is cut at the bottom when it does not fit, which the `overflow` check reports.
Live values are cut to the same limits at run time.

**Nothing scrolls or spills (#681).** `DashboardView` measures the panels on show 250 ms after a change
(`checkOverflow()`, `panelOverflow(el)`) and reports each one whose content spills: in `issues` with the
rule `overflow`, through the `onOverflow` option, and in dev mode with a dashed outline. Before it measures,
it calls the widget handle's optional `fit()`, where a widget whose content depends on its width fits it
(the stat and gauge step their number down to the small number size; the series widens its scale's gutter;
the donut keeps its key at least half the width; bars drop their last bars when rows had to shrink or the controller is drawn large, as a list too long loses its tail). The controller tells the editor which panels spill
(`{ type: 'mrs-panel-fit', from, panels }`), and the editor's status bar says so.
`worstCasePanel(widget, size)` is the widget's panel with the worst props the rules allow; every core widget
fits it at every size in CI (`pnpm --filter @mrstudio/dashboard fit [webkit|msedge]`).

## API

```ts
import { coreWidgets, DashboardView, validateLayerPanels, validatePage, validatePanel, validateTheme,
         panelReads, pack, themeVariables, defineWidget, GRID, SIZES, SCREEN, TEXT } from '@mrstudio/dashboard';

const registry = coreWidgets();                    // WidgetRegistry with the core widgets
registry.describe();                               // JSON: type, name, description, sizes, props schema
validateLayerPanels(manifest.panels, registry);    // Issue[]: { path, rule, message }
validatePage(page, registry);
validateTheme(site.tv.theme);

const view = new DashboardView(element, { dev: true });
view.setTheme(site.tv?.theme);
view.setPanels(inputs);        // PanelInput: { key, spec, source(), active?(), custom?, onRemove?, page? }
view.sync();                   // after any state change
```

`validate*`, `panelReads`, `pack` and `themeVariables` use no DOM, so they run in Node.

### Controls on panels (#354)

A `control` panel puts one of its layer's controls (or a named action) on the dashboard, a TV page or a
custom controller view, so a view can be built from panels alone. It reads the control's label,
range, unit and choices from layer.json, so they are written once:

```jsonc
{ "id": "share", "widget": "control", "size": "wide", "title": "Try a share", "layer": "model-runs",
  "props": { "control": "share" } }          // a range: a slider; a toggle; a select: choices; an action: a button
```

It changes the layer exactly as the controller's own control does (`layer.set`, `layer.action`), and the
host checks it the same way. On the table's ribbon it only shows the value. A panel that names a
control the layer doesn't have draws the name and is reported in the window's console. Widgets get
the layer's controls in `env.controls` (`find`, `value`, `set`, `press`, and `touch`, false where the
panel can't be touched), so a team widget (below) can be an input too.

A bound value arrives as the layer published it, then is read for the prop's kind (#373): a
`boolean` takes `true`/`false` (or the text `"true"`/`"false"`, `1`/`0`), and a `number` takes a
number or a number written as text. A widget says its own words in the visitors' language with
`env.say(text, vars?)`: the layer's `locales`, then the site's, then the runtime's.

### Layer buttons (#1087)

A `buttons` panel holds up to four buttons, each opening a layer or a group of the table (a scenario
picture, a slideshow) the way its controller button does: pressed, it opens; pressed again, it
closes; the open one is lit (`aria-pressed`). It needs no `layer` of its own, so it stays up whatever is open.

```json
{ "id": "scenarios", "widget": "buttons", "size": "wide", "title": "Scenarios",
  "props": { "items": [{ "layer": "today", "label": "Today" }, { "layer": "plan-2050", "label": "2050" }] } }
```

Widgets reach the table through `env.table` (`PanelTable`: `touch`, `isOpen(id)`, `name(id)`,
`open(id, active)`), given to every panel in the runtime; where a panel can't be touched (the
table's ribbon) the buttons only show which one is open. The Controller pages dialog offers
`control` and `buttons` with pickers: a control by its name, each button's layer by its name.

### Text boxes with live values (#671)

A `text` panel's `body` may write values in. `{{name}}` is one of its `values`, and `**words**` are
bold; nothing else is markup. Each value is bound, worked out (`{ "expr": … }`) or a literal, and is
written in the visitors' language (5,0 in Swedish, 5.0 in English) with its unit.

```json
{
  "id": "today", "widget": "text", "size": "wide", "title": "Today",
  "props": {
    "body": "The roofs made **{{kwh}}** today, {{delta}} more than a year ago.",
    "values": [
      { "name": "kwh", "value": { "bind": "shared.kwh" }, "unit": "kWh", "accent": true },
      { "name": "delta", "value": { "bind": "shared.delta" }, "format": "percent" }
    ]
  }
}
```

| Value field | |
| --- | --- |
| `name` | What `{{name}}` in the text refers to |
| `value` | A number or a short word: literal, `{ "bind" }` or `{ "expr" }` |
| `format` | `number` (default), `percent` (0.12 is 12 %), `compact` (12k) or `hour` (14:30) |
| `decimals` | 0 to 3 |
| `unit` | Up to 6 characters, written after the number |
| `accent` | Draws the value in the theme's accent colour |

The box size sets how much it holds: a tile holds 64 characters and two values, a wide box 128 and
four, counting each value at its longest (8 characters and its unit). Every `{{name}}` needs a value
and every value must be used. Longer text is refused when the panel is checked, never drawn smaller.

### Colour and visibility by rule (#672)

`tone` gives a panel a colour from the theme: `good`, `warn`, `bad`, `accent`, `muted` or `data-1`
to `data-6`. Never a raw colour. An expression (#669) works it out from live values, so one rule
covers thresholds:

```json
{ "tone": { "expr": ["step", ["bind", "shared.load"], "good", 0.8, "warn", 1, "bad"] } }
```

A toned panel takes a tint and a stripe on its left edge. Its headline number and a gauge's arc
take the colour, and so does whatever the widget draws in the accent. An expression that gives
anything else draws no tone.

`showIf` holds a panel back while its expression is false, such as
`{ "expr": [">", ["bind", "shared.export_kw"], 0] }`. Unlike `visibleWhen` and `hideWhenEmpty`, the
panel keeps its cell, so nothing on the canvas moves when it comes and goes. Its reads count
towards the budget whether it shows or not. Both work on the TV, a layer's stage, a map stage and
the table's ribbon.

### Drawings (#673)

The `svg` widget shows an SVG from the table folder (`data/media/dial.svg`) inside the panel, so the
theme's `var(--mrs-*)` colours work in it. What it does is written on its own elements:

| Attribute | |
| --- | --- |
| `data-bind="shared.kw"` | Writes the value in as the element's text, formatted as on any panel |
| `data-bind-<attr>="shared.x"` | Sets a number attribute: `x`, `y`, `cx`, `cy`, `r`, `rx`, `ry`, `width`, `height`, `x1`..`y2`, `dx`, `dy`, `opacity`, `fill-opacity`, `stroke-opacity`, `stroke-width`, `stroke-dashoffset`, `offset`, `pathLength` |
| `data-fill`, `data-stroke` | A theme colour (`good`, `warn`, `data-2`…), or an expression in JSON that works one out |
| `data-rotate` | Degrees, from an expression; the element turns about its own centre |
| `data-opacity` | 0 to 1, from an expression |
| `data-show` | Hidden while the expression is false |
| `data-action="optimise"` | A button that presses the layer's named action |
| `data-param="scenario=2030"` | A button that sets a control; it gets the class `mrs-svg-on` while that is the value |

Expressions are the safe expressions of #669, written as JSON in the attribute, such as
`data-rotate='["*", ["bind", "shared.share"], 180]'`. Buttons work where panels are touched (the
controller), never on the table's ribbon. Its own CSS or SMIL animation plays; the `play` prop
(bindable) pauses it.

**The safe list.** A drawing may hold shapes, text, gradients, patterns, clips, masks, markers,
`<use>` of its own parts, a `<style>` and animation elements. It may not hold a script, an event
handler, `<image>`, `<foreignObject>` or any element not on that list, a link or `url()` that
leaves the file, `@import`, `<!DOCTYPE>`, filters, `drop-shadow` or blur, or weigh more than
200 kB. A drawing that breaks a rule is not cleaned: it is not shown, and the panel says why. The
MCP's file list reports the same problems (`svgProblems` in `@mrstudio/sdk`).

**Adding one** (#763). In the editor's Controller pages, a Drawing panel's file is chosen from the
table's drawings (`data/media/*.svg`), and the **+** beside it adds one: the file is checked
against the safe list first, a refused file says why, and the rest is copied to `data/media/`
(`POST /api/data/drawing?name=`, from this computer only) and chosen. The **+** beside a point
look's marks does the same for a pictogram, into `data/media/icons/` (`&icon=true`). Plan
drawings keep Add media's importer (#193).

### Charts from a description (#675)

The `chart` widget draws a small subset of Vega-Lite: a `mark` and its `encoding`, or a `layer` of
up to three marks on the same scales. It is drawn by our own renderer, so it takes only the
theme's type sizes and data colours and needs no library.

```json
{
  "id": "power", "widget": "chart", "size": "block", "title": "Where the power came from",
  "props": {
    "unit": "kWh",
    "rows": { "bind": "shared.hourly" },
    "spec": { "layer": [
      { "mark": "bar", "encoding": { "x": { "field": "hour", "type": "ordinal" }, "y": { "field": "kwh" }, "color": { "field": "source" } } },
      { "mark": "rule", "encoding": { "y": { "field": "target" }, "color": { "value": "warn" } } }
    ] }
  }
}
```

| | |
| --- | --- |
| Marks | `bar` (stacked when a colour field splits it), `line`, `area`, `point`, `rule` (a line at x or y), `arc` (a ring by `theta`), `rect` (heat cells: x and y bands, strength from `color.field`) |
| Channels | `x`, `y`, `color`, `theta`: `{ "field", "type", "aggregate" }`. `type` is `quantitative`, `nominal`, `ordinal` or `temporal` (numbers or ISO dates). `aggregate` is `sum`, `mean`, `count`, `min` or `max`, and groups the rows by the other channels |
| Colour | A colour field gives each value a data colour (six at most). `color.value` is a theme colour: `data-1`..`data-6`, `good`, `warn`, `bad`, `accent`, `muted`. Raw colours, fonts, sizes and anything else are refused |
| Rows | `rows` is bound (`shared.x`, a dataset query of #670) or listed: plain values only, 200 rows at most |
| Cost | 1 for the scale, then 1 per mark, or 3 per mark that a colour field splits, so a block (8 reads) holds two split marks and a rule |

### A map on a panel (#355)

A `map` panel is the site's map with no code: the same map a layer's own stage gets from
`controllerMap` (layer.md, The controller stage).

```jsonc
{ "id": "pick", "widget": "map", "size": "block", "title": "Pick a building", "layer": "model-runs",
  "props": {
    "data": [ { "name": "streets", "slot": 2 } ],   // up to 4 site datasets, in the data colours
    "entities": "buildings",                      // a tap picks one of the layer's entities (#279), drawn picked
    "tool": "start",                              // or: a tap sends a point to one of the layer's tools
    "shapes": { "bind": "shared.route" },         // GeoJSON the layer publishes, drawn on top in the accent
    "tap_action": "travel",                       // or: a tap presses one of the layer's named actions
    "zoom": true,                                 // drag and pinch zoom; Reset frames the table again
    "fill_by": { "entity": "use", "categories": { "housing": 1, "offices": 2 } },   // colour by data (#374)
    "stroke_by": { "shared": "load", "ramp": "magma" },
    "labels": "name",                             // a feature property written on each feature (at most 60)
    "hint": "Tap a building to change it" } }
```

**Colouring by data (#374).** `fill_by` and `stroke_by` colour every feature of the entity set's
dataset (else `dataset`, else the first of `data`) by one value:

- exactly one of `property` (the feature's own property), `entity` (an entity control's value,
  as visitors change it) or `shared` (a map of feature id to value the layer publishes, such as
  `{ "b12": 0.4 }`). A feature's id is the entity set's key, else its `id`.
- numbers follow `ramp`: a colour ramp's name or a list of two or more CSS colours, from `min`
  to `max` (default: the values' own range).
- anything else uses `categories`, value to a data slot 1 to 6 or a CSS colour; values not
  listed get no colour. Without `categories` each new value takes the next data slot.

The table's outline is always drawn. A tap reaches the table the way the controller's own does
(`layer.select`, `tool.input`), so the table marks a picked entity and the controller shows its
controls. On the table's ribbon it is not offered (no ribbon size).

### Adding a widget

```ts
export const gauge = defineWidget({
  type: 'gauge', name: 'Gauge', description: '...',
  sizes: ['tile'],
  props: { value: { kind: 'number', label: 'Value', required: true, bindable: true } },
  reads: () => 1,
  mount(el, env) { /* build DOM once */ return { update(props) { /* draw resolved props */ } }; },
});
```

A widget uses only the type and colour tokens in `dashboard.css`, states an honest cost, and is added to `coreWidgets`.
It fits its sizes with its example props and with `worstCasePanel` (#681): `fit.mjs` checks core widgets, and the
Developer window's **Longest text** checks a team's.
Every prop needs a `label`, because an editor will draw a form from the schema.

**Core or a team's own (#353).** Widgets that most tables need are core: they live here, work without
code and are added to `coreWidgets`. A team that needs something else writes it in its layer package
with the same `defineWidget` (exported from `@mrstudio/sdk`) and lists it in the module's `widgets`.
The runtime registers it as `<layer id>/<type>` in the one registry the controller, the TV pages and the
table's ribbon share, after checking it (`checkWidget`: a lower-case type, a name and description,
known sizes, `reads`, `mount`, and a label on every prop). The layer's own panels may name it by
`type` alone; core widgets win a clash. It is styled with the `--mrs-*` tokens, so it follows the theme.
When two teams have each written the same widget, it moves into core.

A widget may carry `example`: made-up props, plain values with no bindings, that the Developer window's widget gallery shows it with at every size (#358). Every core widget has one.

## Style tokens

`color.background`, `color.panel`, `color.line`, `color.text`, `color.muted`, `color.accent`, `color.accent-ink`, `color.good`, `color.warn`, `color.bad`, `data.1` to `data.6`, `font.text`, `font.number`, `shape.radius` (`none`, `small`, `medium`, `large`), `panel.style` (`filled`, `outlined`, `glass`, `plain`), `rail.look` (`tiles`, `bare`: how the controller draws layer buttons) and `density` (`comfortable`, `minimal`: minimal drops surfaces, dividers and group labels).

The built-in themes in `THEMES` are looks, not only colours: Midnight (default), Light, Minimal dark, Minimal light and Glass, then the colour variants Ocean, Forest, Warm sand, High contrast and Paper. The controller copies `panel.style`, `rail.look` and `density` to `data-surface`, `data-rail-look` and `data-density` on its body.

Colours are `#rrggbb`. Fonts are family names. Anything else is refused. Contrast floors: text 7:1, secondary text 4.5:1, accent, status and data colours 3:1, against both the background and the panel; `color.accent-ink` 4.5:1 against the accent.
