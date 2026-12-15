# App, display and session contract

## Model

- **Studio**: one installed app on one computer. It runs one host.
- **Session**: one site running in a studio. It has a short join code and holds all shared state.
- **Surface**: a connected page with a role: `table`, `tv`, `phone`, `guide` or `dev`.
- **Participant**: a person on a phone surface, with a slot (colour and number). The slot belongs to the person, not the connection: it survives a reload or a brief drop (see mobile.md).

One session runs at a time. The host is the only authority over its state.

## Displays

The shell opens one borderless fullscreen window per configured display and loads a surface URL into it.
Display assignment is per machine, not per site, and lives in the app's config folder:

```jsonc
// displays.json
{
  "windows": [
    { "role": "table", "display": { "name": "EPSON PJ", "index": 1 }, "fullscreen": true },
    { "role": "tv",    "display": { "index": 0 }, "fullscreen": true }
  ]
}
```

A display is matched by name first (exactly, then as part of the name), then by index. `index` is the position in the order the system lists displays.
`role` is `table`, `tv` or `dev`. A window whose display is not connected opens on the primary display.
The shell never uses browser popups, so there are no permission prompts.

The shell has two windows of its own. **Home** is the first one: the tables on this computer, **New table** and **Open a folder**. **Displays and settings** (called the launcher below; restyled to the editor's light identity in #40) has Screens (which display shows the table and which the controller, saved with `save_displays` as it is chosen), Calibration, Colour, Phones and startup (saved with `save_settings { lan, autostart }`; a running table restarts on the new network setting) and Updates. Opening tables is Home's job. It writes `displays.json`, and keeps its other choices in `studio.json` beside it:

```jsonc
// studio.json
{
  "sites": ["D:/sites/chalmers"],   // site folders added by hand
  "site": "D:/sites/chalmers",      // the site that ran last
  "lan": false,                     // listen on the local network so phones can join
  "autostart": true,                // start `site` on the saved displays without showing the launcher
  "skip_update_check": false,       // true stops the look for a newer version at start-up
  "recent": ["D:/sites/chalmers"]   // the sites opened last, newest first; they top the launcher's list
}
```

### Editing and presenting

A site that is open is in one of two states: open in the editor, or also presented on the displays. Both use the same running host, so what is authored is what is shown.

- Opening a table from Home runs the site and opens the editor window: the host's `/edit` page in a normal window. Nothing goes on the displays. Closing the editor window leads back to Home.
- **New table** is a wizard. With `features.json` in the web bundle saying `{ "new_table_wizard": true }`, the editor window opens at `/new` (over the sample site, because a host needs a site) and that page asks the first questions and calls `create_site` then `open_site`. Without it, Home asks for the name, the place (coordinates or a pasted map link) and the size itself. Either way the new table opens at `/edit?welcome=1`, where the editor continues the wizard.
- **Present** opens the surface windows on the displays; **Stop presenting** (or Esc on a surface while the editor is open) closes them. Without a saved choice that still fits the connected displays, Present guesses from each display's make and model (#188): the table goes fullscreen on a projector (Epson, Optoma, BenQ, ViewSonic, XGIMI and the like, or a name with "projector" or "PJ"), else on a display other than the primary one, and the controller (`tv`) fullscreen on a TV ("TV", Bravia, Samsung, Philips, TCL, Hisense and the like), else on the primary one. On Windows the make and model come from the display's EDID, since the system name is `\\.\DISPLAYn`. With a single display, the table alone goes fullscreen on it. A saved choice fits when every window finds its display and no two windows share one; a saved `dev` window alone, which older versions wrote before anything was chosen, does not count. The editor stays open and the session keeps its state.
- A new site is created in the sites folder with a base map and sunlight; the same code backs `mrstudio new-site`.

The editor window is the only remote page with access to the shell, and only to these commands, through `window.__TAURI__.core.invoke` (see `capabilities/editor.json`):

| Command | Does |
| --- | --- |
| `presenting_state` | `{ version, site, presenting, displays, windows, configured }`: the connected displays (each with `model` and `kind`: `projector`, `tv` or null) and the windows Present would open; `configured` is false when those are the automatic guess |
| `save_displays { windows }` | Saves the table and controller displays as `present` does, without presenting; while presenting, the windows move at once. An empty list forgets the choice. Used by the Display tab's Screens group (#188) |
| `identify` | Shows each display's number on it for a few seconds |
| `present { windows? }` | Presents. `windows` is a list of `{ display, role, fullscreen }` (display by index in `displays`) and is saved as `displays.json`; without it the saved displays are used while they fit, else the automatic choice above |
| `stop_presenting` | Closes the surface windows |
| `open_home` | Opens Home |
| `open_settings` | Opens Displays and settings |
| `create_site { site: { name, lat, lon, width_m, height_m, rotation_deg? } }` | Creates a table in the sites folder with a base map, and sunlight ready to open. `rotation_deg` turns it clockwise from north (default 0). Returns its folder |
| `open_site { path, welcome? }` | Runs that table and shows it in the editor window, at `/edit`, or `/edit?welcome=1` when `welcome` is true |
| `open_home` | Opens the launcher |
| `quit` | Quits the app |
| `colour_state`, `set_colour { display, colour }`, `set_size { display, size }`, `save_preset { name, colour }`, `delete_preset { name }`, `test_card { display, on }`, `set_layer_intensity { layer, intensity }` | The colour pass of each display and how strongly each layer is drawn, the same commands as the Colour tab of Displays and settings. Used by the editor's Display ribbon tab (#151) |
| `calibration_state`, `calibration_mode { active }`, `calibration_clear` | Whether a window shows the table, and opening or closing the calibration tool there (#153) |

The shell adds a small bar to the editor window with Present, Stop presenting and "Sites and displays". When the page has an element with `data-shell-present` (its own Present button) the bar leaves Present to the page and shows Stop only while presenting. A page that sets `window.mrsShellControls = true` before it finishes loading gets no bar. The editor at `/edit` does this: its title bar has Present, which becomes Stop presenting, and Home. The page must work without `window.__TAURI__` too, for an editor opened in a browser.

What the shell does when it starts:

| Start | Result |
| --- | --- |
| `displays.json` exists, `autostart` is on and `site` is set | Presents the site on the saved displays, with no editor. If that fails, Home opens and says why |
| Anything else | Home opens |
| `mr-studio --setup` | Displays and settings opens. With no `displays.json` it suggests the table on a projector and the controller on a TV, by their makers, else as Present does |
| `mr-studio <site folder>` or `MRS_SITE` | Presents that site on the saved displays, or on the automatic choice when none fit |

The site picker lists site folders added by hand, the packages in the sites folder (`Documents/MR Studio/sites`, or `sites` in the app's data folder on a computer without Documents), and the sample site shipped inside the app.
With `lan` off the host listens on this computer only (127.0.0.1), so Windows shows no firewall prompt. The host uses port 4170, or a free port if that one is taken.

In a running session, Ctrl+Shift+S (Cmd on macOS) in any window opens the launcher, Ctrl+Shift+Q quits, and Ctrl+Shift+E on a surface stops presenting and goes back to the editor. Esc on a surface does the same when an editor window is open; a table presenting by itself ignores it, and so does any page that handled the key itself (`preventDefault`). A surface asks for these by navigating to `/__shell/setup`, `/__shell/quit`, `/__shell/edit` or `/__shell/escape`, which the shell intercepts; surfaces have no other access to the shell.
Starting the app a second time brings up Home of the one already running.

### Colour per display

The shell applies a final colour pass to every window on a display, because a projector on a physical model usually needs more saturation and contrast than a monitor.
The launcher's Colour tab edits it live, with a test card, and saves it in `colour.json` beside `displays.json`:

```jsonc
// colour.json
{
  "displays": {                      // by display name, or "#<index>" for a display without one
    "EPSON PJ": { "saturation": 1.35, "brightness": 1, "contrast": 1.12, "gamma": 1.1, "temperature": 0, "tint": 0 }
  },
  "presets": { "Evening demo": { "saturation": 1.6, "contrast": 1.2 } },  // saved on this machine, besides the built-in ones
  "layers": { "chalmers": { "sunlight": 1.4 } },                           // layer intensity by site id and layer id
  "sizes": { "LG TV": 1.25 }                                                // controller size by display, only when not 1
}
```

Ranges: `saturation` 0 to 2.5, `brightness` 0.5 to 1.5, `contrast` 0.5 to 2, `gamma` 0.5 to 2.5 (above 1 lifts midtones), `temperature` and `tint` -1 to 1 (white balance, applied as channel gains that never exceed 1). Missing values are neutral.
The pass is one CSS filter on the page's root element, injected by the shell, in the order saturation, white balance, gamma, contrast, brightness. Surfaces and layers do not know about it and must not set a filter on the root element themselves. It is per display, not per layer.

The same tab has the controller's size on each display (#682), for a smaller monitor or a larger TV: 0.8 to 1.5 in steps of 0.05, 1 as designed for a 46-inch TV at 1080p. The shell sets it as `--mrs-ui-scale` on the root element of every window on that display (`set_size { display, size }` applies it live). The controller's `rem` and the dashboard's unit are multiplied by it, so text, controls and panels grow together; a larger unit gives the dashboard fewer rows and more pages, never a panel that spills (#681). The table ignores it, since its text is measured on the model. In a browser, `?size=1.2` in a surface's address does the same.

The same tab has a slider per layer of the running session for `LayerState.intensity`. The shell sends `layer.intensity` to the host with the TV's rights, saves values other than 1 under `layers`, and sends them again when that site next starts.

### Calibration tab

The launcher's Calibration tab does not calibrate anything itself. It shows the running site's saved projector calibration (when, and the average error), sends `calibration.mode` to open or close the tool on the table surface and moves the keyboard focus to the table window, and can clear the calibration with `calibration.set { projector: null }`. The tool and the file format are in [model.md](model.md).

Surface URLs served by the host:

| URL | Surface |
| --- | --- |
| `/table` | Projected table view |
| `/tv` | Controller and dashboards |
| `/phone` | Phone controller |
| `/guide` | The guide's phone (#98): `?g=<guide code>`. Starts a slideshow, shows each step's notes and moves it with Next and Previous |
| `/dev` | Table view with controls side by side, for layer development |
| `/compose` | Retired (#87): opens `/edit` |
| `/edit` | The editor: the authoring window around the live table. The home screen holds layers of category `base` and `ambient`; every other layer is a layer of its own. Joins with the `dev` role. With `?welcome=1` or `?setup=1` it opens in the setup guide |
| `/new` | The first step of the setup wizard, for a table that does not exist yet: name, place and size. It joins no session. Inside the desktop app it calls `create_site { site: { name, lat, lon, width_m, height_m, rotation_deg? } }`, then `open_site { path, welcome: true }`; Cancel calls `open_home` |
| `/features.json` | What this build of the surfaces offers the shell: `{ "new_table_wizard": true }` |
| `/site/*` | Files from the active site package (read only) |
| `/api/model` | The site's digital twin mesh (see model.md) |
| `/ws` | WebSocket endpoint |

## State

```ts
interface SessionState {
  protocol: 1;
  session: { id: string; code: string; port: number; join_url: string | null };
  site: SiteInfo;                          // id, name, origin, extent, grid, timezone, table, data, tv
  scene: string[];                         // layer ids in draw order, bottom first: Base, At rest, then the controller's list with each group's members (a reveal's drawing over them)
  layers: Record<string, LayerState>;      // the layers that play, by id
  groups: Record<string, GroupState>;      // the groups (sets, reveals, slideshows), by id
  top: TopItem[];                          // the controller's list, in rail order (site.json's top)
  base: Member[];                          // Base: always under everything
  at_rest: Member[];                       // At rest: plays while the table is idle, steps aside when anything opens
  labels: Label[];                         // the labels that put the controller's buttons on rails
  library: { data: Record<string, Data>; layers: Record<string, Layer>; groups: Record<string, Group> };  // everything site.json holds, placed or not: what the editor edits
  participants: Participant[];
}
interface Participant {
  surface: number;      // the surface in the slot now; changes when the phone reconnects
  slot: number;         // 0-based; stable for as long as the person stays
  colour: string;
  connected: boolean;   // false while the slot is held for a phone that dropped
  avatar: string;       // the phone's animal (#339): fox, octopus, owl, frog, turtle, penguin, butterfly, unicorn, otter, hedgehog, whale, bee; no two phones get the same one on joining
  mood: string;         // curious, cosmic, sunny, merry, brave, gentle, lucky, swift: with the animal, the fun name ("Sunny Fox"), said in the visitor's language
  name: string | null;  // the visitor's own name, at most 32 characters; null shows the fun name
}
interface LayerState {
  layer: string;                           // the layer package this layer runs
  active: boolean;
  intensity: number;                       // 0..2, how strongly the layer is drawn on the table; 1 is as designed. The table multiplies it by place.opacity
  params: Record<string, unknown>;         // validated against the layer's controls
  shared: Record<string, unknown>;         // published by the table surface
  button: { name?: string; description?: string; icon?: string; side?: 'left' | 'right' };  // from its card and its place in the controller's list
  by?: string;                             // the group showing it now (a set, a reveal or a slideshow); absent while it shows on its own
  place?: Place;                           // the settings of the place it shows in now: opacity, volume, the table time
  rest?: 'base' | 'at_rest';               // where it sits at rest; it has no button there
  top?: true;                              // it is in the controller's list
  shape_of?: string;                       // the drawing of a reveal (its lens or line): that reveal's id
  covers_map?: true;                       // it covers the whole table: Base hides under it
  step?: StepState;                        // where Next is in the layer's own steps (a masterplan's phases), while it is on
  sound?: LayerSound;                      // what it plays (see site.md, Sound)
}
interface StepState {
  index: number;                           // how many of its own steps are out, 0..count
  count: number;
  playing: boolean;                        // played one after another by themselves
  titles?: string[];                       // what each step is called
}
interface GroupState {
  kind: 'set' | 'reveal' | 'slideshow';
  active: boolean;
  members: string[];                       // layer or group ids, in order
  places: Place[];                         // each member's place settings, in the same order
  settings?: Record<string, unknown>;      // as site.json has them: advance, loop, transition, shape, top...
  button: LayerButton;                     // from its card and its place in the controller's list
  notes?: string;                          // the guide's notes (#98)
  by?: string;                             // the slideshow showing it, for a group inside one
  top?: true;
  step?: { index: number; count: number; own?: { index: number; count: number }; playing: boolean; titles?: string[] };  // a slideshow: which member shows, and how far Next is in that member's own steps
  on?: Record<string, boolean>;            // a set's supporting members switched on or off live
}
```

**Groups play.** The host plays site.json's groups as they are (docs/authoring-model.md):

- **A set** shows its first member (the main layer) with the others under it, each at its place's `opacity` and starting `on` unless its place says `on: false`. `group.switch { group, ref, on }` turns a supporting member on or off live; a phone may do it only for a member whose place is `switchable`.
- **A reveal** shows its members, and its drawing (a layer whose id is the reveal's id, with `shape_of` set) as the lens or line. `settings.top` names the surface, the member shown outside the shape; the other shows through it. A member whose place is `on: false` is left out. `group.set { group, settings }` moves the shape live.
- **A slideshow** has `step` from the moment it opens, at the first member that is on. The host shows that member with its place's settings (and sets the table time when the place has `time`); the member shown before goes off. Next (`group.step { group, to: "next" }`) plays the shown layer's own steps first; after the last one it moves on, or stays when the place's `then` (or the slideshow's) is `"stop"`. Members whose place is off are passed over. `"previous"` goes to the start of the previous member. With `advance: "timer"` (or `group.play`), the host moves on after each place's `seconds` (default 8 s), playing own steps 1.4 s apart first. `loop` (default true) goes back to the first member after the last.

Opening a member with its own button (`layer.activate` or `group.activate`) takes it out of the group, so it stays on when the group closes. Turning a group off turns off what it shows.

A layer that reveals its parts one at a time reports how many with `layer.steps` when it starts (`ctx.steps.define` in the SDK); its `step` then counts them, and a slideshow showing it mirrors them in `step.own`.

`session.join_url` is the address the TV's QR code carries, `http://<address>:<port>/phone?c=<code>`.
The host works the address out from the interface it listens on. It is `null` when the host listens on the loopback interface only, and it can be set outright (`SessionOptions::public_url`, `mrstudio dev --public-url`) when phones reach the studio through something else, such as the web dev server or a relay.

## Rasters on the site grid

```
GET /api/data/field?name=<dataset>[&hour=<0-23>|&frame=<n>]
GET /api/data/frames?name=<dataset>
```

Reads a raster dataset of the site (`data` in site.json: a GeoTIFF, or a folder of one GeoTIFF per hour whose file names end in the two-digit hour) and samples it at the centre of every grid cell. Answers a version 1 field frame (engine.md) with f32 values, NaN where the raster has no data; 404 when the folder has no raster for that hour, 422 when the dataset is missing or unreadable. Cool paths reads the Chalmers demo's prepared PET this way (#196). A folder is also a stack of frames (#979): `/api/data/frames` answers `{ frames: [{ label }] }`, its GeoTIFFs in natural name order (`2_` before `10_`) with each label the file name less a leading number, `_` or `-` and the extension; `frame=<n>` reads the n-th, from 0. A single GeoTIFF is one frame. A frame is kept once read (up to 256 MB of them, the ones used longest ago going first), so asking for the same hour again opens nothing; it is read again when the raster or site.json has changed on disk (#534).

## A table's media

```
GET /api/analyses
GET /api/media
GET /api/wms/layers?url=<address>[&service=wms|arcgis][&source=<id>]
GET /api/wms/legend?url=<address>&layers=<names>[&styles=…]&bbox=<minLon,minLat,maxLon,maxLat>&width=<px>&height=<px>[&source=<id>]
```

`/api/analyses` lists every analysis the app runs (`crates/mrs-site/analyses.json`) and whether the open table has the known data it needs (docs/authoring-model.md): `{ analyses: [{ kind, name, question, needs, uses, kernel?, ready, unmet: [{ known, column?, words, fixes }] }] }`. `needs` maps each kind of known data to the columns it must have (`{ "buildings": ["height"] }`); `uses` is the known data it reads when there is some. An unmet need names its kind, the missing column when the data itself is there (heights), the words the editor shows ("Needs building heights") and the ways to meet it. A 3D model of the site gives the buildings their heights. The New layer gallery greys out an analysis that is not ready.

`/api/media` lists everything the table has to show (#306), as `{ items: [{ kind, name?, path, bytes?, missing?, known?, variant?, in_use?, local? }] }`: the known data first, by kind, the version in use before its others (`known`, `variant`, `in_use`), then every other dataset of `data` (by `name`; `local` when it stays on this computer) and the wind's `context`, then the pictures and video under `data/media/`, the sounds under `data/sounds/` and the 3D model (by `path` only). `kind` is `map` (GeoJSON), `table` (CSV), `raster` (GeoTIFF or a folder of them), `drawing` (SVG), `picture`, `video`, `sound`, `model` or `data` (anything else, such as trips). `missing` is true for a file `site.json` names that is not in the folder. The editor's Media tab shows the list, and every setting with `media` in its control (layer.md) picks from it. Online sources are `GET /api/sources`.

```
GET /api/starter?features=table,tiles,buildings,streets,projection,glance&apps=qgis,illustrator,photoshop,powerpoint&canvas=table&ppc=20&as=json|zip
```

`/api/starter` makes a starter pack (#450, `mrs_site::starter`) from the table's folder as it is now, from this computer only. `as=zip` answers the pack (a zip named after the table); otherwise `{ svg, notes, table_cm, canvas, picture, projection, features }` for the editor's preview: the pack's layered SVG, things to know, the canvas as `[left, top, width, height]` in table cm, the picture size, where the projection area came from (`projector`, `table` or `estimate`) and how many shapes each feature has. Every parameter is optional; the defaults are the table outline, tiles, buildings and streets for all four programs on the table canvas at 20 px per cm.

`/api/wms/layers` asks a WMS service for its GetCapabilities, or an ArcGIS map service for its `?f=json`, and answers `{ layers: [{ name, title }] }` (an ArcGIS layer's `name` is its id). `source` signs the request with a source of the Sources manager, and stands in for `url` when that is empty. From this computer only. A WMS layer's Layers setting picks from it.

`/api/wms/legend` (#1194) takes the query of `/api/wms` and asks the service for each layer's legend as JSON (GetLegendGraphic, `FORMAT=application/json`, as GeoServer gives it), for that box, with `LEGEND_OPTIONS=hideEmptyRules:true` so a GeoServer that knows the option leaves out the rules nothing in the box matches. It answers `{ Legend: [ … ] }`, every layer's legend in one list in GeoServer's form (`layerName`, `title`, `rules` with `title` and `symbolizers`). Each legend is kept in `.cache/maps` beside the pictures and used as they are (fresh for a day, and when the service cannot be reached). A service that gives no JSON legend (not a GeoServer, or an ArcGIS service) answers 404. A Web map layer reads it to show the map's own legend on the controller, with only the rows drawn on the table.

## Bringing data into a site

Two HTTP endpoints take a file as the request body (any content type), with its name in an `X-Filename` header. Only this computer may call them: the host listens on the network while presenting, and a request from another address gets 403.

```
POST /api/data/inspect?target=<target>[&crop=1][&swap=1][&crs=EPSG:<code>][&layer=<name>][&variant=<name>]   reads and checks, writes nothing
POST /api/data/import?target=<target>[&crop=1][&swap=1][&crs=EPSG:<code>][&layer=<name>][&variant=<name>]    the same, then saves, re-bakes and sends `site.changed`
```

| `target` | Accepts | Saved as | `site.json` |
| --- | --- | --- | --- |
| `buildings` | GeoJSON polygons | `data/buildings.geojson` | known `buildings` in `data` (`height.column` set to what was found) |
| `trees` | GeoJSON points, or CSV with position columns | `data/trees.geojson` | known `trees` (`height.column` as for buildings) |
| `water` | GeoJSON areas | `data/water.geojson` | known `water` |
| `context` | GeoJSON footprints around the table | `data/context.geojson` | `scene.context` |
| `streets` | GeoJSON lines | `data/streets.geojson` | known `streets` |
| `walkways` | GeoJSON lines | `data/walkways.geojson` | known `walkways` |
| `trips` | The mobility layer's `trips.json` | `data/trips.json` | `data.trips` |
| `terrain` | A GeoTIFF of ground heights | `data/terrain.tif` | known `terrain` (`crs` only when the file does not name it) |
| `data:<name>` | GeoJSON, or CSV with position columns | `data/<name>.geojson` | `data.<name>` |
| `data:<name>` | A GeoTIFF of values (#601): soil depth, rock surface, noise | `data/<name>.tif` | `data.<name>`, drawn by a blocks layer's `raster` look |
| `data:<name>` | An SVG plan drawing (#193) | `data/<name>.svg` | `data.<name>` |
| `data:<name>` | A video: MP4, QuickTime or WebM (#194) | `data/<name>.mp4`, `.mov` or `.webm` | `data.<name>` |

Bringing data in fills the library and never makes a layer (#1027); New layer makes one from it. Known data (buildings, trees, water, streets, walkways, terrain) goes to the dataset in use for its kind (site.md, "Known data"), keeping what that entry already says (a name, a credit, one height for all); it re-runs the analyses that read it once it is saved, and the report names them in `reruns` (`["Sunlight", "Wind"]`, from `crates/mrs-site/analyses.json`). `variant=2035` brings it in as another version beside the one in use, which stays in use: the dataset `<kind>-<variant>` (`buildings-2035`, saved as `data/buildings-2035.geojson`) with `variant` set; the site's `known` switches between them. Only known data has versions (`variant.refused`). Coordinates that are not WGS84 are recognised when the file names its system or when SWEREF99 TM, a SWEREF99 local zone or the site's UTM zone puts them on the table, and are converted. Buildings with only `building:levels` (or `levels`, `floors`, `våningar`) get a height of 3 m a storey. A terrain GeoTIFF that only cites its grid is tried as SWEREF99 TM, the local zones, the site's UTM zone and WGS84, and the first that covers the table is kept and written as `crs`; `crs=EPSG:<code>` names it outright. Its report says how much of the table it covers and the range of ground heights. A zip of Shapefiles (with their `.dbf`, `.prj` and `.cpg`), a GeoPackage, or a zip holding either or GeoTIFFs (#600) may hold many layers: the report lists them in `layers` (`name`, `count`, `on_table`, `shape`, `chosen`), and `layer=<name>` takes one; without it, the layer of the target's shape with the most on the table is taken. `crop=1` leaves out what lies more than a tenth of the table's size outside it; `swap=1` reads the first coordinate as latitude.

An SVG (by its `.svg` name or its first element) is read as a plan drawing in `crates/mrs-site/src/plan.rs`: it covers the table's frame, its top-level groups (or the groups inside a single wrapping group) are its phases, and it is made safe to show, with scripts, embedded pages, event handlers and links to other files taken out. Each phase group is marked `data-mrs-phase` (from 0) and `data-mrs-name`. The summary names the phases; `plan.shape` warns when the drawing is another shape than the table, `plan.cleaned` lists what was taken out, and the Masterplan layer (`packages/layers/plan`) shows it.

A video is known by its first bytes (`crates/mrs-site/src/video.rs`): an ISO `ftyp` box (MP4, or QuickTime when its brand is `qt  `) or a Matroska header (WebM). Only the headers are read, for the summary's length and picture size; the file is saved as it came. `video.length` warns when the file does not say how long it is, `video.format` notes that only MP4 (H.264) plays on every screen, `video.large` warns over 100 MB, and `video.walk` tells the editor to show it as a Video walk (`packages/layers/walkthrough`). A video cannot replace buildings, roads or another built-in dataset (`video.target`).

Both answer with a report: 200 when it can be imported, 422 when a blocker stops it (nothing is written), 400 for a bad request such as an unknown target.

```ts
interface ImportReport {
  ok: boolean;
  target: string;            // 'buildings', 'trees', 'walkways', 'trips' or the dataset name
  summary: string;           // one sentence: '788 buildings, 702 with a height'
  count: number;             // items read
  inside: number;            // on the table
  outside: number;
  crs?: { code: string; guessed: boolean };   // 'EPSG:3006', guessed when the file did not say
  height_property?: string;  // buildings and trees: the column with heights, written as `height.column`
  issues: { code: string; severity: 'blocker' | 'warning' | 'note'; message: string; fix?: 'crop' | 'swap' }[];   // a terrain with code 'coords.unknown' needs `crs`
  preview?: GeoJSON.FeatureCollection;        // what was read, WGS84, in file order, at most 5000 features, on and off the table (before any crop), also on an 'extent.outside_all' refusal; not for trips or terrain
  path?: string;             // after an import: where it was saved
}
```

### A 3D model

```
POST /api/data/model?lon=&lat=&unit_m=[&bearing_deg=][&base_m=][&up=y][&mirror=1][&offset_x=&offset_y=][&extrude=0]   saves or places the model, re-bakes, sends `site.changed`
GET  /api/data/model/locate?x=&y=                                                            {map: {crs, name, offset, anchor, bearing_deg, unit_m}} when (x, y) is a point on a national or UTM grid that lands on the table, else {map: null}
POST /api/data/model?remove=1                                                                takes it out of the scene
```

The body is an STL, OBJ or GLB file (its name in `X-Filename`, which gives the format), saved as `data/model.<ext>`; with an empty body the model the site already has is placed again. The query is `scene.mesh` without its path (see site.md, "Buildings from a mesh"): `lon`/`lat` is the anchor. `extrude=0` sets `scene.buildings.extrude: false` (the model gives the buildings their shape), `extrude=1` raises the footprints again; without it the setting stays. Removing the model raises the footprints again. The answer is `{ site, triangles, coverage }` (coverage: the share of the table the model covers), or 422 with `{ error }` when the file can't be read; nothing is written then. The site's `mesh` in `site.changed` carries the placement and `extrude`, so the editor can open it again.

The editor reads the file itself to show it from above while the author sets units, axes, turn, scale and place (`packages/runtime/src/editor/place/model-import.ts`); the host only checks and saves.

### From OpenStreetMap

Add `source=osm` and send an empty body: the host asks OpenStreetMap (Overpass) for the table's extent plus a tenth on each side and reads the answer as a GeoJSON file, so the report, options and saving are the same as for a file. It is never done unless the author asks.

| `target` | What is fetched |
| --- | --- |
| `buildings` | `building` ways and multipolygon relations; `height` or `building:levels` give the height |
| `trees` | `natural=tree` points |
| `walkways` | `highway` footway, path, pedestrian, steps, cycleway, track, living street, residential, service, unclassified |
| `streets` | `highway` streets, motorway to service, with `kind: 'street'` for the cars layer |

#### Everything at once (#310)

```
POST /api/data/osm?targets=buildings,trees,streets,walkways[&wait=15]   asks once, writes nothing
```

One Overpass query for every target (the same mirrors and retries), split into one GeoJSON per dataset by tag and kept for 15 minutes, so the `source=osm` import of each that follows asks OpenStreetMap nothing more. The answer is `{ datasets: [{ dataset, ok: true, count } | { dataset, ok: false, report }] }` in the order asked; `dataset` is the name layers know and `report` is the refusal above (`osm.offline`, `osm.empty`, `osm.unavailable`). The wizard's **Fetch everything from open data** (`packages/runtime/src/editor/data/fetch-all.ts`) calls it, then imports each dataset in turn and the ground with `source=elevation`, holding the editor's reload until the last one is in.

Every OSM tag is kept as a property, with `osm_id` (`way/123`). The saved file carries `source: { name: 'OpenStreetMap', layer, attribution: '© OpenStreetMap contributors', licence: 'ODbL-1.0', fetched: 'YYYY-MM-DD' }`, and the report has a note with code `source.osm`: the credit must be shown wherever the table is. A refusal is a 422 report with one blocker: `osm.unavailable` (trips, terrain or another dataset name), `osm.offline` (no answer; try again) or `osm.empty` (nothing mapped there). `MRS_OVERPASS_URL` points the host at another Overpass server (several, separated by commas).

How it asks (#424, #603, #803, #1192): through one client shared by every MR Studio program on the computer (`crates/mrs-host/src/overpass.rs`): the app's host, `mrstudio` and the MCP servers built on it. They share a shelf, `overpass/` in the app's settings folder (`MRS_OVERPASS_DIR` replaces it): `turn.lock` lets only one of them ask at a time (Overpass bans an address that runs several queries at once; a turn older than 5 minutes was left by a program that stopped), `servers.json` keeps how long each server is left alone, its failures in a row and its queries today, so a restart does not forget them, and `answers/` keeps every answer by query for 7 days, so reopening a table, trying again, a test run or a CLI call asks nothing new. Servers, each host once: VK Maps' mirror `maps.mail.ru` first (no request limits, and the fastest in a real Chalmers test on 2026-11-29), then the main server `overpass-api.de`, which the OSM wiki calls overloaded and asks to be spared where possible, then `overpass.private.coffee`. Every query declares `[timeout:60][maxsize:67108864]` (64 MiB): the server takes a query only when its declared budget fits in half of what it has free, so the defaults (180 s, 512 MiB) were refused with 504 whenever it was busy. A table wider than 1.2 km is asked in tiles of at most 1.2 km a side, one after another, and the answers are merged (an element on a tile edge is kept once). Overpass answers 200 with `"remark": "runtime error: …"` when it stopped a query for running out of its declared time or memory; that is not an answer, and the tile is asked for in quarters instead (down to 300 m a side, #706). Before asking a server, the host reads its `/api/status` and waits (up to 60 s) for one of our slots to free instead of asking blind. Each tile gets 4 tries across the servers, and a server that fails is left alone: 429, 502, 503 and 504 for 30 s, doubling with each failure in a row up to 30 minutes (or its `Retry-After`, if longer); 403 and 406 (this address or app is blocked there) for a day; a refused or timed-out connection, which is what a ban looks like, for 5 minutes, doubling up to a day; a server that does not start its answer within 80 s for 10 minutes, doubling. A 400 (the query is wrong) is never asked again, anywhere. When every server is left alone for longer than 90 s, or has had its 150 queries from this computer today, the fetch stops at once with `osm.offline` and says when to try again, instead of waiting or asking anyway. A server has 10 s to accept the connection and 80 s to start its answer (it may queue a query 15 s, then run it for up to 60 s; hanging up sooner leaves the work holding our slot). Requests say `User-Agent: MR Studio/<version> (+https://github.com/snjsomnath/mr-studio)`. `GET /api/data/osm/status` answers `{ words }`, what is being asked now ("Asking an OpenStreetMap mirror, try 2 of 4, part 2 of 4", "Waiting while another MR Studio window or command asks OpenStreetMap"), or `""`; the Fetch everything dialog shows it under the rows. The fetch runs on the host as a job, one per set of datasets (#794): busy servers can take two or three minutes, longer than a web view keeps a request open. With `wait=<seconds>` (at most 25) a request waits that long and answers 202 `{ pending: true, words, seconds }` while the fetch goes on, and the next request joins the same fetch instead of asking Overpass again; once the answer is given, the job is let go. The editor (`packages/runtime/src/editor/data/osm-fetch.ts`) asks with `wait=15` until the answer comes, asks again if a request is dropped, and shows the time and the host's words. Without `wait`, the answer starts at once and a space goes out every 5 s until the JSON follows (#706). Add data asks there first for an OpenStreetMap dataset, then checks it from what was kept; so does Fetch everything.

`message` is written for the author and can be shown as it is. `fix` names the option that applies the recommended fix, so an editor can offer it as a button and send the same file again with that option.

## Moving or renaming a table

```
POST /api/site/place   { "name"?: "Harbour", "origin": { "lon": 11.97, "lat": 57.70 }, "extent": { "width_m": 1000, "height_m": 600, "rotation_deg": 0 }, "table_width_cm"?: 100, "detail"?: "fine" | "normal" | "coarse" }
```

Loopback only, like the data requests. It rewrites `name` (left out: kept), `origin` and `extent` of `site.json`, the table's `width_cm` when `table_width_cm` is given (10 cm to 20 m; it sets the model scale, 1 : `width_m` × 100 / `width_cm`), the table's `height_cm` so its shape follows, and `scene.cell_m` when the ground changed size or `detail` is given (#513; the analysis grid follows the ground, see site.md), then re-bakes the scene for the ground the table now covers, closes every engine stream and sends `site.changed`; surfaces reload. Data brought in stays where it is in the world. Answers `{ "site": <SiteInfo> }`, or 422 `{ "error" }` with the reason: a name over 60 characters, a place off the map, a side under 10 m or over 50 km, or a table whose ground is a raw height grid (`terrain.f32`), which is made for one extent and cannot move (a GeoTIFF can). The setup guide's "Name and place" step uses it.

```
GET /api/places?q=Järntorget, Göteborg   → { "places": [{ "name": "Järntorget, Haga, Göteborg, Sverige", "short": "Järntorget", "lat": 57.6994, "lon": 11.9529 }] }
```

Finds a place by its name or address for the new-table page and Name and place (change 1 of the editor redesign): at most five, from OpenStreetMap's Nominatim, asked once per press of Find or Enter as its usage policy asks, with the same `User-Agent` as the Overpass requests. `short` is the place's own name, which a new table takes until the author types one. 502 `{ "error" }` when the service cannot be reached; `MRS_GEOCODER_URL` replaces the service in tests.

## A picture of the table for Home

```
POST /api/site/thumbnail   <JPEG bytes>
```

Loopback only. The editor sends a picture of the map (640 px wide) when the table is left or saved (#131); the host keeps it as `.mrstudio/thumbnail.jpg` in the site folder, where the desktop app's Home finds it for the table's card. `.mrstudio/` is the app's own: Save As (#130) does not copy it and an export (#85) leaves it out. Answers 204, or 400 for anything that is not a JPEG under 4 MB.

## Wire protocol

Text frames are JSON. Binary frames are engine field frames (see engine.md).

```ts
// surface to host
{ t: 'hello', protocol: 1, role: 'table' | 'tv' | 'phone' | 'guide' | 'dev', code?: string, resume?: string }
{ t: 'req', id: number, m: string, p?: object }
{ t: 'alive', window: string, fps: number, worst_ms?: number, layers?: { id, ms, worst_ms }[] }  // table and tv, every 2 s (see Running unattended, Frame budget)
{ t: 'error', message: string, stack?: string, layer?: string, window?: string }  // an error in the window, for the app's log (see Layers in trouble)

// host to surface
{ t: 'welcome', surface: number, state: SessionState, manifests: LayerManifest[], time: number, resume?: string }   // manifests: every layer that can be in a scene; time: the host's clock in ms since 1970, for play heads (#373)
{ t: 'refused', e: string }                 // wrong code, protocol mismatch; also sent later, see below
{ t: 'resync', state: SessionState, ... }   // the surface fell behind; replace all state
{ t: 'res', id: number, ok: true, r?: object } | { t: 'res', id: number, ok: false, e: string }
{ t: 'ev', m: string, p: object }
```

`SessionState` is written down twice: by the host in Rust and in `packages/sdk/src/types.ts` for the views and layer authors. [`protocol.schema.json`](protocol.schema.json) is its JSON Schema, written by the host from its own types (#538). After changing one of them (`LayerState`, `SessionInfo`, `Participant`, `SiteInfo` and what they hold), run `UPDATE_SCHEMA=1 cargo test -p mrs-host --test protocol_schema`; the SDK's test (`packages/sdk/test/protocol.test.ts`) then names every field that one side has and the other doesn't, down to `site.table.glow.strength`. Another test keeps `PROTOCOL` and `LAYER_API` the same in both languages.

### Who may be what (#504)

The table, the screens and the controller (`table`, `tv`, `dev`) are MR Studio's own windows on the studio computer. The host admits those roles only from this computer (the loopback address), and only when the socket says nothing about where it comes from (a program) or comes from the host's own pages (`Origin` equal to `http://<Host>`, with `Host` being `127.0.0.1`, `localhost` or `[::1]`). Any other socket, from the network, through the relay or the join page, or from another site's page in a browser on this computer, can only be a `phone` or the `guide`, and is `refused` otherwise.

The same rule holds over HTTP. Every request under `/api/` that is not a GET, HEAD or OPTIONS must come from the operator as described above, or it gets 403. Another address is also refused `/api/diagnostics`, `/api/performance`, `/api/services…` and `/api/wms…` (403), is not told the session in `/api/info` (`session` is `null`, so the join code is only on the QR code), and gets 404 for the table's private files under `/site`: `site.json`, `calibration.json`, `site-services.json`, `services/` and every folder whose name starts with a dot (`.mrstudio`, `.cache`). The table's data, media and layers stay readable, since phones draw from them.

Wrong join codes are counted by address: after 10 in a minute (60 for this computer, where every phone that comes through the relay or the join page arrives) a `phone` or `guide` hello is refused with "too many wrong codes" until the minute is over.

Requests:

| Method | Params | Roles | Effect |
| --- | --- | --- | --- |
| `participant.profile` | `{ avatar?, name? }` | phone | Changes this phone's animal (one of the list above) or name (trimmed, at most 32 characters; `""` or `null` goes back to the fun name). Broadcasts `state.participants` and returns `{ participant }` (#339) |
| `participant.leave` | `{}` | phone | The visitor leaves the table (#1014): the seat is freed at once, the phones log says `left`, and the connection is closed as with `phones.release`. Returns `{ left }`, false for a phone that had no seat (watching) |
| `layer.activate` | `{ layer, active }` | table, tv, dev, phone | Turns a layer on or off. Phones only when `tv.phone_switch` is not false, the layer's `phone_switch` is not false, and no slideshow is showing; the host then broadcasts `phone.switched` (#335), unless `cue: false` (a layer closed to make way) |
| `layer.intensity` | `{ layer, intensity }` | table, tv, dev | Sets how strongly the layer is drawn, clamped to 0..2. The runtime applies it to the layer's overlays and decorations; layers need no code |
| `layer.set` | `{ layer, params }` | all (phones only for `phone: true` controls) | Validates, merges, broadcasts |
| `layer.action` | `{ layer, action, words? }` | all (phones only for `phone: true`) | Broadcast to the table, with `participant` (`{ slot, colour, avatar, mood, name }`) when a phone pressed it (#335). An action with `words` in layer.json needs `words` (spaces tidied, at most its `max`), passed on as `words` (#462) |
| `phones.pause` | `{ paused }` | tv, dev | Pauses the phones (#335): while `session.phones_paused` is true a phone's `layer.activate`, `layer.set`, `layer.action`, `tool.input`, `layer.entity`, `layer.select` and `layer.step` are refused; looking around, profiles and field walks go on. Sends `session.changed` |
| `field.remove`, `field.clear` | `{ id }`, `{}` | tv, dev; `field.remove { id, walker }` also phone | Removes one field walk spot (#445), or all of them and the pieces of spots still arriving, with their photos and sounds. Every Field walk layer's `revision` param moves on, so its views fetch the list again. The controller's Remove and Clear buttons do the same through `layer.action`. Phones add spots with `field.add` and `field.part` (mobile.md); a phone may remove only its own walker's spots (#627), and removing one already gone answers `{ removed: 0 }` |
| `field.mine` | `{ walker }` | any | `{ session, spots, revision }`: the session the walk belongs to and the ids of this walker's spots the table still has (#627). A walk lasts one session: when the host starts with a new session id, the walk starts empty and the last one is put aside in `.mrstudio/field-previous/` (never served). Phones ask on every connect and drop spots of an earlier session and sent spots the table no longer has |
| `layer.action` `save` on a Field walk layer | `{ layer, action: "save" }` | tv, dev | Writes the walk to the site's `fieldwalk` dataset as GeoJSON points (#628: `id`, `kind` (the spot's label), `feeling`, `note`, `media`, `walker`, `at`), through the same import as the editor, so it is in the table's history and re-bakes the scene. Answers `{ saved, summary }`. Rain garden and drain kinds add the dataset to `scene.surfaces` (site.md) |
| `recording.start` | `{ contact, name?, date?, facilitator?, purpose?, notes?, keep_names?, notice? }` | tv, dev, guide | Starts recording the session (#521, #522): the start snapshot and a timed log in the app's data folder, never the table's (recording.md). The name defaults to the table's name and the date. Answers `{ recording }` and sends `session.changed`, whose `session.recording` the controller shows as a red dot. Names visitors typed are left out unless `keep_names` (#530). `contact` (who is responsible and how to reach them) and `notice` come from this computer's host details (`recording.host`, #839) when the request leaves them out; a contact is required, so with none set it is refused; phones are always asked first, and `consent: false` is refused; `notice` is the organiser's own words for them. One at a time |
| `recording.chapter` | `{ title? }` | tv, dev, guide | Marks a chapter at this moment |
| `recording.stop` | `{}` | tv, dev, guide | Stops and keeps the recording; answers `{ recording }` (its catalogue). It is finished but not yet wrapped up |
| `recording.wrapup` | `{ id, name?, notes?, tags?, chapters?, discard? }` | tv, dev, guide | Saves the wrap-up of a stopped recording (notes, tags, chapters renamed or removed), or deletes it with `discard: true` |
| `recording.consent` | `{ join }` | phone | A phone's answer to the recording notice (#530). `join: true` keeps what it sends from now on; `join: false` (Just watch) gives up its seat, answers `{ watching: true }`, and it changes nothing. Until a phone answers, its changes are refused and nothing from it is logged |
| `recording.list`, `recording.status` | `{}` | tv, dev, guide | Every recording kept on this computer, newest first; the one running now |
| `recording.host` | `{ set?: { contact, notice } }` | tv, dev, guide | This computer's host details (#839): who is responsible for its recordings and how to reach them, and the organiser's own words for the phones' notice. Kept beside the recordings, never in a table. Their home is Settings › This computer › Recording; `set` is for a browser, which has no Settings window. Answers `{ host }`, null before any are set |
| `phones.release` | `{ slot? }` | tv, dev | Lets one phone go, or every phone without `slot` (the end of a round). Its connection is closed with "the operator ended this phone's turn" and its slot is free at once |
| `phones.log` | `{}` | tv, dev | `{ log }`: what the phones did this session, oldest first, at most 2000 entries `{ at, slot, avatar, name, what, … }` where `what` is joined, left, released, turned on, turned off, set (a dragged slider is one entry), pressed or drew |
| `layer.publish` | `{ layer, values }` | table, dev | Merges into `shared`, broadcasts |
| `layer.clock` | `{ layer, value, rate? }` | table, dev | Moves the layer's play head (#373): its `clock` becomes `{ value, rate, at }`, where `value` is in the units of the layer's `clock` time control, `rate` is how many of those a second it moves (0 or left out when it stands still, at most 10000) and `at` is the host's time in milliseconds since 1970. Broadcast with the layer's state and cleared when the layer goes off. A view's time now is `value + rate × (now − at) / 1000`, with `now` from the welcome's `time` |
| `layer.health` | `{ layer, status, reason?, retry_in? }` | table, dev | How a layer that is on is doing (#259). `status` is `retrying` or `failed` (with `reason` in words, and for `retrying` the seconds to the next try) or `running`. Kept as the layer's `health` (absent while it runs) and broadcast; ignored while it is off. Returns `{ incident }` when trouble starts or ends, which goes to the operator log |
| `layer.retry` | `{ layer }` | tv, dev | Retry for a layer in trouble: the table starts it again now (event `layer.retry { layer }`) |
| `tool.input` | `{ layer, tool, geometry }` | all | Checked, then forwarded to the table |
| `engine.*` | see engine.md | table, tv, dev | Kernel streams |
| `calibration.get` | none | table, tv, dev | Returns `{ projector }`, the saved projector calibration or null (see model.md) |
| `calibration.set` | `{ projector }` | table, tv, dev | Saves it to the site's `calibration.json` (null clears it) and broadcasts `calibration` |
| `calibration.mode` | `{ active }` | table, tv, dev | Asks the table to open or close its calibration tool |
| `calibration.state` | `{ open, index, count, label, status, problem, placed, needed, done, solved, showModel, preview, planKey, plan? }` | table, tv, dev | The table's calibration tool says where it is, broadcast for the controllers' panel (#594, model.md) |
| `calibration.command` | `{ action, dx?, dy?, index?, u?, v? }` | table, tv, dev | A press on a controller's calibration panel, broadcast for the table's tool. `action` is `sync`, `back`, `next`, `skip`, `select`, `nudge`, `model`, `save`, `flat` or `pick` (a tap on the plan, `u` and `v` its fractions, #934) |
| `layer.create` | `{ layer, id?, at?, place? }` | tv, dev | Adds a layer to the library (`layer` as site.json has one: `package`, `data`, `settings`, `card`, `sound`...) and places it at `at` (a place, below; left out, the controller's list). Refused when the package is not in the catalogue or the site lacks a dataset it needs. Returns `{ id }` |
| `layer.update` | `{ layer, patch }` | tv, dev | Merges `patch` into the layer (`null` removes a key). It changes everywhere the layer is used. A setting that belongs to the analysis the layer draws (`settings` in analyses.json) goes to that data's `analysis.settings` instead (made when the layer draws none yet), as it does on `layer.create` |
| `layer.remove` | `{ layer, everywhere? }` | tv, dev | Takes a layer out of the library and every place. Refused while it is in two or more places unless `everywhere` |
| `layer.duplicate` | `{ layer, at? }` | tv, dev | A separate copy named "<name> copy", placed right after the original (or at `at`). Returns `{ id }` |
| `group.make` | `{ kind, members, id?, at?, card?, settings?, places? }` | tv, dev | Makes a set, reveal or slideshow of the named layers or groups, in the place of the first one. With `places: "keep"` the members stay where they are and the group goes to `at`, or into the library only without one. Returns `{ id }` |
| `group.update` | `{ group, settings?, card?, members? }` | tv, dev | Merges its settings and card. `members` (`[{ ref, place? }]`) replaces its members, in order |
| `group.convert` | `{ group, kind }` | tv, dev | Turns a set into a slideshow and back, keeping its members (a reveal holds 1 or 2) |
| `group.ungroup` | `{ group }` | tv, dev | Puts its members where it was and removes it |
| `group.move` | `{ ref, from?, to, reuse? }` | tv, dev | Moves a layer or group from one place to another. With `reuse`, it stays where it was too: the same item in two places, so an edit changes both |
| `group.separate` | `{ ref, at }` | tv, dev | Makes the item at that place a copy of its own, so editing it no longer changes the others. Returns `{ id }` |
| `group.remove` | `{ group, everywhere?, members? }` | tv, dev | Removes a group with the members only it uses, or with `members: "keep"` only the group (its members stay in the library). Refused while it is in two or more places unless `everywhere` |
| `group.duplicate` | `{ group, at? }` | tv, dev | A deep copy (its members copied too), placed right after the original. Returns `{ id }` |
| `place.set` | `{ at, patch }` | tv, dev | The settings of one place: a member's `on`, `opacity`, `volume`, `seconds`, `transition`, `transition_s`, `then`, `time` and `switchable`; a controller entry's `labels`, `side` and `hidden` |
| `place.remove` | `{ ref, at }` | tv, dev | Takes the item out of that place only; it stays in the library |
| `label.update` | `{ name, side?, rename?, order? }` | tv, dev | Changes a label's side (`null` clears it), name or `order` (its place among the labels, from 0). A label is made by naming it in a controller entry's `labels` (`place.set`) |
| `data.update` | `{ data, patch }` | tv, dev | Merges `patch` into a dataset: `name`, `credit`, `licence`, and `analysis.settings` for an analysis (`null` removes a key). Refused for any other key and when the result is not a valid dataset. Every layer drawing it follows at once |
| `data.remove` | `{ name }` | tv, dev | Takes a dataset out of the table (#52): removes it from site.json `data`, the file stays in the site folder. Refused while any layer reads it, naming those layers. Surfaces get `site.changed` |
| `palette.set` | `{ palette }` | tv, dev | Saves the table's palette (`{ set?, slots? }`, site.md; `null` removes it). Surfaces get `palette.changed { palette }`, and the site's `palette` follows it; layers drawn by blocks recolour at once |
| `feed.set` | `{ name, feed }` | tv, dev | Adds or changes a dataset from a web feed in `site.json` `feeds` (#820, #822; site.md, "Feeds"); `feed: null` takes it out. `name` is lowercase letters, digits and dashes, and not a dataset from a file. Every surface gets `site.changed` with `feeds_only: true`: the editor takes it in place, the others start again. The host fetches a new feed within 30 s, or at once with `POST /api/feeds/<name>/refresh` |
| `feed.venues` | `{ name, venues: [{ name, aliases?, lon, lat }] }` | tv, dev | Writes the feed's venue list to `data/<name>-venues.csv` and sets its `venues` (#825), replacing the list. Every surface gets `site.changed` with `feeds_only: true` |
| `site.table` | `{ name?, timezone?, branding?: { title?, logo?, welcome? }, table?: { front?, ribbons?: { top?, bottom?, left?, right? } } }` | tv, dev | Changes the table settings that are not its place (see "Settings" below). A field left out stays, `null` clears an optional one. `name` 1 to 60 characters, `timezone` an IANA zone such as `Europe/Stockholm`, `title` up to 80, `welcome` up to 160, `logo` a picture inside the site folder. `table.front` is `top`, `bottom`, `left` or `right`; each ribbon side is `"off"`, `"auto"` or `{ "cm": 2..40 }`, and `null` puts it back to the automatic choice (#62, #78). Every surface gets `site.settings`, and `site.changed` with `table_only: true` when `table` changed, which the editor takes in place. Moving or resizing goes through `POST /api/site/place` |
| `site.sources` | `{}` | table, tv, dev | Which outside sources (Sources manager, #41) this table's layers use: `{ sources: [{ source, layers: [{ id, name }] }] }`, read from the layer controls that name a source (`"sources"` in layer.json) |
| `history.list` | `{}` | table, tv, dev | The table's revision history (see "Revision history" below): `{ revisions, head, can_undo, can_redo }`, newest first |
| `history.get` | `{ revision }` | table, tv, dev | A kept revision's site.json and the one before it (#395): `{ revision, before, after }`, `before` null for the first. The editor's Version history says from them what the change did |
| `history.undo` | `{}` | tv, dev | Puts back the version of site.json before the current one, whoever made the change. Answers like `history.list` |
| `history.redo` | `{}` | tv, dev | Puts back the version undo last took away. A new change drops what could be redone |
| `history.restore` | `{ revision }` | tv, dev | Brings back any kept revision as a new revision on top, so nothing is lost |
| `save.state` | `{}` | table, tv, dev | AutoSave (#931): `{ autosave, unsaved, saved_at?, saved? }`. `saved` is the kept revision that matches the save point, for Version history to mark |
| `save.autosave` | `{ on }` | tv, dev | Turns AutoSave off (the table as it is now becomes the save point) or on (which saves, as Word does). Answers like `save.state` |
| `save.now` | `{}` | tv, dev | Save: with AutoSave off, the table as it is now becomes the save point |
| `save.discard` | `{}` | tv, dev | With AutoSave off: puts site.json back to the save point as one revision ("Discarded the unsaved changes") that `history.undo` takes back. Data files added since go to `.mrstudio/discarded/<time>/`, and an undo or restore that names them puts them back. Answers like `save.state` with `discarded: { moved, folder? }` |
| `layer.step` | `{ layer, to }` | all | Moves a layer that is on through its own steps: `"next"`, `"previous"`, `"first"`, `"all"` (every step out) or a step number |
| `layer.play` | `{ layer, playing }` | all | Plays or pauses a layer's own steps; the host moves them on |
| `layer.steps` | `{ layer, count, titles? }` | table, dev | A layer that is on says how many steps of its own it has (at most 64), with a name for each. 0 removes them |
| `group.activate` | `{ group, active }` | table, tv, dev, phone | Opens or closes a group (see Groups play). Phones as for `layer.activate` |
| `group.step` | `{ group, to }` | all | Moves a slideshow: `"next"` (the shown layer's own steps first), `"previous"`, `"first"`, `"skip"` (the next member, whatever own steps are left) or a member number |
| `group.play` | `{ group, playing }` | all | Plays or pauses a slideshow on its timer |
| `group.switch` | `{ group, ref, on }` | tv, dev, phone | Turns a set's supporting member on or off live. The main layer stays; phones only for a `switchable` place |
| `group.set` | `{ group, settings }` | table, tv, dev | Changes a reveal's live settings (the lens size, the line's position), for this session only |

In every `layer.*` and `tool.input` request, `layer` is the layer's id; in every `group.*` request, `group` is the group's id.
A place (`at`, `from`, `to`) is `{ in: "top" | "base" | "at_rest" | <group id>, index? }`; `index` left out is the end of that list.
The editing requests (`layer.create` to `label.update`) change `site.json` (docs/authoring-model.md), check it, save it as one revision, and then the session plays the new model; they fail without changing anything if it cannot be saved. Groups that are open stay open, at the same step.
The same requests edit a table that is not open, from the command line (#1143): `mrstudio table edit <table folder> --request '{ "method": "layer.update", "params": { … } }'`, or one request or a list of them on standard input. Several are one change: all of them or none. They are read and made by the same code (`mrs_site::model::request`), the result is checked by the rules that open the table (a problem the table already had does not stop the change, a new one does), and only the keys that changed are rewritten. `--dry-run` checks without writing, `--json` answers `{ ok, written, changed, answers: [{ method, summary, id?, places? }], summary, problems, version }` (a dry run adds `site`, the table as it would be written), and status 1 means nothing was written. The command line takes one request more, `table.set` `{ set }`, for the table's own settings by their site.json key (`{ "branding": { "title": … } }`): an object merges into the old one a level deep (`null` inside removes that part), anything else replaces, `null` removes the key; never `format`, `id`, the layers, the groups or where they sit. The editor changes those settings through the requests that hold them while a table is open. `mrstudio table show <table folder> [--json]` lists the data, layers and groups with where each sits, and `mrstudio table methods` the requests. An app that has the table open takes the change in as it does any change made outside it, named in Version history by the note the command leaves.
`layer.set` and `layer.activate` change the running session only, so a slider moved on the TV or a phone is not written to the site.

Events:

| Event | Payload |
| --- | --- |
| `state.layer` | `{ layer, state: LayerState }` after any change to a layer |
| `state.group` | `{ group, state: GroupState }` after any change to a group (opened, stepped, a member switched) |
| `state.scene` | `{ scene, layers, groups, top, base, at_rest, labels, library }` after an edit: the new arrangement and every layer's and group's state |
| `state.participants` | `{ participants }` |
| `layer.action` | `{ layer, action, from, participant?, words? }` |
| `catalog.changed` | `{ manifest }` after an edit made or changed a layer drawn by blocks (`layer.create`, `layer.update`): its manifest, with the recipe the runtime draws under `recipe` |
| `catalog.removed` | `{ id }` after an edit took a layer drawn by blocks out of the library |
| `palette.changed` | `{ palette }` after `palette.set` |
| `tool.input` | `{ layer, tool, geometry, from, participant? }` |
| `phone.switched` | `{ layer, active, participant? }` after a phone turned a layer on or off; `participant` is `{ slot, colour, avatar, mood, name }` |
| `calibration` | `{ projector }` after a calibration was saved or cleared |
| `calibration.mode` | `{ active }` |
| `calibration.state` | as the request: the table's calibration tool, for the controllers' panel |
| `calibration.command` | as the request: a press on a controller's calibration panel |
| `site.changed` | `{ site: SiteInfo }` after data was imported, or an undo or outside edit changed more than the live keys: the scene is re-baked and the engine and twin already use it. Replace `state.site`; layers that read site data at start need a reload |
| `history.changed` | `{ revision, head, stepped, can_undo, can_redo }` after every change to site.json, from any writer. `stepped` is true for undo and redo. `revision.surface` is the surface that made it, so an editor can say "changed by someone else" |
| `save.changed` | `{ autosave, unsaved, saved_at?, saved? }` after every change to site.json and every `save.*` request (#931) |
| `site.problem` | `{ message, revision }`: site.json was changed outside MR Studio and does not load. The table keeps what it shows; undo puts the last good version back |
| `site.tv`, `site.display` | `{ tv }`, `{ display }` after those settings changed |
| `site.settings` | `{ name, timezone, branding }` after `site.table`, or an undo or outside edit of those keys. The controller starts again to show the new title and welcome line |

### The session changing

`table.intro {}` is sent to every surface after `layers.reset` (#446). The projected table (`/table`) plays its opening on it, the one `table.intro` in site.json picks: the place building itself (`"build"`, the default), the layers at rest fading in one after another (`"fade"`) or the zoom in from the surroundings (`"zoom"`); see present.md, Opening. The table also plays it once when it starts; switching layers never does. `/table?intro=0` leaves it out, for scripted screenshots. The idle reset sends it too (#604), after `table.curtain { ms }` (#775): the screens close a dark curtain over `ms` milliseconds (700), and the host puts the table back once it has closed. The controller and joined phones follow the opening's timing from these two events (present.md, Opening).

`session.changed {session}` is sent to every surface when the session's details change after the welcome, such as the join address when the host links to or loses a phone relay (#89). Surfaces showing the QR code redraw it.

### Languages (#80)

`session.language` is the language the visitors' screens speak now, one of the site's `branding.languages` (English when it lists none). `session.language { language }` switches it, from the controller (`tv`), the editor (`dev`) or the guide; the host sends `session.changed` to every surface. The controller and the phones start again in the new language; the table only redraws its ribbons. A phone may keep a language of its own (the SV / EN buttons in its header, kept in the phone's browser): it no longer follows the controller. A phone turned away at the door speaks its own choice, else its browser's language.

`session.performance` is whether the table and the controller show the frame meter (#262, Frame budget), false when a session starts. `session.performance { on }` switches it, from the editor or the controller, and the host sends `session.changed`.

`session.tables` is how many views draw the table and run its layers now (`table` and `dev` surfaces, #412). Layers publish their legend and live values only from such a view, so with none the controller says "Open the table to see live values here." The host sends `session.changed` when it changes. `session.phones_paused` is true while the operator has paused the phones (#335). `session.recording` is the recording running now, or null (#522).

`session.input {}` tells the host someone is at a screen (#604): every surface sends it on a touch, click, key or wheel, at most every 5 s. It answers `{}` and holds off the idle reset (present.md, Attract), as does any change a person makes from a controller, the editor, a phone or the guide. From the table only this counts, because the table's layers send requests of their own.

`session.sound` is whether the table plays sound, true when the session starts (#282). `session.sound { on }` switches it, from the controller (the **Sound** button under Map controls), the editor or the guide, and the host sends `session.changed`. While it is false the table plays nothing: no voice beds (layer.md, Sound voices) and no sounds on points; what follows the sound on the map carries on.

`session.ribbon` is the layer whose ribbon the table shows, or null for Auto (the layer turned on last that has ribbon panels), null when the session starts (#231). `session.ribbon { layer }` sets it, from the controller (the **Ribbon** button under Map controls, shown when more than one open layer has ribbon panels), the dev page or the guide; the layer must be on the table. The host sends `session.changed`. The controller sets it back to null when that layer closes (present.md, Ribbon).

`session.page` is the controller page a guide pinned, by its id in `tv.pages`, or null to let the pages follow the table (#677, dashboard.md). `session.page { page }` sets it, from the controller (`tv`), the editor (`dev`) or the guide's phone; the page must be one of the site's. The host sends `session.changed`, and Reset and the idle reset set it back to null.

### The guide's phone (#98)

A guide leading a group runs a slideshow from a phone of their own, with presenter notes in hand.

- A slideshow step may carry `notes` (plain text, blank lines or new lines start a paragraph). They are in the step in `site.json` and in the broadcast state, but only the guide's phone and the editor show them: never the table, the TV or the visitors' phones.
- The guide joins with the `guide` role and the **guide code**, six digits made when the session starts and different from the visitors' code. Only the TV and the editor (`tv`, `dev`) can ask for it: `session.guide {}` → `{ code, url }`, where `url` is `<join base>/guide?g=<code>` when phones can join and `null` otherwise. The editor shows it with a QR code under a slideshow's slides.
- A guide takes no participant slot and no colour. It can do what the controller's buttons do: turn layers on and off, step them and set their controls (`layer.activate`, `layer.step`, `layer.set`, `layers.reset`). It cannot edit the scene, use the engine, calibrate, or read the table's sources and history. Through the relay (#89) a guide joins like a phone, with its own code.

### Running unattended (#79)

A table in an exhibition runs all day with nobody at the computer.

- **Engine.** The engine thread looks after itself. If it panics, or its GPU device is lost,
  a new engine starts with the same scene. After a GPU failure it runs on the CPU until the
  table is started again. Every surface gets `engine.restarted { message, backend }`: the
  streams are gone, so the table and the controller reload. The incident goes to the
  operator log.
- **Requests.** A request that fails inside the host (#507) costs that request only. The
  surface gets `ok: false` with "Something went wrong inside MR Studio: '<method>' could not be
  handled. The table carries on.", the incident goes to the operator log, and the next request
  is handled as before: the host's locks do not poison. `Hub::inject_fault` makes the next
  request fail this way, for tests.
- **Windows.** Each table and controller sends `{ t: 'alive', window, fps, worst_ms, layers }`
  every 2 s. `window` is the label the desktop app gave it, as `window.__MRS_WINDOW__`, or the
  role (`table`, `tv`) in a browser. Phones' and the editor's beats are ignored. `worst_ms` and
  `layers` are the frame budget (below).
- **Watchdog.** The app's watchdog (apps/studio/src-tauri/src/watchdog.rs) checks every 2 s:
  - A window silent for 8 s is reloaded by navigation (a new or reloaded window gets 30 s to
    load first), which works even when the page's
    script has stopped. After two reloads that did not help, every window is opened again. When the windows need that again within ten minutes, the fault is not theirs, and the table itself is started again (#507).
  - A server that stopped by itself is started again and presented again.
  - At the nightly restart time (`nightly_restart` in studio.json, "03:00"), a presented
    table is started anew.
- **Operator log.** `operator-YYYY-MM-DD.log` in the app's log folder, in local time. It
  records starts, presenting, stopping, recoveries, engine incidents and nightly restarts.
  90 days are kept. Displays and settings › Phones and startup has a button that shows it.
- **Start with the computer.** "Start with this computer and present the last table by
  itself" adds a login item: a LaunchAgent on macOS, a Run entry on Windows. The app starts
  with `--at-login` and presents the last table on the saved screens.

### Layers in trouble, and diagnostics (#259, #260)

A layer must never be silently missing from the table.

- **Health.** When a layer's `table()` throws, or a site dataset it uses cannot be read (the
  SDK's `readSiteData`, `loadSiteData` and `loadSiteField` report it through `onDataProblem`,
  after their own retries for a host that is restarting), the table's runtime sends
  `layer.health { status: 'retrying', reason, retry_in }` and starts the layer again after
  1 s, 2 s, 5 s, 15 s, then every minute while it is on. A dataset is pinned on the layers that
  need it (`needs`) or name it in a setting; otherwise on the one layer starting just then.
  Once a start reads everything, it sends `running` and the trouble ends. A layer whose code is
  not in the app is `failed` and waits.
- **Trouble the layer does not report itself (#510).** Three more cases end as `layer.health`,
  in the editor, on the controller and in Copy diagnostics:
  - A site layer whose code does not load (a syntax error in `dist/index.js`, another `api`, an
    id that does not match, no default export): `failed`, "its code could not be loaded: …",
    and the error is in the window errors. It waits for Retry or a rebuilt layer.
  - A layer whose handlers keep throwing: after 10 throws with no quiet spell of 2 s between
    them it is stopped and joins the retry schedule above, with "it kept failing while it
    ran: …". An occasional throw is logged and the layer runs on.
  - A `table()` that has not finished after 20 s: `failed`, "it has not finished starting after
    20 s", with Retry. The start is not cut short; when it finishes, the trouble is over.
- **The connection (#510).** A listener that throws does not keep an event or a field frame
  from the listeners after it; the error goes to the window errors. A request the host has
  not answered within 30 s fails with "the host did not answer '<method>' within 30 s"
  (`Connection.request(method, params, { timeoutMs })`; 0 waits for ever).
- **Where it shows.** The editor puts a red dot on the layer's row, with why in its tooltip,
  and a box with the reason and **Retry** at the top of its settings. The controller dims the
  layer's button and writes "Not available right now" under its name; it comes back by itself.
  The start and end of trouble go to the operator log.
- **Window errors.** Every surface sends uncaught errors, rejected promises and errors thrown
  by a layer's handlers as `{ t: 'error', message, stack, layer, window }`: the same error at
  most once a minute, 20 a minute in all. The host counts repeats, allows 30 a minute per
  window, keeps the last 200, and writes new ones to the app's log and (except phones') to the
  operator log.
- **Diagnostics.** `GET /api/diagnostics` is the host's report as JSON (`?format=text` for
  text): version, table and site format, the engine's backend and GPU, every layer with its
  state and trouble, the windows' last beats and frame rates, window errors and incidents. In
  the app, Help › Copy diagnostics (also in the editor's Help tab) adds the app's build stamp,
  the computer, the displays and which window is on each, and the last 500 lines of the app's
  log, shows it and copies it. Save diagnostics… writes it to a file; Open log folder shows the
  logs. Keys never pass through it, and anything in a log line that looks like a key or token
  is blanked.

### Frame budget (#262)

A table should draw 60 frames a second. Each table and controller measures itself
(packages/runtime/src/shared/perf.ts): frames per second, the longest frame of the last 10 s, the JS
heap where the browser says, and for each layer the milliseconds its own code takes per frame
(its frame callbacks and handlers, as the layer manager runs them, averaged over about 30
frames, with the worst of the last 10 s). The map library's drawing belongs to no layer, so it
shows in the frame time only.

- **On screen.** Ctrl+Shift+P shows or hides the frame meter in the top right of one table or
  controller window. View › Frame meter in the editor (and the View menu) shows it on all of them for the
  session (`session.performance { on }`, from the editor or the controller; off when a session
  starts; `session.changed` carries it).
- **In the editor.** `GET /api/performance` lists the windows' last beats with their budgets.
  The editor asks every 5 s; when the table draws below 54 frames a second (90 % of 60) on two
  checks in a row, the status bar says how fast it draws, and its tooltip names the costliest
  layer and suggests a lower Quality on the Display tab or turning that layer off. A click
  opens the Display tab.
- **In diagnostics.** Each window's line gives its worst frame, followed by its costliest
  layers and their milliseconds a frame.

### Settings: this computer or this table

Every setting has one home (#73):

| | App settings | Table settings |
| --- | --- | --- |
| Belongs to | This computer, every table on it | This table only |
| Stored in | The app's config folder (`displays.json`, colour, `sources.json` plus the OS keychain) | `site.json` and `calibration.json` in the table's folder |
| Holds | Screens (which display is the table, which the controller), colour correction, the projector calibration tools, updates, keys and outside sources (Sources manager), phones on the network, present on open | Name, place and size, time zone, the controller's title, logo and welcome line (`branding`), welcome loop and idle reset (`tv.attract_s`, `tv.idle_reset_s`), the controller's theme and About page (`tv`), display quality (`display`), palette, and which sources its layers use (`site.sources`, a read-only view of the app's Sources) |
| Opened from | *MR Studio > Settings…* on macOS, *File > Settings…* on Windows, Home's "Displays and settings" | The table's name at the top of the editor's layer list, or *File > Table settings…* |

A table copied to another computer brings its table settings and none of the app settings: that computer's screens and keys apply. A source a table uses but the computer lacks shows as missing in the Sources manager, never as a key in site.json. The controller page in the editor (#54) previews the title and welcome line; it edits the same `branding` fields, so there is one copy of them.

### Revision history

The host keeps every version of `site.json` (#72), whoever wrote it, in one list:

- **Who**: `by` is `editor` (a dev surface), `controller` (a tv surface), `import` (Add data, OpenStreetMap, elevation), `mcp` (the MCP server), `outside` (a text editor, `git pull`, any other program), `history` (a restore) or `start`.
- **A revision** is `{ rev, at, by, summary, keys, surface? }`: `rev` counts up and is never reused, `at` is Unix seconds, `summary` is one line in plain words ("Added Sun study", "Changed outside MR Studio: the palette"), `keys` are the top-level keys of site.json that changed.
- **Outside edits**: the host looks at `site.json` about once a second. A change it did not make becomes a revision and shows on every surface at once: the layers, layers drawn by blocks, palette and the `tv` and `display` settings change live (`state.scene`, `catalog.*`, `palette.changed`, `site.tv`, `site.display`); anything else re-bakes the ground and sends `site.changed`. A file that does not load is recorded too and reported with `site.problem`.
- **Naming an outside change**: a tool that writes site.json may first write `.mrstudio/next-change.json` in the site folder: `{ "by": "mcp", "summary": "Added trees", "at": <unix seconds> }`. The next outside change found within 30 seconds takes that name; the note is then deleted.
- **More than one writer** (#515): the app, `mrstudio dev`, the MCP server and a text editor may all save the same site.json. Every writer of MR Studio's writes the new file beside it and renames it over the old one (`mrs_site::files::replace`; temporary names carry the process id), so a reader sees the old file or the new one, never half; calibration.json and a format upgrade are written the same way. The host looks at a site.json that does not parse once more, 700 ms later, before it records it or reports `site.problem`: a file caught half way through another tool's write never becomes a revision. The MCP server refuses to write when the file is no longer what it read ("site.json was changed by MR Studio or someone else …"), so it never undoes a change the app saved in between; it reads again and makes the change again.
- **Undo and redo** walk the list and rewrite site.json; the running table follows as for an outside edit. A version that no longer loads (a layer package that is gone) is refused and site.json stays as it was.
- **A dragged slider** is one revision: the same change from the same surface within 3 seconds joins the revision before it.
- **Two editors**: each change is written as it arrives, so the later one wins; the other editor learns of it from `history.changed` with another `surface`.
- **AutoSave off** (#931): the table still changes live and site.json is still written, so a crash loses nothing. `.mrstudio/autosave.json` keeps the save point (site.json and mrstudio.version as they were, and the files under `data/`); no file means AutoSave is on. It belongs to this computer like the history. Publish to the repository refuses while there are unsaved changes; Update and taking the repository's version move the save point to it.
- **Where**: `.mrstudio/history/` in the site folder, one file per revision and `head.json`, the newest 200 kept. It belongs to this computer: it is left out of Save As, copies, exports and the site's repository. Only `site.json` is versioned, and that is enough for data too (#512): an import never writes over a file that holds something else. New data for `data/buildings.geojson` is saved beside it as `data/buildings.v2.geojson` (then `.v3`, and so on) and site.json names the new file, so an undo, a redo or a restored version names, and shows, the data of that moment. The same data brought in again reuses its file. The newest 3 earlier versions of a file are kept, never fewer than site.json names; `.mrstable` exports carry only the version in use. Media and sounds added under a name that is taken are saved as `name-2.ext`. An import whose result does not load changes nothing.

Rules:

- A surface applies a param change only when the host broadcasts it. Controls may show the value optimistically.
- The host clamps numbers to `min` and `max`, snaps to `step`, and rejects unknown controls and options.
- Events for one layer are delivered in order. A slow surface receives the latest state, not a backlog: field frames are dropped rather than queued, and a surface that falls behind on events gets one `resync`.
- Only `table` and `dev` surfaces may publish.
- `tool.input` geometry is GeoJSON in WGS84 and must match the tool's type: `Point` for `point`, `LineString` (2 or more positions) for `line`, `Polygon` (closed rings) for `polygon`, at most 256 positions in all. The host forwards only `type` and `coordinates`, with positions cut to `[lon, lat]`. Input for a layer that is off is refused. `from` is the sending surface; `participant` is `{ slot, colour, avatar, mood, name }` when it is a phone, so a layer can draw in the sender's colour without tracking participants.
- `resume` in `welcome` is given to phones only. Sent back in a later `hello` (with the code) it returns the phone to its slot; an unknown or expired token is an ordinary new join.
- `refused` can also arrive after `welcome`, when the same phone joins again with its token (a reload that beat the old connection's close, or a second tab). The older connection gets `refused` and is closed, and must not reconnect.
- The host accepts 20 requests per second from each phone, with bursts up to 20. Further requests are answered `ok: false` with `e: 'rate limited'` and have no effect. Other roles are not limited.
- The host pings every surface every 10 seconds and closes a connection it has not heard from for 30 seconds.
