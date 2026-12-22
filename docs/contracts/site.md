# Site package contract

A site is a folder. It is never a branch and never a fork of the app.

```
sites/<id>/
  site.json          the manifest below
  data/              source data: GeoJSON in WGS84, rasters, media
  scene/             baked rasters written by `mrstudio prepare`, for inspection (generated, git-ignored)
  layers/            site-only layer packages (optional)
  calibration.json   table calibration, written by the app (optional)
  mrstudio.version   the newest MR Studio that changed the table, written by the app (see below)
```

## site.json

```jsonc
{
  "format": 4,
  "id": "sample",
  "name": "Sample district",
  "origin": { "lon": 11.9778, "lat": 57.6884 },   // centre of the table area, WGS84
  "extent": {
    "width_m": 1000,        // size of the area shown on the table
    "height_m": 600,
    "rotation_deg": 0       // bearing of the table's "up" edge, clockwise from north
  },
  "timezone": "Europe/Stockholm",
  "table": { "width_cm": 100, "height_cm": 60, "tile_cm": 20,
             "ribbons": { "bottom": { "cm": 9 }, "top": "auto" } },   // optional, see present.md
  "scene": {                                       // how the known data is baked; the files are in `data`
    "cell_m": 2,
    "buildings": { "extrude": true },              // optional: false when a 3D model gives the buildings their shape
    "terrain":   { "flatten_buildings": false },   // optional: true for a surface model with the buildings in it
    "trees":     { "crown_radius_m": 3 },          // optional
    "mesh":      { "path": "data/model.stl", "anchor": { "lon": 11.972, "lat": 57.6826 }, "unit_m": 1 },   // optional
    "context":   { "path": "data/context.geojson", "reach_m": 500 },  // optional: footprints around the table, for the wind only
    "surfaces":  [ { "data": "streets" }, { "path": "data/nmd.tif", "classes": "nmd" },   // optional: what covers the ground
                   { "data": "soil", "classes": "soil" }, { "data": "fieldwalk", "classes": "kind" } ]   // and the soil under it
  },
  "basemap": { "background": "#0b0e14", "style": null },
  "data": {                                        // the data library: material, never drawn by itself
    "buildings":      { "source": "file", "path": "data/buildings.geojson", "known": "buildings",
                        "height": { "column": "height" } },
    "buildings-2035": { "source": "file", "path": "data/buildings-2035.geojson", "known": "buildings",
                        "variant": "2035", "height": { "storeys": "floors" } },
    "terrain":  { "source": "file", "path": "data/terrain.tif", "known": "terrain", "crs": "EPSG:3006" },
    "trees":    { "source": "file", "path": "data/trees.geojson", "known": "trees", "height": { "metres": 8 } },
    "water":    { "source": "file", "path": "data/water.geojson", "known": "water" },
    "streets":  { "source": "file", "path": "data/streets.geojson", "known": "streets" },
    "soil":     { "source": "file", "path": "data/sgu/jordarter.geojson", "local": true },   // stays on this computer
    "fieldwalk-spots": { "source": "visitors", "keep": "visit" },              // cleared when the table goes back to rest
    "walkways": { "source": "file", "path": "data/walkways.geojson" },
    "aerial-1960": { "source": "service", "wms": { "url": "https://example.org/wms", "layers": "ortho_1960" } }
  },
  "known": { "buildings": "buildings" },          // optional: the version in use of known data that has several
  "layers": {                                      // the layer library, by id
    "basemap":   { "package": "basemap" },
    "cars":      { "package": "cars" },
    "sun-study": { "package": "sunlight", "settings": { "hour": 15 }, "card": { "name": "Sun study" } },
    "transit":   { "package": "transit" },
    "heat-walk": { "card": { "name": "Heat walk", "icon": "route" }, "draws": ["walkways"],      // drawn by blocks
      "look":   [ { "id": "lines", "block": "lines", "data": "walkways", "props": { "color": "#ff8800", "width": 3 } } ],
      "motion": [ { "id": "glow", "block": "glow", "on": "lines" } ] },
    "aerial":    { "card": { "name": "Campus in 1960" }, "draws": ["aerial-1960"],
      "look": [ { "id": "photo", "block": "raster", "data": "aerial-1960" } ] },
    "artwork":   { "package": "./layers/artwork" }
  },
  "groups": {                                      // layers shown together
    "sun-and-transit": { "kind": "set", "members": [ { "ref": "sun-study" }, { "ref": "transit" } ],
                         "card": { "name": "Sun study" } },
    "tour": { "kind": "slideshow", "settings": { "advance": "tap", "loop": true },
              "members": [ { "ref": "aerial", "place": { "transition": "fade" } },
                           { "ref": "sun-and-transit" },
                           { "ref": "heat-walk", "place": { "then": "then-next" } } ],
              "card": { "name": "Tour" } }
  },
  "base":    [ { "ref": "basemap" } ],             // always under everything
  "at_rest": [ { "ref": "cars" } ],                // the map's life; steps aside while something is open
  "labels":  [ { "name": "Simulations", "side": "left" } ],
  "top": [                                         // the controller's list, in rail order
    { "ref": "sun-and-transit", "labels": ["Simulations"] },
    { "ref": "heat-walk", "labels": ["Simulations"] },
    { "ref": "tour", "side": "right" },
    { "ref": "artwork", "side": "right" }
  ],
  "tv": { "layout": "default" },
  "branding": { "title": "MR Studio", "logo": null, "welcome": "Choose a layer to bring it to the table." }
}
```

Rules:

- `format` is the contract version, a whole number, and is `4`. MR Studio reads format 4 only. A table in an older format (1 to 3) is refused (`mrs_site::format::check_format`). This version has no converter: the message says to convert the table once with MR Studio 0.88, the last version with `mrstudio convert <table folder>`, which rewrites `site.json` and keeps the original beside it as `site.format-<n>.json`. A site with a newer format than the app knows is refused with a message that says to update the app.
- `extent` is the table area: a `width_m` by `height_m` rectangle centred on `origin`, rotated by `rotation_deg`. Its aspect ratio should match the table's.
- The scene grid covers exactly the extent with `cell_m` cells, so `width = round(width_m / cell_m)`.
- `cell_m` follows the ground (#513): a table made or resized in the app gets the cell that keeps the grid near two million cells (1 m up to 2 km², then whole metres: 3 m for 4 × 2.4 km, 6 m for 10 × 6 km). **Analysis detail** in the table's Place tab chooses Fine (half the cell, about four times the work), Normal or Coarse (twice the cell), and the choice is kept when the ground changes size. A cell written by hand stays until then. A grid above 64 million cells is refused.
- Paths are relative to the site folder and may not leave it.
- `data`, `layers`, `groups`, `base`, `at_rest`, `top` and `labels` are the table's content, in the words of the [authoring model](../authoring-model.md): see [The library and where things sit](#the-library-and-where-things-sit).
- `timezone` (IANA, such as `Europe/Stockholm`) is the zone the table's clock and data are read in. A time in a data file or feed without its own zone (`2026-12-05 19:00`, `lör 5 dec kl 19.30`) is that wall-clock time at the table, summer time included, on every computer that shows the table (#823; the SDK's `readTime`).
- `branding` is what the controller says about the table: `title` (up to 80 characters; the table's `name` without it), `logo` (a picture inside the site folder, shown above the title on the controller's welcome screen and beside it on phones; Table settings picks it from the table's media) and `welcome`, the line under the title on the controller's home screen (up to 160; a default sentence without it). With `name` and `timezone` these are the table settings the editor changes through `site.table` (session.md, "Settings: this computer or this table"). Nothing in site.json belongs to the computer: screens, colour, keys and outside sources are app settings. `branding.languages` lists the languages visitors can switch between (#80), the first the table starts in: `["en", "sv"]`, or `["sv", "en"]` to start in Swedish; with one or none there is no switch. `branding.translations` holds the table's own words in other languages, by language and then by the English text: `{ "sv": { "Sample district": "Exempelstadsdelen" } }`. The editor lists them under Table settings, Languages for visitors.
- `data_licences` (#731, optional) says where the table's data came from and on what terms: a list of `{ "files", "source", "licence", "attribution", "share", "note" }`. `files` are site-relative paths, and one ending in `/` or `*` covers a folder. `share` is `"open"`, `"attribution"` or `"restricted"`, and when it is left out it is worked out from the licence (ODbL and CC BY need attribution, CC0 is open, FUK is restricted). A GeoJSON file can say the same in a top-level `source` object (`{ "name", "licence", "attribution" }`), which Add data writes for OpenStreetMap. An entry here wins. Attribution lines go to the controller's Credits page (`SiteInfo.attributions`). Export and Share by email warn before a table holding restricted data leaves the computer. See [licensing.md](../licensing.md).
- `palette` is the table style (#93, Design › Table styles): `{ "set": "night", "slots": { "accent": "#ff8a4c" }, "lines": 1.4, "glow": 0.6, "backdrop": 0.35, "pace": 0.7 }`. `set` is one of the SDK's built-in styles (`night`, the default, `ember`, `harbour`, `quiet`, `bold`; `PALETTE_SETS` in `packages/sdk/src/draw/palette.ts`), and `slots` changes single slots, each `#rrggbb`. The slots are `accent`, `focus`, `warm`, `cool`, `green`, `warning`, `neutral` and `cat1` to `cat8`, with the meanings in [visualisation.md](../visualisation.md) C4. Layers drawn by blocks name colours by slot (`"@warm"`), so changing the palette recolours them. The variants change how every look that follows the style is drawn, over the set's own: `lines` (0.5 to 2) multiplies line widths, point sizes and outlines, `glow` (0 to 2) the glows, `pace` (0.5 to 2) how fast motion runs, and `backdrop` (0 to 0.8) is how far Base dims while a layer is open over it. A look with `own_style: true` (changed by hand in the editor) is drawn exactly as set, and colours that carry meaning (a category scheme such as energy classes, the `signal`, `earth`, `diverging` and `noise` ramps) never follow the style (`table-style.ts`). When `tv.theme_name` is `palette`, the controller and TV take their accent and data colours from it, and follow it as it changes.
- `table.front` is the edge of the projected image where visitors stand: `"bottom"` (the default), `"top"`, `"left"` or `"right"`. For a viewer at the front, the model hides what is projected on the far side, so ribbons and other at-a-glance info go to the front first, and a ribbon set to `"auto"` prefers it, then the two sides next to it, and uses the far side last.
- `table.glow` turns on the ambient glow in the projector's blank space: `{ "on": true, "strength": 0.5, "colours": "edges" }`, `colours` being `"edges"` or `"one"`. See [present.md](present.md), Ambient glow.
- `table.intro` is how the projected table opens when it starts and after the controller's Reset: `"build"` (the default, #697: the place builds itself from its streets, buildings and trees), `"fade"` or `"zoom"`. See [present.md](present.md), Opening.
- `table.intro_length` is how long the opening lasts (#775): `"short"`, `"normal"` (the default) or `"long"`, a 3.3, 5.5 or 8 s build (#816). See [present.md](present.md), Opening.
- `table.sound` is the table's sound mix (#1028): `volume` (the speakers' master volume, 0 to 1, default 1), `intro` (the opening's music, #784: `"reveal"`, the default, `"bloom"`, `"sunrise"` or `"none"`, made live at the `display.sounds` volume; see [present.md](present.md), Opening), `quiet_when_idle` (At rest sounds go silent while nobody has used the table since it went home; default false) and `duck` (how loud At rest sounds stay while something else is open, 0 to 1, default 0.25).
- `table.ribbons` says what the projector's blank space around the model shows, per side (`top`, `bottom`, `left`, `right`): `"off"`, `"auto"` (use the free band when there is one) or `{ "cm": 9 }`. See [present.md](present.md), Ribbon.
- `data` is the data library, by id: `{ "source", "path" | "feed" | "wms" | "tiles", "name", "known", "variant", "height", "crs", "cells", "local", "keep", "credit", "licence", "expects" }`. `source` is `file` (a `path` in the site), `feed` (a web feed, see [Feeds](#feeds)), `service` (a `wms` map or an XYZ `tiles` template), `visitors` or `analysis`. Layers ask for data by id (`draws` in a layer drawn by blocks, or a setting), never by path. Bringing data in (Add data, `POST /api/data/import`) fills the library only: it never makes a layer. Other ids the core layers read: `transit` (see `packages/layers/transit/README.md`), `slideshow` (see `packages/layers/slideshow/README.md`). A dataset of source `analysis` is what an analysis works out: `analysis { kind, settings }`, where `settings` holds the analysis's own settings (Sunlight's `date` and `hour`, Wind's `speed` and `direction`; the full list per kind is `settings` in analyses.json). They are kept there and never on a layer, which a check refuses, so every layer drawing the same analysis shares them. A layer of an analysis package draws it with `draws: ["<data id>"]`; its own settings (colours, the sun study drawing) stay on the layer. Other ids the core layers read: `transit` (see `packages/layers/transit/README.md`), `slideshow` (see `packages/layers/slideshow/README.md`).
- **Known data** (docs/authoring-model.md, #1027) is data whose meaning the table knows, marked with `known`: `buildings` (footprint polygons), `terrain` (ground heights), `trees` (points), `water` (areas, or a GeoTIFF mask whose cells above 0.5 are water), `streets` (LineStrings; optional `width` in metres and `kind`) and `walkways`. The scene is baked from it, analyses run on it, and layers read it by its kind (`buildings`, whatever the dataset's id). A layer names the known data it cannot do without in `needs` (layer.md), and an analysis in `crates/mrs-site/analyses.json`.
  - Each kind has one dataset in use. Others of the same kind are its versions, each with a `variant` (`"2035"`, `"Proposal"`): Buildings today and Buildings 2035. The top-level `known` names the version in use (`{ "buildings": "buildings-2035" }`); a kind it leaves out uses its only dataset, else the one without a variant. Switching re-bakes the scene and re-runs the analyses that read it.
  - `height` (buildings and trees) says where each one's height comes from: `{ "column": "height" }` (metres), `{ "storeys": "building:levels" }` (3 m a storey) or `{ "metres": 12 }` (one height for all, or for those whose column is empty). Without it, the `height` column, else 12 m a building and 8 m a tree. An analysis that needs building heights (sunlight, cool paths) is greyed out until the buildings have them (`GET /api/analyses`).
  - `terrain` is raw little-endian f32 elevations covering the extent, row-major with row 0 at the top, with its size in `cells` (`{ "columns": 100, "rows": 60 }`), or a GeoTIFF (`.tif`, `.tiff`) placed by its own georeference, so it may be larger than the extent and on a national grid. `crs` (`"EPSG:3006"`) names the coordinate system of a GeoTIFF that does not (terrain, water, or any raster dataset). See [Terrain from a GeoTIFF](#terrain-from-a-geotiff).
  - Thermal comfort (CoolPaths) counts water as cool ground, stormwater lets runoff drain into it as it does at the table's edge, and the dark base map draws it.
- `expects` is the dataset's data contract (#985), as a handover states it: `{ "columns": { "<name>": { "type", "unit", "min", "max", "values", "matches", "optional" } }, "unit", "min", "max" }`. A column is required unless `optional`; `type` is `number`, `text` or `time` (ISO 8601 or a time of day); `matches` names another dataset's column every value must be found in (`"antennas.id"`). `unit`, `min` and `max` at the top are for a GeoTIFF or a folder of frames. `mrstudio validate` and `check_table` warn about every miss, with "did you mean" for a missing column (`rays has no column 'power_dbm'; it has 'power'`); the table still opens. Claude sets it with `set_data`. Example: `"rays": { "source": "file", "path": "data/rays.geojson", "expects": { "columns": { "power_dbm": { "type": "number", "unit": "dBm", "min": -150, "max": 0 }, "tx": { "matches": "antennas.id" } } } }`.
- `local: true` marks data that stays on this computer: it is left out of an exported or shared table, a recording's export and a publish to git, and it counts as restricted (`data_licences`). A table opened elsewhere goes without it; a layer that draws it shows nothing there.
- `keep` is how long data that visitors make (`source: "visitors"`, the field walk's spots today) is kept: `"always"` (the default, until someone clears it) or `"visit"`, cleared when the idle reset puts the table back to rest so the next visitors start clean.
- `scene` keeps how known data is baked: `buildings.extrude` (false when a 3D model gives the buildings their shape), `terrain.flatten_buildings` (a surface model with the buildings in it) and `trees.crown_radius_m` (default 3), with `cell_m`, `mesh`, `context` and `surfaces`.
- `surfaces` (#624, #625) says what covers the ground and what soil lies under it, for stormwater: asphalt sheds rain, grass over sand soaks it up, a rain garden holds it, a drain takes it away. It is a list of sources, each a dataset of the site by name (`data`) or a file (`path`), read by its `classes`:
  - `osm` (the default): GeoJSON with OpenStreetMap tags. `surface` (asphalt, paving_stones, gravel, grass…) wins; else `landuse`, `leisure`, `natural`, `amenity=parking`, `area:highway`, `manhole=drain`; else `highway` (paths and tracks are gravel, every other road and footway sealed). Lines are laid at their `width` tag or a width for their class (motorway 14 m, primary 12, secondary 10, tertiary 8, residential 6, service 4, footways and paths 2.5).
  - `nmd`: a GeoTIFF of Naturvårdsverket's Nationella marktäckedata codes (51–53 sealed, 41 bare, 42, 3 and 2 grass, 111–128 woodland; `crs` when the file names none).
  - `soil`: soil areas, by their `property`, else SGU's `jg2_tx`, else the first text that names a soil, in Swedish or English (lera clay, silt/mjäla, morän till, sand, grus gravel, torv peat, berg rock, fyllning fill). The SGU soil map (Jordarter 1:25 000–1:100 000, layer `grundlager`) reads as is.
  - `kind`: a property (default `kind`) naming the surface in words, as a field walk's kinds do: `Rain garden`, `Drain`, `asphalt`, `grass`… (English or Swedish).

  Points are laid as discs `size_m` across (default a drain 1 m, a rain garden 4 m, else 3 m). Finer data wins: every source's rasters first, then polygons, then lines, then points. Left out, `surfaces` reads the site's `streets` and `walkways` as `osm`; `[]` reads none. Ground no source covers keeps the stormwater layer's site-wide rate. Importing a dataset whose points or areas have a `kind` of rain garden or drain (a saved field walk, #628, or any file) adds it to `surfaces` as `kind`, writing out the default sources first when `surfaces` was left out.
- `context` (#488) is footprints around the table: GeoJSON areas reaching past its edge, `reach_m` metres at most (default 500, up to 2000). Only the wind feels them: the wind kernel stands them in the padding around the table, so wind reaching the table has already passed real buildings, as in a CFD run with a context ring. Nothing draws them. They are the `context` dataset, and Add data brings them in as **Buildings around**.
- `terrain.flatten_buildings` (#344, default `false`) is for a terrain that has the buildings raised in it (a surface model). The bake sets the ground under each footprint, and about 2 m around it, to the nearest ground beside it, so buildings stand on the ground instead of being part of it. Add data offers it when it sees raised footprints.
- `mesh` is a 3D model of the top surface, for sites whose footprints have no heights. See [Buildings from a mesh](#buildings-from-a-mesh).
- `buildings.extrude` (default `true`) says whether the footprints are raised into the scene. Set it to `false` when a mesh gives the buildings their shape; the footprints are then only drawn on the table.
- `display` says how the table's surfaces render (#134): `{ "quality": "draft" | "good" | "best" }`. `good` is the default; `draft` keeps a slow computer smooth, and `best` gives a strong one finer fields and softer edges. `sounds` (#703) is the volume of the table's interface sounds, 0 to 1 (0.35 when missing, 0 for none): a soft tap when a layer button is pressed and the opening's music when the table opens (`table.sound.intro`, #784). Only the table's speakers play them, and the controller's sound switch silences them. The editor sets both on the Display tab.
- `tv` holds the TV's settings: which side the layer buttons default to, the site's theme, and optional hand-made dashboard pages. Its shape and rules are in [dashboard.md](dashboard.md). The host passes it to surfaces as written.
- **Credits** (#755): the people who made a table are in `tv.about.credits` (`{ role, name, note }`, such as `{ "role": "Design", "name": "…" }`), with `tv.about.title` and `text`; the editor sets them under Design › Welcome and languages › Credits. Its data's sources and licences are `data_licences` (below), which give the controller its data credit lines. A layer's own credit, such as an artwork's artist, is that layer's `card.credit`, set in its Format pane and shown only with that layer. Both travel with the `.mrstable` and show only on the table's controller: the app's About window names MR Studio's own credits and never a table's or a layer's.
- Unknown keys are an error, so a typo is caught by `mrstudio validate` rather than silently ignored.
- Vector data is GeoJSON in WGS84 (CRS84). Site prep reprojects from national grids.
- Nothing in `site.json` is a secret. Credentials for services live in the app's own config.

### The schema (#537)

[`site.schema.json`](site.schema.json) is the JSON Schema of this file: every key, its type and its limits (name and credit lengths, glow strength, palette colours). mrs-site writes it from its own types, so it is never edited by hand: after changing `crates/mrs-site/src/manifest.rs`, run `UPDATE_SCHEMA=1 cargo test -p mrs-site --test schema` and commit the file, or CI fails. An editor such as VS Code can map `site.json` to it (`json.schemas`) for completion while typing.

The TypeScript types for site.json (`packages/sdk/src/site-types.ts`, read by the runtime, the editor and the MCP server) are written from it too: run `pnpm --filter @mrstudio/mcp site-types` after updating the schema.

The MCP server checks a site against the same schema, then adds the rules a schema can't say (ids unique, files present, the table's aspect within 2% of the ground's). `crates/mrs-site/tests/fixtures/verdicts.json` holds sites with the verdict both must give; the app (`tests/verdicts.rs`) and the MCP server (`packages/mcp/test/verdicts.test.ts`) each run it, so a rule added to one side and not the other fails a test. Add a case there with every new rule.

## Which MR Studio a table needs (#509)

`format` changes only when a site.json from before would no longer load. Between two formats the app gains layers, widgets and settings, and a table that uses them does not open in an app from before. So a table carries the version of the newest app that changed it:

- `mrstudio.version` beside site.json holds one line, such as `0.50.0`. The host writes it when it saves a change to site.json, and never lowers it. Opening a `.mrstable` writes the version that exported it. Keep the file in the table's repository; a table without one is taken to open anywhere. It is not a key of site.json, because apps from before it refuse a site.json with a key they do not know.
- Only the release line counts: `0.50.3` opens in `0.50.0`. A later minor or major version is newer.
- A newer table that this app cannot read is refused with one message, whatever it tripped over: "This table was made with MR Studio 0.55. This computer has 0.50. Update MR Studio on this computer to 0.55 or newer." (`SiteError::Newer`; the same from `mrstudio validate` and when a `.mrstable` is opened.)
- A newer table that this app can read may still use a layer or a setting from later. The app says so once, with the version, and offers **Open anyway**; `mrstudio dev` and `mrstudio validate` write the same note and carry on.
- A site layer says what it needs in its own `layer.json` (`requires.app`, see layer.md). One built for a newer app is listed without its code and reports through layer health that it needs that version; the rest of the table shows.

## The library and where things sit

The table's content follows the [authoring model](../authoring-model.md): **data** is material in a library and is never drawn by itself; a **layer** draws data and is controlled as one thing; a **group** shows layers together; **places** say where an item sits; **labels** only sort buttons. One layer is reused, never copied: an item in two places is the same item, and a change to it shows in both.

**Layers** (`layers`) is the layer library, by id (lowercase letters, digits and dashes, up to 40, unique across layers and groups). A layer is one of two things:

| A layer with | Draws | Example |
| --- | --- | --- |
| `package` | A core layer (`sunlight`) or a site-only layer package (`./layers/artwork`), with code | `{ "package": "sunlight", "settings": { "hour": 15 } }` |
| `draws` and blocks | The data ids in `draws`, through `look`, `motion` and `interaction` blocks, with no code | see [Layers drawn by blocks](#layers-drawn-by-blocks) |

Every layer may have:

- `settings`: control id to value, overriding the package's defaults, checked against its controls.
- `card`: how the layer presents itself on the controller, as its button or as a slide's caption: `{ "name", "description", "icon", "credit", "source", "notes", "legend", "info" }`, all optional. `name` (up to 80 characters) and `description` (up to 200) replace the package's own words; `icon` is an icon name in lowercase letters, digits and dashes; `credit` (up to 200 characters) is a line naming who made what it shows, such as an artwork's artists (#659); `source` is a slide's source line; `notes` are the guide's words, shown on the guide's phone (`/guide`) and in the editor, never on the table or the controller (#98); `legend` is how much of the legend the controller shows (#660): `"auto"` (the default: every row, smaller and in columns when it would make the centre scroll), `"full"`, `"compact"` or `"off"`. `info` (#1024) is the layer's **How this works** written for this table: up to 6 boxes `{ "title", "text" }`, a heading of up to 60 characters (the editor offers What you are seeing, How it is worked out, Built on, Data and Credits) and up to 1200 characters of Markdown (paragraphs, `-` and `1.` lists, an indented line continuing an item, `**bold**`, `*italic*`, `[words](https://…)`; bare links and `doi:10.…` become links; never HTML). When there are any they replace the layer's own `about.seeing`, `method` and `references` ([layer.md](layer.md)). The map never shows a card; it is for the controller and phones ([present.md](present.md)).
- `hide_controls`: ids of its controls that the controller and phones leave out, such as `["opacity", "detail"]`. The control keeps its value, and the editor and the developer page still show it.
- `covers_map`: `true` for a layer that covers the whole map (a picture or video laid over the table), so the base map steps aside while it shows.
- `sound`: what the layer plays, its Sound tab (#1028): `{ "play", "when", "volume", "reach_m" }`. `play` is `{ "file": "data/sounds/wind.mp3" }` (a file in the table), `{ "column": "<column>" }` (a file per feature) or `{ "builtin": "<name>" }` (the package's own sound, such as the isovist's soundscape). `when` is `showing` (the default: loops while the layer shows), `value` (loops as loud as the layer's values say, through the package's `loudness`: the wind's speed, the rain), `motion` or `tap`. `volume` is 0 to 1 (default 0.6). The table plays a file sound itself, at the layer's volume times its place's `volume` times `table.sound.volume`. A layer At rest keeps playing while its drawing steps aside, ducked to `table.sound.duck` while something else is open.

**Groups** (`groups`) show layers together, by id. Each has a `kind`, its `members` in order (`{ "ref", "place" }`, a layer or group id), `settings` and a `card`:

| `kind` | Shows | Order means | Settings | A member's `place` |
| --- | --- | --- | --- | --- |
| `set` | a main layer (the first) with the others shown under it live, such as trees under the wind. Layers only | drawing order | none | `on` (starts on, default true), `opacity`, `switchable` (visitors may switch it from their phones), `volume` |
| `reveal` | 1 or 2 members through a lens or across a line, over the live table | top and bottom | `shape` (`lens` or `line`), `top` (the surface: the member shown outside the shape, the other showing through it) and the lens or line's own settings | `on` (`false` leaves it out), `volume` |
| `slideshow` | members one at a time with Next | slide order | `advance` (`tap` or `timer`), `loop`, `transition` (`cut`, `fade` or `dip`), `transition_s`, `then` (`stop` or `then-next`) | `seconds`, `transition`, `transition_s`, `then`, `time` (`{ "date", "hour" }`: the table time it sets as it comes in), `on` (`false` passes it over), `volume` |

A slideshow may show layers and sets and reveals, never another slideshow. A layer's own steps (a masterplan's phases, an attribute's categories) play before Next moves on; `then` says whether Next then stops or goes on. A group never holds itself. A slide's title, caption, source and notes are its member's card, so the same layer reads the same on its button and on its slide; for different words or settings on a slide, make a second layer. The slide going out stays on the table until the slide coming in has started (its data loaded), so a slow web map never leaves the table empty; then both run the transition together. **Pictures and video** (#197) are slides too: a `media` layer whose `file` is a picture (PNG, JPEG, WebP, GIF) or a video (MP4, WebM) inside the site, usually under `data/media/`, laid over the whole table with `fit` (`stretch`, `contain`, `cover`), `rotation` (`"0"`, `"90"`, `"180"`, `"270"`) and `opacity`. A video plays from the start while its slide is on show.

**Places** say where an item sits. An item may sit in more than one (one item, reused), and each place lists `{ "ref" }` entries:

- `base`: layers always under everything, such as the base map. Members may have `place.on`.
- `at_rest`: the map's life when nothing is open, such as traffic and street life. Layers only. While a layer or group from the controller is open, the table pauses the map at rest (#303), and layers that cover the map pause the base map too. Members may have `place.on`.
- `top`: the controller's list, in rail order. An entry has `labels` (names from `labels`), `side` (`"left"` or `"right"`, for an item with no label) and `hidden` (`true` keeps the button off the controller and phones while the item stays in the table: the editor's eye on a row).
- A group's `members`.

The table draws Base first, then At rest, then the controller's list in order. An item that sits nowhere stays in the library and is not drawn.

**Labels** (`labels`) are the names that sort the controller's buttons: `{ "name", "side" }` (up to 40 characters; `side` puts its buttons on that rail, else the controller shares the rails out). A label never changes how anything plays.

A template in New layer (#59, #1031) is not a definition. Adding one writes an ordinary layer with the template's settings and card, and nothing refers back to the template.

## Layers drawn by blocks

A layer with `draws` and no `package` is drawn by blocks: a recipe the runtime draws without code of its own. The layer editor (#38) and the MCP server write them, and they live in the site, so a table folder carries everything it shows.

```jsonc
"heat-walk": {
  "card": { "name": "Heat walk", "description": "…", "icon": "route" },
  "draws":       [ "walkways" ],
  "look":        [ { "id": "lines", "block": "lines", "data": "walkways", "props": { "color": "#ff8800", "width": 3 } } ],
  "motion":      [ { "id": "glow", "block": "glow", "on": "lines", "props": { "pulse_s": 2 } } ],
  "interaction": [ { "id": "tap", "block": "tap-info", "data": "walkways" } ],
  "enter": "fade",
  "controls": [ { "id": "width", "type": "range", "label": "Width", "min": 1, "max": 8, "step": 1, "default": 3, "bind": "look.lines.width" } ],
  "legend": [ { "id": "hot", "label": "Hottest stretch", "color": "#ff4400", "shape": "line" } ],
  "attract": { "effect": "particles" }
}
```

- `draws` lists the data ids it draws, from the data library: they move and are controlled together. `inputs` lists data it only reads, such as a lookup behind tap info. A service that needs a sign-in names it in the data entry's `source` field of `wms`, from the app's Sources manager (#41); no secret goes in the site.
- `look`, `motion` and `interaction` are lists of blocks, in the editor's order: look, motion and interaction. Each block has an `id` (unique in the layer), the `block` name from [docs/blocks.md](../blocks.md), the `data` id it reads, for motion and interaction the look block it acts `on`, and its `props`. A look may add worked-out `columns` and a `where` rule ([expressions.md](expressions.md), #669). The table is 2D: there is no extrusion or 3D camera, so height and value are drawn as colour, outline, glow or pulse.
- `enter` is how it comes onto the table (`"cut"` or `"fade"`).
- `controls` are written as in layer.json. A control's `bind` names what it drives: `look.<block id>.<prop>` sets a block prop, and `filter.<look id>.<column>` shows only some features of that look (#38): a select keeps the features whose column equals its value (an empty value or `All` keeps every one), a range keeps those whose number is at least its value.
- An interaction block `tap-info` (#38) makes the look's features things a visitor can pick on the table, and lists them on the controller: `props` are `label` (what the set is called), `name` (the column that names one) and `facts` (columns shown on the controller for the picked one, each a column name or `{ column, label, unit, scale }` for its own words, #410). The picked one's card on the controller (#1045) can read one column big with `headline` (`{ column, label?, unit? }`, a badge in the colour the look it is tapped `on` gives the feature, such as an energy class), and a number fact with `compare: true` is drawn on a strip against every other feature of the data. A fact `{ column, label, flags: { "<yes/no column>": "<words>" } }` reads several yes/no columns as one (ventilation: "FTX + Exhaust"). The picked one is chosen on the table; the card has no list. The host turns it into the manifest's `entities` (layer.md); without a name column a feature is called by its place in the file (key `#`). A `log` prop (#602) adds a column of layers under the picked one, read from another dataset of the layer (a well's or a borehole's soil and rock): `{ "data": "<data id>", "key": "<log column holding the picked one's key>", "from": "<top depth column>", "to": "<bottom depth column>", "material": "<column>", "note"?: "<column>", "unit"?: "m", "title"?: "Layers" }`. The tap-info's own `key` names the column of the tapped data that the log's `key` matches. The controller draws the layers top down, coloured by material (clay, sand, rock, fill… in Swedish or English).
- A `timeline` motion with `series` (#95) colours its look by a value that changes through time rather than revealing features: `series` lists the columns in time order (such as `pop_1990` … `pop_2030`), and the look is coloured by them in turn. Every timeline motion gives the layer a `time_play` toggle and a `time_at` range (0 to 100 % of the span, shown while held), and publishes `time_label`, the year or column now shown, which the controller's "Now showing" tile and ribbon read.
- A look's `color_by` may give `classes: "custom"` with `stops` (its own class edges, in order, at most ten) and `mid` (the middle value a diverging ramp is centred on) (#94). Picking another look of any data keeps the own edges: one in bands draws them, a smooth one keeps them for going back (#1216). The `noise` ramp is a palette of eleven colours, the 5 dB scale of noise maps (< 35 to ≥ 80 dB): with own edges every 5 dB from 35 to 80 each band takes one of them (#1207).
- `legend` and `attract` are the controller's, as in [present.md](present.md).

Until the group player lands (#1028), the host plays a format 4 table through `mrs_site::expand`, which lays the library out as the session's list, and every save goes back through the converter, so `site.json` on disk is always format 4. The runtime's recipe player (`packages/runtime/src/shared/recipe-player.ts`) draws a layer drawn by blocks.

What the player draws today (`packages/sdk/src/recipe/recipe.ts`; WMS and tiles data are drawn by the WMS layer, not yet by blocks):

| Stage | Block | Props |
| --- | --- | --- |
| look | `points` | `color`, `radius_mm`, `opacity`, `glow` (0–1), `core`, `spread` (points on at the same time at one spot, or touching, move apart evenly around it with a thin arrow from the spot to each, and glide back when the overlap ends; each keeps its side while on, by its `id`, #827), `edge_m` (metres, default 0: points off the table but within this reach show just inside its nearest edge with a small arrow pointing their way, and What's on says how far off they are, e.g. "300 m off the table"; farther ones are left out, #834), `direction` (#982: a column of bearings in degrees clockwise from north, or a list such as `30,150,270`; each point gets a soft wedge per bearing), `direction_width` (degrees, default 30, or a column), `direction_reach_m` (metres, default 80, or a column); wedges stop at the table's building walls (#1002), `stroke`, `stroke_mm`, `label` (a column; place names only), `shape` (`circle`, `square`, `diamond`, `triangle`, `ring`, `icon`), `icon` (a pictogram: `star`, `pin`, `flag`, `tree`, `person`, `house`, `bus`, `bolt`, `drop`, `heart`, `plus`, `sun`, or the table's own SVG file such as `data/media/icons/bench.svg` (#674): checked against the drawings' safe list, tinted by `color`; a file with `{{column}}` placeholders is a marker template, filled per point with its values as text and `{{color}}` with the look's colour, drawn once per distinct filling up to 256; the builder's **+** beside the marks adds one, #763), `legend` |
| look | `lines` | `color`, `width_mm`, `opacity`, `glow`, `casing`, `dash` (`solid`, `dashed`, `dotted`), `dash_mm`, `gap_mm`, `arrows` (`none`, `end`, `along`), `arrow_mm`, `arrow_gap_mm`, `legend` |
| look | `fill` | `color`, `opacity`, `stroke`, `stroke_mm`, `edge_glow`, `shadow_mm` (a soft shadow instead of height), `hatch`, `legend` |
| look | `raster` (#601, a GeoTIFF of values) | `color` (by `value`: ramp (`sun`, `ice`, `glow`, `stone`: grey with no hue, for a second scale, `diverging`), classes, middle, or one colour), `opacity`, `hide_below`, `hide_above` (cells past them are left out; null hides none), `edge_glow` (0–1, a glowing line traced along the cut value, #1019), `edge_color`, `unit` (for the legend), `legend` (the heading over its legend rows). A control bound to `look.<id>.hide_below` is "Clip from lowest" in the editor (Dig on soil depth): the ground peels away as it moves; one bound to `hide_above` is "Clip from highest". A dataset that is a folder of GeoTIFFs is a stack of frames (#979): with a `timeline` motion (`duration_s`, `hold_s`, `blend`: cross-fade, default true, or cut) it plays them in natural name order on one shared colour scale, and the controller's When shows the frame's name (the file name less a leading number and `_`) |
| motion | `pulse` (on points or fill) | `period_s`, `size_mm`, `rings`, `direction` (1 out, -1 in), `blocked` (on points, #981: rings stop at the site's buildings, so each casts a shadow), `leak` (0–1, default 0.12: how bright a ring carries on behind a wall) |
| motion | `rays` (on points, #980) | `rays` (how many leave each point, default 48), `bounces` (0–3, default 2), `reach_m` (300), `keep` (0–1, the share of brightness kept at each bounce, 0.6), `targets` (a data id of points: only paths that pass within `catch_m` metres of one are kept), `catch_m` (6), `speed_mm` (lights along the rays, 0 for none), `width_mm` (0.5), `source` (`points`, or `pointer`: from the mouse or a finger on the table). Reflections are off the site's building edges, in 2D; a teaching picture, not a simulation |
| motion | `ambience` (on fill, #984) | `column` (a category column of the areas), `sounds` (value → a file in `data/sounds/`), `radius_m` (the listening circle, default 60), `volume` (0–1), `listener` (`pointer`: the mouse or a finger on the table; `centre`), `ring` (show the circle with each kind's share). Each value's sound loops; their volumes follow the share of each kind of area inside the circle. Publishes `sound_mix` (value → share) and `sound_caption`. Sounds play on the table surface only |
| motion | `reveal` (on points, lines or fill, #1032) | none: Next brings out one category of the look at a time, in its legend's order (energy classes A to G), the rest faint until their turn; before the first Next and after the last every category shows. The look's `color` must be `{ by, kind: "category" }`. The categories are the layer's own steps, so a slideshow plays them before it moves on |
| motion | `draw-in` (on lines) | `duration_s`, `stagger` |
| motion | `flow` (on lines) | `speed_mm` |
| motion | `particles` (on lines) | `per_line`, `speed_mm`, `size_mm`: lights travelling along each line |
| motion | `attract` (on points) | `count`, `speed_mm`, `reach_mm`, `weight` (a numeric column that pulls harder), `size_mm`: a crowd drawn in across open ground |
| motion | `gravity` (on points) | `network` (a site dataset of lines, default `streets`), `count`, `speed_mm`, `weight`, `size_mm`, `trail`: people walking to each point along the street network by the shortest route |
| motion | `timeline` (on any look) | `column` (a year or date column), `duration_s`, `hold_s`, `keep` (stay, or come and go), `window` (share of the span a feature stays): features appear as a sweep passes their time, with a brief flare on points; features with no time always show. With `end_column` (#828) the features are things that start and end: `period` (`tonight` 17:00–03:00, `weekend` Fri 17:00–Mon 00:00, `next7` from this morning, `rolling` with `rolling_h`, `custom` with `from` and `to`, `all`) says which stretch the table shows; each feature shows faintly `lead_min` before its start (default 60), flashes at its start for `start_s` seconds as the viewer sees it, is on, then winds down for `tail_min` (default 20); one longer than `long_h` hours (24) sits at `long_level` (0.5); one without an end lasts `default_min` (120). Strength comes from the play head's time alone, so scrubbing back and forth gives the same picture. The play head is the controller's When when Play is off, else now when now is in the period, else a sweep through the period every `duration_s`, or at `speed` play-head seconds a second. On the controller (#829, #917) such a layer gets a time strip on When that is also the scrubber (items per hour by group, night shaded, press and drag to move the play head, **Next start** beside the time) and **Show** (`time_period`: `now` is live through the next days; `tonight`, `weekend` and `next7` play their stretch at a pace that fits it, 15 min/s, 1 h/s and 3 h/s; or the layer's own). `time_speed` is not on the controller: 0 lets the pace follow Show, and a Present step can set one. At a fast pace each item stays on for `min_view_s` seconds as the viewer sees it at least (default 10), so its effect plays out. There is no map of the data at the top for such a layer: What's on is the list. A jump while playing carries on from there. Only the first table view publishes the live values and moves the play head, so the editor's map or a dev view never fights the table's (#919). The play head's params (`time_at`, `time_play`, `time_period`, `time_speed`) are read live and never rebuild the layer's looks. Visitors' phones follow; the guide scrubs. **What's on** (#832): the layer publishes what is on at the play head (`shared.whats_on`, with `on_total`, `on_caption` and `on_groups`); phones and the controller list it under the layer's controls (on first, then coming up; filter by kind and Free; a tap shows time, place, kind, link and the feed's credit, never photos), and the TV gets **On now** (the count, its time under it) and **On now by kind** panels in place of Now showing. Rows read `name` (or `title`), `place`, `group`, `free` and `link`. A Present step plays a stretch at a pace by setting these params; the idle reset puts them back, which is live |
| motion | `place` (on points) | `motion` (one of 27 place motions or 7 event effects, `PLACE_MOTIONS` in place-motions.ts: ripples, catchment, territories, metaballs, spokes, fireflies, contours; dot-pulse, counter-rings, sound-ring, spectrum, bulge, galaxy; cultural-gravity (the original Lindholmen halos and crowd), pilgrims, lit-blocks, field-lines, street-pulses, threads; the cinematic set of #1149, `place-cinematic.ts`: spotlight, shockwave, dusk, fog, long-exposure, focus, ink, heartbeat; and the event effects of #830, `event-effects.ts`: light-cones, paint, snow, crowd-wave, festoon, tours, and event-mix, which gives each kind its own effect from `effects` (kind → effect id) by the column `effects_by`, default `group`), its site datasets (`streets`, `buildings`; nothing else, see the place data standard below), `colours` (`each`, `category` or a slot), `speed`, `glow` and the motion's own knobs. Places come from the look's points: the label (`label` or `name`), `weight` and `category` are found by name. `reveal` steps it: Next first shows the places one by one, then starts the motion |
| motion | `sound` (on points) | `column` (names each point's sound file: a bare name is in `data/sounds/`, a path is in the site folder) or `file` (one sound for every point), `trigger` (`chorus`: a few at a time at random; `loop`: every point, always; `tap`: only when asked), `voices`, `gap_s`, `volume` (0 to 1), `reach_mm`, `width_mm`, `sensitivity` (0 calm to 1 every note): each call in the sound sends out a ring in the point's colour, louder calls wider, higher sounds faster. With `waveform` (default on) the sound itself is drawn as a closed waveform round the point while it plays: its last second or so wrapped round a circle, swelling `wave_mm` out at the loudest and shimmering with high notes (#555). Sounds play on the table surface only; the editor shows the rings silently unless Listen here is on. Files are added with `POST /api/data/sounds?name=` (WAV, MP3, OGG, M4A, kept as they are) and listed with `GET /api/data/sounds`. A layer drawn by blocks with a sound motion also gets a `sound` point tool and a `play` param (#150): a tap on a point on the table or a phone's map, or on its card on the controller (the controller lists every sound as a card, lit while it plays), plays that sound once; a step whose `params` give `play` (the sound's name, such as `"Robin"`, or its id) plays it when the step is shown |
| motion | `network` (on points) | `links` (a CSV dataset with `from,to` and optional `id`, `value`; or lines with `from`/`to` properties), `series` (a CSV dataset, see the network data shape below), `streets` (a dataset of lines that links without a line of their own follow, default `streets`; `null` draws them straight), `flow` and `gauge` (the series columns, default `flow` and `level`), `step_s` (seconds per step), `width_mm` (width at the busiest flow), `heads` (lights per link), `speed_mm`, `rings`, `ring_mm`, `gauges`, `colour`, `giving`, `taking`, `gauge_colour` (#280), `note` (the series column that announces changes, default empty: off), `note_s` (seconds a change's spotlight stays, default 4), `arrivals` (the series column of movers per step, default `arrivals`), `mover_mm`, `mover_colour` (#338): the look's points are the nodes, matched by `id` or `name`. Links widen and their lights speed up with the flow, going the way it runs; rings travel out of a node that gives and into one that takes, against its own busiest step; a gauge fills round a node with a level. A layer drawn by blocks with a network motion also gets `network_play` (a toggle) and `network_at` (the play head as a share of the series, 0 to 100 %), unless it also has a `timeline` that is not over events: then the network and the timeline share one play head, driven by the timeline's `time_play` and `time_at` (column to column, 100 % is the last step) (#969). It publishes `network_time`, `network_step` and `network_steps`. With `note` set it also publishes `network_note` (the latest change's words) and gets a "What changed" panel on the controller: the words never go on the table |

**Place data standard (#160, #1149).** Every place motion reads one list of points and nothing else: a location, one value and an optional label each. No motion needs a table of activity, flows or links, and none makes one up.

| Column | Found as | Without it |
|---|---|---|
| value | `weight`, `mass`, `importance`, `size`, `value`, `visitors` (any range, rescaled) | every place counts the same |
| label | `label`, `name`, `place`, `title`, `id` | the controller names it Place 1, Place 2… |
| category (optional) | `category`, `kind`, `type`, `group`, `class` | places with the same label share a colour |

Streets and buildings come from the site, never per motion. The label is for the controller and phones, never drawn on the table. The builder's ? button shows each motion's setup with an example.

**Network data shape (#280).** Nodes are the look's points (`id` or `name`, optional `kind`). Links are a table `from,to` (optional `id`, and `value` for a link without a series) or lines with `from` and `to`. The series is long format, one row per thing per step:

| Column | Meaning |
|---|---|
| `time` (or `hour`, `step`, `date`) | the step: numbers, dates or clock times (`07:00`) are put in order; anything else in the order written |
| `id`, or `from` and `to` | a node's id, a link's id, or the link's two ends |
| `flow` | a link's flow at that step; positive runs from `from` to `to`, negative back |
| `level` | a node's gauge, 0 to 1 (larger numbers are shown against the node's own fullest step) |
| `note` | optional (#338, with the motion's `note` set): a change announced at that step. The table dims round the row's node for `note_s` seconds; the words go to the controller. Notes of one step are joined |
| `arrivals` | optional (#338): how many movers reach the row's node during that step. They leave a step earlier from about 320 m away along `streets` (or straight in) and wait a moment at the node |

A step a row leaves out takes the step before it. Ids that match nothing are reported. The layer builder's "Energy network" test data has all three files, with a car charger that opens at 08:00 (a note) and cars that come to charge (arrivals).

- Sizes are millimetres on the physical table (visualisation.md E5), turned into metres by `table.width_cm`.
- A colour is a palette slot (`"@accent"`), `"#rrggbb"`, or driven by a column: `{ "by": "kind", "kind": "category", "scheme"?: "auto" | "palette" | "epc", "colors"?: { "<value>": "@cat2" } }` (six values shown, the rest grouped as Others; a value with a colour beside it in `<column>_colour`, as a feed's `group` has, #826, takes that colour unless `colors` says otherwise; values that already have known colours, such as energy classes A to G, keep them and their order unless `scheme` is `palette`; `colors` wins over both, #207) or `{ "by": "population", "kind": "number", "ramp": "sun", "classes": "continuous" | "equal" | "quantile", "count": 5 }`. A size may be `{ "by": "<column>", "range": [2, 8] }`.
- A look block's `preset` names the look of the gallery it started from (`LOOK_PRESETS` in `packages/sdk/src/recipe/look-presets.ts`, by kind of data: streets, buildings, signal strength, antennas, soil depth, geology units…), and `own_style: true` says it was changed by hand, so the table style's lines, glow and pace no longer reach it. The editor's Look gallery and New layer write both; the MCP server's `design_look` takes `preset` on a look block (or `"auto"`) and fills its props, motion and column.
- A data `path` or dataset may be GeoJSON, or a CSV of points with `lon` and `lat` columns.
- The builder writes the legend the looks give into `legend`. A recipe with no `legend` (written by hand, the MCP or the CLI) gets the same legend from the table while it shows (#622). When more than one look has a scale, each scale's rows sit under a heading (`group` on the rows): the look's `legend` prop, else its id in words; single swatches come first. A look with its own `legend` prop gets that heading even when its scale is the only one (#1223). On the controller, three or more filled rows whose labels are all numbers or ranges (`< 35`, `35 – 40`, `≥ 80`) with the same unit after them are drawn as one bar of joined colours with the ranges under it (plain values, a smooth ramp's, as one gradient with the values along it), and the unit is moved into the heading (#1223).

## Feeds

`feeds` names datasets that come from a web feed instead of a file (#820): an events list, a
calendar, a sensor service. Each is fetched through a connection in **Sources** (kind **Data
feed**, or any connection on the same server), which holds the address and any key, so a key
never goes in site.json. A layer reads a feed by its name like any dataset (a setting, a
recipe's `dataset`), and gets the host's last good copy. In a layer drawn by blocks the feed is read through its `mapping` into points, each with `name`, `start`, `end` (ISO), `place`, `category`, `link` and the fields it keeps, so Through time and every points look work on it. An item with several dates, a repeat rule or opening hours becomes one point per time it is on, from a day ago to 60 days ahead, each with the item's id as `parent` (#824). The editor adds and changes feeds under **Insert, Data file, From a web address** (#841), and **New layer, From a data feed** adds a ready-made feed with its layer in one click (#840); the MCP with `add_feed`. A feed whose mapping has a `start`, `dates` or `repeat` gets the Events layer there; any other a plain points layer (#842).

```jsonc
"feeds": {
  "events": {
    "name": "Events in Gothenburg",
    "source": "goteborg-co",                            // a connection in Sources, by id
    "path": "/v1/events?lang=en&order_by=eventdate",   // on that connection's server
    "list": "events",                                   // where the items are in the JSON
    "pages": { "by": "page", "param": "page", "size_param": "per_page", "size": 100, "max": 10 },
    "every_min": 60
  }
}
```

| Key | Meaning |
| --- | --- |
| `source` | The connection in Sources it is fetched through, by id. A table opened on a computer without it says "Add the <source> source in Sources" |
| `path` | A path added to the connection's address (`/v1/events?lang=en`; a path that already starts with the connection's own path is not doubled), or a whole address on the same server. Empty: the connection's address itself |
| `list` | Where the list of items is in a JSON answer, as dotted keys (`events`, `data.items`). Needed for paging |
| `pages.by` | `page` (1, 2, 3…), `offset` (0, size, 2 × size…) or `next` (the next page's address is in the answer at `pages.next`, such as `links.next`) |
| `pages.param`, `pages.size_param`, `pages.size` | The query parameters for the page and the page size, and the size asked for. A page shorter than `size`, or empty, is the last |
| `pages.max` | The most pages fetched, 1 to 50 (default 50). The joined answer stays under 32 MB |
| `every_min` | Minutes between fetches, at least 5 (default 60) |
| `mapping` | Which field of the rows fills each role of an item (#822), as dotted paths: `id`, `title`, `start`, `end` (or `dates`: a list whose items each have a start and an end), `repeat` (an iCal RRULE, or weekly opening hours such as `Tue–Sun 11–17` or `mån–fre 10–18`), `lon`, `lat`, `place`, `address`, `category`, `link`, `free`, and `keep` (other fields to carry onto the table). Guessed from the names and values when left out. Pictures are never kept: their rights are the photographer's |
| `venues` | A CSV in the table folder (`name`, `aliases` separated by `|` or `;`, `lon`, `lat`), usually `data/<feed>-venues.csv` (#825). An item without coordinates takes the spot of the venue its place or address names, ignoring case, accents and punctuation. Places no venue matches are listed under **Insert, Data file, From a web address, Places** to be placed once; a position is never guessed |
| `groups` | The category map (#826): `[{ name, colour?, match: [categories], season? }]`, tried in order. The first group whose `match` holds one of an item's categories (case, accents and punctuation ignored) takes it. A group with a `season` (`MM-DD/MM-DD`, may wrap the new year, such as `11-15/01-06`) only takes points on in that season; the rest fall to the next group. A category may sit in several groups, a seasonal one first. Each point gets `group` and `group_colour` (a palette slot or `#rrggbb`) |
| `other_group`, `other_colour` | The group of items no group takes, and its colour. Default `Other`, `@neutral` |
| `credit`, `licence` | The credit the source asks for and its licence (#831), such as `Source: goteborg.com/Göteborg & Co` and `CC BY 4.0`. While a layer reading the feed is on, the controller shows it under the layer's name and on its Credits page, with no setup in the layer. Never in About (as #755) |
| `preset` | The ready-made reading it was set up from (#833), such as `goteborg-co`: `FEED_PRESETS` in the SDK (`feed-presets.ts`) holds its address, pages, groups, credit and the effect each group gets in its layer. Sources offers **Göteborg & Co events** (an open connection `goteborg-co` to `https://api.goteborg.com`). A feed whose `source` is `goteborg-co` works on any computer even where that source was never added, since the host stands the ready-made connection in for it, so a shared or published table reads its events on the studio PC as is; with that source, **Insert, Data file, From a web address** fills everything in, and **Insert, New layer, From a data feed** makes the feed and its Events layer in one click (#840) (`eventsLayer` in the SDK): dots by group, spaced out at one spot, through the next 7 days, each group with its event effect (Christmas snow, Music & stage concert light, Art & exhibitions paint, Sport & outdoors crowd wave, Markets & festivals festoon lights, Sights & tours tour travellers) |
| `name`, `preset` | Its name for people, and the ready-made reading it was set up with (`goteborg-co`) |

What the host does with them:

- Fetches each feed when the table opens (unless its kept copy is younger than `every_min`) and then every `every_min`. Pages' lists are joined into the first page's answer, so the kept copy has the feed's own shape with every item.
- Keeps only what the table reads (#921). With a `mapping`, the kept copy is the list alone and each item only the fields the mapping names (and `keep`); without one, every field stays but pictures, `_links` and all of a WordPress category (`wp:term`) but its name.
- Keeps the last good answer in `.mrstudio/feeds/<name>.json`. A failed fetch leaves it as it was and tries again after a minute, doubling up to `every_min`. `.mrstable` exports leave this folder out, so a table fetches its feeds afresh on another computer.
- `GET /api/feeds/<name>` gives the kept answer, with `x-feed-fetched` (seconds since 1970). It is public data, so phones may read it, and it comes gzipped to a page that takes it (#921). `GET /api/feeds` says how each feed is doing (fetched when, how many items and pages, what went wrong, `needs_source`), and `POST /api/feeds/<name>/refresh` fetches one now, from this computer.
- A recorded session keeps each answer it read, and its playback shows the feed as it was then; a playback fetches nothing.

## Services

`services` lists the outside compute the table's layers use (#278): a model, an optimiser or an API.
The host either starts it with the table (`run`) or forwards to it where it already runs (`url`).
Layers reach a service only through the host, from this computer, and name it in `requires.services`.

```jsonc
"services": [
  {
    "id": "ecom", "name": "Energy model", "health": "/api/health",
    "run": {
      "cwd": "services/ecom",                                   // inside the site
      "command": ["{python}", "-m", "uvicorn", "app.main:app", "--port", "{port}"],
      "venv": ".venv", "requirements": "requirements.txt",     // made and installed on the first start
      "env": { "SCENARIO": "campus" },                          // never keys: those go in Sources and keys
      "secrets": { "GRB_LICENSEID": "gurobi", "GRB_WLSACCESSID": "gurobi.user" }, // from Sources and keys
      "start_s": 90
    }
  },
  { "id": "weather", "url": "https://models.example.org/weather" }
]
```

| Key | Meaning |
| --- | --- |
| `id` | What a layer calls it by: lowercase letters, digits and dashes |
| `run.command` | The program and its arguments. `{port}` is a free port the host picks (also in `PORT`), `{python}` the venv's Python, or this computer's without a venv |
| `run.venv`, `run.requirements` | A virtual environment, made with this computer's Python when it is missing, and the requirements installed into it. They are installed again when the requirements file changes |
| `health` | A path that answers 200 when the service is ready. Default `/` |
| `run.start_s` | Seconds it may take to become ready. Default 60 |
| `run.secrets` | Environment variables filled from **Sources and keys** on the computer that runs the table (#972): the variable, then a source's id for its key, or `<id>.user` for its user name or client id. The person adds it there as a **Licence or key** (or uses any source that already has the key). site.json only names it, so a table can be shared without its keys. When one is missing the service is not started; its state is `down` with which one is missing, said once in the operator log, and it starts on the next try (within a minute) after the key is added. A variable can't be both in `env` and in `secrets` |

What the host does with them:

- Starts each `run` service when the table opens, waits for `health`, and starts it again after a crash with a growing pause (1 s up to a minute). Each stop is in the operator log. It stops them when the table closes. Each runs in a process tree of its own (#999): with no console window on Windows, and stopping it ends everything it started, too (a venv's `python.exe` on Windows is a launcher with the real Python as its child). That also happens when the host itself ends. A change to `services` takes effect when the table opens again.
- The host talks to a service on this computer (`run`, or a `url` on 127.0.0.1, ::1 or localhost) directly, never through a proxy the computer has set in `HTTP_PROXY`, `ALL_PROXY` or its system settings (#993). A `url` elsewhere goes the way the computer's other web requests go.
- `GET /api/services` gives each service's state (`installing`, `starting`, `up`, `down`, `remote`, or `held` when the table was opened without its programs, see below), why, and how often it restarted; `/api/services/<id>/log` the last lines it wrote.
- `/api/services/<id>/call/<path>` forwards any method, with its body and query, to the service. The same request from several views of the table at once (the projector and the editor both run the layer) reaches the service once, and they share the answer, so a job starts once.
- Every good answer is kept in `.mrstudio/services/<id>/`. When the service is down or fails, the kept answer to the same request is given instead, marked with `x-mrs-cached`, so a table without its model, or offline, still shows the last result. `.mrstable` exports leave this folder out.
- What is kept has a limit (#516): each service's answers stay within 200 MB and 2000 answers, the ones fetched longest ago going first. A value a layer keeps by name (`ctx.service(id).remember`) is never removed that way. See "Kept for offline use" below.

**A self-contained service (#988).** A `run` service is often a copy of a backend made in its own repository, and such copies tend to fail only on the table, one thing at a time. A service that travels with a table:

- reads and writes only inside its own folder. No paths that climb out of it (`Path(__file__).parents[3]`, `..`), and no absolute paths from one computer in its data files.
- keeps its data in `.data/` and its caches in a dot folder. Dot folders are left out of the "Run them" fingerprint and out of a `.mrstable` Share, so building data that mustn't travel stays on the computer, and a cache written at run time doesn't make the app ask again.
- lists every import in its requirements file, because the venv is made fresh on each computer.
- answers `health` only when it is ready.
- names, in the commit that brings it in, the tag or commit of the repository it was copied from.

**Asking first (#506).** A table's `run` services and the built code of its own layers (`layers/<id>/dist/`) are programs that run on the computer that opens it. The desktop app asks before they run, naming each one: **Run them**, **Open without them** or **Cancel**.

- A table made on this computer is never asked about. A folder opened by hand is asked about once. A table that arrived as a `.mrstable` file or from a repository (#999) is asked about once, and again when an update brings other programs (the services' commands and files or the layers' code changed; `mrs_site::programs` fingerprints them, leaving out the venv, caches and logs).
- A yes is remembered in `programs.json` in the app's own settings folder, never in the table's folder. "Open without them" holds until the app is closed, so the question comes back.
- Opened without them (`HostConfig.programs: false`), the table still shows: no service is started and each is `held`, calls to it answer from what was kept or say why, and the table's own layers are listed without their code (`held: true` in the manifest, no `module`), draw nothing and report through layer health that the table was opened without its programs.
- `mrstudio dev` runs them without asking: it is the developer's own command, on their own table. `mrstudio dev --without-programs` opens the table as data, and `mrstudio export` never runs them.

In a layer, `ctx.service(id)` has `get(path)`, `post(path, body)` and `job(path, body, { onProgress })`: a job POST answers `{ "job": "<id>" }`, and the SDK polls `<path>/<id>` until `state` is done or failed, passing on `progress` and `message`. A finished job's result is kept too. While a call runs, the layer publishes `busy: { label, progress }` and the controller shows it under the layer's name. `samples/service-example` has a model and a layer to copy.

## Kept for offline use (#516)

The host keeps what it fetches in the table's folder, so a table that has shown something once shows it again without the internet:

| Folder | What | Limit |
|---|---|---|
| `.cache/tiles` | base map tiles, by service and tile | 500 MB together with the map pictures |
| `.cache/maps` | one picture per WMS or ArcGIS request | |
| `.mrstudio/services/<id>/` | each service's answers | 200 MB and 2000 answers per service |
| `.mrstudio/feeds/` | each data feed's last good answer (#820) | none: one copy per feed, never removed (#844) |

When a table starts, and once a day while it runs, each folder is brought within its limit: the files fetched longest ago are removed first (`mrs_host::kept`). Every kept answer is written to a side file and renamed into place (`kept::replace`), so a reader never sees half of one. `GET /api/kept` gives `{ maps, services, feeds, files, words, limits }` (bytes, and "312 MB" in words); `POST /api/kept/clear` removes all of it but the values layers kept by name and the feeds' copies, and answers `{ removed, bytes, words }`. Both are for this computer only. The editor shows the size, with **Clear**, under the media library (View › Media). None of this goes into a `.mrstable`, and none of it is the table's own data.

## Composing a scene

A table scene is the layer library and where each item sits: Base is drawn first, then At rest, then the controller's list in order, and a group's members as the group says.
Everything a person sees on the table, from the dark base map to moving cars, building lights, public transport, trees and analysis layers such as sunlight or isovist, is a layer in the library, placed.
This is what the editor at `/edit` edits. It reads each layer's `layer.json` to offer it in New layer and to generate its settings form, and the host writes `site.json` after every change, so a scene made in the editor and one written by hand are the same file.
The host replaces only `layers`, `groups`, `base`, `at_rest`, `top` and `labels`, and leaves every other key as written. The file is reformatted (two-space indent) the first time it is saved.

What the composer needs, and where it stands:

| Need | Status |
| --- | --- |
| Ordered list of layers with params and initial on/off | In format 1 |
| Layers self-describe their controls, tools and data needs | In `layer.json` (`controls`, `tools`, `requires`) |
| A site says which of its files a layer should use | In format 1: `data` |
| A blank starting point | `mrstudio new-site`, and `sites/sample` as the dummy scene |
| The same layer twice with different settings | Done: every entry has an `id`, and state is keyed by it |
| Palette grouping | Done: `category` in `layer.json` (`base`, `ambient`, `analysis`, `media`) |
| Add, remove and reorder while running | Done: `scene.add`, `scene.remove`, `scene.move` and `scene.set` requests (session.md); the host rewrites `site.json` |
| Draw order follows the list | Done: everything a layer draws sits at its place in the list |
| Layers shown together, slideshows, layers drawn by blocks, one layer in two places | In format 4: `groups` (set, reveal, slideshow), blocks on a layer, places (`base`, `at_rest`, `top`, members) |
| TV dashboards built from widgets | Done: `tv` (theme, pages) and layer `panels`; see [dashboard.md](dashboard.md) |

Ambient layers (`cars`, `building-lights`, `street-life`, `street-glow`, `transit`, `trees`) animate on the table surface from site data or generated paths. They need no kernel; the layer rule "no solver code" still holds.
`basemap` is the dark base map and `slideshow` shows a site's media. `sites/sample` has the data for all of them and is the dummy scene to start from.
A layer whose data a site lacks still runs where it can: traffic and transit fall back to a generated street grid, and the palette says which data is missing.

## Baking the scene

The host turns the sources into the rasters the engine loads, in memory at startup:

1. `dtm`: the terrain raster resampled to the grid, or 0 everywhere.
2. `dsm`: `dtm`, raised by the mesh where it stands clear of the ground, then by each extruded building polygon, filled with a flat roof at its height above the lowest ground it covers. Courtyards (polygon holes) stay open.
3. `canopy`: each tree as a disc of `crown_radius_m` with the tree's height.
4. `water`: 1 in the cells whose centres lie in a water area (or where the mask is above 0.5), else 0.
5. `context`: a mask over the grid grown by `reach_m` on every side, at the grid's cell size and turn: 1 in the cells whose centres lie in a context footprint.
6. `surface` and `soil` (#624): a class per cell (engine `Surface`: 0 unknown, 1 sealed, 2 paving, 3 gravel, 4 grass, 5 bare, 6 woodland, 7 rain garden, 8 drain; `Soil`: 0 unknown, 1 clay, 2 silt, 3 till, 4 sand, 5 gravel, 6 peat, 7 rock, 8 fill), from `surfaces` as above, by cell centre.

With `terrain.flatten_buildings`, step 1 also sets the footprint cells (grown by about 2 m, at least one cell) to the nearest ground outside them.

Baking a 1000 × 600 grid takes well under a second, and the Chalmers campus (1250 × 750 cells from a GeoTIFF and a 79 000 triangle mesh) about a second. `mrstudio validate <site>` checks the manifest and reports what the bake produced; `mrstudio prepare <site>` also writes the rasters to `scene/` so they can be inspected.

When a bake becomes slow, `scene/` becomes a cache.

### Terrain from a GeoTIFF

The first band is read as elevation in metres. The file must be north-up (`ModelPixelScale` and `ModelTiepoint` tags, which is what GDAL and QGIS write), uncompressed or compressed with LZW or Deflate. Supported coordinate systems: WGS84 and ETRS89 degrees (EPSG:4326, 4258), UTM (EPSG:326xx, 327xx, 258xx), SWEREF99 TM (EPSG:3006) and the SWEREF99 local zones (EPSG:3007 to 3018). Each grid cell samples the raster bilinearly at its own position, so the raster needs no clipping or rotating first. Cells the raster does not cover, or where it has no data, take its lowest elevation, and `mrstudio validate` reports how many there are.

### Buildings from a mesh

```jsonc
"mesh": {
  "path": "data/model.stl",                       // STL (binary or ASCII), OBJ, or a single-file GLB
  "anchor": { "lon": 11.971958, "lat": 57.682628 }, // where the mesh's own origin (0, 0) is
  "unit_m": 1250,                                 // metres per mesh unit, default 1
  "bearing_deg": -2.555,                          // compass bearing of the mesh's +Y axis, default 0 (Y north, X east)
  "base_m": 0,                                    // elevation of the mesh's z = 0, default 0
  "ground_tolerance_m": 1,                        // default 1
  "up": "z",                                      // which axis of the file points up: "z" (default) or "y"
  "mirror": false,                                // the file is a mirror image: flip its X axis, default false
  "offset": [317751, 6400316]                     // optional: the point of the file taken as its origin (a model in map coordinates)
}
```

The file is read in its own coordinates. `up: "y"` turns a Y-up export (glTF, Blender, many modelling tools) upright, reading each vertex (x, y, z) as (x, -z, y); `offset` is then subtracted from (x, y), and `mirror` flips x. A GLB's node transforms are applied, and every triangle primitive of its default scene is used; compressed (Draco, quantised) GLBs and `.gltf` files with separate buffers are not read. OBJ faces with more than three corners are fanned into triangles.

The editor's Your place step brings a model in and places it: units guessed from its size and the table scale, Y up guessed from its shape, then turned, scaled, moved and mirrored against the table outline and the footprints, or fitted to the footprints with "Snap to buildings" (POST `/api/data/model`, session.md). A model in map coordinates (numbers in the hundreds of thousands, such as SWEREF 99 TM metres) is placed by itself (#344): the host finds the grid that puts the model's middle on the table (SWEREF 99 TM, the SWEREF 99 local zones, then the table's UTM zone; GET `/api/data/model/locate`), and the middle becomes `offset`, the anchor its lon/lat, `bearing_deg` the grid convergence there and `unit_m` the grid's scale.

A mesh has no georeference of its own, so these five numbers place it: a point, a scale, a turn and a height. `bearing_deg` is what makes a model drawn on a national grid line up, because grid north is not true north (2.6 degrees off at Chalmers).

The mesh is rasterised from above and the highest surface in each cell wins, so undersides and base plates do not matter. A mesh of ground and buildings together needs a `terrain` in the same height datum: that is how the bake tells a roof from a hillside. Where the mesh is less than `ground_tolerance_m` above the terrain the cell stays ground, since two models of the same ground never agree to the centimetre.

## Calibration

`calibration.json` maps the site to a physical table and is written by the app's calibration tool, never by hand:

```jsonc
{
  "table": {
    "center": { "lon": 11.9778, "lat": 57.6884 },
    "zoom": 16.2,          // web map zoom (512 px tiles) at the window size below
    "bearing": 0,          // compass bearing of the window's "up"
    "window": { "width_px": 2560, "height_px": 1440 }   // optional: the window the zoom was found at
  }
}
```

The table surface (`/table`) shows exactly this view, which may be larger than `extent` when the projector overshoots the table. With `window`, the zoom is rescaled when the window has another width, so the same ground stays in view. Without a calibration, and always in dev mode, the surface fits `extent` to the window.

## One file: `.mrstable` (#85)

A table goes to another computer as one file, `<name>.mrstable`: a zip of the table folder
with `mrstable.json` at the top. `crates/mrs-site/src/package.rs` writes and reads it.

- **In it:** site.json, data, media, calibration.json, layers drawn by blocks. Everything in the folder
  except what is listed below.
- **Never in it:** hidden files and folders (`.mrstudio` revision history, `.git`, `.env`,
  `.DS_Store`), names that usually hold keys (`credentials*`, `secrets*`, `sources.json`,
  `*.pem`, `*.key`, `*.p12`, `*.pfx`), links, and older `.mrstable` files. Keys live in the
  computer's keychain (#41) and never travel.
- **`mrstable.json`:** `{ format: 1, name, id, exported, app, sources: [{ id, kind, name, layers }] }`.
  `sources` are the outside sources the layers use (as `site.sources` answers), named as the
  exporting computer knew them, so the receiving computer knows what to set up.
- **Opening:** unpacks into a new folder in the sites folder (into a hidden `.<name>.unpacking`
  folder first, renamed when complete). An existing table is never overwritten. A second copy
  becomes "Name 2" with its own id. site.json is upgraded to this build's format. Opening
  reports the sources not set up here and any problems with the table. Paths that leave the
  folder are refused, and so is a package that unpacks to more than 16 GB or comes from a
  newer package format.
- **Updating (#372):** when the receiving computer already has a table with the same `id`, the
  app asks first. "Update it" (`package::update`) unpacks beside it, carries over what belongs
  to that computer (`calibration.json`, `.mrstudio/`, `.cache/`), swaps the folders and moves
  the earlier version to the Trash. It refuses a package of another table. When that table
  is open the app stops it, updates it and opens it again (#401). When it is presenting, the
  app also offers "Update when the show stops": the file is copied to the app's
  `waiting/` folder and applied by Stop presenting, the nightly restart or the next start of
  the app, and Home says a version waits, with "Stop and update now". "Keep both" opens it as a
  second copy, as above.

The app has File › Export table…, Share (top right of the editor, and File › Share by email…,
which attaches the file to a new email in the default mail app: the macOS Compose Email
service, Simple MAPI on Windows, `xdg-email` on Linux, else the file shown in its folder and a
`mailto:`) and, on Home, "Open a table file". Double-clicking a
`.mrstable` file opens it as well. From the command line:
`mrstudio export <site> --out X.mrstable` and `mrstudio import X.mrstable --into <sites>`.
