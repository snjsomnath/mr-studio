# Changelog

Every merge to main that carries a release note becomes a version. The newest is first.
The app shows these notes, with their pictures, on Home when a newer version is out.
How notes are written: docs/RELEASING.md.

## 0.99.2 (2026-12-22)

### Fixes

#### A raster's slider shows as soon as it is ticked, as Clip from lowest or highest (#1211)

Ticking a slider for a layer under **Interaction** now shows it on the controller right away. Before, the controller kept the layer's card as it was first built, so a new slider only appeared after a restart, and the Chalmers road-noise layer looked as if Dig did nothing. Its two cuts are now called **Clip from lowest** and **Clip from highest**, in Look and in Interaction, so they read right for noise as well as for soil depth. **Glow along the cut** only shows once there is a cut.

#### Picking another look keeps your unit, legend, Dig and ramp (#1210)

In a layer's Look, moving from one look to another for the same data, such as **Smooth ramp** to **Bands** on a raster, started the look over: the ramp, **Middle**, **Unit**, **Legend name** and the clip went back to the look's own. They now stay. A look written for one kind of data (Signal, Soil depth, Groundwater) still brings its own colour scale, because that scale carries the meaning.

#### Legends with your own class edges read "< 45" and "≥ 70" (#1208)

With **Classes › My own**, the first and last rows of a legend showed the data's own lowest and highest values, such as `32.5 – 45 dB` and `70 – 72.5 dB` on a noise map, which read as limits nobody chose. They are now open-ended: `< 45 dB` … `≥ 70 dB`. Equal, quantile and natural classes still show the data's range, since their ends come from it.

## 0.99.1 (2026-12-22)

### Fixes

#### The MCP lists and restores a table's kept versions again (#1189)

The `history` tool said no versions were kept for every table, and going back to one failed. It read each kept version in a shape the app never writes. It now reads the app's own files, so `history` lists the versions the editor's History panel shows and can put one back.

#### Older tables keep moving when they name a retired place motion (#1190)

Gravity well, Orbiters, Constellations and Comet arcs left the place motions in 0.92. A table that still names one, in a saved setting or a choice on its own control, drew nothing when it was picked. Each now draws the motion that replaced it: Gravity well plays Cultural gravity, Orbiters plays Spiral galaxy, and Constellations and Comet arcs play Spokes.

## 0.99.0 (2026-12-22)

### New

#### Pictures are named as they come in, and a slideshow is one right-click away (#1199, #1200, #1201, #1202, #1203)

Add data now waits for each picture, video or sound with a preview and a name to change, and adds it only when you press Add to the library, one file after another. When the dialog closes, a note offers Show on the table, which makes a layer for each picture and dataset just added. Add data opened from New layer goes back to New layer, with what was just added marked. With several layers picked, the right-click menu and the side pane offer Make a slideshow, Make a layer set and Make a reveal in one step. The Library lists pictures, video and sound too, and anything there can be renamed (double-click or F2). The list of kinds in Add data fits inside the dialog.

![A picture waits in Add data with its name until it is added](docs/screenshots/1200-name-a-picture.jpg)

## 0.98.0 (2026-12-15)

### New

#### Web maps show their own legend, only for what is on the table (#1194)

A web map on the table (SGU's soils, Naturvårdsverket's land cover and road noise, SCB's areas, Stockholm's maps) now shows its legend on the controller, in the service's own colours and words. Only the rows for what is drawn inside the table are listed: the clay, sand and till under this campus, not every soil type in Sweden. The legend is kept with the map pictures, so it shows offline too. Aerial photos and ArcGIS maps have no legend.

### Fixes

#### OpenStreetMap is asked politely, one query at a time per computer (#1192)

Overpass banned a Mac that used MR Studio. The app, the `mrstudio` command line and the MCP servers each asked on their own, sometimes at the same time, and busy or refusing servers were asked again after 3 s. Now every MR Studio program on a computer takes turns, one query at a time. Answers are kept on disk for a week, so reopening a table or trying again asks nothing new. A server that is busy or refuses is left alone for 30 s, doubling each time, and the computer remembers that across restarts. A wrong query or a block is never asked again, and when every server asks us to wait, the fetch stops and says when to try again.

![Open data says when to try again instead of asking a server that asked us to wait](docs/screenshots/1192-overpass-wait.jpg)

#### The X-ray and the Reveal line show what lies under them on a calibrated table (#1196, #1197)

On a table with a projector calibration, the Magnifier's X-ray showed only a black circle and the Reveal line a black side: the dark cover that hides the map was drawn over the layers it reveals instead of under them. It now sits under them, so Under Chalmers' X-ray and Peel back the ground show the bedrock again.

Holding a layer button that cannot join the open layer, such as a slideshow, now says why under its name and leaves the open layer as it is, instead of opening the slideshow alone.

![The X-ray on a calibrated table, before and after](docs/screenshots/1196-xray-calibrated.png)

## 0.97.0 (2026-12-13)

### New

#### Phones on eduroam: a network check and TURN over port 443 (#1187)

A phone that can't reach the table now says what its network lets through, and `…/v1/?check` shows the same on any network without a table. Strict networks such as eduroam can block the usual relay port, so a new **Phone link through TURN** source in Settings, Sources and keys (a free Cloudflare TURN key) lets phones join over port 443 as well.

![The join page's network check](docs/screenshots/1187-network-check.jpg)

## 0.96.1 (2026-12-13)

### Fixes

#### Wind's panel fits any screen, and its dial speaks Swedish (#1181, #1182, #1183, #1184, #1185)

Wind's dashboard panel is now sized by the dashboard itself, as the built-in panels are, so it no longer cuts off "5 m/s" on a small screen such as the developer view. Screen readers hear Wind's compass dial in the visitor's language. A layer's saved legend can now carry the heading its rows sit under, as the editor already showed. The controller keeps every control of a tall open column reachable above the dashboard, now checked by a test.

![Wind's panel on the controller](docs/screenshots/1182-wind-panel.jpg)

## 0.96.0 (2026-12-13)

### New

#### Apple Pencil on the phones' map, and a Spotlight to point with (#1016, #1018)

On an iPad, an Apple Pencil now draws on the phones' map and fingers only move it, so a hand resting on the screen leaves no marks. Pressing harder draws a thicker line, on the tablet and on the table, and quick strokes stay smooth.

The new **Spotlight** layer lets a visitor or the host say "look here": the table dims and one circle stays lit, over whatever layer is open. Phones drag it with **Point here**, the host drags it on a small map on the controller or with the mouse on the table, and it fades away when nobody moves it. When a phone moves it, the light shows that phone's colour and animal for a moment. Add it from Insert › New layer.

![The Spotlight over the sun study](docs/screenshots/1018-spotlight.png)

## 0.95.4 (2026-12-13)

### Fixes

#### Claude says when the app is too old for a change (#1143)

When the MR Studio app on the computer is older than Claude's tools and does not know a change yet, Claude now says so and asks you to update the app, instead of passing on an error about an unknown request. The guide's troubleshooting page says what to do when Claude reports that the app is needed or too old.

### For developers

#### Licence checks use sha2 0.11

The licence file check (`crates/mrs-licence`) now builds on `sha2` 0.11.1 instead of 0.10.9 (Dependabot PR 1111, folded in). The hashes are the same, so licence files made before keep working.

## 0.95.3 (2026-12-13)

### Fixes

#### One set of table rules: the app's (#1143)

When Claude checks a table, whether it opens is now decided by MR Studio's own check and said in the app's words. The MCP server no longer keeps its own copy of those rules, which could drift from the app's. It still adds what only it knows: settings a layer does not have, files that are missing, data a layer needs, and whether the table is ready to present. On a computer without MR Studio it checks the shape of the file and says the app's rules were not asked.

## 0.95.2 (2026-12-13)

### Fixes

#### A built plan is saved by the app (#1143)

When Claude builds an experience plan, the layers, groups and places it works out are now made by MR Studio's own command line as one change, like every other edit. With this, every edit the MCP server makes to an existing table is made and checked by the app.

#### Table settings, services and feeds save through the app (#1143)

Changing a table's settings, adding a service and adding a data feed with Claude now go through MR Studio's own command line, like the layer edits: the app makes the change and checks the whole table before anything is written. `mrstudio table edit` takes a new request for this, `table.set`.

## 0.95.1 (2026-12-12)

### Fixes

#### Design look saves through the app (#1143)

A layer Claude draws with blocks (design look) is now saved and removed by MR Studio's own command line, like every other layer edit, so the app makes and checks the change. A layer saved again still replaces the old one whole. A legend given as label and colour only is now accepted: each row gets the id the app asks for, where before the app refused it.

## 0.95.0 (2026-12-12)

### New

#### The MCP server changes tables through the app (#1143)

Adding, changing, grouping, moving, duplicating, separating and removing a layer or group with Claude, and changing a dataset's name or settings, now go through MR Studio's own command line, so the change is made and checked by the same code as the editor instead of a second copy of the rules. Changing a table therefore needs MR Studio installed on the same computer; without it Claude still reads tables, explores and plans, and says the app is needed when asked to change one. Adding a service whose folder is not in the table yet is refused with what to do, instead of saving a table the app would not open.

## 0.94.0 (2026-12-12)

### New

#### Phones and tablets: full-screen layer pages, Show on the table, Leave, and a two-pane iPad (#1010, #1011, #1012, #1013, #1014, #1015)

A layer opens on a phone as its own full-screen page: back arrow, icon, name and switch at the top, the table's title, the name badge and the language switch only on the grid. A layer that is off has one big **Show on the table** button (or *Turned on from the controller* when phones may not switch), and its controls stay readable instead of greyed. The grid says what to do ("Tap a layer. It shows on the table."), the name badge has a pencil, the code screen shows the table's name and where to find the code, and **Leave the table** in the name sheet frees the seat at once. The iPhone SE fits: choices wrap instead of overlapping, the sketch's tools are icons with short names, the animals wrap and long descriptions end in **More**. On an iPad the layers are a list on the left beside the open layer, with its map and controls side by side in landscape.

![A phone's grid, a layer that is off, Sunlight on an iPhone SE, and an iPad in landscape](docs/screenshots/1010-phone-tablet.png)

#### Rename a table from Home, git tables included (#1048)

A table's card on Home has **Rename…** in its ⋯ menu and on right-click. Your own table gets the new name in its site.json, so the editor, the screens and a shared copy show it.

A table that follows a git repository is renamed on this computer only, for example "Chalmers (ECOM)" on the studio computer. Its site.json and its name in the repository stay as they are, so there is nothing to publish, and an Update keeps the name. The card shows **Published as "…"** under the new name, and the same window can go back to it. The operator window and the Dock or taskbar list use the name too. In the editor, a git table's **Place** tab says its name there is the published one.

![Rename on a git table's card: the new name on this computer, the published name under it](docs/screenshots/1048-rename.png)

#### A calibration that cannot be right is not kept, and the table no longer goes blank (#1135, #985)

On the studio PC the Lindholmen table showed only its border and glow after a calibration. The points were nearly all near the ground, so the fit matched them well but placed the projector about 41 km away with a 2° picture. The table cut the whole model away because it measured that distance in a straight line, not along the lens. It now measures along the lens, so even a fit like that shows the map.

The calibration panel now checks every fit. If the projector would be under the table, far away, have a picture under 10° wide or a lens shifted by more than two pictures, the panel says why. Save is then off and nothing is kept. The panel asks for points at different heights spread across the table. If a saved calibration cannot show the model at all, the table shows the flat map and the controller says so until it is calibrated again.

Data checks gained data contracts: a dataset's `expects` lists the columns a handover promises, with type, unit, range, allowed values, and ids that must be found in another dataset (rays `tx` against antennas `id`). `mrstudio validate` and `check_table` warn about every miss, with "did you mean" for a missing column. Every GeoJSON and CSV is also checked for columns that are empty in every row, measures written as text, repeated ids and dates that cannot be read.

![The calibration panel refusing a fit that cannot be a projector](docs/screenshots/1135-calibration-refused.png)

#### Edit a table from the command line (#1143)

`mrstudio table show` lists a table's data, layers and groups and where each sits, and `mrstudio table edit` makes the editor's own editing requests on a table folder: add, change, duplicate, move and remove layers and groups, place settings and labels. Several requests are one change, all or nothing. They are made by the same code as the editor and checked by the rules that open the table before anything is written, so an AI agent with a shell changes a table the same way the editor does. This is the first step of making the MCP server a thin wrapper over the command line.

#### A drawing's phases and its turn to colour play smoothly (#1150)

The plan layer, which draws the Lindholmen artwork, no longer repaints its whole drawing and sends it to the graphics card again on every frame of a phase growing in, a fade or the turn to colour. Each part of the drawing and its colour version now go to the graphics card once, and a frame only draws them again with their strength, the circle a phase grows inside and the glowing ring at its edge. Only the lines tracing in at the opening are still painted as they go. The table looks the same, a little crisper, and a phase growing in no longer stutters.

For layer authors, `ctx.map.addPictures` is the new block behind this: large pictures kept on the graphics card, placed, faded, cut to a circle or lit, with soft rings.

![A phase of the sample kit's plan growing in inside its glowing ring](docs/screenshots/1150-phase-growing.png)

## 0.93.0 (2026-12-12)

### New

#### A drawing and its magnifier fill the controller, and use a quarter of the memory (#1141, #1142)

A layer set with a drawing and a magnifier, such as the Lindholmen artwork, is now shown on the controller as a gallery. The controller shows what the table can't. With the magnifier off, the whole drawing fills the centre on black. With it on, the glass fills it instead, and visitors drag the glass itself to look around, so the small navigator beside it is gone. The steps, In lines / In colour and the Magnifier switch sit in one slim row under the picture. More settings and the legend stay out of this view.

The drawing also needs far less memory. Each phase is now pictured only over the part of the drawing it covers, the colour version is kept at the size the table draws it, and the controller keeps small copies. For Lindholmen the pictures went from 288 MB to 71 MB on the table and from 142 MB to 7 MB on the controller, and they are let go as soon as the artwork closes. The table looks the same.

![The drawing filling the controller, with the steps, the look and the Magnifier switch in one row under it](docs/screenshots/1141-gallery.png)

## 0.92.0 (2026-12-12)

### New

#### Place motions rethought: the original Cultural Gravity is back, plus eight cinematic ones (#1149)
![Cultural Gravity, Spotlight tour, Lights on at dusk and Ink bloom on the Lindholmen table](docs/screenshots/1149-place-motions.png)

The original Cultural Gravity from the Lindholmen table is back: each place gets a soft halo with wavy rings, sized by its weight, and a crowd streams in and falls into the places. With "Next shows the places, then starts it" on, it plays the original two steps. Eight new cinematic motions join it: **Spotlight tour**, **Shockwave reveal**, **Lights on at dusk**, **Fog lifts**, **Long exposure**, **Focus pull**, **Ink bloom** and **Heartbeat**.

Every place motion now needs only a list of points with a location, a value and, if you like, a label. Activity, flows and links tables are gone, and nothing is made up when they're missing. Constellations, Gravity well, Comet arcs and Orbiters were removed because they didn't make sense on the table.

### Fixes

#### The format 3 converter is gone (#1124)

Every table is on site format 4 now, so `mrstudio convert` and the format 3 reader behind it are removed. A table in an older format is still refused, and the message says to convert it once with MR Studio 0.88, the last version that converts.

## 0.91.1 (2026-12-12)

### Fixes

#### Starter packs name their data's credits, and work without the table's other files (#1075, #1076)

A starter pack is now made even when the computer lacks files the pack never reads, such as restricted data kept on one computer or a service's folder. The pack only needs the table's frame, buildings and streets, and says in a note how many other files were not there.

The pack's `README.md` has a new part, **Data and credits**: where the buildings and the streets came from, their licence and the credit to keep with anything made from them (for example "© OpenStreetMap contributors"). `pack.json` has the same under `data`. A file marked not to be shared is left out of the pack, and when the table does not say where a file came from, the README asks you to check before passing the pack on.

#### The MCP's legend follows the look, and the table check speaks up about poor data (#1113, #1116, #1117)

A legend worked out for a layer made through the MCP now lists only what the look draws: a look that keeps three kinds of building gets three rows, not every kind in the file, and a number ramp spans the drawn features. The reply names the rows and says how to give friendlier labels.

`mrstudio validate`, and so the MCP's check_table, now warn when most buildings have no height under a layer that works from heights (Sunlight, Wind, Isovist, Cool paths), when Stormwater is used with no soil map, and when most footprints fall off the table. The count of buildings without a height now counts the buildings on the table. check_table also notes files in `data/` that the table no longer uses.

Versions the MCP makes are now named by what changed: a new layer reads "Made the layer", every layer a change touched or removed is named, two changes that land in one version are both named, and data brought in with add_files is credited to the MCP instead of reading "Changed outside MR Studio".

#### Tighter checks behind the scenes (#1147)

Nothing on screen changes. The app's own windows (Home, Settings, Colour, Sources) are now checked for missing values before they ship, which caught one real case: creating a table from Home with no place chosen now says so instead of failing without a message. Names that nothing used were removed, CI now refuses new ones, and the architecture notes say which of the three back-end channels a new feature should use.

#### Calibrate pressed straight after Stop stays open (#1153)

When a controller stopped the projector calibration, the table announced the close a second time. Pressing **Calibrate** again straight away could meet that late message and shut the tool that had just opened, leaving the controller without its panel. The table now only announces a close made on the table itself (Esc, Save, Use flat table).

A **Stop calibrating** that the host refuses now says so on the controller's panel instead of doing nothing.

## 0.91.0 (2026-12-12)

### New

#### Claude saves only what the app opens (#1118, #1122)

The MCP server now asks MR Studio's own rules before it writes a table, with the new `mrstudio check` command, so a change the app would refuse is turned down with the app's reason and nothing is written. It used to check against its own copy of the rules, which had drifted: building an experience with a sun study for a set day saved a table the app would not open. That is fixed too, and the day and hour now go on the sun study's data. With an older MR Studio that has no `mrstudio check`, the server says it checked with its own rules only.

### Fixes

#### Claude's motion blocks are checked before they are saved (#1112)

A motion that points at a dataset instead of the look it moves is now refused, with the look it probably meant ("did you mean on: …"), because the table could not run it. Settings a place motion does not have, or a street network given as true instead of a dataset, are warned about with the settings it does take.

#### Claude uses the layers a table already has (#1114)

When Claude builds a guided tour into a table, it now uses the table's own sun study, sketch and trees instead of adding copies such as sunlight-2 next to them, and leaves what is already At rest as it is. Each step's words go on its slide. A copy is made only when a step needs settings the table's layer does not have, and Claude says so. Before building, Claude can show which layers it will use and which it will make.

#### Claude's fixes and suggestions work as written (#1115)

When the MCP server tells Claude how to fix something or suggests a feature, the call it gives now exists and takes those arguments. Before, it could name tools that were removed, a "button" setting instead of the card, or "pick another icon in the editor" when Claude can do that itself. After making a layer from your data, it no longer asks Claude to place a layer it already placed, and a one-colour look says it has no legend rows instead of claiming the data could not be read.

## 0.90.1 (2026-12-12)

### Fixes

#### Colour sliders drag smoothly again (#1139)

The sliders in **Settings › Colour** (colour, layer strength and controller size) follow the mouse again. Each step used to run on the app's main thread, which also delivers the mouse to every window, so the thumb stuck or let go while the screens were listed and the settings saved. That work, and every other slow step in the app's shell (opening Settings, making or copying a table, licences, updates), now runs in the background, and a test keeps new ones off the main thread. Adding a licence file from its dialog no longer risks hanging the app. Each slider now has its name above it and runs the width of the panel.

The dashboard's sliders on a Mac also stay under your finger while the table answers.

![Settings › Colour with full-width sliders](docs/screenshots/1139-colour-sliders.png)

## 0.90.0 (2026-12-11)

### New

#### A table from a git repository can update itself (#1137)

Choose **Update by itself on this computer** in a git table's ⋯ menu on Home, and that computer takes the repository's newest version when MR Studio starts and each time you press **Present**. Nobody needs to press Update on the studio computer any more. It only ever moves forward to the repository's version: a table that was changed on this computer is never updated over, and the card still asks what to keep. When the repository can't be reached, the show starts with what is here and the operator's notes say why. The choice is kept per computer, with the calibration, and is never published. An **Updates by itself** pill on the card shows it is on; press it to turn it off.

![A git table's Home card with the Updates by itself pill](docs/screenshots/1137-updates-by-itself.png)

## 0.89.1 (2026-12-11)

### Fixes

#### A small legend stays hidden where it should (#1126)

A legend made small to fit the controller (Legend: Small, or Auto on a long legend) stayed visible even where it was meant to be hidden. Inside a layer set it appeared a second time, beside the set's own legend. It now hides like any other legend.

#### A calibration keeps itself, even without Save (#1133)

Calibrating the projector no longer depends on pressing **Save**. Once enough points give a fit, MR Studio writes it to the table's `calibration.json` a moment after each move, and again when you stop calibrating. A table that reloads, such as after an Update from git, keeps its calibration. Opening the tool just to look changes nothing. The panel says "It is kept on this computer as you go."

![The calibration panel saying the fit is kept as you go](docs/screenshots/1133-calibration-kept.png)

#### The table comes back by itself when the graphics card drops it (#1136)

If the graphics card drops the table window's drawing, for example part way through a long slideshow of map slides, the table now loads itself again a second later and carries on where it was. It used to stay white. The controller and the host never stopped, so nothing else is lost. If it happens three times in ten minutes, the table stops reloading and the app's log says so. Map slides also let go of each downloaded map as soon as it is drawn, so they hold less graphics memory.

## 0.89.0 (2026-12-10)

### New

#### A layer set's layers switch on and off from the controller; drawings on black (#1126, #1127, #1129)

A layer set's card on the controller now lists its supporting layers, each with an on/off switch. A magnifier over a drawing (Lindholmen's Artwork) can start off (untick **Starts on** on its place) and come on when a visitor asks for it. While it is on, its glass takes the drawing's place on the controller, with its magnification under it. The magnifier's own Glass switch is gone, since the set's switch does the same job.

A Masterplan drawing can now darken the map behind it (**Darken the map behind it**, under More settings): at 1 the drawing shows on black, fading in as it opens, and its picture on the controller sits on black too, as the original Lindholmen artwork did. Lines or colour is now a main control on the controller, and a set's card shows its legend once. **Credit on the table** writes who made a drawing small in the table's front left corner, and **Play button for the phases** off leaves only Back and Next.

![A drawing with its magnifier switched on from the set's card](docs/screenshots/1126-set-magnifier.png)

## 0.88.1 (2026-12-08)

### For developers

#### Dependency updates, December 2026

MapLibre GL 6.21.0, Tauri's dialog plugin 2.9.0 and tauri-build 2.8.0, the Tauri command line 2.13.0, Vite 8.4.1, Playwright 1.65.2 and globals 17.15.0 (Dependabot PRs 1098, 1099, 1100 and 1102, folded into one). The `windows` 0.101 and `windows-sys` 0.101 updates (PRs 1101 and 1103) are left out: Tauri, wry and wgpu still build on `windows` 0.62 and `windows-sys` 0.61, so a newer version for MR Studio's own Windows calls would only add a second copy of these large crates to the Windows build. They move when Tauri does. Dependabot now proposes updates once a month, in at most two grouped PRs per kind (minor and patch together, majors together).

## 0.88.0 (2026-12-08)

### New

#### Analyses say what known data they need (#1027)

Sunlight, Wind, Stormwater, Cool paths and Isovist now say which known data about the place they need before they can run: building footprints with heights, terrain, trees, streets, walkways or water. New layer greys an analysis out until the table has what it needs, and says what is missing ("Needs building heights", "Needs terrain"). A 3D model of the site counts as building heights. Bringing in known data re-runs the analyses that read it, and the import's report names them. Streets are now one kind of known data called `streets`: tables, layers and the OpenStreetMap fetch no longer call them `roads`, and `mrstudio convert` renames a table's `roads` to `streets`.

For layer authors: `layer.json` names known data in `needs` (`{ "streets": [] }`) and the analysis it draws in `analysis`; `requires.data` and `requires.kernels` are gone. The analyses and their needs are one list, `crates/mrs-site/analyses.json`, which the app, `GET /api/analyses` and the MCP server's layer list read.

![New layer with Sunlight, Cool paths and Stormwater greyed out, each saying what the table lacks](docs/screenshots/1027-analysis-needs.jpg)

#### Buildings: today and Buildings: 2035, and Add data fills the library (#1027)

Buildings, terrain, trees and water now live in the table's library as known data, like streets and walkways. Each kind can have more than one version, such as Buildings today and Buildings 2035, and the table uses one of them at a time. Add data offers to keep what the table has and add the new file as another version. Building and tree heights can come from a column, from storeys (3 m each), or from one height for all.

Add data now only fills the library. It never makes a layer, and New layer makes one from what is there. You can choose several files at once, and each one is checked and added in turn.

Data can be marked to stay on this computer. It is then left out of an exported or shared table, a recording's export and a publish to git. Visitor data, such as the field walk's spots, can be kept for one visit only, and it clears when the table goes back to rest.

For tables and layer authors: `scene.buildings`, `scene.terrain`, `scene.trees` and `scene.water` no longer hold files. They are `data` entries with `known`, plus `height`, `crs` and `cells`. A top-level `known` picks the version in use. `scene` keeps only how they are baked (`extrude`, `crown_radius_m`, `flatten_buildings`). `mrstudio convert` moves them. Data entries also gain `variant`, `local` and `keep`. `POST /api/data/import` takes `variant`, and `GET /api/media` marks known data, its versions and local data.

Removes: the colouring step of Add data, and with it "Add and show on the table" for plan drawings, videos and rasters. Use New layer instead.

![Add data with two files: the table has buildings already, and this file is kept as another version called 2035](docs/screenshots/1027-known-versions.jpg)

#### One Format pane for every layer (#1030)

Every layer now has the same six tabs on the right: Data, Look, Motion, Sound, Interaction and Card. The tab you pick stays picked as you go from layer to layer. The builder's own tab bar and its Button tab are gone: a layer drawn by blocks shows its data, look and motion in those same tabs, and every button's name, words, icon, credit and guide's notes are on the Card tab. Groups have Settings, Members and Card. A dataset has Source, Columns, Credit and Used by. A label (pick it in the Table tab) has Name, Side and Order. An item inside a group shows its "In this reveal" or "In this slideshow" strip on top, and a button with no label shows its side in an "On the controller" strip. More settings folds are gone.

Sunlight, Wind, Stormwater, Cool paths and Isovist are no longer special panels. What they work out is data in the Library, under **Worked out by the table**, with its own settings (the date and hour, the wind speed, the rain), what it needs, and the layers that draw it. Two layers drawing the same sunlight share its date. Analyses the table cannot work out yet are greyed in the Library, with what they need. Undoing a change to that data no longer reloads the editor.

For tables and tools: an analysis's settings live in `data.<id>.analysis.settings` and are refused on a layer; `layer.create` and `layer.update` move them there. The host has a new `data.update` request, `label.update` takes `order`, and `library.data` is in the session state. `layer.json` controls say their tab with `tab`. The MCP server's `edit_layer` gains action `data`.

![The Sunlight analysis's settings in the Format pane, with the Library's Worked out by the table section](docs/screenshots/1030-format-pane.jpg)

#### Everything on the projector goes through the calibration (#1042)

The projected table now has one output stage, so nothing reaches the projector without the calibrated warp. Before, each drawing decided for itself: the strips in the margins, the "Reconnecting…" notice and Present's closing curtain were never warped, the sun's path only followed the ground, and the calibrated opening zoom scaled the picture after the warp, so it slid off the model. Through a calibration only three things show. What layers draw is draped on the model through the projector. The margins (ribbons, glow, the opening's border light, notices) are carried onto the table top as one sheet, so a ribbon lands square and at its size however the projector is placed. The calibration tool's cross stays in projector pixels, because it is what measures the warp. The opening zoom now happens inside the picture, before the warp. A calibrated table whose model view cannot start stays dark rather than project the flat map. A new test renders the table through a deliberately extreme warp and fails if any drawing skips it.

For layer authors: `ctx.map.addElement` and the SDK's `canvasSurface` are gone. Draw with `addDrawing`, `addSprites`, `addStrokes`, `addCanvas` (or `mapSurface` on it) or `ctx.model`. Anything a layer appends to the page itself never shows on the projected table. The rules are in docs/contracts/output.md.

![A test table through a steep, turned projector: each coloured marker, drawn a different way, lands on the model where the calibration puts it, and the join strip in the margin is keystoned to sit square on the table](docs/screenshots/1042-output-stage.jpg)

#### A short card for the feature a visitor taps (#1045)

Tapping a building (or any feature of a layer with Tap to read) now opens a short card on the controller instead of a list of values. In the layer's **Interaction** tab, **Read big, in its colour** puts one column in a badge beside the name, in the colour the feature has on the table, such as an energy class as a big **E** in its class colour. **Compare** beside a number draws a strip from the lowest to the highest on the table, with the middle marked, and says "Higher than 72 % of the 289 others on the table". Several yes/no columns can read as one fact, such as the kinds of ventilation a building has ("FTX + Exhaust"). The card is picked on the table alone, with no list beside it. It slides in on each new pick, and years read as years (1997, not 1,997). The table itself stays free of words. Nothing in this is about energy: any dataset layer can have a card.

For layer authors: an entity set has `headline` (`{ column, label?, unit?, colour? }`), and a fact may have `compare: true` or `flags` (docs/contracts/layer.md). In a layer drawn by blocks, `tap-info` takes `headline`, and the host colours it with the look it is tapped `on`.

![The EPC card on the controller: a big E in its colour, kWh per m² on a strip, year built and heated area](docs/screenshots/1045-epc-card.jpg)

#### New tables start at 1 : 1 250, and files can be dropped anywhere (#1079, #1080)

New table offers 1 : 1 250 beside 1 : 500, 1 : 1 000, 1 : 2 000 and 1 : 5 000, and starts there: a 100 × 60 cm table shows 1 250 × 750 m. The MCP server's `create_site` uses the same scale when none is given.

Files dragged from Finder or Explorer now come in wherever they land. A file dropped after the others joins the Data step's list, so a 3D model added late is kept. Files dropped on a row such as Buildings or 3D model go into that row. Files dropped anywhere else in the editor go to the library. Text boxes no longer autocorrect, so "epc" stays "epc". The controller and the table take the first click even when their window is not in front. Isovist no longer shows visitors setup notes about Street View keys or sources (the controller in the editor still shows them), and it says "1 building". The legend note reads "Energy classes: the legend does not fit on the controller", and no longer shows for a few pixels of overflow.

![New table starting at 1 : 1 250, the scale picked among the others](docs/screenshots/1080-scale-1250.jpg)

#### A tidier ribbon, map life that follows the style, and calmer controller cards (#1082, #1084, #1085, #1086, #1087, #1088, #1089, #1090, #1091, #1092)

The ribbon tabs now run Home, Data, Insert, Design, Present, View, Help. Insert has a **Quick add** group: one click for your data, a question the table works out, map life, or something for visitors. Help is in three groups: Learn, With Claude and Get help. View has the phone, the windows and the frame meter. The Mac's View, Window and Help menus list the same things, and there is a Settings gear in the title bar. **New table › Cancel** takes you back to where you came from. Calibrating asks you to present first.

Sliders in the Format pane follow your drag smoothly again. Street glow, Building lights and Street life now take the table style's colours, and its Lines, Glow and Pace. Controller pages have **Layer buttons**, which open and close layers on the table from the controller, and the Controller pages guide now goes step by step with pictures.

On the controller, a reveal is one card. Its layers sit inside it as short rows, and one legend follows each layer's own legend setting. A click on the map in the editor pins the reveal's glass instead of leaving the reveal. Sunlight's card fits the screen without scrolling: a card's picture shrinks before anything scrolls. A Field walk sound is recorded smaller and keeps sending through a slow connection or a table reset. Small fixes: Table › Sound's sliders line up at 100 %, and the Card tab is greyed out for layers in At rest and Base.

![The Help tab in three groups, and Sunlight's controller card fitting the screen](docs/screenshots/1084-ribbon-review.jpg)

#### New layers go where you are, arrive finished, and several layers change at once (#1033)

Building a table takes far fewer actions. A new layer goes right after the row picked in the Table tree, under the same label and on the same rail, as a new slide goes after the one picked in PowerPoint; New layer's foot says where. Tick several cards in New layer and *Add N layers* makes them all, in the order ticked. New layers arrive finished: named as the library names their data, a new set named after its main layer, the Isovist playing its own sounds, and Wind and Stormwater playing the table's wind or rain sound when it has one. By data starts on the column that tells the most (energy classes before an id), judged by the values, so it works for column names in any language. Pictures fill the table and turn to match it by default.

Pick several layers and the Format pane shows the settings they share and their credit, source and description: a field whose values differ says *Mixed*, and a change sets all of them in one undo. **Copy look** and **Paste look** (Home › Clipboard, Ctrl+Shift+C / V) carry one layer's look onto others, the parts that apply.

For the MCP server: `edit_layer` adds `after` (an item to follow, taking its labels) and, for `set`, `layers` (more ids changed the same way in one call). The host's `layer.create` takes `like`, and `layer.update` takes `layers`.

![New layer with two questions ticked, Add 2 layers, and its foot saying the layers go after Wind, under Simulations](docs/screenshots/journey-insert-where-you-are.jpg)

#### New layers land where you meant, and a dropped 3D model opens by itself (#1033)

Four rough edges from the Chalmers re-walk on the redesigned editor:

- A 3D model dropped with the other files in the guide's Data step opens in its 3D model row once they are in, instead of asking for the same file again.
- Click a rail's heading in the Table tree (Left, Right, or an empty rail) to put the next new layer at its end, or a label to put it under that label. A layer picked inside a set now puts the new one after the set, not into it.
- Several layers made in one trip take their neighbour's rail but not its label, so a slideshow made from them starts without a stranger's label.
- Sound › Plays › A sound file starts on the file named for the layer (wind.mp3 for Wind, rain.mp3 for Stormwater, following their values), or one sharing a word with its name.

`layer.create` takes `side` and `like_labels`; the MCP's `after` on a set's member means after the set.

#### SGU soil, soil depth, groundwater and wells as built-in maps (#1095)

The Web map layer offers four maps from the Geological Survey of Sweden, next to the Lantmäteriet ones: **Soil types**, **Soil depth**, **Groundwater aquifers** and **Wells**. SGU's data is open, so they need no key or login, and "© SGU" is shown with them.

![SGU soil types, soil depth, groundwater aquifers and wells around Chalmers](docs/screenshots/1095-sgu-maps.png)

#### New table starts from your physical table, and the guide's Data step takes every file in one drop

**New table** now asks for the physical table first: the sizes of your own tables come first, then 100 × 60 cm and other usual sizes, **Other size…**, or **No table yet**. The table is a fact, so nothing else on the page changes it. Find the place by an address or a place name (or paste coordinates or a map link, as before); the place found names the table until you type a name. Then pick a scale, or drag the frame's corner on the map: the ground follows and is shown in words ("Shows 1 000 × 600 m of ground at 1 : 1 000"), and the table stays as it is. Turn, 3D-printing tiles and the analysis detail are folded away. Name and place in the guide works the same way.

In the guide's **Data** step, **Bring all your files at once** takes every file together and sorts each by what it holds: areas with heights are buildings, lines with a road type are streets, walking paths or both, points with a species column are trees, a GeoTIFF named for heights is the ground, pictures and sounds go to the library, and anything unsure is data of its own, never known data by default. Each row has a menu to change the guess or leave the file out, then one **Bring in** takes them all and says what came in; a refused file says why. File names are read in English, Swedish, Norwegian, Danish, German, Dutch and French.

The MCP server's `start_table` takes the physical table and a `scale`, and `add_files` takes many `files` at once and sorts them the same way.

![New table: your table first, then the place and the scale](https://raw.githubusercontent.com/snjsomnath/mr-studio/d05ecb7f72c58f618a66cc8e7af986e19f59e1a2/redesign1-new-table.jpg)

#### The table is the top row of the Table list

The table itself is now the first row of the Table list. Select it and its settings show in the Format pane, as a layer's do, in four tabs: **Place** (name, where it is, size, scale and time zone), **Room** (the side visitors stand at, the ribbons and the ambient glow), **Opening** (how it comes in, its music and length) and **Sound** (the table's mix). The Table size and place… dialog is gone. Design › Table has Place, Room, Opening and Table sound, which select the row at that tab, and so do the table's name above the list, File › Table settings and the readiness checks. Search finds them by "glow", "ribbon" or "opening".

The Sound tab gives the table's mix a home for the first time: how loud every layer plays, how loud At rest stays under an open layer, and whether At rest goes quiet while nobody uses the table. **No music** for the opening now saves; before, the table refused it.

![The table selected at the top of the Table list, its Room tab in the Format pane](docs/screenshots/table-row.jpg)

#### Table styles and a gallery of looks for each kind of data

Design › Table styles sets the look of the whole table in one click: Night, Ember, Harbour, Quiet or Bold, each a set of colours with its own line weight, glow, backdrop and pace. Variants beside the styles change one of those for the table (Lines Fine/Regular/Bold, Glow, Backdrop, Pace), and hovering a style shows it on the map before you pick it. Every layer's look follows the table style until you change a line width, glow or speed by hand; the Look tab then says "Changed by hand" and offers "Follow the table style again". Colours that carry a meaning, such as signal strength in dBm or energy classes A–G, stay as they are.

The Look tab now opens with a gallery of looks chosen for the kind of data, guessed from its name, units and columns: signal strength, coverage, coverage change, antennas, rays, soil depth, geology units, faults, wells and groundwater, as well as city data (streets, trees, water, footprints, flows) and plain numbers or categories. Hovering a look shows it on the map; a click keeps it. A new layer starts from the first look that fits its data. The looks live in the SDK (`LOOK_PRESETS`, `looksFor`, `guessDataKind`), and the MCP server's `save_blocks_layer` takes the same names (`"look": "signal"`, or `"auto"`).

For table authors: `site.json` `palette` takes `lines`, `glow`, `backdrop` and `pace` beside `set`; a look records the look it came from in `preset` and turns the table style off with `own_style: true`.

![Design › Table styles with Quiet picked and the Variants beside it; the Look tab shows the looks for antennas](docs/screenshots/table-styles.jpg)

#### A catalogue of 55 open web maps, built in (#1097)

**Insert › New layer** has a new **Web maps** section: 44 open maps from Lantmäteriet (via SLU), SGU, Naturvårdsverket, Skogsstyrelsen, Riksantikvarieämbetet, SCB, Havs- och vattenmyndigheten, Göteborgs Stad and Stockholms stad, grouped by theme (aerial photos, maps, terrain, water, soil and geology, nature, forest, heritage, population, streets). Each card says what the map tells you about a place and who made it, and shows a small picture of the map over your table. City maps show only for a table in that city, and a map with nothing at your table says so and goes to the end of the list. One pick adds a Web map layer named for the map, with its credit shown on the table. The Web map layer's **Map** picker lists the same maps by theme.

**Add data** offers the 11 feature services among them (population grid, statistical areas, traffic counts, cycle routes, street lights, EV charging, e-scooter parking and more): pick one and its features around the table come in as data, ready for any layer.

Every map was tested with a real request and kept only if it is worth having on a table and reads well from above: about 1,500 layers from 15 services were tried. A weekly check tells us when one stops answering.

![The Web maps section of New layer](docs/screenshots/1097-web-maps.png)

### Fixes

#### The controller shows a layer set as one card again, and other fixes from the port test (#1058, #1059, #1060, #1061, #1062, #1063, #1064, #1065, #1068)

A layer set (such as CFD Wind with the trees under it) is one card on the controller again: the main layer's hero and controls sit under the set's name, and the layers under it no longer get cards of their own with their own Close. Sets, slideshows and reveals keep their "How this works", and a set without an icon of its own wears its main layer's (slideshows show pictures, reveals the swipe). A layer drawn by blocks with no icon no longer shows a blank button.

Field Walk and an empty picture no longer turn the whole table black: only a picture, video or web map that shows something covers the map. Isovist has its Soundscape switch and volume on the controller again, on top of the Sound tab. Design › Table styles marks the style just picked, and saves it before the hover preview ends. The new-table guide no longer offers Movement (Mobility needs trip data no new table has), and Story adds its slides closed, inside the slideshow. The Mac test run gained a recorded Chalmers campus tutorial that shows each data file before it goes in, and its pointer now glides.

![The controller with CFD Wind Simulation open: one card, the wind dial and its controls, and the set's own How this works](docs/screenshots/1058-set-one-card.jpg)

#### Layers move into At rest in the Mac app, and without a drag too (#1066, #1067)

In the desktop app, dragging a row in the Table tree did nothing: the app's own file-drop handler took every drag before the editor saw it, so a layer could not be dragged into At rest (and on the Mac, files could not be dropped on the editor). The editor window now leaves drops to the page. The right-click menu also has Move to At rest, Move to Base and Move to the controller, so no drag is needed.

A layer no longer closes a second after an edit such as Motion › Pulse. The setup guide, once closed, kept redrawing on every change, and its Data step cleared the open layer, which sent the editor back to At rest. It now stops listening when it closes.

![Right-click on Isovist: Move to At rest and Move to Base under Move up and Move down](docs/screenshots/1067-move-to-at-rest.jpg)

#### Snap to buildings finds a 3D model that starts a quarter turn out (#1072)

Snap to buildings only tried small turns around the model's first guess, so a model that came in a quarter turn out (a printed model whose long side runs across the table, or a table turned after the model was placed) stayed 90° off at a low match. It now tries each quarter turn as well, and the Chalmers model snaps into place before the table is turned (51 % from 29 %, turned −93°). The footprints are filled without a canvas, so the fit is tested on its own.

![The 3D model step after Snap to buildings: the model turned −93° onto the footprints](docs/screenshots/1072-snap-quarter-turn.jpg)

#### Steadier first steps: scale, dropped files and New layer search (#1071, #1074)

Typing a scale digit by digit in New table no longer shrinks the table: 1:1250 typed into a 100 × 60 cm table keeps it 100 × 60 cm. Files dragged from Finder or Explorer onto Add data or the Library now come in as if chosen, and a dropped file no longer fails with "The object can not be found here" in the Mac app. When two dropped files could both be buildings, the plain one (buildings.geojson) or the one with heights wins whatever order they arrive in. A table name already in use says so and puts you back in the name box. New layer redraws when the library changes, and its search hides cards that do not match. Tap to read starts with the column the layer is coloured by and leaves out bookkeeping columns such as ids and versions. The wizard's footer buttons no longer cut their words.

![New layer filtered to the one card that matches "isovist"](docs/screenshots/1074-new-layer-search.jpg)

#### Every ribbon button checked; Help pages and their pictures brought up to date (#1082)

Every ribbon button was pressed, in a browser and in the Mac app. While presenting, the ribbon's **Present** button reads **Stop presenting**, as the title bar's does. **Pause phones** reads **Phones paused** while they are paused, and a pressed button now has an outline as well as a tint. **Operator mode** asks before it takes the editor away. When you leave operator mode, it only says the table stays on the screens if one is being presented. Settings, Home and the operator window open on the screen the editor is on. The editor opens again where you left it, at the same size. The rehearsal summary counts sets, reveals and slideshows. The "legend does not fit" note only shows when the legend is what makes the controller scroll.

The Help pages describe the editor as it is now: New table at 1 : 1 250, files dropped late joining the list, New layer's search, Tap to read's defaults, **File, Version history…**. Their pictures are retaken from the editor, with four new ones (New table, the one drop, New layer, Tap to read). `node scripts/docs-pictures.mjs <folder>` copies them in again from an e2e run with `E2E_SHOTS`.

![The Present tab with Show how it works pressed, and Quality and sounds open](docs/screenshots/382-screens-and-calibration.png)

## 0.87.0 (2026-12-05)

### New

#### Every layer says how it works (#1021, #1023, #1024)

An open layer on the controller shows **How this works** under its controls (or, with **Present, Show how it works** switched off, behind a button beside Close). It says what you are seeing, how it is worked out (Wind: a 2D lattice Boltzmann model; Stormwater: a real-time shallow-water model; Sunlight: shadows traced towards the sun; Cool paths: PET times metres walked) and the work it is built on, with DOI links, such as the CoolPaths study by Verma, Mumm and Carlow (2026). Phones show the same under the layer's controls. All of it is in Swedish too.

Any layer, a custom one too, gets its own words in the editor: the layer's Format pane has **How this works**, boxes of a heading and Markdown text with a live preview, and **Start from this layer's text** to reword a built-in layer for one table. A layer package adds `about.seeing`, `about.method` and `about.references` to say its own.

![Cool paths opened on the controller, with How this works under its controls](docs/screenshots/1021-how-this-works.png)

## 0.86.0 (2026-12-04)

### New

#### Phones show the layers as an app grid (#1006)

A visitor's phone shows the table's layers as icons, like a phone's home screen, instead of one long row per layer. They follow the controller's order and groups, and the map at rest sits under Background. A lit icon with a dot is on the table. Tapping an icon opens the layer's page, where its description and on/off switch are. The street map under a phone's drawing map is now faint and grey, so drawings stand out, and a Map button hides it. The editor's checks now flag two buttons with the same icon, since they look alike on the grid.

![The phone's layer grid in English and Swedish](docs/screenshots/1006-phone-grid.png)

#### Digging reads clearly: a glowing line at the dig depth, a grey rock scale and two legend boxes (#1019)

Visitors at the Chalmers table could not tell what they were peeling away when they dug into the soil. A raster look's glow along the cut is now a crisp line traced along the exact cut value, with a soft halo, and it moves as the Dig slider moves. A new `stone` ramp (grey, no hue) gives a second scale, such as the rock under the soil, colours that never read as part of the first. When a layer shows more than one scale, the controller puts each in a box of its own under its heading.

![Dig with the glowing line, the stone ramp and two legend boxes](docs/screenshots/1019-dig.png)

## 0.85.1 (2026-12-04)

### Fixes

#### Direction wedges always stop at walls (#1007)

![Wedges from points beside buildings, each stopping at the walls](docs/screenshots/wedges-stop-at-walls.png)

A points look's direction wedges now stop at the table's building walls whether or not the points also have rings, so a beam never passes through a building.

## 0.85.0 (2026-12-04)

### New

#### Wind and rain can be heard again (#998)

Wind and Stormwater each have a sound setting, as Street life does: pick a sound of the table's, such as the Chalmers demo's `wind.mp3` or `rain.mp3`, under More settings. It loops while the layer shows and fades out when it closes. A stronger wind plays louder, heavier rain plays louder, and no rain is silent. The controller's sound switch turns it off with every other sound.

![Rain sound in Stormwater's settings](docs/screenshots/998-rain-sound.png)

### Fixes

#### A table's own programs: no terminal window, they stop with the table, and a repository update asks first (#999)

On Windows, a table's service (such as the ECOM model) opened a terminal window. Closing that window made it come back. After the table closed, the program kept running and held the table's folder, so the folder couldn't be deleted. Services now start without a window, and closing the table stops everything they started. A table got from a repository is now asked about like a table from a file: **Run them** comes up once, and again whenever "Update from the repository" brings other programs.

## 0.84.1 (2026-12-04)

### Fixes

#### Rings, rays and paths land on the model under a projector (#1002)

![Top: before, flat over the model. Bottom: now, draped on the buildings](docs/screenshots/1002-drape-calibration.png)

With a projector calibration, what a custom layer draws (rings, rays, direction wedges, paths, points) is now draped on the model through the projector camera, like the base map. Before, it was placed on a flat ground plane, so on a slope like Chalmers it landed beside the buildings it should meet. Direction wedges now also stop at walls when the point's rings do.

#### The opening lands on the model through a projector calibration (#997)

On a calibrated table the opening's streets, buildings and trees are now drawn on the model through the projector's camera, as the layers are, so they build where the layers then appear, on roofs and slopes too. Before, they were drawn on one flat ground plane and landed beside the model on a hilly site or under a projector at an angle. The border's light follows the model's calibrated edge. The ambient glow also reads its colours from the right places on a calibrated table.

![Before and after on a test projector](docs/screenshots/997-opening-calibrated.jpg)

## 0.84.0 (2026-12-04)

### New

#### Warnings for miswritten columns and rasters that look wrong (#985)

Checking a table now catches two kinds of data mistake that used to pass without a word.

A custom layer that names a column its data does not have is warned about, with the nearest name: "the data has no column 'land_use' (did you mean 'use'?)". This covers colour, size, label, direction, time and sound columns, and sounds that are not in the table's sounds folder. Before, such a layer simply drew everything in one colour.

`mrstudio validate`, which Claude runs as **check_table**, also checks every GeoTIFF of values and every frame of a folder. It warns about one with no values on the table, one that covers less than half of it, one value everywhere, -9999 cells the file does not declare as nodata, and frames of one folder on far apart ranges, which usually means mixed units.

Help, under **Bring in your own data › What gets checked**, now lists every check in one table.

![The new warnings from mrstudio validate and check_table](docs/screenshots/985-data-checks.png)

### For developers

#### A table's own services work on computers with a web proxy (#993, #988)

On a computer with a web proxy set, such as a managed PC with `HTTP_PROXY`, the host sent its requests to the table's services through the proxy. The services then never became ready. It now talks to services on the same computer directly. A service elsewhere still goes through the proxy. The site contract also says what makes a copied backend travel well with a table: it stays inside its folder, keeps its data in `.data/` and caches in dot folders, lists every import, and names the tag it was copied from.

## 0.83.0 (2026-12-04)

### New

#### Waves, rays, directions and sound by area for custom layers (#979, #980, #981, #982, #983, #984)

Custom layers can now show things you can't see, such as radio signals, noise, light and sound. None of this adds a new kind of layer: each is an option on a look or motion you already know.

- **A stack of rasters.** Put a folder of GeoTIFFs, named in the order they play (`1_today.tif`, `2_upgrade.tif`), behind a Raster look and give it the **Time** motion. The table plays them on one colour scale and blends from one to the next. The controller's **When** names each one.
- **Stopped by buildings.** A **Pulse** on points can stop at walls, so each building casts a shadow. **Through walls** sets how much carries on behind it. A source on a roof starts at the roof's edge.
- **Direction.** A points look can draw a soft wedge along a bearing column (degrees from north). Width and length are fixed or come from columns, and `30,150,270` gives a mast with three sectors.
- **Cast rays.** Rays leave each point, or the mouse, and bounce off the buildings up to three times, fainter at each bounce. Aimed at a dataset of points, only the paths that reach one are kept.
- **Sound by area.** Give each kind of area (park, road, water) a sound. Moving the mouse or a finger over the table blends them by how much of each is around, with a ring that shows the mix.
- **Test data.** New layer also offers a **Field** (a GeoTIFF of decibels), **Sources** (with bearing, width and reach) and **Walkers**, so you can try all of this before you have data.

Claude, through the MCP server, knows the new options. Help, the site contract and the SDK blocks list describe them.

![Direction wedges and rings stopped by buildings, rays that bounce, two scenarios blending, and sound by area](docs/screenshots/phase-1-1-waves-rays-sound.png)

## 0.82.1 (2026-12-04)

### For developers

#### `mrstudio dev` with a relative table path makes a service's venv in the right folder (#975)

`mrstudio dev --site chalmers` made a table service's Python environment under a doubled path, and its install failed. The service folder is now made absolute before anything runs in it. The desktop app always used full paths, so tables opened there weren't affected.

## 0.82.0 (2026-12-04)

### New

#### Copy the join QR code into your slides (#963)

**Present › Phones…** now shows the visitors' QR code with its address and code, and two buttons: **Copy QR for slides** puts a picture on the clipboard, with the QR code, "Join from your phone", the table's name and the code to type, ready to paste into PowerPoint or Keynote. **Save as picture** keeps the same picture as a file.

The code is new each time the table starts, so make the picture on the day: it works until MR Studio closes or the table is opened again.

![Present › Phones… with the QR code and Copy QR for slides](docs/screenshots/963-phones-invite.png)

#### Services get their licence from Sources and keys, and energy layers play on one clock (#964, #966, #969, #970, #972, #973)

A table's own service, such as an energy optimiser, can now get a licence or key from **Settings › Sources and keys** when the table starts. Add it there as a **Licence or key**. The table only names it, so the key stays on the computer and never travels with the table. If it is missing, the service waits and says which key it needs.

In a custom layer with both a network of flows and a timeline, the two now share one Play and one When, so a roof lights up in the same hour that its power flows down the street.

Claude, through the MCP server, also gives better advice. It no longer offers a layer that only shares a few words with a step: energy flows are not Sunlight. It points a layer at data the table already has under a slightly different name instead of importing it again, warns when the app is older than the server, and no longer says that tap-to-read isn't drawn.

![A licence for a table's own service in Sources and keys](docs/screenshots/972-licence-or-key.png)

### Fixes

#### Clear dialogs, a tidy phone preview, and a rehearsal that keeps nothing (#959, #960, #961)

**Guide's phone**, **Record** and **Phones** no longer show a blurred ghost of the map and its field walk spots through them.

**View › Phone** fits its column again, as one phone frame beside the map, instead of spilling over the panel on the right.

Spots marked on the phone during **Rehearse** are taken back when the rehearsal finishes, as everything else a rehearsal changes is. To empty a real walk, open Field walk on the controller and press **Clear the walk**.

## 0.81.1 (2026-12-03)

### Fixes

#### Claude says when AutoSave is off, and the guides catch up with the last week (#944)

A change Claude makes to a table through the MCP server now says when AutoSave is off in the editor: the table changes at once, but stays Not saved until someone presses Save, and Discard would take it back. Reading a table says so too. Claude also knows that an Events layer sets the whole table's time and that a layer can grey out a control with the reason.

The guides now say how to calibrate from **Present › Calibrate**, what the Magnifier's **Glass** switch does, why Routes and Stops can be greyed out, and that Sunlight and Cool paths follow an Events layer's time.

## 0.81.0 (2026-12-03)

### New

#### AutoSave on or off, as in Word, and changes set aside on Update can be brought back (#931, #932)

The editor has an **AutoSave** switch at the left of its title bar. On, as before, every change is saved as you make it. Off, the table still changes on the projector and the controller while you work, but the status says **Not saved** until you press **Save** (Ctrl+S or ⌘S, or the button beside the switch). **File › Discard unsaved changes…** puts the table back to the version you saved. **Undo** brings the changes back, and data you added since then is kept in the table's discarded folder. Leaving the table asks **Save**, **Don't save** or **Cancel**. **Save As…** puts your changes in the new table and leaves the original as it was saved. Version history marks the saved version, and turning AutoSave back on saves. Nothing is held only in memory, so after a crash the table opens with its changes still marked Not saved.

For tables kept in a git repository, **Publish** sends only saved work. **Take the repository's, and set mine aside** now keeps your changes where MR Studio can find them: **Set-aside changes…** in the card's ⋯ menu lists them, with **Restore as a separate table**. **Go back to the repository's version…** in the same menu works when only this computer changed.

![AutoSave off in the title bar, and the saved version marked in Version history](docs/screenshots/931-932-autosave.png)

### Fixes

#### The empty "What's on" list no longer shows under other layers (#941)

With Events on a table, a small "What's on: Nothing on at this time" strip showed at the bottom of the controller under every other layer, and beside Sketch. It now shows only on the Events card, as it was meant to.

![Sunlight open on the controller with no What's on strip](docs/screenshots/941-whats-on-leak.png)

## 0.80.0 (2026-12-02)

### New

#### One table time: scrubbing events moves Sunlight and walkers too (#836)

When an Events layer is on, the moment at its play head becomes the table's time. Sunlight and Cool paths that are on move to the same day and hour, and stop playing their own day. Cultural gravity's walkers read their activity at that hour. The guide scrubs one strip on the controller and everything on the table moves together. A guide can still set Sunlight's hour by hand while the events stand still.

![Sunlight following a December weekend of events to Saturday 13:00](docs/screenshots/836-one-table-time.png)

## 0.79.0 (2026-12-02)

### New

#### Events load less, and phones can look ahead on their own (#921)

The Events layer is much lighter. The streets and buildings its effects move along are read once per table, keep only their shapes and are shared with the other layers. On Universeum's data that holds about 71 MB instead of 130 MB. The host keeps only what the table reads of a web feed (no pictures, page links or category details, and with a field match only those fields) and sends it gzipped to phones.

On a visitor's phone, What's on still follows the time the guide shows. It also offers **Tonight**, **This weekend** and **Next 7 days**, which list everything on then for that phone alone, while the table keeps its own time. The phone no longer shows a Play switch it can't use, long titles no longer push the page sideways, and items shown inside another layer (such as a slideshow's web maps) no longer get a row of their own.

![A phone listing the next 7 days on its own](docs/screenshots/921-phone-own-list.png)

#### Calibrate in one click, with your own points and the tallest building (#933, #934, #935)

**Present › Calibrate** starts calibrating straight away, presenting first if the map is not on the projector yet. In the app, **Screens and colour…** opens Settings › This computer directly, and the table's quality and sounds are under **Quality and sounds…**.

While calibrating, tap the plan wherever the table looks off to add a point of your own: near a building corner it snaps to it at the roof's height. The tallest building now always gets a point on its top.

![Your own point on the calibration plan](docs/screenshots/934-own-point.png)

![Present › Calibrate with the guide open](docs/screenshots/935-present-calibrate.png)

### Fixes

#### Claude gets clearer answers from MR Studio (#858)

When Claude builds a table and something is off, MR Studio now tells it exactly how to fix it, so it needs fewer tries. A mistyped layer, layer id, doc or look setting gets "Did you mean sunlight?". The table's checks name the call that fixes each one (for example the time zone or the welcome line), not a place in the editor. A look that could not be saved says "Not saved" and names the setting that was wrong, never "Saved". The main tools also describe what they return.

![What Claude reads back: did you mean, the fix for each check, and an honest refusal](docs/screenshots/858-mcp-hints.png)

## 0.78.0 (2026-12-02)

### New

#### Controls that can't do anything are greyed out, and the magnifier glass can be switched off (#926, #927)

Routes and Stops on Public transport used to look like they worked while doing nothing: they draw the table's own routes and stops, and a live Västtrafik feed sends only the vehicles. Now they grey out on the controller, the phones and in the editor, and say why. Any layer can do the same for its own controls.

The magnifier has a new **Glass** switch. Off hides the glass, the darkening and what it shows, while the layer it belongs to (such as the Lindholmen artwork) stays on. On again, it comes back where it was.

![Routes and Stops greyed out with the reason, and the Glass switch](docs/screenshots/926-927-routes-glass.png)

## 0.77.4 (2026-12-02)

### Fixes

#### Calibration offers every point where the tiles meet (#928)

On a tiled model, calibration now lists every point where four tiles meet, row by row from the top left, instead of a few that bunched up on the left of the table. Skip any you cannot see, such as one under a building. Saved calibrations open as they were.

![Calibration with every tile crossing on the plan](docs/screenshots/928-every-crossing.png)

## 0.77.3 (2026-12-02)

### Fixes

#### Lit windows and building outlines sit on the roofs (#922)

The lit windows and the building outlines used to sit right on the edge of each footprint, so on a physical model half of each line fell down the wall. The half left on the roof was thinner than a projector pixel and looked jagged. They now lie just inside the footprint, whole on the roof.

![Roof edges on a calibrated table before and after](docs/screenshots/922-roof-edges.png)

## 0.77.2 (2026-12-02)

### Fixes

#### Smoother building edges on the table (#922)

Thin lines on the table, such as building outlines and the warm glow along lit facades, no longer break into steps where the projector shows the table smaller than it was drawn. The graphics card now blends them down smoothly.

![Building edges on a calibrated table before and after](docs/screenshots/922-smooth-edges.png)

## 0.77.1 (2026-12-02)

### Fixes

#### The X-ray's layers underneath stay inside the glass when it moves fast (#915)

Moving the Magnifier's X-ray quickly made the layers underneath come apart from the glass and trail behind it. The glass was drawn as soon as the mouse moved, but the map drew what it reveals on its own next frame, a frame or more later. The layers now run before the map draws, and when a glass or a reveal line moved, the map draws at once in the same frame, so what it reveals stays under it at any speed. It replaces the map's own pending frame, so it costs no extra drawing.

![Fast circles with the X-ray, before (left) and after (right)](docs/screenshots/915-xray-drift.jpg)

## 0.77.0 (2026-12-02)

### New

#### Events on the controller: one Show choice, a strip to scrub, Close, and a lighter controller (#917, #918, #919)

Tested on Universeum, the Events controller was hard to read and slow. Shows and Pace are now one choice, **Show: Now · Tonight · This weekend · Next 7 days**. Now is live, and each stretch plays at a pace that fits it, so the table is never stuck in a quiet hour. The time strip is the scrubber: press and drag it, with a handle on the play head, and Next start sits beside the time. The map of every event this week is gone from the top, because the table only showed what was on at that moment, so What's on is the list. Every open layer has a **Close** button on the controller. Each event stays on the table for at least 10 seconds, so its effect plays out at a fast pace. A glow in its kind's colour sits under each effect, and the snow falls in a round patch. The controller's grey text is brighter.

The controller dropped from 60 to about 25 fps while Events played, because the layer sent its clock about 54 times a second and every update redrew the whole panel. The clock now goes out at most 5 times a second, the strip and What's on redraw only when they change, and only the table view publishes. Moving When, Play, Show or a pace no longer rebuilds the layer: on Universeum each of those froze the table for about 3.5 s while it worked out walking routes from every event again. Before, the editor's map or a dev view could publish too and make the time jump.

![The Events controller: Show, Play and the strip to scrub, with Close at the top right](docs/screenshots/917-events-controller.png)

## 0.76.2 (2026-12-01)

### Fixes

#### The opening builds the whole of a large table, with a finer border (#874)

On a large table like Universeum the opening stopped part way: it drew at most 6,000 streets, buildings and trees, and took the first ones in each file, so only part of the city ever built. It now keeps the longest streets, the largest buildings and an even spread of trees, so the whole table builds, and a file named twice (Universeum's roads are its walkways) is loaded once. The light round the table's border, and the streets, building edges, trees and sparks, are now sized in millimetres on the table, so the border is as fine on a 3.2 m table as on the 1 m Chalmers model instead of three times thicker.

![Universeum's opening before (top) and after (bottom), mid-build and just before the reveal](docs/screenshots/874-opening-compare.jpg)

## 0.76.1 (2026-12-01)

### Fixes

#### Building with Claude: one set of tool names (#863)

The MCP server no longer offers the old tool names behind `--legacy-tools`. The task tools are the only ones, plus the developer set behind `--developer`. `edit_layer` with action `describe` no longer needs a table.

## 0.76.0 (2026-12-01)

### Breaking changes

- The MR Studio AI server's tools have new names (start_table, edit_layer, add_files and the rest). A script that calls the old names needs --legacy-tools for this release; chatting with Claude needs no change. (#863, #855, #856, #857)

### New

#### Building with Claude: twelve tools instead of forty-two (#863, #855, #856, #857)

The MR Studio AI server now offers tools shaped like the jobs an author does:
- explore what is possible
- plan and build an experience
- start a table
- read it
- change a layer
- make a look from data
- bring files in
- change settings
- check it
- go back to an earlier version
- ask the MR Studio team for something

The list Claude reads before every conversation is about a third of the size it was, so answers start sooner and cost less. A new table can fetch its buildings from OpenStreetMap in the same step, and a look made from data goes straight onto the table. The tools for code layers and services are listed only for developers (`--developer`).

### Fixes

#### Building with Claude: the MR Studio skill (#861, #862, #857)

A new MR Studio skill teaches Claude how tables are designed:
- the three surfaces and the 2D table
- worked recipes for colouring areas, points and lines by a column
- the layer that answers common asks
- what to do when something cannot be built yet

In Claude Code, the `mr-studio` plugin installs the skill together with the MCP server. In Claude Desktop and claude.ai, upload the skill under Settings, Capabilities, Skills (docs/MCP.md says how).

When Claude checks a file before bringing it in, it now sees the file's columns and their values, so it can plan a look without changing the table. A set of 15 real tasks in `packages/mcp/eval` measures whether a change to the server or the skill helps.

## 0.75.1 (2026-12-01)

### Fixes

#### Building with Claude: honest plans, one current server (#852, #853, #865)

When Claude plans an experience with MR Studio's AI server, it no longer promises more than the table can do. Sun, wind and rain studies now list the site's buildings as something to add first, a step that needs new development is never written into the table, and a before-and-after swipe with nothing to compare is flagged instead of built empty. When a step mentions a time, a day or a building height, Claude is pointed at the matching setting.

`mrstudio validate` now fails when the scene names a layer that does not exist, as the editor's own check does. The server tells Claude when it is older than the MR Studio app on the same computer, the setup guides use `@mrstudio/mcp@latest` so `npx` stays current, and an installer built on your own computer now carries the `mrstudio` command line too. Answers are sent as compact JSON, about half the size.

## 0.75.0 (2026-12-01)

### New

#### Lines keep their real size on every table (#850)

Lines and marks on the table are now sized in millimetres of the physical table instead of screen pixels. On a big table such as Universeum (3.2 m) the building outlines, CoolPaths' walkways and routes, Mobility's trips, the tile grid and the other layers' lines were about three times thicker than on the 1 m Chalmers table, because a projector spreads the same pixels over any table. Now a line is as wide on a 3.2 m table as on a 1 m one, and Chalmers looks as before. The grid's and Map data's Line width controls keep their numbers; each step is half a millimetre on the table. Text keeps its size in pixels so it stays readable.

![The same 25 by 15 cm of a 1 m and a 3.2 m table, before and after](docs/screenshots/850-line-widths.png)

## 0.74.0 (2026-12-01)

### New

#### Data feeds: a table's data can come from a web address (#820)

Sources has a new kind, **Data feed**, for any web address that answers with data, such as an events list or a calendar, open or with a key. A table names its feeds under `feeds` in site.json, and MR Studio fetches each one through its source, page by page, every hour or as often as you set. It keeps the last good copy, so a table without internet still shows it, and a recorded session plays a feed back as it was. Layers read a feed by name like any dataset. A table opened on a computer without the feed's source says which source to add. This is the second piece of events on the table (#819).

![A Data feed in Sources, beside the other sources and the new Data feed card](docs/screenshots/820-data-feed.png)

#### Match a feed's fields to what the table shows (#822)

**Insert, Data feed** adds data from a web feed to the table: pick its source from Sources and keys, say where the feed is and how it pages, and fetch a sample. Then match its fields to the title, when it starts and ends (or a list of dates), where it is, its category and its link, with pickers. MR Studio guesses most of them, shows the first item as it reads it, and says how many have a place on the map. A custom layer shows a feed like a file of points, through time included. Pictures from feeds are never brought to the table. The MCP server does the same with `add_feed`. Fourth piece of events on the table (#819).

![Insert, Data feed: the fields of an events feed matched, with the first item as the table reads it](docs/screenshots/822-match-fields.png)

#### Times in your data read the same on every computer (#823)

A time in a data file or a feed is now read the same way on the Mac and on Windows, and a time without its own zone, such as `2026-12-05 19:00` or `lör 5 dec kl 19.30`, is read as that time at the table (its time zone in Table settings, summer time included) instead of the time zone of the computer showing it. Layers that appear through time read ISO dates, iCal times, day-first dates such as 05/12/2026 and 5.12.2026, Swedish and English month and day names, 19.30, kl 19 and 7pm, and Unix times. Text that isn't a time is no longer guessed at. This is the first piece of events on the table (#819).

#### Events on several days show each time they are on (#824)

An item in a data feed that runs on several dates, repeats by a calendar rule or has opening hours ("Tue–Sun 11–17", "mån–fre 10–18") now shows on the table once for each time it is on, from yesterday to two months ahead. A concert on two evenings is two, an exhibition open six days a week for three months is one for each open day, and a weekly 19:00 concert stays at 19:00 after the clocks change. The **Repeats** row in **Insert, Data feed** picks the field with the rule or hours. Fifth piece of events on the table (#819).

#### Feed items that only name a place get a spot on the map (#825)

Some event feeds say where an event is ("Ullevi", "Konserthuset") but give no coordinates. **Insert, Data feed** now lists those places under **Places**, with how many items name each one. Paste a position or a map link once for each place and press **Save the places**. The table keeps them in `data/<feed>-venues.csv` and from then on every item at that place shows on the map, also in later fetches. Matching ignores case, accents and punctuation and tries the address too. A position is never guessed. Sixth piece of events on the table (#819).

![Places in the Data feed dialog](docs/screenshots/825-places.png)

#### A feed's categories fold into a few coloured groups (#826)

**Insert, Data feed** has a new **Groups** section. Add a few groups such as Music & stage, Christmas or Sport & outdoors, give each a colour, and pick the group for each of the feed's own categories. Groups are tried from the top, and a group with a season (Christmas, 15 Nov to 6 Jan) only takes events on in that season, so a concert in March falls back to Music & stage. Events no group takes go to Other. On the table, points coloured by group use these colours, and later effects and filters use the groups too. Seventh piece of events on the table (#819).

![Groups in the Data feed dialog](docs/screenshots/826-groups.png)

#### Points at one spot move apart, with arrows back to it (#827)

Two concerts at the Concert Hall at the same hour no longer hide each other. A points look with **Space out at one spot** turned on moves points that are on at the same time and share a spot (or touch) evenly around it, each with a thin arrow from the true spot, which keeps a small white dot. When one ends, the other glides back. Each point keeps its side while it is on, so scrubbing through time doesn't shuffle them. Works on any points layer, with or without time. Eighth piece of events on the table (#819).

![Three events at one spot and two at another, spaced out with arrows](docs/screenshots/827-spread.png)

#### Events come up, start, run and wind down through time (#828)

A **Through time** motion can now take an **Ends** column as well as a start. Things that start and end, such as events, then show faintly an hour before they start, flash as they start, stay on, and wind down for 20 minutes after they end. Exhibitions and other items over a day sit at a calmer level so the evening's concerts stand out. **Shows** picks the stretch of time: tonight, this weekend, the next 7 days, the next hours, or dates. Scrubbing back and forth with **When** always gives the same picture at the same time. It works for a data feed and for a plain CSV with start and end alike. Ninth piece of events on the table (#819).

![Two concerts on and spaced out at 19:24, Lucia coming up, the exhibition calmer](docs/screenshots/828-evening.png)

#### Scrub events through an evening or a weekend on the controller (#829)

A layer of events with start and end times now has a time strip on the controller's **When**: a small chart of how many events are on each hour, coloured by group, with night shaded. Drag along it or tap it to jump, and press **Next start** to go to the next event's start. **Shows** picks tonight, this weekend or the next 7 days, and **Pace** plays it live or at 15 minutes, an hour or three hours a second, carrying on from where you jumped. Visitors' phones follow, the guide's phone scrubs, and a Present step can play a stretch at a pace. Tenth piece of events on the table (#819). Moving Sunlight and walkers with the same strip is #836.

![The time strip for a weekend, at Sunday morning](docs/screenshots/829-strip.png)

#### Event effects: concert light, paint, snow and Santa, a crowd wave, festoon lights, tour travellers (#830)

Place motions get a new family, **Event effects**: light cones that sweep out and catch the roofs, paint that swirls and fills the buildings, snow settling on roofs with elves, presents and Santa's sleigh, a crowd wave over the blocks with camera flashes, festoon lights along the streets with embers, and tour travellers lighting up the sights they pass. Each plays within a venue's reach and follows the layer's Time motion: a prelude while the event is coming up, a start moment, and a wind-down. **Each kind its own** gives every kind of event its own effect, picked per kind in the Motion tab, with a suggestion from the kind's name. They work on any points: without times each place plays them in turn. Twelfth piece of events on the table (#819).

![The six event effects on a small district](docs/screenshots/830-effects.png)

#### A feed's credit shows with any layer that uses it (#831)

A data feed now has a **Credit** and a **Licence** in **Insert, Data feed**, such as "Source: goteborg.com/Göteborg & Co". Whenever a layer showing that feed is on, the controller shows the credit under the layer's name and on its Credits page, without any setup in the layer. Credits stay with the layer and never go in About. Custom layers can now also read a feed by its name, as they read a file. Eleventh piece of events on the table (#819).

![The credit under the layer's name on the controller](docs/screenshots/831-credit.png)

#### What's on: a list on phones and the controller, and the count on the TV (#832)

A layer of things that start and end now lists **What's on** at the time the table shows, on visitors' phones and on the controller: what is on first, then what is coming up, with chips to show one kind or only free ones. A tap opens the details: when, where, what kind, a link to read more, and the source's credit (never photos). The TV shows **On now**, the count with its time, and **On now by kind**. Everything follows the guide's scrubbing. Works for any layer whose Time motion reads a start and an end. Thirteenth piece of events on the table (#819).

![On now and On now by kind on the TV](docs/screenshots/832-tv.png)

#### Göteborg & Co events, ready-made (#833)

**Settings, Sources and keys** now offers **Göteborg & Co events**, open and with no key. With it, **Insert, Data feed** fills in everything: the address, the pages, six groups (Music & stage, Art & exhibitions, Christmas in its season, Sport & outdoors, Markets & festivals, Sights & tours) and the credit "Source: goteborg.com/Göteborg & Co". **Insert, New custom layer** then lists the feed under **From a data feed**, and one click makes its Events layer: dots by group, spaced out where several share a spot, showing while each event is on through the next seven days, each group with its own effect, and What's on for phones and the TV. Photos from the feed are never fetched or shown. Fourteenth piece of events on the table (#819).

![The Data feed dialog with Göteborg & Co filled in](docs/screenshots/833-ready-made.png)

#### Events just off the table, at its edge (#834)

A points look can now show what is nearby but off the model: **Nearby, off the table** in the layer builder's Look (`edge_m` in site.json) brings points within that many metres to just inside the nearest edge, with a small arrow pointing their way, and What's on says how far off each one is ("300 m off the table"). The Göteborg & Co Events layer uses 500 m, so a concert at Draken shows at the edge of a Chalmers or Lindholmen table. Last piece of events on the table (#819).

![A Saturday evening of Göteborg & Co events on the table, one at the edge](docs/screenshots/834-saturday.png)

#### Event effects that look like the demo (#837)

The six event effects now follow the demo you approved. **Concert light** sweeps five beams in pink, cyan, purple and amber that light up the roofs they cross, and the venue strobes on the beat. **Paint and colour** sends loose strokes with fading trails through the streets while buildings fill from the bottom like poured paint, then wash away. **Snow and Santa** blows snow across the table and whitens the roofs unevenly, with presents on the snowiest roofs, elves in red hats circling, and a sleigh with reindeer leaving gold sparkles. **Crowd wave** rolls sharper rings and adds camera flashes. **Festoon lights** string warm bulbs along the real streets in a pool of light, with embers rising. **Tour travellers** walk a moving dashed route with long glowing tails.

![The six event effects on a small district](docs/screenshots/837-effects.png)

A table that reads Göteborg & Co events now works on any computer as it is. The studio PC no longer needs **Göteborg & Co events** added under **Settings, Sources and keys** before a shared or published table can show its events.

Göteborg & Co events now land in their real groups (Music & stage, Art & exhibitions and so on) instead of mostly **Other**. The feed's category names are read from where goteborg.com keeps them, and each event's venue name now shows in What's on.

#### Record this session moves to Present, and who is responsible is set once (#839)

**Present › Record** in the editor starts a recording. It opens the Record window: the form, then the time, chapters and **Stop recording**, then the wrap-up. **Present › Mark chapter** marks a moment while a recording runs. The operator window has the same **Record this session…**, so an exhibition computer records without the editor, and the guide's phone shows the time and a **Mark chapter** button. The Developer window no longer has a Record panel.

Who is responsible for recordings and the notice for phones now have one home: **File › Settings › This computer › Recording**. They are kept on this computer, never in a table, and every Record form shows them with **Change…**. Nothing is recorded until someone is named there.

![Present › Record with the Record window and the host details line](docs/screenshots/839-present-record.png)

#### Göteborg & Co events in one click (#840)

**Insert, New custom layer** now lists **Göteborg & Co events** under **From a data feed** even when the table has no feed yet. One click adds the feed and makes its Events layer, the same layer as before. There is no need to visit **Settings, Sources and keys** or **Data file** first. If the table already has the feed, the card uses it rather than adding it twice.

![New custom layer with the ready-made Göteborg & Co events card](docs/screenshots/840-one-click.png)

#### One way to bring data in (#841)

**Data file** on the **Insert** tab now has two tabs: **A file**, and **From a web address** for data that changes, such as an events list or a calendar. The separate **Data feed** button is gone from the ribbon. Searching for "Data feed" still finds it and opens the same tab. Feeds saved before work as they did.

![Add data with its From a web address tab](docs/screenshots/841-add-data-web.png)

#### A feed without times gets a plain layer (#842)

Under **New custom layer, From a data feed**, a feed whose items have times (a start, a list of dates or a repeat rule) still becomes an Events layer, with effects and What's on. Any other feed, such as a list of sensors, now starts as a plain layer of its points, which you style like a file of points. The MCP's `add_feed` offers the Events layer recipe on the same rule.

#### Fewer sliders on Through time for events (#843)

When **Through time** has an end column, the builder's Motion tab shows **Time from**, **Ends** and **Shows** up front. **Coming up**, **Winds down** and **Long-running** now wait behind **More**. **More** opens by itself when one of them has been changed from its default. Nothing about the layer itself changes.

![Through time with its fine-tuning behind More](docs/screenshots/843-more.png)

#### Phones and the guide's phone move to Present (#847)

The Present tab's new **Session** group has everything for running a session: **Record** and **Mark chapter**, then **Phones…** (the phones at the table, Let go, End the round and the session log), **Pause phones**, and **Guide's phone…** with its QR code and code. A slideshow's **Run it from the guide's phone…** opens that same window. The operator window has a Phones section with the guide's phone code and QR, and the guide's phone can pause the visitors' phones from the table. The Developer window no longer has a Phones panel.

![Present › Session with the Phones window](docs/screenshots/847-present-phones.png)

### Fixes

#### The full opening on PCs with Windows animations switched off (#808)

On a computer with Windows' Animation effects switched off, as many managed PCs have, the table opened with a plain fade instead of building itself, and the magnifier's light shimmer stayed off. That setting is for the computer's own desktop, so the table, the TV and the controller in the app now ignore it. If a table should open calmly, choose the fade opening under Design, Table size and place, Opening.

#### The About window opens in front, with its contents, on Windows (#810)

On Windows the About window opened behind MR Studio and stayed empty. It now opens in front of the window you opened it from and shows the version, the system and the open-source notices.

#### Start recording is always within reach on the Developer window (#811)

On a short Developer window the Record this session form ran past the bottom edge, and Start recording could not be reached. The side column now scrolls as a whole.

#### Getting a table from git shows how far it is (#812)

After Get the table, the dialog now shows what git is doing (asking the repository, downloading, unpacking, writing the files, the large files), a progress bar and how much has come in, so a big table no longer looks frozen. A slow download is no longer cut off after ten minutes. It stops only if the repository says nothing for two minutes.

#### Done after calibrating closes the window (#813)

The Calibration page's button is now **Done, close the tool**. It takes the tool off the table and closes the settings window, instead of leaving the window open.

#### Deleting a table on Windows says what to close (#814)

When a file in a table was still open, deleting the table on Windows failed with a raw error code. MR Studio now tries again for a few seconds. If a file is still in use, it says to close any File Explorer window or program using the table's files.

#### Choose the table in operator mode (#815)

The operator window, which Home's Open operator mode opens, now has a **Table** choice listing the tables on this computer. Pick one and it opens, without the PIN. If a table is on the screens, the new one replaces it, and it is the table the next start in operator mode presents.

#### A quicker opening, without the sun (#816)

The table's opening no longer ends with the sun sweeping across the table: it ends as the place is built and the chord rings. The music's near-silent start is trimmed by 2 seconds, so it is heard straight away, and the build starts on the same beat: the border light, the streets with the harp, the buildings, then the reveal, all as before but 5.5 s instead of 7.5 s at the normal length (short and long are shorter by the same share).

![The opening: border light, streets, buildings, reveal](docs/screenshots/816-opening-trimmed.png)

#### Calibration shows clean building outlines and a cursor you can see (#818)

Once six corners are placed, calibration now checks the fit with the buildings' outlines as clean lines on a dark table, with the current corner's building in yellow. Before, it showed a light shaded map that was hard to judge on a white model. The pointer and the cross are yellow with a dark edge, so they no longer disappear on the model.

#### Data feeds count in what a table keeps offline (#844)

**Kept for offline use** under the media library now includes the data feeds' last copies, beside map tiles, map pictures and service answers. **Clear** still leaves each feed's copy alone, so a table always has its events without internet. Feeds and services now write what they keep the same way, through one helper in the host.

### For developers

#### Readers for JSON, GeoJSON, CSV, iCal and schema.org events (#821)

The SDK reads a file or a feed's answer into rows whatever its format: JSON (the list it names, or the longest), GeoJSON, CSV, iCal calendars (.ics, with each time in its own zone and repeating events kept) and schema.org events in JSON-LD, the shape Visit Sweden and many venue sites publish. Nested values become dotted names such as `information.place`, so the next step, matching fields, can point at any of them. Third piece of events on the table (#819).

## 0.73.1 (2026-11-30)

### Fixes

#### MR Studio opens again on Windows (#806)

Since 0.69, MR Studio on Windows closed by itself a second or two after its window opened, once you had opened a table before. Filling the taskbar's list of recent tables freed the same memory twice. It now opens and stays open, and the recent tables still show in the taskbar. The build check now starts the app with a recent table and makes sure it stays running.

## 0.73.0 (2026-11-29)

### New

#### Colour rules, Show only when, Hide when empty and Linked in Controller pages (#788)

A panel's own rules can now be set in **Design › Controller pages…**, under the selected panel's settings, instead of only by asking Claude or editing the table file. **Colour** is none, one of the theme's colours, or **By rule**: choose a value from the layer, the colour below the first step, and each step's number and colour, such as green under 0.8, amber from 0.8 and red from 1. **Show only when** holds a panel back while a value is not more than, less than or equal to a number, and keeps its place. **Hide when empty** leaves a panel out while it has nothing to show. **Linked with the table** picks one of the layer's sets for a Bars, List, Donut or Chart panel. A rule Claude wrote that the fields can't show is kept and edited as JSON.

![A Bars panel's Rules: colour by rule in three steps, shown only while the load is above zero, linked with the buildings](docs/screenshots/788-panel-rules.png)

### Fixes

#### Add data waits for a slow OpenStreetMap instead of timing out (#794)

**Add data ▸ From OpenStreetMap** (and **Fetch everything from open data**) gave up when OpenStreetMap's servers were busy, although the same fetch from the command line came through in two or three minutes. The app window drops a request it has waited on for about a minute, so the fetch now runs on its own in MR Studio and the editor checks on it every 15 seconds. If a check is lost, the next one picks up the same fetch instead of asking OpenStreetMap again. While it waits, the dialog says how long it has been and what is being asked now: "Still asking OpenStreetMap, 1 min 20 s… part 1 of 2".

![Add data still asking OpenStreetMap after 50 s](docs/screenshots/794-still-asking.png)

#### OpenStreetMap is asked on the fastest mirror first, and a silent server is skipped (#803)

MR Studio now asks VK Maps' Overpass mirror first, then the main server overpass-api.de, then overpass.private.coffee. The OpenStreetMap wiki calls the main server overloaded and asks apps to use alternatives where possible. In a real test on the Chalmers campus table, VK Maps fetched each dataset in about 30 s, the main server took 90 to 110 s with retries, and private.coffee didn't answer at all. A server that doesn't answer is now left alone for the rest of the fetch, so a dead mirror costs one wait instead of one per try. The polite-client rules stay the same: small budgets, waiting for a free turn, and resting after "too many requests".

![Add data still asking OpenStreetMap after 50 s](docs/screenshots/794-still-asking.png)

## 0.72.1 (2026-11-29)

### Fixes

#### Settings shows the table's saved view, not "not calibrated" (#793)

A table brought from the old app keeps its calibration: the map view (centre, zoom and bearing) in `calibration.json`. Settings ▸ Calibration said "not calibrated" for it all the same, because it only looked at the projector's corners. Now a compact compass pill shows the saved view (north as it lies on the table, the bearing and the zoom), and the tab says the projector's corners can still be set on the table.

![Settings ▸ Calibration for a table with a saved view](docs/screenshots/793-calibration.jpg)

## 0.72.0 (2026-11-29)

### New

#### The opening moves with its music, on a lower chord (#790)

The opening now waits for its music. For its first moment the table stays dark while the music swells in, and a warm light traces the table's border instead, two sparks running round from the front to meet at the back. The streets start with the harp's first note and the build gathers speed with the harp, each note landing as the place fills in, so it no longer races ahead from the first note. The border breathes with the music, flares as the dark lifts and hands over to the ambient glow. The chord now waits until the place is whole (the dark lifts at 82% of the build instead of 72%) and is held for over two seconds before it rings away, about five seconds in all. The music is lower and warmer too: it moved down from D flat to A flat, voiced low and open with nothing above B flat, and the grand reveal now arrives by a cadence, a long swell on the chord before home that steps down into the home chord as the place is revealed. Bloom and Sunrise moved with it.

![The quiet start with the border light, the build gathering speed, and the reveal](docs/screenshots/790-opening-music.png)

### Fixes

#### Publish works when the repository ignores calibration, and a quiet "Signed in" pill (#748)

**Publish to the repository** stopped with git's "The following paths are ignored…" on a table whose repository leaves `calibration.json` and `.mrstudio` out in its .gitignore, as the site template does (Lindholmen on Chalmers GitLab). It now sends exactly the files the card lists, so it works with or without those lines, and **Take the repository's version** sets aside the same files. If the sending fails, nothing is left half-staged.

A card no longer shows **Sign in…** beside Publish just because the table changed: git's own sign-in is enough. When this computer keeps a token for the server, the card shows a quiet **Signed in to github.com** pill instead (press it to change or forget the token, with a warning first). With no token kept, **Sign in to …** is in the card's ⋯ menu; with one kept, **Sign in…** is never offered again, so a working token is not overwritten by mistake. A token the server no longer accepts shows **Replace the access token…**.

![A changed table's card: Publish, and the Signed in pill when a token is kept](docs/screenshots/748-signin-pill.png)

## 0.71.0 (2026-11-29)

### New

#### The opening ends with the sun, and every screen moves with it (#775)

After the place has built itself, the sun now sweeps across the table once: the buildings' shadows swing round from morning to evening under a warm light that crosses with the sun, then glide back to where they fall right now before the table settles at rest. The controller follows the table: its layer buttons go out as the table goes dark and come back, top to bottom, as the place is revealed, and joined phones pulse once with a warm light at that moment. Design › Table size and place has a new **Opening length**: short (about 6 seconds), normal (about 10) or long (about 15), and the music stretches with it so its big moment still lands as the dark lifts. Finally, the projector never flashes any more: the table is black from its very first frame when Present starts, a dark curtain closes softly before the idle reset or Reset replays the opening, and when Present stops every screen fades to black before it closes.

![The build, the reveal and four moments of the sun's sweep](docs/screenshots/775-opening-sun.png)

#### Sign in to a private GitHub or GitLab repository from Home (#780)

**Get a table from a git repository…** now has an **Access token** box for a private repository. The token is kept in this computer's keychain for that server (github.com, git.chalmers.se) and handed to git only for it, so it never lands in the table, its address or a log, and nobody has to set up git's own sign-in or paste tokens into addresses. A git table's card shows **Sign in…** when the repository asks for one, and **Signed in** to replace an expired token or forget it. Sign-in failures now say what to do.

The new Help guide **Keep a table on GitHub or GitLab** goes from no account to a table the studio computer follows, for GitHub and Chalmers GitLab side by side: a private repository (GitLab picks Internal by itself), the exact token boxes to tick for the author's and the studio computer, installing Git, and what each error means. **Share** by email stays the simple way.

![Get a table from a git repository, with the access token, and Sign in on a table's card](docs/screenshots/780-git-signin.png)

## 0.70.0 (2026-11-29)

### New

#### A recorded session plays back the same every time (#523)

Playing back a recording now runs on the recording's own time, so the sun, the next tram and every layer's play head show the moment being played rather than today. Layers that scatter things by chance (the wind's streaks, for one) are seeded by the session, so a replay starts the way the session did. While a session records, the projected table keeps a small picture of itself every 30 seconds and at each chapter, and the playback room shows the nearest one in a corner of the table (click to make it bigger). A layer that cannot be replayed the same, such as a live camera, can say `"replay": false`, and the room then shows the kept picture over the table with a note why.

![The playback room with a kept picture of the table in the corner](docs/screenshots/523-same-playback.png)

#### Recorded sessions look after the people in them (#530)

Phones are now always asked before they are recorded, and the notice says plainly what is kept, why, who sees it, for how long (one year), that results may be published for research without identifying anyone, how to change your mind, and who to contact. Starting a recording asks for that contact. On Home, **Participants…** removes everything one person sent when they ask, a recording past its year asks whether to delete it, keep it another year with a reason, or export it for research first, and **Export for research** makes an anonymised CSV and JSON. Exporting warns about data that is not to be shared and leaves field walk photos and sounds out unless you tick them.

![The phone's recording notice, removing a participant, and the export checks](docs/screenshots/530-recording-privacy.png)

#### Add a pictogram or a drawing right where it is used (#763)

A point look's marks now end with a **+** that adds a pictogram from an SVG file: it is checked against the drawings' safe list, kept in the table's `data/media/icons/` and picked straight away. In Controller pages, a Drawing panel chooses its file from the table's drawings, with a **+** beside it that adds one the same way. A file that cannot be used says why and is not copied. Plan drawings still come in through Add media.

![The + beside the point marks, and the Drawing panel's file choice with its +](docs/screenshots/763-add-drawings.png)

#### The opening has a grand reveal, with its own music (#784)

When Present starts, the table now plays music that rises with the build: a long swell and a harp run climbing faster and faster under the streets, then a full warm chord, a soft low boom and bells falling through a hall just as the dark lifts. It is made live, so there is no file to add and it always follows the build. Two other takes, **Bloom** (one chord struck at once, like a computer starting) and **Sunrise** (a hushed chord that opens into a bright one), are under Design › Table size and place › **Opening music**, with **Listen** to hear them there. The build itself has more flourish too: a spark of light at the tip of each street as it traces, a bright edge on each building as it lands, trees that pop in, and a warm wave of light running out from the middle at the reveal. It now lasts 7.5 seconds instead of 6, so the music has time to rise.

![The opening at the reveal: light sparks on the streets and the wave of light](docs/screenshots/784-opening-flourish.png)

#### Publish a table back to its git repository (#776)

A table got from a git repository now has **Publish to the repository** on its Home card once it is changed in the app. It lists the changed files, asks for a few words on what changed, and sends them with git's own sign-in, so no password passes through MR Studio. Calibration and the app's history on this computer are never sent.

It never mixes two versions. When the repository has something newer, Publish waits for Update. When both the repository and this computer changed the table, Home asks what to keep: yours as a separate table beside the repository's, or just the repository's (yours is set aside, not deleted). A repository this computer may only read says so plainly. Make a table on one computer and let the others press Update. **Share** by email stays the way to send a table without git.

![The Publish button on a table's card, the Publish dialog, and the choice when both changed](docs/screenshots/776-publish.jpg)

### Fixes

#### The Drawing panel shows a just-added drawing as chosen straight away (#763)

After **+** adds a drawing, the Drawing panel's file list shows it as chosen at once, instead of briefly showing nothing while the table's drawings are listed again. An older listing that answers late no longer replaces a newer one.

![The Drawing panel's file choice with its +](docs/screenshots/763-add-drawings.png)

#### Home sees a new table version without a restart, and a dropped download says Try again (#570)

Home asks a git-linked table's repository again whenever MR Studio comes back to the front (at most every 20 seconds), every five minutes while Home is shown, and when you pick **Check the repository now** from the card's ⋯ menu. A version pushed while Home is open no longer waits for a restart.

When a download from the repository is cut off partway, Home says so in plain words instead of git's own message, and the button becomes **Try again**.

![A card checked again after a push, and Get a table saying the download was cut off](docs/screenshots/570-recheck-try-again.jpg)

## 0.69.0 (2026-11-28)

### New

#### Table credits, a page icon for table files, and recent tables in the Dock and the taskbar (#755, #710, #700, #701, #542)

**Design › Welcome and languages** has a new **Credits** part: the table's About page title and text, the people who made the table (role, name and an optional note), and the data credits its sources ask for. They travel with the `.mrstable` and show only on that table's controller, never in the app's About window. A layer's own credit, such as an artwork's artists, stays in that layer's Format pane.

`.mrstable` files now have their own document icon in Explorer and Finder, a page with the MR Studio sun, drawn separately for the small sizes so it stays sharp. Right-click MR Studio in the Mac Dock, or in the Windows taskbar, to open a recent table straight away.

The Masterplan's **Place by its corners** is no longer a box of coordinates: it says whether the drawing is placed by hand or fitted to the table, with **Fit to table** and the numbers folded away. The three largest source files were split into smaller ones, with no change in behaviour.

![The Credits part of Welcome and languages, and the .mrstable icon at each size](docs/screenshots/755-credits-and-file-icon.jpg)

## 0.68.0 (2026-11-28)

### New

#### Artistic controller pages (#679)

A controller page can now look like a poster: a picture from the Media tab behind it, panels with no card or title sitting straight on it, and a new **Decoration** widget for rings, arcs, dots, waves, stripes, circles and lines in the theme's colours. The picture is kept soft enough that the numbers always read, at most as strong as the theme allows. Set it in **Controller pages… › Artwork behind**, and tick **No card** on a panel.

![A controller page with artwork behind it, frameless numbers, and decorative rings, dots and waves](docs/screenshots/679-artistic-pages.png)

#### A setup that looks like MR Studio (#695)

The Windows setup has MR Studio's light look: a picture of the table on the Welcome page, a different one on the Finish page, and while the files copy, a slideshow of what the table can do (sun and shadow, wind, cool paths, trams and buses, rain, places), made from real table pictures. It is sharp at 100, 150 and 200 % screen scaling. The setup no longer shows its list of copied files.

On the Mac, the .dmg window has the same look, with an arrow from the app to Applications.

![The Windows setup on a Windows machine: Welcome, the slideshow while installing, the finished progress page and Finish](docs/screenshots/695-windows-setup.png)

![The Welcome and Finish pictures, a slide from the setup's slideshow, and the Mac dmg window](docs/screenshots/695-installer-art.png)

## 0.67.0 (2026-11-28)

### New

#### A period picker and bar glyphs on buildings (#678)

Two ECOM-style building blocks. A **period** control lets visitors step through a year, month, day or hour with ‹ and › (`"type": "period", "unit": "month"`), on the controller, a phone or a control panel, and panels and data queries read it like any other value. An entity set's **glyph** draws small flat bars or rings beside each building, on the table and on map panels. Each bar shows a property, the building's own control value or a number the layer publishes per building.

![A period control and a map panel on the controller, and the bars beside each building on the table](docs/screenshots/678-period-glyphs.png)

#### Code layers in plain JavaScript, with no build (#680)

A site layer can now be plain JavaScript: an `index.js` beside its `layer.json`, loaded as it is, so no computer needs Node to make or run it. `mrstudio layer new <id> --plain` (or the MCP's `create_layer` with `plain: true`) writes a working one, and the SDK is `globalThis.MRStudio.sdk`. The app still asks before it runs a table's code, and the plain file counts as code. Building TypeScript inside the app is #768.

![A plain index.js and the rings it draws on the table](docs/screenshots/680-plain-layers.png)

#### The table builds itself when it opens (#697)

When presenting starts, and after Reset on the controller, the projected table now opens dark and the place builds itself from its own data. The streets trace in as light lines from the middle outwards, then the buildings fill in and the trees appear, and the dark lifts as the layers fade in. The table's chime plays as it starts. Every table gets this without any setup, because it uses the table's own streets, buildings and trees. It is the new default under Design › Table size and place › Opening, beside "Layers fade in one by one" and "Zoom in". A table without streets or buildings fades in instead, and so does a computer set to reduce motion.

![The opening at four moments](docs/screenshots/697-opening.jpg)

#### MR Studio's own About window (#699)

About MR Studio (in the app menu on a Mac, and under Help on Windows) opens a light window in place of the plain system box. Clicking the logo on Home opens it too. It shows the logo, the version and build, and the computer's system. It also has a link to what is new in this version, who made MR Studio, where the map data comes from and every open-source library with its licence. A table's own credits stay on its controller.

![The About window](docs/screenshots/699-about.jpg)

#### A notification when a long job finishes (#702)

When you export a table, pack it to share, or bring data in from OpenStreetMap and switch to another app while it runs, the computer now shows a notification when it is done (a toast on Windows, Notification Centre on macOS). Clicking it brings MR Studio back with the editor in front. There is none while MR Studio is in front, where the editor already says so, and none while presenting, so a show is never interrupted. Map tiles and updates are not covered: the app does not download tiles ahead of time, and an update is downloaded by the browser or installs itself and restarts.

![Two notifications from MR Studio](docs/screenshots/702-notifications.jpg)

#### Interface sounds on the table (#703)

The table now plays a soft tap when a layer button is pressed on the controller and a short chime when it opens for presenting, so a visitor across the room hears that the press worked. The sounds are made in the app, play only on the table's speakers (never in the editor), stay quiet while the table resets, and the controller's sound switch silences them. Their volume is Off, Soft or Normal under Present › Screens › Interface sounds; Soft is the default.

![Interface sounds in Screens and calibration](docs/screenshots/703-ui-sounds.jpg)

### Fixes

#### Controller panels with Sunlight's look (#708)

The controller now has shared looks for a layer's own buttons and cards: glass buttons, red buttons for anything that deletes, glass cards and a calm "nothing yet" state. Field walk uses them first: Remove this spot and Clear the walk are now red and set apart from Save. The map controls (Reset view, Full screen, Calibrate) have a faint solid edge, so they no longer look switched off. A panel that scrolls now fades at its foot instead of ending in a cut line. Visitors no longer see "Open the table to see live values here"; only the developer page says it.

![Field walk on the controller](docs/screenshots/708-controller-panels.jpg)

## 0.66.0 (2026-11-28)

### New

#### Controller pages that follow the table (#677)

A hand-made controller page can now say when it comes up: while a layer is on, or while a slideshow is at one of its steps (`"follows": { "layer": "slideshow", "step": 2 }`). It comes up as soon as the table gets there and stays while it is there; pages without a rule take turns as before. The editor sets this under **Controller pages… › Comes up** and lists what each page follows, and the guide's phone has a **Controller page** row to pin any page while they talk (Reset lets go of the pin).

![The editor's Comes up choice, the guide's page buttons, and the controller following a slideshow step](docs/screenshots/677-pages-follow.png)

### For developers

#### Licence signing crates updated: ed25519-dalek 3 and getrandom 0.4

The two open dependency updates for `crates/mrs-licence` are folded into one change: ed25519-dalek 2 → 3 (licence file signatures) and getrandom 0.3 → 0.4 (install codes). No code changes were needed. Licence files signed before still read back, and the licence tests pass.

## 0.65.0 (2026-11-28)

### New

#### Charts described in a few lines of JSON (#675)

A new Chart panel draws stacked bars, lines, areas, points, target lines, rings and heat cells from a short description, without code. It takes the rows a layer publishes or a dataset query. Up to three marks share one set of axes, such as bars with a target line. It is drawn by MR Studio itself, so it always uses the theme's type and colours. A description that asks for raw colours or fonts is refused, and its reading cost comes from what it draws, so a chart can't overload its panel.

![Stacked bars with a target line, solar and demand areas, visitors as heat cells, a scatter of use by size and a ring by source](docs/screenshots/675-chart-spec.png)

#### Panels linked with the table (#676)

A bars, list, donut or chart panel can now set `"link": "buildings"` (one of the layer's entity sets). Tapping a bar picks that building on the table, where it is outlined and the attention cue plays, and a building picked on the table lights up its bar on every linked panel while the rest step back. A dataset panel can follow the pick (`follow_pick`), so a headline shows the picked building's own number, and `label_by` names grouped bars by a column such as `name`. A layer made only of layer.json now gets its entities picked and outlined on the table too.

![A bar tapped on the TV, and the same building outlined on the table](docs/screenshots/676-linked-panels.png)

## 0.64.0 (2026-11-28)

### New

#### Your own pictograms on the table (#674)

A point look can now use the table's own SVG pictograms as well as the 12 built-in ones. Put an SVG in `data/media/icons/` and it shows up in the Pictogram row of the layer styler. It is checked against the same safe list as drawings, then tinted by the look's colour so it follows the palette, and drawn as one small image per point so the table stays smooth. An SVG with `{{column}}` placeholders is a marker template: each point fills in its own values (a bike stand shows how many spaces it has), and `{{color}}` takes the look's colour. Each distinct marker is drawn once and reused.

![Benches with the table's own pictogram, and bike stands as a marker template showing each stand's number of spaces](docs/screenshots/674-icon-files.png)

## 0.63.0 (2026-11-28)

### New

#### Drawings that move with the table (#673)

A panel can now show an SVG drawing from the table folder and bring it to life without code. Its shapes can follow live values: a needle turns, a number updates, a ring changes colour by rule, a dot shows only while something is true. Its own CSS or SMIL animation plays and can be paused. Shapes marked as buttons press a layer's action or set one of its controls from the controller. Every drawing is checked against a safe list first (no scripts, links out, images, glows or blur, at most 200 kB). A drawing that breaks a rule isn't shown, and the panel says why.

![A solar dial drawn from an SVG: the ring, needle and number follow the roofs' output, with Today and 2030 buttons; beside it, a refused drawing says it has a script](docs/screenshots/673-svg-panel.png)

## 0.62.0 (2026-11-28)

### New

#### Text boxes that read live numbers (#671)

A Note panel can now write live values into its sentence: "The roofs made **{{kwh}}** today, {{delta}} more than a year ago." Each value is bound, worked out with an expression or typed in, and written with its unit, decimals or as a percent, in the visitors' number style (5,0 in Swedish). Words between `**` are bold, and a value can take the accent colour. The box size sets how much it holds (a tile 64 characters and two values, a wide box 128 and four), and longer text is refused when the panel is checked instead of being drawn smaller.

![A tile and a wide text box with live values](docs/screenshots/671-text-values.png)

#### Panels that change colour by rule (#672)

A panel can now take a colour from the theme by rule: green while the load is under 80 %, amber above it, red over 100 %. One rule written as an expression covers all of it, and only the theme's colours are allowed. A toned panel gets a tint and a stripe, and its number or gauge takes the colour. A panel can also be held back while a rule is false, such as "Exporting now" only while the roofs export. It keeps its place, so nothing else on the screen moves.

![Three feeder gauges in green, amber and red, a self-sufficiency figure in green, and an empty cell where a held-back panel waits](docs/screenshots/672-panel-tones.png)

## 0.61.0 (2026-11-28)

### New

#### Panels that read a dataset (#670)

A TV or controller panel can now read one of the table's CSV or GeoJSON files and work out its number straight from it, with no layer and no code. It can add up a column, average it, take its smallest or largest value, count rows, or show the latest value. It can keep only some rows with a formula, and group them into a list for bars, a list or a donut. With a time column, it follows the play head, for example energy used so far today. Files are read in the background, so the controller stays smooth.

![A page of numbers from energy.csv and buildings.geojson: counts, an average, bars and a donut grouped by use, and a curve through the day](docs/screenshots/670-dataset-panels.png)

#### Controller size for each screen (#682)

The controller can now be drawn larger or smaller on each screen, from 80% to 150%, for a smaller monitor or a bigger TV. Find it in Settings › Colour under Controller size. Text, buttons and dashboard panels grow together. Dashboard panels that no longer fit move to another page instead of spilling. The fit test checks every widget at 150%. The table keeps its size on the model. In a browser, add `?size=1.2` to a screen's address.

![The controller at 100% and at 130% on the same TV, and the Controller size slider in Settings](docs/screenshots/682-controller-size.png)

#### Calmer Home cards that look like their tables (#709)

Until a table has a picture from a last visit, its card on Home is now drawn from the table's own streets and buildings, so it no longer shows the same striped placeholder as every other table. The Duplicate, Open read-only and Delete pills are gone from every card. They are now in a ⋯ menu, which also opens with a right-click and adds Show in folder. Clicking a card still opens the table. The folder path shows only on hover. The sidebar no longer repeats the three start cards, and Open a folder and Open a table file now have illustrations that match New table.

![Home with a drawn table card and its menu](docs/screenshots/709-home-cards.png)

#### Empty cards stay off the screen (#752)

A panel can now say `"hideWhenEmpty": true`. While its main value is missing, empty, zero or an empty list, it is left out, and the other panels close the gap. Sketch's "Marks on the table" uses it, so the controller no longer shows a big "0" before anyone has drawn.

![Before, an empty Marks card with 0; after, the card is left out](docs/screenshots/752-hide-empty-cards.png)

### Fixes

#### The controller finds the signage screen at the studio PC (#612)

Choosing screens automatically now treats a signage screen (such as LG SIGNAGE at the studio PC) as the TV, and with three screens and no TV recognised it puts the controller on the other external screen rather than the laptop's own panel (#612). The Mac already shows the screens' real names.

#### Calmer settings in the inspector (#710)

A setting from 0 to 1, such as opacity, volume or a share, now reads and is typed as a percentage: "40 %" instead of 0.40. Its value stays the same. Labels keep to one line, and a label cut short shows its full words on hover. Values use figures of one width, so they line up. The small screen icon on each row now shows only on hover, or when a setting is kept from visitors. The column heading says once what the icon means.

![The inspector with percentages and quiet rows](docs/screenshots/710-inspector.png)

#### Times on the 24-hour clock everywhere (#711)

"Saved 12:52 PM" in the editor, the history list, the field walk's list on phones, Home and calibration now use the 24-hour clock (12:52, 07:06), as the table and the controller already did (#711).

#### Calmer data dialogs (#712)

Add data uses the editor's own list for what the file holds, the layer of a file with several layers, and Colour by. It has type-ahead and the same look as every other choice in the editor, in place of the browser's dropdown. Add data also no longer shows a code sample to everyone. The file format is folded behind "Show the file format". The OpenStreetMap wait line now names the service rather than a server: "Waiting for a free turn at OpenStreetMap (8 s)", "Asking OpenStreetMap" or "Asking an OpenStreetMap mirror". In Fetch everything, each row being fetched says what is happening to it, instead of one line under the list. The dialogs' close × no longer draws an odd ring when a dialog opens; it shows a clean ring only when you reach it with the keyboard.

![Add data with the editor's own list](docs/screenshots/712-add-data.png)

#### A quiet status bar in plain words (#713)

The editor's status bar no longer shows engine jargon such as graphics adapter names. It shows two quiet items, each with an icon: "Phones: 2938" (or "Phones off") and "Fast simulations" (or "Slower simulations"). Hovering explains each one in plain words. When phones cannot join, a Fix button opens File › Settings › Phones and startup. Graphics card details stay in Help › Copy diagnostics.

![The status bar with phones and simulations as quiet icons](docs/screenshots/713-status-bar.png)

#### Solid source cards with an icon for each kind of service (#714)

In File › Settings › Sources, the "Add a source" cards were dashed, so they looked like empty drop zones. They are now solid cards with an icon for each kind of service: transit, aerial photos, maps, street view and the phone relay. Their titles are consistent, so none ends in "…" any more. Hovering says whether you can add more than one source of that kind.

![The Add a source cards in Settings](docs/screenshots/714-sources-cards.png)

#### Panels fit on the controller too (#715)

On the controller, the dashboard under an open layer is shorter than on a TV. Its panels were squeezed into rows smaller than they were designed for, and some text was drawn for the whole screen's height. So wide panels with four bars or rows, the donut's ring and some chips spilled out of their boxes. Now rows are as tall as a TV's unless that would push panels onto another page, and text is sized to the canvas. The overflow test now also checks every widget on the controller's canvas.

![Bars, a list, a donut and a chip on the controller, before and after](docs/screenshots/715-controller-fit.png)

## 0.60.0 (2026-11-28)

### New

#### Formulas without code (#669)

Panels and custom layers can now work out values with safe formulas written as data, so no code is needed. A TV panel can show "use per m²" from two live values. A custom layer can add a worked-out column to its buildings, then colour and filter by it. For example, it can show only homes of at least the number of floors on the controller's slider. A mistake shows as an empty value and a message, never as a broken table. The MCP server checks them and knows every operator.

![Homes filtered by a worked-out "storeys" column at two slider values, and TV panels worked out by formulas](docs/screenshots/669-expressions.png)

## 0.59.0 (2026-11-28)

### New

#### Playback shows what live feeds said at the time (#523)

While a session records, MR Studio now keeps what the outside answered: public transport positions, WMS map pictures, a source's tiles and requests, and a table's own services (#523). Played back, the table shows those answers as they were at that moment, even with the network off, and reaches nothing outside. Each different answer is kept once, at most 512 MB per recording, and it travels in the .mrsession file.

#### Recorded sessions have their own place on Home (#525)

Home now has a **Recorded sessions** section under your tables (#525). Each card shows the recording's name, date, length, how many phones took part, the facilitator, the table and its tags. You can find a recording by name, tag or facilitator and sort by date. Each card has Edit details, Show in folder and Delete (to the Trash or Recycle Bin, after asking). A table's card says how many recordings were made on it, and that link shows just those. A recording is never listed as a table.

![Recorded sessions on Home](docs/screenshots/525-home-recordings.png)
![Only one table's recordings](docs/screenshots/525-home-filtered.png)

#### Play a recorded session back (#526)

Press a recording on Home and it plays back (#526). A copy of the table as it was runs read only, so nothing in the table or the recording can change, and phones cannot join. The playback room shows the table and the controller side by side over a timeline: play and pause, speeds from half to eight times, the chapter before and after, chapter marks and a tick for each event. Space plays and pauses, the arrow keys move five seconds. Jumping backwards starts from the nearest checkpoint, so it is quick even in a long session. The controller says "Recorded session, read only". From the command line, `mrstudio play <recording folder> --site <table>` does the same.

![The playback room](docs/screenshots/526-playback-room.png)

#### Review a recorded session: what happened, and your notes (#527)

The playback room lists what happened in words, such as "Controller opened sunlight" or "Phone 2 drew or marked on sketch" (#527). Show one phone or the controller only, or only layers, sketches, phones joining, settings or chapters; the timeline's ticks follow the same filter. Press an event to go there. Add a note at any moment: notes are kept beside the recording, never in it, and show as red marks on the timeline. **Save notes and events as text** or **Save as CSV** takes the review away.

![Events and notes](docs/screenshots/527-events-notes.png)

#### Play a recorded session on the real table (#528)

In the playback room in the app, **Play on the table** puts the recording on the projector and the TV, while the timeline stays on the laptop (#528). It uses this computer's calibration for the projector. The controller says it is a recorded session, shows no way for phones to join, and its buttons change nothing. **Stop playing on the table** takes it off the screens again.

![Play on the table](docs/screenshots/528-play-on-table.png)

#### Take a recorded session to another computer (#529)

**Export…** on a recording's card on Home saves it as one `.mrsession` file, with a copy of its table as it was, so it plays back on a computer that never had the table (#529). Choose **Without media** to leave out videos and large pictures and keep the file small. On the other computer, **Open a recorded session…** adds it to Recorded sessions, never to your tables, and pressing it plays it back. Keys and passwords never go in the file.

![Export a recorded session](docs/screenshots/529-export.png)
![Open a recorded session](docs/screenshots/529-opened.png)

#### Phones are asked before a session records them (#530)

While a session is recorded, every phone now sees a notice first: that the session is being recorded, what is kept, and the organiser's own words if they wrote any (#530). The visitor picks **Join** or **Just watch**. Until a phone answers, it can't change anything and nothing from it is kept. Just watch gives up its seat, and the phone can look around but change nothing. The notice also shows on phones that were already there when recording starts. The Record form has "Ask phones before recording them" (on by default) and a box for the notice. The wording is a placeholder until it has been agreed.

![The notice on a phone](docs/screenshots/530-phone-notice.png)
![A phone that chose Just watch](docs/screenshots/530-phone-watching.png)

#### Get a table from a git repository, and update it from there (#570)

For teams that keep a table in GitHub or GitLab (#570): **Get a table from a git repository…** under Your tables on Home takes the repository's address and keeps the table in your tables folder. When someone pushes a new version, the table's card says **Update from the repository** with how many changes are new. The studio computer only follows the repository: a table changed there is not updated over, nothing updates while it is on the screens, and its calibration stays as it was. Signing in is git's own; Git LFS is needed for tables that keep big files with it.

![A table that follows its repository](docs/screenshots/570-git-card.png)
![Get a table from a repository](docs/screenshots/570-git-dialog.png)

### Fixes

#### Sources and keys work again in Settings

Since Sources moved into Settings, opening Settings showed "sources_page not allowed on window launcher" and the Sources page stayed empty. The Settings window may now list, add, test and remove sources again.

### For developers

#### Licensing support, built and switched off (#725, #726, #727, #728, #729, #730, #731, #732)

MR Studio can now carry a licence: who it is licensed to (a designer, and the exhibitor the table
is for), how many tables and editor seats it covers, and until when. A table is counted by its
place, so copies of a table are one table. It all works offline, never touches a table that is
presenting, and runs on the honour system for now: a licence is a plain file made with
`mrstudio licence issue`. Signed licences are ready for later.

**None of it shows yet.** Settings › Licence, the first-run question, the editor reminders and
the warning before sharing restricted data stay hidden until licensing is turned on. Checks only
log what they would have refused. `MRS_LICENSING=preview` shows it all on one computer.

Also new: `data_licences` in site.json says where a table's data came from and on what terms,
and its credit lines reach the controller's Credits page. Release builds now ship the
open-source licences of every library inside. See docs/licensing.md.

![The Licence page in Settings, previewed](docs/screenshots/725-licence-page.png)

## 0.58.1 (2026-11-28)

### Fixes

#### OpenStreetMap fetches no longer time out on the Mac, or come back empty (#706)

On the Mac, the app window gave up on an OpenStreetMap fetch that took more than a minute, and showed "timed out", even though MR Studio was still waiting its turn at a busy server (#706). The fetch now tells the window it is still working every few seconds, so the window waits as long as the fetch needs. When OpenStreetMap stops a request part-way because the area holds more than one small request may ask for, MR Studio no longer takes the cut-short answer as the whole data. It asks for that part in quarters instead.

### For developers

#### Dependency updates, 28 November

This updates globals, eslint 10, @types/node 26, sha2 0.11, parking_lot 0.13, tiny-skia 0.12 and rusqlite 0.43 in one go, with the one code change rusqlite needed. TypeScript 7 is left out: typescript-eslint can't check with it yet, so dependabot now skips TypeScript major versions until it can.

![What was updated and what was left out](docs/screenshots/deps-2026-11-28.png)

## 0.58.0 (2026-11-27)

### New

#### Record this session (#521, #522)

The operator can now record a workshop at the table (#520). **Record this session…** sits under Phones in the Developer window. It asks for a name (the table's name and today's date to start with), the date, the facilitator, the purpose and context notes. While it records, the controller shows a small red dot with the time, and nothing shows on the table or the phones. **Mark a chapter** drops a chapter mark, with a title if you type one. **Stop recording** opens the wrap-up: notes, tags, and the chapters to rename or remove. Then **Save the recording**, or **Discard**, pressed twice.

Under it, the host keeps a log of the session (#521): a snapshot of the table and the session state at the start, then every request from the controller, the editor, the guide and each phone, and every phone joining or leaving, each with its time. The log is written line by line, so a crash loses at most the last moment. Recordings are kept in the app's own data folder, never in the table's folder, and a recording cut short by a crash is offered to finish next time. A recording stops by itself after 8 hours. The format is in `docs/contracts/recording.md`. A test replays a log onto a fresh table and gets the same layers and scene.

Playing a recording back, the library on Home and export come next (#523 to #530).

![The form, recording with two chapters, and the wrap-up](docs/screenshots/522-record-panel.png)

![The controller's red dot while recording](docs/screenshots/522-controller-dot.png)

#### Panels never spill or scroll (#681)

Everything a panel on the controller or TV holds now stays inside its box. The dashboard measures its panels on screen and reports any that spill: the editor's status bar says which panel doesn't fit, and the Developer window outlines it and lists it under Problems. Every widget is tested at every size with the longest text the rules allow, in Chromium, WebKit and Edge. That test found the donut's key cut off at the edge, and long numbers and units in the stat, gauge and series running out of their panels. All of these are fixed. The Developer window's widget gallery has a new **Longest text** switch for testing a team's own widgets.

![A donut whose key was cut off, now fitting, and the stat, gauge and series with the longest text](docs/screenshots/681-panels-fit.png)

### Fixes

#### A recording knows phones by their seat, not their names (#530)

While a session is recorded, the names visitors type on their phones are no longer kept (#530). The recording knows each phone only by its seat: its animal, mood and colour. If the organiser wants the names, they tick "Keep the names people type on their phones" when they start recording. No address, device or browser details are logged. The consent notice on joining, Just watch, and removing a participant are still to come, after the wording is agreed.

![The Record form with Keep names off](docs/screenshots/530-keep-names.png)

#### Long shadows are worked out about twice as fast (#533)

At a low sun the sunlight kernel walked from every cell towards the sun one cell at a time, hundreds of steps per cell. It now keeps the highest point of each block of 32 by 32 cells, and a ray already above a block jumps to its far side, since it only climbs and nothing in that block can shade it (#533).

The picture is exactly the same: a test compares every cell with the old walk at many sun positions, and the GPU and CPU still agree. On a made-up town of 1 to 2 km at 1 m cells, a winter or evening sun is about twice as fast, and Sun hours gains the same way.

![Every step walked against jumping, on a 1 km and a 2 km town](docs/screenshots/533-sun-jump.png)

#### Analysis frames are never larger than a screen can show (#535)

When an analysis such as Sunlight or Wind changes, the host sends its whole grid to every window. On a city-sized table at 1 m cells that was 16 MB per frame, per window, up to 30 times a second. Now a field of more than 2048 by 2048 cells is sent shrunk: each side divided by the same whole number, each cell the mean of the cells it covers (#535). That is still about twice what a 4K screen shows, so the picture looks the same, and tables up to about 2 km at 1 m cells are not touched.

A layer can ask for fewer cells, or for every cell, with `maxCells` when it opens a stream.

![Frame sizes before and after on a normal and a city-sized table](docs/screenshots/535-frame-size.png)

#### A slow disk no longer holds up the controller while the editor saves (#536)

Until now every change the editor saved held up every other screen until `site.json` was written, read back for the history and its revision file written. On a busy disk, such as a table folder on OneDrive or a network drive, a slider dragged in the editor made the controller and the phones wait (#536).

Now the host takes the change at once, checks that `site.json` would still load with it, and writes it after it lets go of the table's state. Saves still happen in the order the changes were made, and the editor hears "saved" only once its change is on disk. Layer settings, controller settings, display quality and the palette save this way. Rarer changes that need what was written first (custom layers, removing a dataset, the table's own settings) save as before.

![A controller press answered at once while two slow saves wait their turn](docs/screenshots/536-slow-saves.png)

#### Calibrating no longer redraws the table every frame (#594)

While the calibration tool is open on a projected table, moving map life (cars, people, windows) no longer makes the table redraw the 3D model 60 times a second underneath the tool. The tool hides the map while it runs, so those redraws were wasted and made the tool slow on a weaker computer. When the tool closes, the map comes back at once. This also fixes the calibration end-to-end test, which failed on main when the page was too busy.

![Before and after](docs/screenshots/calibration-quiet.png)

### For developers

#### A recording keeps checkpoints, so playback can jump to any time (#524)

While a session is recorded, the host now writes the session state about once a minute and at each chapter mark into `checkpoints.jsonl` (#524). `mrs_host::seek` jumps to any time in a recording, forwards or backwards. It puts back the nearest checkpoint and replays only the events after it, so it never replays more than about a minute of events. A test checks that the state after seeking to each checkpoint, to the start and to the end matches the state from replaying every event from the start. This is the base for the playback room (#526). The format is in `docs/contracts/recording.md`.

![The seek test and two checkpoint lines](docs/screenshots/524-checkpoints.png)

#### Dependencies updated: MapLibre 6, three.js 0.187, Vite 8 and the rest

The eleven open dependency updates are folded into one change:

- **MapLibre GL 5 → 6.** MapLibre 6 has no default export and looks for its worker file next to its own module, which the bundle does not keep. `packages/runtime/src/maplibre.ts` now imports it, ships the worker as an asset and points MapLibre at it. Every module imports MapLibre from there.
- three.js and its types 0.180 → 0.187, Vite 7 → 8, Playwright 1.63 → 1.65, the Tauri CLI, Tauri and tauri-build patch releases.
- Rust: tower-http 0.6 → 0.7, pollster 0.4 → 1.0, base64 0.22 → 0.23, and patch releases of anyhow, clap and zip.
- GitHub Actions: checkout, setup-node, pnpm setup, upload/download artifact, Pages and the release action to their current majors. The Rust toolchain stays at 1.100.0: Dependabot proposed 1.120.0, which does not exist, and it now leaves that action alone.

Nothing behaves differently on a table. The unit tests, the type checks and the end-to-end run pass.

![The table drawn with MapLibre 6](docs/screenshots/deps-maplibre6-table.png)

## 0.57.0 (2026-11-27)

### New

#### A credit line under a layer's name, and a Legend setting (#659, #660)

A layer button can carry a credit line, such as "Artwork by …", shown in small type under the layer's name on the controller (Credit line, under the layer button in the editor).

Each layer also has a Legend setting: Auto (the default), Full, Compact or Off. In Auto, a legend that would make the controller scroll switches to small swatches in columns. When a legend still does not fit, the editor's status bar says so and how to fix it.

![A credit line under the layer's name](docs/screenshots/659-credit-line.png)

![Full (left) and Auto (right) on a 46" controller](docs/screenshots/660-legend-fits.png)

![The editor says when a legend does not fit](docs/screenshots/660-legend-warning.png)

#### A magnifying glass inside a drawing, on one button (#658)

A Magnifier (or a Reveal line) can now sit inside another layer, such as a Masterplan drawing, and opens with it: the table shows the drawing with the glass over it, and the controller shows the glass and its navigator under the drawing's step strip. This is how the Lindholmen artwork worked on the original table, now built from the existing layers.

![A sample drawing with a glass inside it: the table (left) and the controller (right)](docs/screenshots/658-glass-inside-drawing.png)

#### Sources and keys is a page of Settings, and Settings is in one menu (#593)

Sources and keys now opens inside Settings like every other page, from Settings itself, from Home and from the editor. Settings… is only in the File menu, on a Mac too (⌘,). Opening Settings at a page from the editor (Present › Screens and calibration…) now lands on that page the first time too.

What's new on Home shows changes for the people who make and run tables. Release notes for layer writers go under For developers in the full notes, and the tiles' pictures load straight away.

![Sources and keys inside Settings](docs/screenshots/593-sources-in-settings.png)

#### Sun study plays without stalls, and a speed button (#652, #661)

While the day plays, the shadows are worked out at a quarter of the pixels, so the studio PC no longer stalls between frames; they sharpen again the moment it stops. A winter day and night in Gothenburg now take about 13 seconds instead of 33: night and the low winter sun pass faster. A new speed button above play (and a Speed setting on the layer) picks ½×, 1×, 2× or 4×.

On Windows, MR Studio now asks for the fast graphics card on laptops with two, so the projector on the NVIDIA output draws without flicker.

![The speed button above play](docs/screenshots/661-play-speed.png)

#### Calibrate with the points where the model's tiles meet (#651)

On a table built from tiles (`table.tile_cm`, 20 cm at Chalmers and Lindholmen), calibration now also offers the points where four tiles meet, after the base and roof corners. They are exact on the physical table and spread over all of it, so the projector is fitted across the whole surface, not only where the buildings are. Crossings under a building are left out, and the plan on the controller shows the tile seams.

![A tile crossing to calibrate against, with the seams on the plan](docs/screenshots/651-tile-crossings.png)

### Fixes

#### "Projector is not calibrated" goes away once you calibrate (#657)

The Ready to present list now reads the projector calibration that MR Studio 2.0 saves, and clears the warning as soon as a calibration is saved, without a reload.

![Ready to present with a projector calibration: no calibration warning](docs/screenshots/657-calibrated-checks.png)

#### The controller map of a custom layer matches the table (#654)

A custom layer's small map on the controller drew every data file as blue dots, also data the layer only uses for clicks. It now draws only what the layer's looks draw, in their colours.

![Before (above) and after (below)](docs/screenshots/654-controller-map-colours.png)

#### Drawn layers line up with the model through the projector (#650)

Layers drawn on a 2D canvas (custom layers such as Campus growth and Under Chalmers, Isovist's highlight, the table grid) now go through the projector calibration, as the base map and buildings already did. Before, they stayed where the flat map would put them, about 10 px off the model.

![Before and after: a custom layer's footprints through a projector calibration](docs/screenshots/650-overlays-follow-projector.png)

#### Pause stops the time at once (#403)

On a slow table, the time on the controller kept running for seconds after Pause, and a time picked right after could be lost. Now Pause stops the time on every screen at once, at the time shown when it was pressed, and the table follows that time.

![The controller's clock after Pause, before and after](docs/screenshots/403-pause-holds.png)

#### A tour of layers starts from the map, and year legends read as years (#592)

A slideshow whose first step is a layer (such as the Feature Showcase) no longer blanks the base map while that layer starts: the map stays until the step turns out to be a picture or video. Legends of years now say 1930 – 1962, not 1,930 – 1,962. The controller's small map of a custom layer already uses the table's colours (#654).

![Campus growth by year: the table (left) and the controller (right) in the same colours](docs/screenshots/592-growth-colours.png)

#### Closing the editor while presenting asks "Stop presenting too?" (#656)

Closing the editor window while the table is presenting now asks whether to stop presenting too, keep presenting, or cancel. Before, the table kept presenting with no editor to stop it.

#### Pause on the TV works when another window covers it (#655)

On Windows a covered window stops drawing, and the controller's settings waited for the next drawn frame, so Pause (and other controls) on the TV never reached the table. They are now sent within 50 ms whether the window draws or not, and MR Studio asks Windows not to pause its windows when covered.

![Pause on the TV reaches the table](docs/screenshots/655-tv-pause.png)

### For developers

#### One set of rules for site.json, shared by the app and the MCP server (#537)

`docs/contracts/site.schema.json` is the JSON Schema of site.json, written by the app from its own types, with the limits it checks (button name, description and credit lengths, glow strength, palette names and colours). The MCP server checks sites against it in place of its own copy of the keys, so it now says exactly which key is wrong and what type it should be. A shared set of example sites (`crates/mrs-site/tests/fixtures/verdicts.json`) runs in both test suites; it found three rules the MCP server didn't have (credit length, glow strength, palette colours) and two it was softer on (the table's aspect is an error above 2%, as in the app, and a ground too large for the app is an error).

![The MCP server pointing at the exact key](docs/screenshots/537-site-schema.png)

## 0.56.0 (2026-11-27)

### New

#### Design the walk in a dialog of its own (#644)

In the editor, the Field walk has a **Design the walk…** button. It opens a larger dialog with the kinds, the feeling and what a spot takes, beside a live preview of a visitor's phone. **Save the walk as data** is there too. Any layer can now give settings that need room a dialog like this (`dialogs` in layer.json).

![Design the walk](docs/screenshots/644-dialog.png)

### Fixes

#### Open a table file works again (#648)

Home's **Open a table file** said "Command import_table not allowed by ACL" and opened nothing. Double-clicking a `.mrstable`, **Duplicate** on a table card, **Update now** for a table waiting for the show to stop, and the editor's **Export starter pack** were refused the same way. The app had these commands but never gave the windows permission to use them. A test now checks that every command the app has is permitted, so a new one can't be missed again.

## 0.55.0 (2026-11-27)

### New

#### New licence: Business Source License 1.1 (#641)

From this version MR Studio is licensed under the Business Source License 1.1 by Nodal Works AB. Teaching, research, personal use and trying it out stay free; other permanent use needs a commercial licence. Each version becomes MIT four years after its release. Earlier versions stay MIT, and the MCP server, SDK types, contracts, site template and samples stay MIT.

![The parameters of the new licence](docs/screenshots/641-licence.png)

#### A wider settings panel, and settings that do not squeeze (#638, #639)

Drag the left edge of the settings panel on the right to make it wider or narrower. The width is remembered on this computer; double-click the edge to put it back. Text settings now put their name above the box, so a long name no longer runs down the panel one word a line, and the Masterplan's longest names are shorter (the detail moved to their tooltips).

![The settings panel made wider by dragging its edge](docs/screenshots/639-wider.png)

The bar under a drawing being placed has a shorter hint, and its **Snap to buildings** and **Fit to table** buttons keep their words on one line.

![The placing bar under a drawing](docs/screenshots/638-after.png)

#### Design the field walk: kinds, a feeling, and saving the walk as data (#628)

The Field walk layer has a walk designer. Visitors can pick from kinds the host lists (such as *Rain garden, Drain, Puddle*), rate each spot from 😣 to 😍, and give a photo, a sound or neither. The table and the controller colour the spots by walker, by feeling or by kind, with a key. **Save the walk as data** keeps the walk as the table's `fieldwalk` dataset. Rain gardens and drains found on the walk then count as surfaces for Stormwater.

![The phone, with kinds and feelings](docs/screenshots/628-phone-sheet.png)

#### The editor warns when layer buttons do not fit on the controller (#614)

When a side of the controller has more layer buttons than it can show, the editor says so in a dialog, naming the buttons that are out of sight, with **Arrange the buttons** to fix it. The status bar keeps a note ("5 buttons do not fit on the controller") until it is fixed, and clicking it opens the same dialog. How many fit is measured on the live controller, which is laid out like the TV beside the table, so it counts the core buttons and the join code too.

The controller's left rail also tightens its buttons again when it is crowded: it had stayed roomy and cut off its last button.

![The warning in the editor](docs/screenshots/614-warning.png)

![The note in the status bar](docs/screenshots/614-status-bar.png)

#### Stormwater knows asphalt from grass, and rain gardens from drains (#624, #625)

Rain now soaks in by what covers the ground and the soil under it: asphalt and concrete shed it, paving lets a little through, grass and woodland soak it up as fast as the soil allows (clay slowly, sand fast), rain gardens hold it in a shallow dip, and drains take it into the pipes. The table's own roads and paths are read as surfaces without any setup; land cover (Naturvårdsverket's NMD, or OpenStreetMap land use), SGU's soil map and any points or areas marked as rain gardens or drains can be added under `scene.surfaces`. A new switch, **Each surface soaks up its own way**, compares with one rate for all ground.

![Lindholmen in a two-hour storm: with surfaces, the streets carry the runoff](docs/screenshots/624-surfaces-on.jpg)

### Fixes

#### Tidy buttons on the table cards on Home (#643)

Each table's card on Home has its buttons on one row: **Duplicate** and **Read-only** on the left and a bin to delete the table on the right, at the same height on every card.

![The table cards on Home](docs/screenshots/643-after.png)

#### Moving layers stay inside an X-ray glass and a Reveal line again (#619, #620)

Trees, traffic, lit windows, street life, street glow and public transport placed inside a Magnifier's X-ray or a Reveal line showed over the whole table again since 0.53.0 (#619), because their moving parts are now drawn by the graphics card and were not cut to the glass or the line. They are cut again, in both stacks, and a click on the map finds them only where they show.

![Before: the X-ray's trees and traffic spill over the whole table](docs/screenshots/619-xray-before.png)

![After: they show only inside the glass](docs/screenshots/619-xray-after.png)

![A Reveal line with trees and traffic in the surface stack (right) and lights and transit underneath (left)](docs/screenshots/619-line-stacks.png)

**Add media** in the media library and in every file list now takes zipped shapefiles and GeoPackages too, and asks which of their layers to bring in, as Add data does (#620).

#### Trees inside Wind fade as a whole (#623, #633)

Wind's faint tree crowns now fade with Wind's opacity, and they step aside while a Trees layer inside Wind is on, so that layer's opacity fades the whole tree, outline included (#623). The trees still slow the wind. A custom layer's lines no longer keep a faint glow when their opacity is turned down.

Layer authors can read `ctx.items`: the layers inside theirs, with the layer each uses and whether it is on.

![Before and after: Wind at 30%, and Trees inside Wind at 100% and 10%](docs/screenshots/623-before-after.png)

Wind's speed map under the ribbons and particles now starts at 10% instead of 25%, so the moving air reads first (#633). Tables that set it keep their value.

![Before and after: the speed map underneath at 25% and at 10%](docs/screenshots/633-speed-map-10.png)

## 0.54.0 (2026-11-27)

### New

#### The table opens with its layers fading in one by one (#615)

When the table starts, and after Reset on the controller, it now begins dark and its layers come up one after another: the base map first, then the layers on at rest, the ribbons last. The zoom in from the city around it is still there as the other choice, in Design › Table size and place › Opening.

![The opening fade at 1.5, 2.8, 4.2 and 9 seconds: the ground and buildings first, then the trees and the sun study](docs/screenshots/615-intro-fade.png)

#### Street life can play a street sound (#616)

Street life has a Street sound setting (under More) that loops one of the table's sounds, such as a city recording, while the table is at rest. It eases in and out with the street life, and the controller's sound switch mutes it.

### Fixes

#### A new session starts a new field walk (#627)

A field walk now lasts one session. While the table runs, phones and the table keep every spot; when the table starts again, the walk starts empty on the table and on every phone, so last time's photos no longer come back. Visitors can delete their own spots with ×, also once they are on the table, and a spot the guide removes goes from the phone too.

![A phone's field walk card, with × on spots already on the table](docs/screenshots/627-phone.png)

#### The golden hour starts again without a jump (#402)

After the blue hour's pause, the sun now climbs smoothly back to the top of the golden hour over a couple of seconds, instead of jumping there in one frame.

#### Custom layers show their legend, one heading per colour scale (#622, #637)

A custom layer written by hand, by the MCP or from the command line had no legend on the
controller, because only the editor saved one. The table now works the legend out from the
layer's looks, rasters included, whenever the layer has none of its own. When a layer has more
than one colour scale, such as Dig's soil depth and rock surface, each scale gets its own
heading. A look's `legend` prop names its heading.

![Two raster scales and a soil scale, each under its heading](docs/screenshots/622-legend-groups.png)

An X-ray glass or a Reveal line has no legend of its own, so it now shows its items' legends,
each under the item's name: the surface stack and the stack underneath.

![A Reveal line's two stacks, each with its legend](docs/screenshots/637-reveal-line-legend.png)

#### On a Mac, screens show their real names, and Show numbers lands on each screen (#611, #612)

The screen lists now show each display's own name from macOS, such as "EPSON PJ" or "LG TV", where they used to say only "External display". That lets the app tell the projector from the TV when it picks screens itself. A screen more than a metre across that gives no telling name counts as a TV (#612). Show numbers now puts each number on its own screen, where before every number appeared on the built-in display next to a TV and a projector (#611).

#### A masterplan drawing copied in by hand plays its phases (#617)

A plan drawing put in the table folder without Add data used to show all at once, with no steps, because its groups were never marked as phases. The table now marks it the way Add data does the first time the layer opens, and keeps the file as it was beside it as `<name>.original.svg`.

## 0.53.0 (2026-11-27)

### New

#### Everything that moves on the table is drawn by the graphics card (#609)

Street glow, cars, trees swaying in the wind, lit windows, people and bikes, and transit vehicles with their trails and ferry wakes are now drawn by the graphics card, in one draw per layer (#609). Nothing is drawn on the processor while they move, and no picture of the whole table is sent each frame. Each of these layers now takes under 1 ms a frame, where together they took about 100 ms.

Layer authors get the same tools: `ctx.map.addSprites(id, images)` stamps many small pictures placed each frame from a buffer, as deck.gl's IconLayer does, and `ctx.map.addStrokes(id)` draws lines with a width and alpha per point, for trails. Both are cut at the table's edge and answer a click on the map in the editor.

![Before and after: the same lights and traffic](docs/screenshots/609-gpu-sprites.png)

![Before and after: trees, windows, people and transit](docs/screenshots/609-gpu-part2.png)

## 0.52.0 (2026-11-26)

### New

#### Calibration's panel is on the controller, and its corners are real building corners (#594, #595)

While the projector is calibrated, the table now shows only the cross of light and the corners already placed, so nothing covers the map and the model (#594). The corner to find, its plan, Back, Skip, Next, Save and a nudge pad for touch screens are in the controller's centre, and in the editor's calibration guide. With no controller screen, K on the table shows the panel there.

![The calibration panel in the controller's centre](docs/screenshots/594-controller-calibration.png)

With building footprints, the corners to find are real corners of the buildings, at their roof height, with the building outlined on the plan (#595). They used to be steps of the height raster, which often matched no corner of the physical model. Without footprints the tool picks corners as before.

#### Geology on the table: GIS files, Dig, well logs and two-stack X-rays (#600, #601, #602, #606)

Building blocks for an underground layer, made in the editor without code (#599). All pictures here use made-up sample data.

**Zipped shapefiles and GeoPackages** (#600). Add data reads a zip of shapefiles (with their `.prj`, `.dbf` and `.cpg`) or a GeoPackage, lists its layers with how many shapes of each lie on the table, and takes the one you choose. Files in SWEREF99 TM, its local zones, UTM or WGS84 are placed on their own.

![Add data lists the layers of a GeoPackage](docs/screenshots/600-import-layers.png)

**Rasters of values, with Dig** (#601). A GeoTIFF such as soil depth or rock surface height comes in as data, and a custom layer colours it by value with the palette's ramps. Hide what is below a value, give the cut a glow, and let visitors move it: the Dig slider peels the ground away and the layers under it show through. A GeoTIFF that does not name its coordinate system is placed the way terrain already was.

![Dig: the raster cut at 55 m with a glowing edge](docs/screenshots/601-dig.png)

![The raster look in the layer builder](docs/screenshots/601-raster-look.png)

**A well's log on the controller** (#602). Tap a well or a borehole and the controller draws its layers from the top down, coloured by material (fill, clay, sand, rock…, Swedish or English), with depths and remarks. The log comes from another dataset, matched by a shared column, chosen under Interaction. A layer's own sliders now come before a tap-to-read card, so Dig stays in view.

![A well's log beside its facts, under the Dig slider](docs/screenshots/602-well-log.png)

![Choosing the log under Interaction](docs/screenshots/602-log-builder.png)

**Two stacks in an X-ray glass and a Reveal line** (#606). Layers inside a glass or a reveal line go in Stack 1, the surface, shown around the glass or on the far side of the line, or Stack 2, underneath, shown through it. Each stack holds any number of styled layers.

![X-ray: the surface around the glass, what is underneath inside it](docs/screenshots/606-xray-stacks.png)

![Reveal line: the surface on one side, underneath on the other](docs/screenshots/606-line-stacks.png)

![The glass's stacks in the editor](docs/screenshots/606-editor-stacks.png)

#### Fixes from the Mac user test: Share, the new-table wizard, operator mode, showcase and words for visitors (#577, #578, #579, #580, #581, #582, #583, #584, #585, #586, #587)

- **Share** packs the table, then says how big it is before any mail window opens. Over 20 MB it warns that email will likely refuse it and offers **Show in Finder** first.
- **New table:** the physical table holds still. More ground changes the scale, and the other side follows so the ground keeps the table's shape. **Create the table** says beside the button what is missing and marks the field, and the window no longer goes black while the editor starts.
- **Data** is ticked only when more than the ground came in, and **Start from…** lists the layers it could not add and what they need.
- **Operator mode** names the Mac's own screen "Built-in display" and says what each screen shows when presenting. With no PIN set, leaving asks for none.
- **Slideshows** draw a step's sun, wind or other hero a little smaller, so its option rows stay whole. The table's ribbon clock follows the play head like the controller's.
- The **tour** stays away once you have clicked, counts as seen after it shows once, and says Move up and Move down.
- **Visitors** never see a layer's id. Data layers (GeoJSON, pictures, web maps, plans, slideshows) show no gallery text until you write a description. **Ready to present?** points out both.
- **Home** shows Your tables before What's new, with Duplicate, Open read-only and Delete always visible and Delete set apart.

![Create the table says what is missing](docs/screenshots/582-create-says-what.png)

![Slideshow step with whole sun controls](docs/screenshots/577-showcase-sun-controls.png)

![Ready to present? flags visitor words](docs/screenshots/586-ready-to-present.png)

### Fixes

#### The table no longer resets while people are using it (#604)

The table goes back to its welcome after 3 minutes only when nobody has done anything on any screen (#604). Before, each controller page counted only its own touches, so a demo driven from the editor, a phone, the guide's phone or the table reset itself every few minutes, and a second controller screen that nobody touched reset it even while the main one was in use. The host now keeps one timer for the whole table, and every screen tells it when someone touches it. "Back home after" in Welcome and languages still sets the time, and 0 still means never.

![Sunlight still open on the controller after 35 s of mouse use on the table, with the idle time at 15 s](docs/screenshots/604-still-open.png)

![Back home after, in Welcome and languages, now says what counts](docs/screenshots/604-setting.png)

#### OpenStreetMap fetches get through when the servers are busy (#603)

Fetching buildings, trees, streets or water from OpenStreetMap now gets through far more often (#603). Each request asks for a small share of the server, which a busy server still accepts. MR Studio waits for its turn when the server says when one frees, and leaves a server alone for 30 s after it says "too many requests", as the server's operators ask. Parts that already came back are kept, so trying again only asks for what is missing. A third public server (VK Maps) is asked when the other two are busy.

![The Fetch everything dialog waiting for a free turn](docs/screenshots/603-waiting-for-turn.png)

#### Controller pages keep a title while it is typed (#572, #590)

Quick changes in the Controller pages dialog, such as moving a panel and then typing its title, no longer lose the title (#572). A late reply to one of the dialog's own saves used to take it back a step and redraw it under the typing.

![The Controller pages dialog with the panel title kept](docs/screenshots/572-pages-title.png)

The end-to-end test's tap on the wind dial now always lands on the dial's top (#590).

#### The presented table draws far less each frame (#596)

On a Mac, the presented Chalmers table ran at about 4–5 frames a second (#596). Its ambient layers redrew whole pictures of the site many times a second, and WebKit draws those on the processor. Now each layer draws only what moves:
- Street glow draws its streets once and pulses them by fading.
- Trees redraw a third of their crowns at a time.
- Building lights draw their soft glow once.
- Cars, people and transit redraw up to 30 times a second.

The table looks the same. In a test on the same site, the layers' own drawing time per frame fell from about 245 ms to about 100 ms, and street glow fell from about 60 ms to about 12 ms.

![Before and after: the same streets, trees, lights and traffic](docs/screenshots/596-same-look-less-drawing.png)

#### Fixes from the Mac user test: screens dialog, phones status, read-only copy, controller buttons (#573, #574, #575, #576)

**Screens and calibration** opens at its full height on a Mac again, instead of a thin strip. Settings and the operator window now agree with the editor on whether phones can join, including through the phone relay. A table opened read-only keeps its **Read-only** badge after operator mode or any other reopen, and the status bar says how to keep changes. A controller with many buttons fits them: the rails tighten when they are full and fade where there are more to scroll to.

![Screens and calibration at full height](docs/screenshots/573-screens-dialog.png)

![A controller with twenty buttons, tightened to fit](docs/screenshots/576-controller-rails.png)

## 0.51.0 (2026-11-26)

### New

#### Big tables stay fast: the analysis grid follows the ground (#513)

A table made in the app always worked out sun, wind and shade on 1 m squares. A 4 km table had almost ten million of them and crawled, and a 10 km table was refused with a message about a file setting (#513).

Now the squares follow the ground: 1 m for a neighbourhood, 3 m for a 4 km district, 6 m for a 10 km city, about two million squares in every case. **Analysis detail** in Table size and place says what the table uses and lets you choose Fine, Normal or Coarse; the choice is kept when the table is resized. Tables you already have keep their squares until you resize them or choose a detail.

![Analysis detail in Table size and place](docs/screenshots/513-analysis-detail.png)

#### A table asks before it runs its own programs (#506)

A table can bring programs with it: services the app starts, and the code of its own layers. Opening a table file from an email used to run them without a word (#506). Now MR Studio names them and asks first: **Run them**, **Open without them** or **Cancel**.

Tables made on this computer are never asked about. A folder you open is asked about once. A table that arrived as a `.mrstable` file is asked about once, and again if an update brings other programs. Opened without them the table still shows: its services are held, and its own layers say they are not running.

![The question MR Studio asks before a table's programs run](docs/screenshots/506-ask-before-programs.png)

![A table opened without its programs: its own layer says why it is not running](docs/screenshots/506-opened-without.png)

#### What a table keeps for offline use has a limit, and you can see it (#516)

A table keeps every map tile, map picture and service answer it fetches, so it works without the internet. Nothing ever removed any of it, so a table that ran for months, or was moved around a city, only grew (#516).

Now the kept files stay within a limit (500 MB of maps, 200 MB and 2000 answers per service). When a table starts, and once a day, the files fetched longest ago are removed. The media library says how much is kept and has a **Clear** button; your own files are never touched.

![Kept for offline use, under the media library](docs/screenshots/516-kept-for-offline.png)

#### Open a table read-only (#565)

Each table on Home has **Open read-only**. MR Studio opens a copy of the table, with its calibration, so a demo, a test or a busy open day can change layers, settings and sketches without anything reaching the table itself. The title bar says **Read-only**; **File › Save As…** keeps the changes as a new table if they turn out worth keeping.

![The editor's title bar on a table opened read-only](docs/screenshots/565-read-only.png)

#### A team's own layer gets the SDK's types (#508)

A layer written in a team's own repository had nothing to check it against: the editor said "Cannot find module '@mrstudio/sdk'", there was no completion, and a mistyped `ctx` call showed up only on the table (#508).

`mrstudio layer new` and `mrstudio layer build` now write the SDK's types into the package (`types/mrstudio-sdk.d.ts`), brought up to the installed app on every build. The editor completes and checks what you write, and `npm run typecheck` checks a layer without building it. Nothing is installed from npm for it.

![A mistake in a layer, caught outside the MR Studio repository](docs/screenshots/508-sdk-types-outside.png)

#### An older MR Studio says which version a table needs (#509)

A table made on a newer MR Studio used to fail on an older studio computer with whatever it tripped over first: an unknown setting, a missing layer, an error inside a layer's code (#509).

Now a table carries the version of the newest MR Studio that changed it (a one-line `mrstudio.version` file beside site.json, written by the app). An older app that cannot read the table says "This table was made with MR Studio 0.55. This computer has 0.49. Update MR Studio on this computer to 0.55 or newer." One that can read it says the same once and offers **Open anyway**.

![The question an older MR Studio asks](docs/screenshots/509-made-with-newer.png)

A team's own code layer says which MR Studio it needs (`requires.app` in layer.json, written by `mrstudio layer build`). On an older app the rest of the table shows and that layer says what to install.

![A layer built for a newer MR Studio says so](docs/screenshots/509-layer-needs-newer.png)

The site template's check installs the version the table names.

### Fixes

#### A drawing is never stretched to the table (#559)

A Masterplan drawing with no corners is now fitted inside the table at its own proportions, centred, turned as set, instead of being stretched to the table's shape. Placing it by hand in the editor starts from that shape too, so the preview while dragging is no longer distorted. **Fit to the table again** (was Fill the table again) goes back to it. A drawing of the table's own shape fills the table as before.

#### Undo after an import brings your data back (#512)

Bringing in new buildings, terrain or any other data used to write over the file that was there, so Undo put the settings back but not the data (#512). One click on "Fetch from OpenStreetMap" could cost hand-cleaned buildings for good.

Now new data is saved beside the earlier file (`buildings.v2.geojson`), and Undo, Redo and the version history show the data of that moment. The last three earlier versions of each file are kept, and table files you share carry only the one in use. A picture or sound added under a name that is taken no longer replaces the one a slide shows.

![What the table uses after an import, Undo and Redo](docs/screenshots/512-import-keeps-data.png)

#### A broken layer says why, every time (#510)

Some ways a team's own layer can fail left no trace: the table just showed nothing (#510). Now each of them shows as trouble in the editor, on the controller and in Copy diagnostics, with the reason:

- its code does not load ("its code could not be loaded: SyntaxError …"),
- it throws on every frame (it is stopped and tried again, instead of half-drawing sixty times a second),
- it never finishes starting ("it has not finished starting after 20 s").

Two fixes underneath: one layer's mistake in handling an update no longer keeps that update from the other layers, and a request the table never answers now fails after 30 seconds instead of waiting for ever.

![Three layers with a red dot in the editor; the selected one says it kept failing while it ran](docs/screenshots/510-layers-say-why.png)

#### One failed request no longer stops the table (#507)

If the host tripped over one request while it held the table's state, every request after it failed too, and the table stayed dead until the nightly restart or a person (#507). Now such a failure costs that request only: the screen that asked is told, the operator log gets a line, and the table answers the next request as before.

The watchdog has one more step for an unattended table. When a window still does not answer after it was reloaded and the windows were opened again, the table itself is started again.

![The diagnostics report with the incident, from a table that kept answering](docs/screenshots/507-fault-contained.png)

#### The app and the assistant no longer trip over each other's saves (#515)

The app and the MCP server both save `site.json`. A save by one could be read half-written by the other, which left a broken entry in the version history and a "site.json does not load" notice, and a change saved in between could be silently undone (#515).

Every save now replaces the file in one step. The app waits a moment before it believes a file that looks cut off, and the MCP server no longer writes over a change the app made since it read the table: it reads again and makes its change again. The calibration is saved the same way, so a power cut cannot leave half a file.

#### Moving through the hours of a raster no longer reads each file again (#534)

Cool paths asks for one prepared raster per hour. Going back to an hour that had already been shown loaded and checked `site.json`, opened the GeoTIFF and resampled every cell again (#534).

The host now keeps each resampled raster after the first read, up to 256 MB of them. It reads a raster again only when the file or `site.json` has changed.

#### File › Settings opens big enough for the screens and calibration (#558)

The Settings window, where the screens are picked for Present and the projector is calibrated, now opens at most of the display instead of a fixed 1080 × 720, and opens at the size it was last left at. The page grows with it, and the map of the screens gets taller in a taller window.

#### Clicking a slide keeps the slideshow open (#562)

In the editor's slides, clicking a slide that shows one of the table's layers now shows that slide inside the slideshow, and opens the slideshow first if it is closed. Before, it opened the layer on its own and closed the slideshow. A small settings button on such a slide still goes to the layer's own settings, and says that this closes the slideshow.

#### Wind shows the trees it slows (#561)

While **Trees slow the wind** is on, the trees' crowns show faintly over the moving air, so it is clear where the wind slows and why; switching it off takes them away with their drag. On the Chalmers table the trees lower the mean wind at walking height by about a fifth and slow a sixth of the ground by more than 0.5 m/s, on the graphics card and the processor alike; the speed map under the particles shows it best.

![Wind with trees on (left) and off (right): the park strip slows behind the crowns](docs/screenshots/561-wind-trees.png)

## 0.50.0 (2026-11-26)

### New

#### Bird song draws its waveform (#555)

Points with sounds now draw the sound itself while it plays: a closed waveform round the point, its last second or so wrapped round a circle, that swells with each call and shimmers with high notes, inside the rings that already go out. It is on by default; the layer builder's Sound motion has **Waveform** and **Waveform swing** to turn it off or make it bigger.

![A thrush nightingale's call drawn round its point, four moments a few seconds apart](docs/screenshots/555-bird-waveform.png)

#### Operator mode for the exhibition computer (#394)

The exhibition computer can run a table with a small **operator window** in place of the editor (#394), so visitors at the controller never reach the editor or the desktop. The editor itself is unchanged.

- **Start in operator mode** in Settings, Phones and startup: MR Studio opens presenting the last table. **Operator mode** on the Present tab and **Open operator mode** on Home turn it on now.
- The operator window presents and stops the table, shows which screen is which, opens the screens again, and says whether each screen is running and how many phones are connected.
- Esc on a screen does nothing, and Ctrl+Shift+E brings the operator window back.
- **Leave operator mode…** and **Quit MR Studio…** ask for a 4 to 8 digit PIN. After five wrong ones it waits 30 seconds.
- A forgotten PIN is never a lock-out. **Forgot the PIN?** and starting with **Shift** held ask for this computer's password, and `mrstudio operator off` turns it off from a terminal.

![The operator window, its switch in Settings and the Present tab button](docs/screenshots/394-operator-mode.png)

#### The X-ray can be a hole in the table (#554, #553)

A Magnifier set to *X-ray: the layers inside it* has a new **The X-ray looks like** setting: *A hole in the table* draws the glass as an opening cut into the table. The walls darken towards the rim, the near edge throws shade across the front, the far lip catches the light, and there is no halo, so pipes and cables read as lying under the ground. The glass now always stays above the layers placed inside it, and a glass shrinking away at the end of a slide no longer floods the log with errors (#553).

![An X-ray as a hole in the Chalmers table, showing made-up pipes and cables](docs/screenshots/554-xray-hole.png)

### Fixes

#### Only the studio computer runs the table (#504)

With Phones on, anything on the phones' network could claim to be the controller and rearrange or wipe the table (#504). Now the table, the screens and the controller are accepted only from MR Studio's own windows on the studio computer. Everything else is a phone or the guide.

A web page from another site, open in a browser on the studio computer, can no longer move the table or replace its data either. Visitors' devices are no longer served `site.json`, the table's history, diagnostics or service logs, the join code is told only by the QR code, and a code cannot be found by trying them all: after 10 wrong codes in a minute an address waits.

![What the host answers a laptop on the phones' network, a page from another site and MR Studio's own windows](docs/screenshots/504-who-may-do-what.png)

#### Slides that show a layer keep the map and its controls (#551, #552, #560)

Two gaps found while building the Chalmers feature showcase:

- A slide that shows a layer of the table, such as a Magnifier X-ray, Sunlight or a custom layer, keeps the base map under it (#551). It used to draw on black. Pictures, videos and web maps still fill the table on their own.
- The controller shows that layer's own controls during its slide (#552), as when it is opened from its button: the Magnifier's navigator, Sunlight's sky and time slider, and a custom layer's settings.

![Before and after: the X-ray slide on black and over the map, and the controller with the glass's navigator](docs/screenshots/551-slide-scene-layers.png)

The Wind dial on the controller also keeps the direction a tap or drag left until the table confirms it, rather than turning back for a moment (#560).

## 0.49.0 (2026-11-26)

### New

#### Networks announce changes, and cars arrive on schedule (#338)

A network of flows can now announce a change at a step of its series (#338). With **Announce changes** on in the layer builder, a `note` column in the series dims the table round the row's point for a few seconds. The words, such as "The car chargers open", go to a **What changed** panel on the controller and never onto the table.

An `arrivals` column sends that many movers along the streets to a point during its step, like cars coming to a charger. The builder's Energy network test data now has a charger with both.

![The charger spotlighted at 08:00, cars driving to it at 18:00, and the controller's What changed panel](docs/screenshots/338-network-news.png)

#### What if a building were here? (#500, #81)

Visitors can change the place from their phones in Sunlight (#500, from #81). They can draw a new building, plant a tree, or tap a building or tree to take it away. The shadows and sun hours redraw with the change.

The changes live only in the simulation's scene, so every simulation on the table sees them. Nothing is saved: the controller can undo them, and closing Sunlight brings the real place back. Layers can do the same with the new `ctx.engine.edit` (host request `engine.edit`, see docs/contracts/engine.md).

![Before and after: a new 40 m block casts its shadow, a row of trees is planted, and a building is taken away](docs/screenshots/500-what-if.png)

## 0.48.0 (2026-11-26)

### New

#### Sunlight checks a daylight rule (#498, #81)

Sunlight has a new **Daylight rule** mode that colours the ground outside buildings as pass or fail (#498, from #81). The controller and TV show how much of the open ground gets enough sun, and whether the area passes.

- **Sweden (Boverket)** is the default. At least half of the open ground needs 5 hours of sun between 9 and 17 at the spring equinox.
- **UK (BRE)** asks for 2 hours on 21 March over at least half the area.

Each rule sets its own day. The hours and the share can then be changed to match a municipality's own numbers. Tree shade counts, and the trees' own colour is turned off so it doesn't blur pass and fail.

![Chalmers under Boverket's rule (33%, fails) and the BRE result (82%, passes)](docs/screenshots/498-daylight-rule.png)

## 0.47.1 (2026-11-26)

### Fixes

#### A template repository for a new table (#86)

A team starts its own table from the [site template repository](https://github.com/snjsomnath/mr-studio-site-template) with **Use this template** on GitHub: `site.json`, `data/`, `layers/`, a README for the team and a check that validates the table on every push, now at MR Studio 0.47.0. A fresh copy opens in the editor as it is.

![A fresh copy of the template open in the editor](docs/screenshots/86-site-template.png)

## 0.47.0 (2026-11-26)

### New

#### Phones can look when the table is full, and add words to their marks (#462)

A phone that joins when every seat is taken can still look around, and gets a seat when one frees up. In Sketch, a phone can add a few words to its last mark. The table shows only a small ring, and the controller shows the words once "Show what the phones said" is on.

![Words on the marks, on the controller](docs/screenshots/462-controller-words.png)
![A phone watching a full table](docs/screenshots/462-watching.png)

#### One play head for every view (#373)

A layer that plays through time now keeps one play head that the table, the controller, the phones and the TV all read (#373). The table tells the host where the time is and how fast it moves (`ctx.clock.set`), and every view works out the time in between, so the controller's time slider, its hero and TV panels bound to the time follow the table smoothly while it plays, instead of jumping where play started. Stopping leaves the slider where the table stopped. Sunlight and Mobility use it: a playing day now sends about two updates a second instead of ten. Layers read it with `ctx.clock.now()`.

![The controller's Sunlight hero following the playing day, one and six seconds in](docs/screenshots/373-play-head.png)

### Fixes

#### A chip gauge keeps its half circle (#491)

A gauge at chip size drew its half circle as a sliver beside the number. It now keeps its own shape, as tall as the number. Before on top, after below.

![Chip gauges before and after](docs/screenshots/491-gauge-chip.png)

## 0.46.0 (2026-11-26)

### New

#### Mobility shows a map of values through the day, with or without trips (#486)

Each Mobility layer can now pick its own datasets under its settings (**Trips from** and **Map of values from**), so one table can tell more than one mobility story. A layer with no trips plays its map of values a step at a time, and the controller names each step from the data (for example 08:00, or "All day") instead of a clock. This is what the Universeum slow walkers need: extra walking minutes per district for each departure time.

![Slow walkers at 08:00 on the controller and the table](docs/screenshots/486-slow-walkers.png)

#### Wind feels the buildings around the table (#488)

A table can now bring in the buildings around it, up to 500 m past its edge (Add data, **Buildings around**). The wind simulation stands them around the table, so wind reaching the table has already passed real streets and blocks, as in a CFD run with a context ring. Nothing is drawn for them. Left: wind from the west arriving clean; right: the same wind after the buildings west of the table, with the gusts along the west edge gone.

![Wind speed without and with the buildings around the table](docs/screenshots/488-wind-context.png)

### Fixes

#### Gauges fill along their track (#491)

A gauge past half its range drew its fill on the wrong circle, detached from the track. It now fills along the half circle at every value, on tiles and chips. Above: before; below: after.

![Gauges before and after](docs/screenshots/491-gauge.png)

## 0.45.2 (2026-11-25)

### Fixes

#### CoolPaths starts smoothly on a city-sized table (#492)

CoolPaths now works out its walks in the background and draws its map of roofs and water once per file. On a city-sized table you can keep using it while it searches. On the Universeum table, its longest pause at start fell from about 2.5 seconds to about 1.2 seconds, and the total time the table stops while starting it halved.

![Pauses before and after](docs/screenshots/492-coolpaths-start.png)

## 0.45.1 (2026-11-25)

### Fixes

#### Big tables draw without stopping (#483)

The base map now draws a city's buildings and streets a few milliseconds per frame, and Building lights draws its glow around the buildings once and reuses it. A table with tens of thousands of buildings no longer stops for seconds while the map is drawn, and the lights don't hold up every frame. On a test file with 64,397 buildings, the base map's longest pause fell from 2.4 s to under 0.1 s, and a Building lights frame from 2.3 s to about 0.1 s. When a building briefly goes dark, its windows go out but its soft outline glow now stays.

![Pauses before and after](docs/screenshots/483-sliced-drawing.png)

#### Street networks are built once, off the table's thread (#484)

Traffic, street life, street glow and CoolPaths build their street networks in the background now, and keep them until the streets file changes. A second layer on the same streets, or the same layer turned off and on, starts straight away. On the Universeum table (87,761 street segments), this takes about a second of street parsing and graph building off the table at start, and close to another second off every CoolPaths start.

## 0.45.0 (2026-11-25)

### New

#### Make the controller's pages in the editor (#155)

**Design › Controller pages…** makes pages of panels for the controller by hand: numbers, bars, lists, gauges, keys, maps and words, each fixed or filled from what a layer publishes. A new panel goes in the first free place on the 12 by 6 grid. Move it with the arrow buttons or keys, or click a highlighted cell; nothing is dragged. The bar over the grid shows what the page asks visitors to read, at most 24 reads and 8 panels, and a panel that does not fit is refused with the reason. Pages take turns for the time you set, and the controller picks up changes at once. Without pages, the controller shows the open layers' own panels as before.

![Controller pages](docs/screenshots/155-pages-editor.png)

## 0.44.0 (2026-11-25)

### New

#### An ambient glow around the model (#476, #263, #427, #86)

The projector's blank space around the model can glow softly in the model's own colours, like the lights behind some televisions. Turn it on under Design › Table size and place, beside the ribbons: choose how strong it is, and whether each edge glows in the colours along it or the whole margin takes the model's one dominant colour. Colours ease over about a second, the ribbons stay on top, and a layer can turn the glow off or give it a colour of its own while it is on.

![The glow around Sunlight and Wind](docs/screenshots/476-ambient-glow.png)

![The setting in Table size and place](docs/screenshots/476-glow-setting.png)

#### Big data files no longer freeze the table

A large map file is now read in the background, and every layer that needs the same file shares one read. A layer with tens of thousands of shapes draws them a few at a time, so the table keeps moving. On a 50 MB file of 64,000 buildings, the table no longer stops for 0.7 s while the file is read and 1.9 s while it is drawn. The Mac's WebKit check is back to blocking a pull request when it fails, and a team's own table repository can start from the new site template in `templates/site`.

![The longest pause on the table, before and after](docs/screenshots/263-worker-pauses.png)

#### Layers read nested data, lists of flows and bound yes/no values (#373)

Several things a code layer needed workarounds for now work as they are:

- An entity set's `key`, `label`, `group` and facts can name a nested property by a dotted path, such as `ecom.name`.
- A widget's list prop can be bound as a whole, with its items checked as they arrive.
- A bound yes/no or number that a layer published as text is read correctly.
- A team widget can say its own words in the visitors' language with `env.say`.
- A network link can hold its whole day of flows as one list (`flow_hourly`), so the `network` motion plays it with no series table.

The shared play head is still to come.

![A network playing the flows held on each link](docs/screenshots/373-network-lists.png)

#### A new version of a presenting table waits for the show to stop (#401)

Opening a table file of the table that is on the screens no longer refuses. Home offers **Update when the show stops** or **Stop and update now**. A waiting version is kept by the app and goes in when someone stops presenting, at the nightly restart or the next time the app starts, and Home says it waits until then. A table that is open only in the editor updates and opens again.

![Update when the show stops](docs/screenshots/401-same-table-presenting.png)

## 0.43.0 (2026-11-25)

### New

#### An AI assistant suggests features that fit your idea (#477, #473, #374, #335)

An AI assistant using the MCP server can now suggest features that would help your idea, including ones you would never search for. Tell it the idea, and `suggest_features` returns three to five features with a one-line reason each. Some reasons come from your words ("you mentioned residents"). Others come from the table itself, such as "the model leaves the top and bottom of the projection free" or "nothing moves on the map at rest yet". Each suggestion also comes with the exact step that switches it on, and the assistant offers suggestions without applying them. After making a table, bringing in data, adding a layer or changing settings, the assistant gets one quiet "you might also like", and never the same one twice. Features that are coming, such as the ambient glow, are named as coming.

Every layer's suggestion is written from its own layer.json. The docs check now fails when a table setting has no suggestion card. The server also knows that two layers can be open at once, that phones show every layer, and that a layer whose controller centre is a map or panels needs no code.

![suggest_features for a tram exhibition, from the table alone, and a hint after adding Wind](docs/screenshots/477-suggest-features.png)

## 0.42.0 (2026-11-25)

### New

#### Add data says what each column holds, and pictures can be placed on the map (#52)

Bringing in a dataset of your own now shows what MR Studio reads each column as: the column that names each row, values, kinds, when and where. A picture brought in with its side file (such as `overlay.png` with `overlay.json`, which gives its west, south, east and north edges) becomes a Picture layer placed on the map by those edges. Any Picture layer can be placed this way under More settings › Place on the map by its edges. Layers added from the media library or Add data now keep the file they were given after a reload.

![What the columns hold](docs/screenshots/52-columns.png)

#### A button's side is set in its Format pane (#58)

The side of the controller a layer's button sits on is now set in one place: the Side switch in the layer's Format pane. Rows in the layer list can no longer be dragged, and right-click › Move to the other side is gone, since almost nothing else in the editor is dragged. The list still shows the Left and Right groups, and Move up and Move down change the order.

![Side in the Format pane](docs/screenshots/58-side-format.png)

### Fixes

#### The New layer gallery shows a picture of more layers (#409)

Base map, Sight lines, Picture or video and Sketch now show a picture of what they draw in the New layer gallery, next to the Masterplan, Slideshow and Reveal line pictures from the last release. `scripts/layer-previews.cjs` puts a stand point and sketch marks on the preview site through the layers' own tools. Web map, Video walk, Field walk and the Magnifier still show their icon, because they need a service, a video, a walk or a hand to draw anything.

![Story layers in the gallery](docs/screenshots/409-gallery.png)

## 0.41.0 (2026-11-25)

### New

#### Facts that read well, a When slider that says the year (#407, #408, #410)

A tap-to-read layer's facts can have their own name and unit, and a 0 to 1 share can read as a percentage: "Green 31 %" instead of "Green share 0.31". The Interaction tab has a name, a unit and ×100 for each fact. The When slider of a layer through time says the year it lands on, and with a series of columns it steps from one to the next. The gallery has pictures for the Slideshow, Masterplan and Reveal line, and your own layers show their data. The model-runs example speaks Swedish throughout, and a slow table PC no longer lets the sun's clock run on after a pause.

![Facts with their own names and units on the controller](docs/screenshots/410-controller-facts.png)
![Each fact's name, unit and ×100 in the Interaction tab](docs/screenshots/410-builder-facts.png)
![The When slider reads 2020](docs/screenshots/408-when-slider.png)
![Story layers in the gallery with pictures](docs/screenshots/409-gallery-story.png)

## 0.40.0 (2026-11-25)

### New

#### Click the map to select a layer (#425)

A click on the editor's map selects what drew there, as in a drawing program: the topmost layer with a mark, a shape, a map feature or a field under the pointer. An item opens in its layer, and map life selects its row under At rest. A layer that reads clicks itself, such as CoolPaths' ends or Sunlight's spot, keeps them while it is open, and a drag or a pan is not a pick. Layers need no changes: the table finds the pixels each layer drew.

![Lit buildings selected by a click on the map](docs/screenshots/425-map-pick.png)

#### One authoring page, numbers in the visitors' language, and a drawing that follows its frame (#87, #397, #405, #426)

The old scene composer is retired: `/compose` now opens the editor, the one place to author a table.

Visitors' screens write numbers in their language: **5,0 m/s** in Swedish, 5.0 m/s in English, with 270° and the 24-hour clock in both. Typed numbers read with a point or a comma. One formatter in the SDK does it for the controls, the controller tiles, Sunlight and Cool paths.

![A phone in Swedish](docs/screenshots/397-swedish-phone.png)

Moving a Masterplan drawing by its frame, the drawing itself follows the hand before the table redraws it. Arrow keys nudge it (Shift for larger steps), **[** and **]** turn it, **+** and **−** scale it, and the frame's buttons sit below the table so they never cover its handles.

![The drawing follows its frame](docs/screenshots/405-drawing-drag.png)

The editor's end-to-end check now runs on every pull request.

#### Room for the map, a phone beside it, several layers at once, and a sharper search (#388, #389, #399, #464)

**Shrink controller**, on the controller's caption, docks it as a small live picture in the corner so the map gets the canvas; click the picture to enlarge it again.

![The controller docked small](docs/screenshots/388-controller-small.png)

**View › Phone** shows a visitor's phone beside the map, live.

![A phone beside the map](docs/screenshots/389-phone.png)

Ctrl-click (⌘-click on a Mac) or Shift-click selects several layers in the list; Show, Hide and Remove act on all of them. A table with no layers shows **Insert a layer** on the map, and dialogs order their buttons the way each platform does.

![Two layers selected](docs/screenshots/399-multi.png)

![An empty table](docs/screenshots/399-empty.png)

Search (Ctrl+K or ⌘K) puts the exact match first, then names that start with or hold what you typed, and leaves out matches that only come from a description once a name matches.

![Searching for field walk](docs/screenshots/464-search.png)

#### File › Version history… (#395)

**File › Version history…** lists every saved version of the table on this computer: who made it, when, and **What changed**, such as "Wind: wind speed 5 → 8 m/s" or "Added Sun study". **Go back** restores one as a new version on top, so nothing is lost and Undo takes it back. An AI assistant can do the same through the MCP server's `list_versions` and `restore_version`.

![Version history](docs/screenshots/395-version-history.png)

### Fixes

#### The guide stays open behind a fix, starter tables in Design, and Settings… under File on a Mac (#469, #470)

A fix opened from the setup guide, such as **Write a welcome**, opens its dialog over the guide; closing it brings you back to where you were. **Design › Starter tables…** opens the guide at *Start from…* on any table, so Climate, Movement, Story and Blank are there after the guide is closed.

![Starter tables](docs/screenshots/469-starters.png)

On a Mac, **Settings…** is under File as well as in the MR Studio menu (⌘,). **Table size and place…** opens at the large dialog size.

![Table size and place](docs/screenshots/470-place.png)

#### Two authors at once (#396)

When an AI assistant, another editor window or the controller changes the table while you edit it, the list, the canvas and the Format pane update in place. The field you are typing in is never replaced: a notice offers the other value (**Use theirs**), and yours is kept when you finish.

![A name changed elsewhere while typing](docs/screenshots/396-two-authors.png)

#### A larger Welcome and languages dialog (#468)

**Design › Welcome and languages…** opens at the large dialog size, so the welcome, the languages and the translations have room, and its tick box lines up with the other fields.

![Welcome and languages](docs/screenshots/468-welcome.png)

## 0.39.0 (2026-11-25)

### New

#### Two layers at once, such as Wind over Sunlight (#473)

Hold a layer button on the controller until the ring round it closes, or Shift-click it with a mouse, to add that layer to the open one. Letting go before the ring closes adds nothing, and a plain press still opens one layer alone. At most two are open, and a third replaces the older. The controller shows the newest layer's controls, with a chip for the other: press it to swap, or press its × to close it. A layer turned on from a phone joins the open one in the same way. The slideshow, Picture or video and the video walk always open alone (`"combine": false` in layer.json), and **Two layers at once** in Table settings turns the feature off.

![Holding Wind: the ring grows round its button](docs/screenshots/473-hold.png)

![Wind's controls in front, with a chip for Sunlight](docs/screenshots/473-controller.png)

![Sunlight's sun path and Wind's ribbons on the table together](docs/screenshots/473-table.png)

## 0.38.2 (2026-11-25)

### Fixes

#### Tables start, reset and present at rest, with the base map at the bottom (#419, #471)

- **No layer opens by itself (#419).** A layer with a button on the controller now starts closed when the table opens, and closes on Reset and Present, even if the table had saved it on. Layers added in the editor are no longer saved on. Before, every layer added from the gallery was saved on, so the Chalmers table opened Trees, Reveal line, Roads and Field walk at start, on Reset and on Present.
- **The base map stays at the bottom (#471).** A base map lies under the rest of the map at rest wherever the scene lists it, so it can no longer cover the street glow, lights, trees and traffic.

![Base map moved to the end of the scene: before and after](docs/screenshots/471-base-map-bottom.png)

## 0.38.1 (2026-11-25)

### Fixes

#### Field walk closes like a layer (#466)

Field walk now closes when you close it or pick another layer, like any layer. Before, its viewer stayed on the controller. To keep the spots under a Reveal line or a Magnifier, add Field walk inside that layer in the editor.

![Controller after closing Field walk](docs/screenshots/466-closed.png)

## 0.38.0 (2026-11-25)

### New

#### A tour of the editor, Add inside a layer, and roomier dialogs (#451, #453, #457, #459, #460)

The first time the editor opens, a short tour points at the ribbon, the list, the map and controller, the Format pane, the status bar, Present and Help. Untick **Show this tour when the editor opens** to stop it; **Help › Tour of the editor** shows it again.

![The editor tour](docs/screenshots/451-tour.png)

**Insert › Add inside…** (also on a layer's right-click menu and under *In this layer* in its settings) puts a layer inside the selected one, so it comes on with it. The Magnifier's two modes are now called **Magnify** and **X-ray**, and the layer gallery has an **X-ray glass**: the Magnifier set to show what is put inside it.

![Add inside and the X-ray glass](docs/screenshots/453-add-inside.png)

Dialogs are larger, and Open data gets the most room. **Insert › 3D model** opens the model importer itself instead of the Media library. **New layer** is on Insert only; Home works on what is already on the table.

![Open data](docs/screenshots/457-open-data.png)

Fixed: the starter tables in the setup wizard and the editor's newest dialogs had lost their layout, because one stylesheet left a block open. A test now checks every stylesheet closes what it opens.

## 0.37.0 (2026-11-25)

### New

#### A full map in the controller's centre, coloured by data, with no code (#374, #412, #420)

A layer's `stage` can now be a map: `"stage": { "map": { ... }, "panels": [...] }` fills the centre under the layer's name with the site's map, and up to four small panels sit along its bottom edge. Map panels and map stages can colour every feature by data with `fill_by` and `stroke_by` (a feature's property, an entity's value as visitors change it, or a value the layer publishes), along a colour ramp or by category, and write a property on each feature with `labels`. Drag and pinch zoom the map, and Reset frames the table again. A tap can also press one of the layer's named actions. `samples/map-stage-example` plans what each building becomes.

![A map stage: buildings filled by the use visitors give them, a legend and a goal beside the map](docs/screenshots/374-map-stage.png)

![Zoomed in, with Reset](docs/screenshots/374-map-zoomed.png)

#### The controller says when the table isn't open

With no table window open, nothing runs, so a layer's live values and legend stay empty. An open layer now says "Open the table to see live values here." until a table opens.

![Sunlight on the controller with no table open](docs/screenshots/412-no-table.png)

#### Full screen in the Mac app

The Full screen button in the controller's map controls now works in the desktop app on a Mac, where the app's web view has no full screen of its own: the app makes the window full screen. A browser that can't go full screen no longer shows the button.

## 0.36.0 (2026-11-25)

### New

#### Starter packs: draw a layer in QGIS, Illustrator, Photoshop or PowerPoint (#450)

**Insert, Starter pack…** (also **File, Export starter pack…**) makes a zip of the table's basics to draw on in another program: the table outline, tile grid, building footprints, street network, projection area and at-a-glance boxes. Tick what goes in and which programs it is for, see it on the right, then **Save…** or **Email…** it. QGIS gets GeoJSON and a picture that lands in place, Illustrator a layered SVG at the table's real size, Photoshop one PNG layer per feature and PowerPoint a slide the table's shape, with a README of steps for each and how to bring the result back. On the table canvas, a picture, a drawing or data made on it comes back exactly over the table. The command line (`mrstudio starter-pack`) and the MCP server (`export_starter_pack`) make the same pack.

![Choosing what goes in the pack](docs/screenshots/450-dialog.png)

![A pack's guides with the projection area and an at-a-glance box](docs/screenshots/450-pack-preview.png)

## 0.35.0 (2026-11-25)

### New

#### A new table in three steps, and one Settings window (#390, #393, #384)

The new-table guide now has three steps, like PowerPoint's start screen: **Name and place**, **Data** (fetch open data or bring in files) and **Start from…**, a starter table. *Climate*, *Movement*, *Story* or *Blank* each sets the layers, a little life on the map at rest and a controller theme; another pick takes back what the first added. **Open the editor** finishes, and Present › Ready to present? says what is left. An empty table no longer reopens the guide.

![Start from…](docs/screenshots/390-start-from.png)

**Displays and settings** is now **Settings** (File › Settings…, ⌘, or Ctrl+,), in two groups: *This computer* (Screens, Calibration, Colour, Phones and startup) and *MR Studio* (Updates, Command line, Sources and keys). In the app, Present › Screens and calibration… opens it, so screens and colour are set in one place. **All tables** is File › Open…, and the MR Studio logo runs it.

![Settings](docs/screenshots/393-settings.png)

### Fixes

#### The field walk shows on the controller (#458)

Opening Field walk now shows its photos and sounds on the controller. Before, the viewer was always hidden. While no other layer is open it takes the centre like any layer. With a Reveal line or Magnifier open it keeps one line, and it comes back when that layer closes.

![Field walk on the controller](docs/screenshots/458-controller-viewer.png)

## 0.34.0 (2026-11-25)

### New

#### Sharper magnifier, and Snap to buildings for drawings (#413, #379)

- **The Magnifier shows more layers sharply (#413).** The Base map (the table's own streets and buildings, and the buildings over the stand-in dark map), Map data (places, lines and areas), Street glow, Building lights and Public transport now draw themselves again at the glass's size instead of being enlarged from the table's pixels. Tiled base maps and pictures are still enlarged.
- **Snap to buildings for a Masterplan drawing (#379).** The drawing's frame on the editor's map has a Snap to buildings button. It moves, turns (up to 3°) and scales (up to 15 %) the drawing so its lines lie on the table's building footprints, and says how well they match.

![Snap to buildings, before and after](docs/screenshots/379-snap-drawing.png)

#### Phones open every layer, with a map to draw on (#335, #423)

A phone lists every layer of the table, in a light theme. Tapping one opens its own page with its switch and Controls and Map tabs; opening a page changes nothing on the table. The map has a light base map, the buildings and the table's edge: two fingers pan and zoom, Fit table goes back to the whole table, and it opens full screen. The Sketch layer gains a Pen and an Arrow, and each phone can take back its own last mark. Where a phone's mark lands, the table shows that phone's animal on its colour for a moment.

![The list of layers, Sunlight's controls, the sketch map and the map full screen](docs/screenshots/335-phone-pages.png)

![A pen stroke, an arrow and an area from one phone, each with the phone's fox as it lands](docs/screenshots/423-table-cue.png)

#### Look after the phones during a session

The Developer window has a Phones panel: pause every phone (they can look around but change nothing), let one phone go, end the round (every phone goes and the sketch is cleared), and download a log of what the phones did.

![The Phones panel](docs/screenshots/335-dev-phones.png)

![A paused phone, and a phone that was let go](docs/screenshots/335-phone-paused-let-go.png)

## 0.33.0 (2026-11-25)

### New

#### Masterplan phases step from anywhere, a finale that marks every phase, and a glass with slow light (#421, #419, #416, #415, #404)

- **Masterplan phases step through the host (#421).** The host counts the drawing's phases as the layer opens, so the controller's ◀ ▶, phones, the MCP server and a slideshow's advance actions step a Masterplan even before a table window is open. The table then adds the phase names without moving the reveal.
- **Present starts at rest (#419).** Present closes the layer the editor had open, as Reset does, so the controller and table start at the map at rest.
- **Finale marks (#416).** With "End with every phase together", the finale marks each phase's middle with a dot and a pulsing ring in its colour, landing one after another (`marks`, on by default).
- **Caustic light in the Magnifier's glass (#415).** Two slow rings of warm light sweep outward every 8 seconds, lighting only the lines under the glass. It is off when the viewer asks for less motion, and the layer can turn it off (`caustic`).
- **Courtyards flatten too (#404).** When the ground is a surface model with the buildings in it, a courtyard narrower than 8 m is levelled whole, and a wider one where it stands more than 1 m above its own ground.

![Finale marks on the table](docs/screenshots/416-finale-marks.png)

## 0.32.1 (2026-11-25)

### Fixes

#### The Mac install script runs again (#443)

`bash scripts/install-latest-mac.sh` stopped with "VERSION…: unbound variable" on the bash that ships with macOS. It now downloads and installs the release as before.

## 0.32.0 (2026-11-25)

### New

#### Field walk: photos and sounds from a walk around the place (#445)

Visitors walk the place with their phones and mark spots, each with a photo or a sound. Spots are kept on the phone and sent whenever the table can be reached. At the table every walker's spots show in their colour, and the controller shows the photo or plays the sound of the spot picked, from a strip, with ‹ ›, or by clicking its dot on the table.

![A spot's photo on the controller](docs/screenshots/445-controller-photo.png)

![Marking a spot on a phone](docs/screenshots/445-phone-mark.png)

![Two walks on the table](docs/screenshots/445-table.png)

The walk stays open alongside other layers, so its spots sit on top of a Reveal line or a Magnifier's X-ray.

![Spots over a Reveal line](docs/screenshots/445-with-reveal-line.png)

## 0.31.0 (2026-11-25)

### New

#### The table opens with a slow zoom-in (#446)

When the table starts, the map at rest begins zoomed out over the city around it, holds a moment, then slowly and smoothly zooms in to the table, as the Lindholmen table did. Reset on the controller plays it again; switching layers does not.

![The opening zoom on the Chalmers table: zoomed out at the start, on the way in, and landed](docs/screenshots/446-intro.png)

## 0.30.1 (2026-11-25)

### Fixes

#### Command search shows its results on the Mac (#441)

Cmd+K command search keeps a steady height, so its list of results shows on the Mac too. Before, WebKit squashed it to one cut-off row between the field and the footer.

![Command search with its results](docs/screenshots/441-command-search.png)

## 0.30.0 (2026-11-25)

### New

#### The editor is laid out like PowerPoint again (#392, #382, #383, #385)

The ribbon has PowerPoint's tabs: **Home** for what is selected, **Insert** for layers, data, pictures, video, sound and 3D models, **Design** for the controller's theme and button style, **Present** for Ready to present?, Rehearse, Present and Share, **View** and **Help**. Opening a tab changes the ribbon only: what is selected and what the map shows stay as they were. Every tab fits a 13-inch laptop.

Settings of the whole table are dialogs, as Slide Size is: **Design, Table size and place…** (name, place, size, time zone, where visitors stand) and **Welcome and languages…**. This computer's screens, calibration, colour and quality are in **Present, Screens and calibration…**, and every file of the table in **View, Media library…**. Map life sits under **At rest** in the list, each with an eye to turn it on or off. The setup guide now only starts a new table.

Behind it, every command and setting is declared once and the tabs are a layout file, so moving a command is a one-line change and a test checks that each setting has one home.

![The Home tab with a layer selected](docs/screenshots/382-home.png)

![Table size and place](docs/screenshots/382-table-size-and-place.png)

![Every tab of the ribbon at 1280 pixels](docs/screenshots/392-ribbon-1280.png)

## 0.29.1 (2026-11-25)

### Fixes

#### Open data that arrives, layers that line up, phones that stay (#424, #411, #414, #422)

**OpenStreetMap no longer hangs.** The second mirror was the same silent server as the third, and each try waited 200 s. Now each server is asked once, a server that has not started answering in 20 s is skipped, and a table wider than 1.2 km is asked in tiles, so the main server stops refusing buildings. The Fetch everything dialog says which server and part it is on, and when no server answers it says so within about a minute.

![Fetch everything says which server and part it is asking](docs/screenshots/424-progress.png)

**Buildings keep their heights** when a file mixes height names, for example `height` on most and `höjd` on some. The import notes how many came from another name.

**Custom layers line up with the map** (layer builder layers, place motions, blocks). They were drawn about 12 % too large when the table sat inside margins, and spilled past its edge. Before and after:

![Before: a custom layer drawn too large](docs/screenshots/414-before.png)
![After: the same layer on the buildings](docs/screenshots/414-after.png)

**Phones stay joined when the controller window goes.** Every window that carries phones now uses the same phone link, so when the controller closes, sleeps, or is hidden, the table takes over in a few seconds and phones come back on their own, without scanning again.

## 0.29.0 (2026-11-24)

### New

#### A frame meter shows what each layer costs (#262)

Press Ctrl+Shift+P on the table or controller, or choose Help › Show frame meter in the editor, to see frames per second, the worst frame of the last 10 seconds and how many milliseconds each layer takes per frame. When the table falls below 54 frames a second, the editor's status bar says so and its tooltip names the costliest layer and what to try. Diagnostics list each window's worst frame and costliest layers.

![The frame meter on the table](docs/screenshots/262-meter.png)

## 0.28.0 (2026-11-24)

### New

#### The editor says what it is doing, and when it lost the table (#68)

If the table stops answering, the editor says "Lost connection to the table. Reconnecting…", greys out what cannot be changed until it is back, and comes back by itself where you were. "Saved" waits for the table to confirm and shows "Saving…" until it has. While a simulation settles or shadows are worked out, the status bar shows the engine at work, with a progress bar, and it names the engine plainly ("CPU, slower" when there is no graphics card). A layer button in the ribbon stays busy until its layer is in, so a second click does not add a second one.

![Lost connection: the banner and the greyed-out panels](docs/screenshots/68-offline.png)
![The engine at work in the status bar](docs/screenshots/68-status.png)

#### See the map on its own, zoomed in, with the table's tiles

A bar above the canvas picks what fills the middle of the editor: the Map, the Controller, or Both. The map can be zoomed: Fit shows the whole table, 100 % shows it at the projector's own pixels, and + and − (or ⌘/Ctrl and the scroll wheel) go further. Hold space and drag, or drag with the middle button, to move around. The grid button draws the table's edge and its tile seams over the map, so you see where they fall.

![The map alone, with the table's edge and its 20 cm tiles](docs/screenshots/60-map-fit.png)
![The same map at the projector's own pixels](docs/screenshots/60-map-100.png)

#### Ready to present? One list of what to check (#63)

A Checks button in the status bar counts what is left before the table is ready to show, and opens the whole list grouped as Must fix, Should fix and Nice to have. Each item has a button that goes to where it is fixed: bringing in the streets Traffic needs, the time zone, the projector's calibration, a one-sided controller, buttons all hidden, an empty map at rest. Present asks first when something must or should be fixed, with Present anyway. The blue Next line shows the first thing the table must have. The MCP server checks a table with the same rules, so Claude and the editor name the same problems.

![The Checks list](docs/screenshots/63-checks.png)
![Before presenting](docs/screenshots/63-present.png)

#### Search every command with Cmd/Ctrl+K, and the keys on one sheet (#65)

Press Cmd+K (Ctrl+K on Windows), or the Search box at the top, and type a few words: "wind" goes to the Wind layer, "add sun" adds Sunlight, "zoom 100" shows the map at the projector's own size, "present" starts presenting. Every layer, the places in the list, the ribbon's tools and tabs, the view of the map and the Help pages are there. Cmd/Ctrl+/ shows every keyboard shortcut on one sheet, and Cmd/Ctrl+Enter presents. In the app, the menu bar has View (search, Map, Controller, both, Fit, 100 %, table outline) and Help (the guide, keyboard shortcuts, report a problem).

![Command search](docs/screenshots/65-commands.png)
![Keyboard shortcuts](docs/screenshots/65-shortcuts.png)

#### Every button says what it does, and Report a problem (#88)

Every button in the editor now shows what it does when the pointer rests on it, the small icon-only ones too, and tooltips name the keyboard shortcut where there is one. The Help tab has Search commands, Keyboard shortcuts and Report a problem, which opens a new GitHub issue with the version, the computer and the table's layers filled in; nothing is sent until you send it.

![The Help tab](docs/screenshots/88-help.png)

#### Type exact values, reset a setting, and see the button you are making (#64)

In a layer's settings, click a slider's number to type a value: "7,5" for the wind, "13:30" for a time of day. Times now read as a clock (12:00, not 12.00 h) on the controller too. A small arrow beside a changed setting puts it back to the layer's own value (or Alt/Option-click its name), and Reset puts the whole layer back, with Undo. Long layers fold their rarely used settings under More settings, as the controller does. The column that decides what visitors get says "On the controller" once, with its own icon, and every Sunlight, Wind and Traffic setting explains itself when you point at it. The Button section shows the button as visitors will see it while you type, and folds away.

![Typing the wind's direction, with Reset beside the changed speed](docs/screenshots/64-inspector.png)
![The button previewed as it is named](docs/screenshots/64-button-preview.png)

#### Drag layers between the controller's sides, rename them in place (#58)

The editor's list of layers is now the controller's two rails, Left and Right. Drag a layer up or down, or across to the other side, and its button moves on the controller. Double-click a layer (or press F2) to rename its button. Right-click for Open, Rename, Duplicate, Hide from the controller, Move to the other side and Remove. The eye on a row keeps a button off the controller and phones without taking the layer out of the table. Delete removes what is selected, with Undo on the notice, and Ctrl+D (⌘D on a Mac) duplicates it, settings and items included. Back and Forward move between what you were editing.

![Right-click a layer for its menu; the hidden Isovist is struck through](docs/screenshots/58-layer-menu.png)
![Dragging Cool paths to the right side, before Sunlight](docs/screenshots/58-drag.png)

#### Rehearse: try the table as a visitor without the real displays (#97)

Rehearse in the editor's title bar puts the map, a controller and a visitor's phone side by side on one screen. Press the controller and the phone as a visitor would, and the map follows. Nothing is saved and the projector and controller screens are not used. You can make the controller go home after 20 seconds untouched to try the idle reset. Finish (or Escape) puts every layer back as it was, and says how many layers you opened, which you did not try, and what is still to check before presenting.

![Rehearsing](docs/screenshots/97-rehearse.png)
![After a rehearsal](docs/screenshots/97-summary.png)

#### The editor fits a 13-inch laptop (#66)

On a smaller screen the ribbon folds its big buttons into columns of small ones, and a long group such as Add a layer keeps its first columns and puts the rest under More, instead of running off the edge. The selected layer's tools always stay in view. Below about 1100 pixels wide the settings become a drawer over the right of the map that opens when you pick something and closes with Escape or a click on the map. The status line stays on one line.

![The ribbon at 1280 pixels](docs/screenshots/66-ribbon-1280.png)
![More in Add a layer](docs/screenshots/66-more.png)
![The settings drawer in a narrow window](docs/screenshots/66-drawer.png)

#### Table settings: where visitors stand and the ribbons (#62)

Table settings has a new part, The table itself: its size and tiles, the projector's calibration on this computer, the edge of the picture where visitors stand, and each side's ribbon (default, off, if room, or a width in cm). The projector moves the ribbons at once, without starting again. The controller's look links to the Design tab. With this, everything in a table's file that is not a layer can be changed from the editor.

![The table itself](docs/screenshots/62-table-itself.png)

#### Scrub through the day without changing the layer (#61)

Sunlight, Cool paths and Mobility get a time bar under the canvas: drag along the day (night, twilight and day are shaded from the sun at your table), play it at 1×, 4× or 16×, and the map and controller follow. It is a preview only: the layer still starts where it did until you press Use as start. Leaving the layer puts the preview back. Layers name their time controls with `clock` in layer.json.

![Sunlight scrubbed to 18:57, still starting at 15:00](docs/screenshots/61-time-bar.png)

## 0.27.1 (2026-11-24)

### Fixes

#### The MCP server knows golden hour and stages made of panels (#363, #357, #353, #358, #370, #342)

An LLM designing with the MCP server now finds the sun study's golden hour, and it helps a developer build a controller view from panels before writing code: `check_layer` checks a stage made of panels against the same density budget as the TV, makes sure its control and map panels name the layer's real controls and tools, recognises a layer's own widgets, and asks for their titles in Swedish. `preview_layer` points to the Developer workbench in `/dev`, and the code layer and controller app prompts start from panels. Custom layers now say they can be tapped for facts, filtered, given a palette theme and a map of their places on the controller, and the command-line help points to the app's Install command line tool.

![find_capabilities finding golden hour, and check_layer on the model-runs sample's stage](docs/screenshots/mcp-current-0-22.png)

## 0.27.0 (2026-11-24)

### New

#### The campus energy community (ECOM) on the Chalmers table (#192)
The Chalmers table has the energy community from the old interactive map, rebuilt on 2.0's building blocks as a test of how well a code-heavy layer ports. It plays a summer day. Energy flows along the streets from roofs, the grid and the battery, and each building fills by how much of its use the community covers that hour. On the controller you can:

- tap a building to take it out of the community or change the solar on its roof
- watch self-sufficiency and where the power comes from
- compare the day's grid import together against each building on its own

With the ECOM model running, a change asks the model again. Without it, the last exported day is shown. What the port still needs from the SDK is in #373.

![The controller: a building taken out of the community on the panel map, and the numbers it changed](docs/screenshots/192-controller.png)

![The table: flows along the streets, buildings filled by the hour, the building taken out outlined](docs/screenshots/192-table.png)

## 0.26.0 (2026-11-24)

### New

#### Place a drawing by hand on the map (#301)

With a Masterplan open in the editor, its frame now sits on the map with handles: drag inside it to move the drawing, a corner to scale it, the round handle to turn it. Letting go saves where it is. **Turn the drawing** shows a drawing that was drawn on its side the right way round, and keeps its shape when you change it.

![The drawing's frame on the map, turned by hand (left), then a quarter turn clockwise (right)](docs/screenshots/301-place-by-hand.png)

#### Place motions fit a real table, and Next tells their story (#341)

The place motions now follow how far apart your places are. Reach, pull and travel scale with the places' spacing, and dots, lines and glows shrink only a little, so Gravity well no longer floods the map and Pilgrims are small walkers again on a 1 m table. A new **Scale** knob adjusts the fit. Motions that need the buildings (Threads of belonging, Lit blocks, Gravity well) now get them when the controller switches to them, so threads appear.

Turn on **Next shows the places, then starts it** in the builder's Motion tab and a guide can step it like the old Cultural Gravity layer: the first Next brings the places in one by one, the second starts the motion.

![Gravity well and Threads of belonging on the Lindholmen table, before and after](docs/screenshots/341-fitted.png)

![Stepping a place motion: nothing, the places, the pull](docs/screenshots/341-steps.png)

#### Water on the table: rivers stay cool and take the rain (#343)

A table can now say where its water is: a river, a lake, a harbour or the sea. Bring it in with **Add data, Water** (a GeoJSON of areas, or straight from OpenStreetMap), or point `scene.water` at a GeoTIFF mask. Thermal comfort shows the water as cool instead of hot ground, Stormwater lets the runoff drain into it, and the dark base map draws it. On the Lindholmen table, Göta älv now reads as water.

![CoolPaths and Stormwater on the Lindholmen table without and with water](docs/screenshots/343-water.png)

#### Models in map coordinates and surface-model terrain come in through Add data (#344)

A 3D model exported in SWEREF 99 TM (or a SWEREF 99 local zone, or UTM) metres is now placed where it belongs as it comes in: no anchor, units or turn to work out. A terrain GeoTIFF that has the buildings raised in it (a surface model) is noticed, and **Take the buildings out of the ground** keeps only the ground under them, so the buildings stop counting as hills. Both Lindholmen files now come in with no script: the model lands where the hand-placed one did, and the built area is 24 % of the table again.

![The Lindholmen model placed by itself, and the surface-model terrain offering to take the buildings out](docs/screenshots/344-model-and-terrain.png)

## 0.25.0 (2026-11-24)

### New

#### A network's Time slider shows the hour the table is playing (#338)

The Time slider of a network of flows used to read a share, "40 %". It now shows the step's own time, such as "19:00", as the table plays and as you scrub. Any range control can do the same with `"shows"`, naming a value its layer publishes. A slider among a layer's main choices is also longer, with its value in larger type.

![The energy network open on the controller, its Time slider reading 01:00](docs/screenshots/338-network-time.png)

#### A custom layer shows its map and places on the controller (#342)

A custom layer, such as Cultural Places, used to leave the centre of the controller empty, still saying "Turn a layer on to see it here". Now it shows a small map of the layer's data in the table's colours, over the table's buildings, and, for a layer of named points, its places by name and category, the one the table is showing marked. The message only shows when no layer is open. A long row of choices, like the eleven animations, now wraps instead of running off the screen.

![Cultural Places open on the controller: its map, its places and the animations](docs/screenshots/342-custom-hero.png)

#### Share a table by email, and update it on the studio PC (#372)
A **Share** button at the top right of the editor (also File, Share by email) packs the table into one `.mrstable` file and opens a new email in the computer's own mail app with the file attached: through Compose Email on a Mac, Simple MAPI on Windows (Outlook and other desktop mail apps). Big files are left to the mail app; Outlook offers to send them as a OneDrive link. When no mail app takes the file, it is shown in its folder beside a new email to drag it into. Keys never go in the file. On the studio PC, opening a file of a table it already has now asks: **Update it** replaces the content, keeps that computer's calibration, history and kept map pictures, and puts the earlier version in the Trash; **Keep both** opens a second copy as before.

![The table attached to a new email](docs/screenshots/372-share.jpg)

![The studio PC asks before it updates a table it already has](docs/screenshots/372-same-table.jpg)

#### The layer builder's Interaction tab: tap to read, show only, visitors can change (#38)

A custom layer can now be picked on the table, with its facts on the controller (Tap to read), filtered by a category or a number (Show only), and given sliders for its size, glow or strength (Visitors can change).

![The Interaction tab](docs/screenshots/38-interaction-tab.png)

![A zone picked: its facts and the Show only slider on the controller](docs/screenshots/38-controller.png)

![The picked zone outlined on the table](docs/screenshots/38-table.png)

#### The table's data in the editor's tree (#52)

A Data group at the bottom of the tree lists every dataset. Each one can be made into a layer, replaced with another file, or taken out of the table; taking out is refused while a layer still uses it, naming that layer.

![The Data group and its menu](docs/screenshots/52-data-menu.png)

![Taking out data a layer still uses](docs/screenshots/52-in-use.png)

#### A New layer gallery with a picture of each layer (#59)

New layer (in the ribbon, or the + in the tree) opens a gallery: layers from your data, analysis, story, make your own and map life, each with a picture of it on the table and a search. A layer that needs data the table has not got says so, with a button to bring it in.

![The New layer gallery's analysis section](docs/screenshots/59-gallery.png)

#### The controller and TV in the table palette's colours (#93)

A "Table palette" theme (Design tab), or "The controller in these colours too" in the palette dialog, gives the controller and TV the palette's accent and data colours, and follows the palette as it changes.

![The palette dialog with the follow switch](docs/screenshots/93-palette-follow.png)

![The controller in the Ember palette's colours](docs/screenshots/93-controller.png)

#### Your own class edges and a middle value when colouring by data (#94)

When data is brought in and coloured by a value, pick a ramp (including a diverging one), type your own class edges, and set the middle value a diverging ramp is centred on.

![Own edges and a middle value at import](docs/screenshots/94-own-edges.png)

#### Values that change through time, and the year on the controller (#95)

The Through time motion can now colour a layer by values that change year to year (one column per year), not only reveal features. The controller shows "Now showing" with the year, and a Play switch with a slider to hold any moment.

![Through time: values change, from the population columns](docs/screenshots/95-through-time.png)

![Now showing 2020 and Play on the controller](docs/screenshots/95-controller.png)

![The zones coloured for 2020 on the table](docs/screenshots/95-table.png)

## 0.24.0 (2026-11-24)

### New

#### Install the mrstudio command for terminals (#370)

The `mrstudio` command has come inside the app for a while, but a terminal could not find it. **Displays and settings** now has a **Command line** tab with **Install command line tool** (also in the MR Studio menu on a Mac, and the editor's File menu on Windows). On a Mac it links `/usr/local/bin/mrstudio` to the copy inside the app, asking for the password once, and the link follows the app through updates. On Windows it adds the MR Studio folder to your own PATH, with no administrator needed. **Remove** takes it away again. The tab says why you would want it: checking a table, bringing data in, building a layer of your own or packing a table from a terminal, a script or an AI assistant. `scripts/install-latest-mac.sh` makes the link too.

![The Command line tab on a Mac, before installing](docs/screenshots/370-command-line-mac.png)

## 0.23.0 (2026-11-24)

### New

#### Golden hour on the sun study (#363, #81)

Sunlight has a new **Golden hour** choice under Show. The table plays the evening (or morning) golden hour on a slow loop: honey light turning ember orange as the sun meets the horizon, long violet shadows with a warm rim, then a moment of blue hour before it starts again. The controller's sky turns to dusk and marks both golden hours on the timeline, with their times.

![The golden hour on the table, from a few degrees up to the blue hour](docs/screenshots/363-golden-hour.png)

![Shadows and Golden hour at the same moment](docs/screenshots/363-shadows-vs-golden.png)

![The controller in golden hour mode](docs/screenshots/363-controller.png)

#### Sliders, toggles, choices and buttons on panels (#354)
A panel can now hold one of its layer's controls: a slider, a toggle, up to three choices side by side, or a button for an action. It takes its label, range and choices from the layer, so they are written once, and it changes the table exactly as the controller's own control does. With this a view of the controller or the TV can be put together from panels alone, the first step towards custom controller views without code. On the table's ribbon a control only shows its value. A team's own widgets can be controls too.

![A TV page built from panels: a slider, three choices and a button drive the model-runs layer](docs/screenshots/354-after.png)

#### A map of the site on a panel, with no code (#355)
A panel can now be the site's map: chosen datasets in the theme's data colours, the table's outline, shapes a layer publishes on top, and a tap that picks one of the layer's things (a building in the energy community) or sends a point to one of its tools. The table answers exactly as if the visitor had tapped the table: the picked building is outlined there and its controls open on the controller. It is the same map a layer's own controller stage gets from code, so a custom controller view with a map no longer needs any code.

![A TV page with a map panel: a tap on the map picked building 71, and the controller opened its controls](docs/screenshots/355-picked.png)

![The table outlines the building picked on the panel's map](docs/screenshots/355-table.png)

#### Five more widgets: gauge, list, donut, picture or video, and legend (#356)
Panels can now show one value against its range (a gauge with a target tick), a short ranked list, the shares of a whole as a ring with a headline in its middle, a picture or a silent looping video from the table folder, and a layer's legend. Each comes in the sizes it reads well at, counts against the density budget, binds to what a layer publishes and follows the theme. A list or a donut holds fewer rows in a smaller panel, so nothing gets squeezed.

![Gauge, donut, list, picture and legend on a TV page, bound to the model-runs sample](docs/screenshots/356-widgets.png)

#### A layer's controller view made of panels, with no code (#357)
A layer can now lay out its own controller view in layer.json: `"stage": { "panels": [...] }` puts dashboard panels in the controller's centre, with the same widgets, sizes, bindings and density budget as the TV. With the map, control and gauge widgets and a layer's own team widgets, a custom controller view (a map to pick buildings on, the grid link, the share slider, the optimiser button) needs no module code. The generated control rows step aside unless `"controls": true`. The TV strip under a tall stage now stays blank instead of saying "Turn a layer on" while one is on.

![The model-runs layer's controller view, made of seven panels in layer.json](docs/screenshots/357-stage.png)

#### The Developer window is now a workbench for layer and widget authors (#358)
The Developer window (Open in a window > Developer) now opens with a workbench of five tabs beside the live table; its **Workbench** button hides it:

- **Widgets:** every widget, the site's team widgets too, at every size with made-up data, with what each size costs against its budget.
- **Live values:** what each layer publishes and its params as they change. A click copies the binding for a panel.
- **Controller:** the 46-inch controller at its real layout, scaled to fit.
- **Action log:** actions, tool inputs and param and entity edits, with their round trip.
- **Problems:** refused panels, bindings to values a layer hasn't published, and what layers complained about.

![The widget gallery: the donut at each size it takes, with its cost](docs/screenshots/358-widgets.png)

![The controller at 46-inch size beside the live table](docs/screenshots/358-stage.png)

![The action log: a choice, the optimiser button and the model's progress](docs/screenshots/358-log.png)

![Live values: click one to copy its binding](docs/screenshots/358-values.png)

#### Layers say when they are in trouble, and heal themselves (#259, #260)

A layer that cannot start, or cannot read its data, is never silently missing any more. It tries again by itself (after 1 s, 2 s, 5 s, 15 s, then every minute), so putting a missing file back or waiting out a restart is enough. Meanwhile the editor shows a red dot on its row, with why ("couldn't read walkways.geojson") and a **Retry** button, and the controller dims its button with "Not available right now". The start and end of the trouble go to the operator log.

![The editor shows why Cool paths is not running, with Retry](docs/screenshots/259-editor.png)

![On the controller, the button of a layer in trouble is dimmed](docs/screenshots/259-controller.png)

#### Diagnostics you can send

Errors in the table, controller, editor and phone windows now reach the app's log, so a problem at a site can be seen without the developer tools. **Help › Copy diagnostics** (also on the editor's Help tab) gathers one report to paste into an issue: the version and build, the table, how each layer is doing, the windows' frame rates, errors, incidents, the displays and the end of the app's log. Keys are never in it. **Save diagnostics…** writes it to a file and **Open log folder** shows the logs.

![Copy diagnostics shows the report it copied](docs/screenshots/260-diagnostics.png)

### Fixes

#### Map life stays on show after switching the base map off and on (#368)

Switching the base map off and on again in the At rest tab (or the guide's At rest step) put it back on top of the trees, traffic, public transport and building lights, so they seemed to vanish. The base map now goes back to the bottom, under the map life.

![The table after the base map was switched off and on: everything still shows](docs/screenshots/368-after.png)
![The At rest tab after switching map life off and on](docs/screenshots/368-at-rest-tab.png)

## 0.22.0 (2026-11-24)

### New

#### A team's own widgets, held to the same rules as the built-in ones (#353)
A layer package can now bring its own kinds of panel. Its code makes them with `defineWidget` and lists them in `widgets`; MR Studio checks each one (sizes, a label on every setting, a cost in reads) and adds it to the one set of widgets the controller, the TV pages and the table's ribbon share, as `<layer>/<type>`. The layer's own panels name it by its short name. It counts against the density budget, binds to what layers publish and follows the theme like any built-in widget, and one that breaks only breaks its own panel. The model-runs sample shows the grid draw as a line into the community that thickens with it, on the controller and in the ribbon. Built-in widgets stay for what most tables need; a widget two teams have each written moves into the built-in set. Also: sound beds no longer fill the window's console with warnings before the first tap.

![The model-runs sample's own Grid link widget on the controller](docs/screenshots/353-controller.png)

![The same widget on the developer page and as a chip in the table's ribbon](docs/screenshots/353-dev.png)

### Fixes

#### The MCP server knows the latest table features (#349, #231, #156)

An LLM designing with the MCP server now finds the Reveal line's then-and-now mode (two layers, one on each side of the line), the controller's Ribbon button and the Stormwater ribbon, and the logo on the controller and phones, and it describes the Magnifier as it now works (the controller shows the glass). A layer's data needs now point to `import_data`.

![find_capabilities finding the Reveal line, the Ribbon button and the logo](docs/screenshots/mcp-current-0-20.png)

## 0.21.0 (2026-11-24)

### New

#### Every phone is an animal with a fun name (#339)

A phone that joins becomes "Sunny Fox" or "Brave Owl": an animal nobody else at the table has, on that phone's colour. Tapping it lets the visitor type a name of their own or pick another animal. The controller shows each phone's animal under the QR code, faded while it reconnects, and says "Ada turned on Wind" when a phone switches a layer. Names are in Swedish too.

![Naming a phone and picking its animal](docs/screenshots/339-phone-profile.png)
![Phones' animals under the controller's QR code](docs/screenshots/339-controller-phones.png)
![The controller saying which phone opened Wind](docs/screenshots/339-controller-cue.png)

## 0.20.0 (2026-11-24)

### New

#### The table's logo on the controller and on phones (#156)

Pick a logo in Table settings from the table's pictures, or add one there. It shows above the title on the controller's welcome screen and beside the title on every phone.

![The logo above the title on the controller's welcome screen](docs/screenshots/156-controller-welcome.png)

![Choosing the logo in Table settings](docs/screenshots/156-table-settings.png)

![The logo on a phone](docs/screenshots/156-phone.png)

#### Choose which ribbon the table shows (#231)

When more than one open layer has a ribbon, a **Ribbon** button appears under Map controls on the controller. Each press moves from Auto to each of those layers in turn. The choice holds until that layer closes. Stormwater now has a ribbon too: time into the storm, rain so far and water on the ground.

![The Ribbon button on the controller, set to Stormwater](docs/screenshots/231-controller.png)

![Auto: the layer turned on last, Sunlight](docs/screenshots/231-ribbon-auto.png)

![Stormwater's ribbon, chosen on the controller](docs/screenshots/231-ribbon-stormwater.png)

#### Download an example of each kind of file (#36)

The **?** on every Your place row and in Add data now has **Download an example**: a small file of that kind (buildings, trees, streets, walking paths, trips) made around your own table, so you can open it to see its shape or bring it straight back in and see it on the table. The same words are in the guide (Bring in your data, What a good file looks like) and in the MCP server as `mrstudio://data-formats`, all from one list.

![Download an example under the ? for Buildings](docs/screenshots/36-download-example.png)

![The example brought back in, on the table](docs/screenshots/36-example-imported.png)

#### Duplicate a table, or the example, from Home (#99)

Every card under Your tables has **Duplicate**. It makes a copy named "… copy" with its own id, next to your other tables, and outlines it. Duplicate the example that comes with MR Studio to start from a working table instead of a blank one, then move it to your own place.

![Duplicate on a Home card](docs/screenshots/99-duplicate.png)

![The copy, outlined on Home](docs/screenshots/99-duplicated.png)

## 0.19.0 (2026-11-24)

### New

#### The Magnifier works as the artwork's did, and the Reveal line can show then and now (#349, #351)

The Magnifier now works the way round the Lindholmen artwork's did. The table marks the circle being looked at and darkens the rest, with the old warm halo and fine rim. The controller shows that circle larger, through a glass that bends the picture at its rim, with a small table picture beside it to move the circle. A Masterplan drawing is drawn again sharply for the glass. The X-ray stays on the table.

The Reveal line can now show two layers, one on each side of the line, with **With two layers inside, the second shows on the other side**. For example, the 1960 aerial photo on one side and today's on the other.

For layer authors: `ctx.view` sends a picture from the table to the layer's own controller, `ctx.map.addDetail` and `ctx.map.detail` draw a layer again sharply for a magnifier, and `ctx.reveal.item` gives one item a shape of its own.

![The magnified glass on the controller](docs/screenshots/351-magnifier-controller.png)

## 0.18.0 (2026-11-24)

### New

#### The MCP server guides a developer through a site code layer (#284)

For the ideas that need code, an LLM can now build a team's own layer with them, the way a layer like ECOM is built: blocks first, code last. `create_layer` starts one in the site with `mrstudio layer new`. `sdk_reference` looks up what `@mrstudio/sdk` really exports, read from its source, so code is written against what exists. `check_layer` applies the layer rules: the TV's density budget, every word in Swedish, no places written into code, no talking to surfaces behind the host's back, only the SDK from the core, and the data, services and kernels the layer needs. `build_layer` bundles it and returns the build's errors, `preview_layer` says how to see it in the dev view, and `add_service` declares a model the host starts beside the table. New prompts: `build_code_layer` and `build_controller_app`.

![sdk_reference, create_layer, check_layer catching a place and a WebSocket in the code, build_layer and add_service](docs/screenshots/284-layer-developers.png)

## 0.17.0 (2026-11-24)

### New

#### Sound that follows the data, and a Sound switch on the controller (#282)
A layer can now carry a sound bed in its layer.json, with no audio code: up to four slow voices (a band of filtered noise, a hum with harmonics, or a plain tone) whose loudness and colour follow a value the layer publishes or one of its controls. The model-runs sample hisses and hums louder as the community draws more from the grid. The bed keeps to the rules learned at the table: one level ceiling for all the voices together, slow glides and no repeating beeps. It plays on the table only. A new **Sound** button under Map controls on the controller mutes the table for the session, voices and sounds on points alike, while the rings that follow the sound carry on. How to write one: docs/contracts/layer.md, Sound voices.

![The Sound switch under Map controls, on](docs/screenshots/282-controller.png)

![Muted for the session](docs/screenshots/282-controller-muted.png)

#### Phones turn layers on and off (#335)

Visitors' phones now list every layer with an on/off switch, and show each layer's main controls, so a phone can open Wind and set its speed. Opening a layer from a phone closes the open one, as the controller's buttons do, and the controller says which phone did it with a dot in that phone's colour. A table can turn this off in Table settings ("Phones can switch layers"), phones leave the layers alone while a slideshow is showing, and a layer can keep itself to the controller with `"phone_switch": false`.

![A phone with every layer and its switch](docs/screenshots/335-phone-switch.png)
![The controller saying a phone opened Wind](docs/screenshots/335-controller-cue.png)

## 0.16.0 (2026-11-24)

### New

#### The MCP server brings data in with the editor's own import code (#320)

An LLM can now put a team's data on the table without anyone opening the editor. `import_data` checks a file (GeoJSON, CSV, zipped Shapefile, GeoTIFF) or fetches OpenStreetMap or free elevation for the table's area, exactly as Add data does: it detects and reprojects the coordinate system, says how much lands on the table, and refuses what would not work, such as latitude and longitude swapped, with the fix to try. With `write` it saves the file and points `site.json` at it. `add_media` and `add_sound` copy pictures, video and sounds in, and `list_site_files` shows every dataset with its columns, bounds and which settings use it. Behind them is a new `mrstudio data` command (`add`, `media`, `sound`), which the installer now puts beside the app so the MCP finds it.

![import_data, add_media and list_site_files on the sample kit](docs/screenshots/320-import-data.png)

## 0.15.0 (2026-11-24)

### New

#### Compare scenarios and show a balance, on the controller and in the ribbon (#281)
Two new dashboard panels say what a crowded dashboard used to. **Compare** puts two or three scenarios side by side, such as "as today", "this plan" and "the best share", with one figure each and how far each is from the first. A scenario that is not worked out yet says **Not run** or **Working…** instead of showing an old number. **Balance** shows where something came from and where it went, as two bands split by share, with one headline number such as self-sufficiency. Both bind to what a layer publishes, count towards the density budget, follow the theme, and come as chips for the table's ribbon. The model-runs sample (`samples/service-example`) uses both.

![Compare and Balance on the controller, after the optimiser found the best share](docs/screenshots/281-controller.png)
![The best share being worked out: its card says Working…](docs/screenshots/281-controller-running.png)
![The ribbon in front of the model, with the chip forms: 36 % less from the grid, 36 % self-sufficient](docs/screenshots/281-ribbon.png)

## 0.14.0 (2026-11-24)

### New

#### Networks of flows, made in the layer builder without code (#280)
A custom layer can now show a network: its points are the nodes, a links table joins them, and a time series says how much flows along each link hour by hour. Links widen and carry lights as busy as the flow, going the way it runs, in the colour of the node they leave. Rings travel out of a node that gives and into one that takes, and a gauge fills round a node with a level, such as a battery. Links without a line of their own follow the streets. The controller gets **Play** and **Time**, so a visitor can pause the day and scrub through it. The same picture fits an energy community, district heating, stormwater pipes or commuter flows. To try it, pick **Energy network** under test data in **New custom layer**: a grid, a battery, solar roofs and homes over a day.

![The energy network on the table at seven in the evening: the grid in blue and the battery in pink feed the homes along the streets](docs/screenshots/280-table.png)
![The layer builder's Motion tab with Network of flows turned on](docs/screenshots/280-builder.png)
![Play and Time on the controller](docs/screenshots/280-controller.png)

#### Development requests from the MCP server check for duplicates and are ready to build (#328)

When an experience needs something MR Studio cannot do, the MCP server now writes an issue a developer can act on: a kind (layer enhancement, new layer, block, kernel, data integration, interaction, site setting, SDK or runtime, architecture, other), the context, a user story, the proposed functionality, what the table, controller and phones do, technical considerations, acceptance criteria, dependencies and current limitations. `find_related_issues` and the draft search open and closed issues first, and `submit_development_request` searches again and holds back a likely duplicate unless the person says it differs. One yes can send a batch. Issues get `development-request`, their kind and `needs-triage`, and are added to the build order in #49 at triage. An issue number is reported only when GitHub returned it; without a sign-in or permission nothing is sent and the prefilled link comes back. A new issue form, `development-request.yml`, matches the sections. `check_layer_idea`, `list_building_blocks`, `draft_module_request` and `submit_module_request` still work for this release only.

![find_related_issues, the request sections, and a batch where the duplicate is held back](docs/screenshots/328-requests.png)

#### Connect Claude and other AI apps in a minute (#324)

Every release now carries a Claude Desktop extension: download `mr-studio.mcpb`, double-click, and Claude can build tables in your tables folder. ChatGPT Codex, Cursor, VS Code, Gemini CLI and other AI apps connect with one command, `npx -y @mrstudio/mcp`. A new Help guide, Build a table by talking to Claude, shows the steps for each app and a conversation from a rough idea to a finished table.

![Adding MR Studio to Claude Code, and the check that it is connected](docs/screenshots/324-claude-code.png)

## 0.13.0 (2026-11-24)

### New

#### The MCP server designs a whole experience, builds what exists and names what does not (#327)

An LLM can now take one sentence, such as "residents understand how the proposed development changes sunlight and wind, and contribute ideas", and turn it into an experience plan: steps with what the table shows, what the controller says, what phones do and the guide's notes, plus layers at rest and other needs. `assess_experience` checks the plan against the capability catalogue and says, for each step, which layer serves it, what setup it still needs, which constraint it runs into (no 3D on the table), and which gaps need a development request of which kind. `build_experience` writes the parts that exist in one validated change, including a guided sequence with notes, and never writes a gap into `site.json`. New prompts: `design_experience`, `plan_workshop`, `compare_scenarios` and `build_from_data`; `new_project` now starts from the experience, and `check_layer_idea` also returns its idea as a one-step plan.

![assess_experience and build_experience on the residents example](docs/screenshots/327-experience.png)

## 0.12.0 (2026-11-24)

### New

#### A layer's own map app on the controller (#283)
A layer can now put its own app in the middle of the controller, such as a map of the site to choose on. What visitors do there reaches the table: a tap can draw a route, and a button can start an animation. The SDK gives layers a ready map of the site, upright as the table stands, with its streets and buildings, and it can find the shortest way along the streets. `samples/controller-map-example` has a route planner: tap a start and an end on the controller, the route lights up on the table, and **Send a traveller** sends a light along it.

![The route planner on the controller: a map of the site with a route along the streets](docs/screenshots/283-controller.png)
![The route on the table, with a traveller on its way](docs/screenshots/283-table.png)

#### The MCP server knows what each part of MR Studio is for, and what it cannot do (#326)

An LLM can now design an experience before it builds one. `find_capabilities` takes a goal in plain words and returns the layers, building blocks, kernels and site features that serve it, ranked, each with its status from the code (available, needs setup, planned, unsupported), what it needs, what the table, controller and phones do, what it pairs with, and the files that prove it; `describe_capability` gives one in full. Every core layer now says in its `layer.json` what it is for, the questions it answers, what it pairs with and its limits (`about`), and CI checks them. New resources give the three surfaces and eight experience patterns (`mrstudio://concepts`, `mrstudio://patterns/<id>`, from [docs/experience-design.md](docs/experience-design.md)), the catalogue, the site and recipe schemas, and the example sites. `save_custom_layer` works out the controller's legend from the looks and their data, as the editor does. Roadmap rows that are already built (ambient cars and people, dark and light maps, guided tours, annotations) are marked built.

![find_capabilities for a goal, the constraints, the patterns, and a worked-out legend](docs/screenshots/326-capabilities.png)

## 0.11.0 (2026-11-24)

### New

#### Tap a building on the table, change it on the controller (#279)
A layer can now list things visitors change one at a time, such as the buildings of an energy community. Tap one on the table and it lights up. The controller then shows its name and its own settings, like whether it is in the community and how much of its roof has solar panels. Visitors can also pick one from a list, put it back to how it was, or apply its settings to every building of the same kind. Changed buildings get a dashed outline on the table. The layer needs no code for any of this: it only reads the values, and it can wait for a slider to settle before asking a model again. `samples/service-example` now works this way.

![The controller with building 77 picked: in the energy community, 60 % solar on the roof](docs/screenshots/279-controller.png)
![The table with the picked building outlined and every shop changed at once, dashed](docs/screenshots/279-table.png)

#### Where is it sunny at 5 pm? (#273)

Sun hours and Seasons can count just part of the day: the morning, lunch, the afternoon or the evening. Pick Evening and the terraces that get the evening sun light up.

![Evening sun on the table](docs/screenshots/sun-window-evening.jpg)

## 0.10.0 (2026-11-24)

### New

#### The MCP server tells the truth about what exists, and refuses what would not draw (#319, #321, #322, #323, #325)

An LLM connected to MR Studio no longer asks for modules that already exist: the planned kernels are only real planned kernels, and naming a layer (such as `transit`) as a kernel finds that layer. Custom layer recipes are checked against the recipe player (blocks, props, colours, ramps, pictograms, icons), files named by layer params must be in the site, and a refusal never reads as a success. Every tool now returns structured results with one error shape and full MCP annotations. `preview_site` explains how to open the site in the installed app, or gives a `mrstudio dev` command on a free port with the app's own surfaces, and lists the editor and guide's phone. Presenter `notes` on slideshow steps are documented in `set_steps` and the site contract.

![Before and after: planned kernels, the trams idea, and two refused edits](docs/screenshots/325-mcp-structured.png)

## 0.9.0 (2026-11-24)

### New

#### Name and place, At rest and Design tabs on the ribbon (#311, #312, #313)

Three steps of the setup guide are now tabs on the editor's ribbon, so a table can be changed without walking back through the guide. **Name and place** renames, moves, resizes or turns the table, and says what a move does before you press Move the table. **At rest** switches the map life on and off. **Design** has the controller's theme gallery, the button style, and each button's words and side.

![The Design tab: theme gallery on the ribbon, buttons beside the map](docs/screenshots/311-design.png)

![The At rest tab](docs/screenshots/312-at-rest.png)

![The Name and place tab, with a change waiting to move the table](docs/screenshots/313-name-and-place.png)

![What a move does, said before it happens](docs/screenshots/313-move-notes.png)

## 0.8.0 (2026-11-24)

### Breaking changes

- A table with "services" in its site.json opens only in this version or newer; update the app on every computer that runs it. (#278)

### New

#### Fetch everything from open data in one go (#310)

A new table's **Your place** step starts with **Fetch everything from open data**: buildings, streets, walking paths and trees from OpenStreetMap and the ground from free elevation, ticked and fetched together. OpenStreetMap is asked once for all of them, which is quicker and kinder to its shared servers than one request per dataset. One list shows how each one is doing, the editor reloads once at the end, and anything that failed has its own **Try again**. Datasets already on the table start unticked, so nothing is replaced unless you ask.

![Fetching everything: one line per dataset](docs/screenshots/310-fetch-all-fetching.png)
![Done: four in from OpenStreetMap, the ground left to try again](docs/screenshots/310-fetch-all-done.png)

#### Models that run beside the table (#278)
A table can now start its own models, such as an energy optimiser in Python, every time it opens. It keeps them running, restarting any that stop, and its layers ask them for answers. Long runs show their progress on the controller. If a model is down or the table is offline, the table shows the last answer it got. `samples/service-example` has a small model and a layer that uses it.

![The controller while the model optimises, with its progress under the layer's name](docs/screenshots/278-controller-busy.png)
![The model's answer drawn on the table, one circle per building](docs/screenshots/278-table.png)

### Fixes

#### The sun glides through the day (#302)

Playing the sun study no longer jerks. The table now keeps its own clock while the day plays, so the sun, its glow and the shadows move a little every frame instead of jumping each time the time came back from the host. Shadows are drawn without stalling the frame, and on a slower graphics card they are drawn a little less often rather than slowing the whole table. The controller and the TV still follow the time a few times a second.

Sunset is calm now too. The day slows to a third of its speed near sunrise and sunset, when shadows race across the table, so the golden hour gets its time. Long low shadows are drawn a little softer, and after sunset the table fades into night instead of switching back to the bright map.

![Sunset before and after](docs/screenshots/302-sunset.png)

![The table playing the sun study](docs/screenshots/302-sun-playing.png)

![Frame times on the Mac, before and after](docs/screenshots/302-frame-times.png)

## 0.7.0 (2026-11-24)

### New

#### A Media tab, and lists instead of names to type (#306)

The editor's ribbon has a **Media** tab with everything the table can show: map data, drawings, pictures, video, sounds, the 3D model and the online sources of this computer. Each has a preview and says which layers use it, and goes on the table with one click. **Add media** takes any file, and the files a table is made from can be brought in or replaced here as in the guide's Your place.

Settings that named a dataset, a file, a column or a WMS layer were boxes to type the exact name in. They are now lists to pick from, with type-ahead: a name that is not in the table is refused, so a typo can no longer leave a layer empty.

![The Media tab](docs/screenshots/306-media-tab.png)

![Picking a dataset](docs/screenshots/306-picker-typing.png)

#### Try a custom layer with test data (#308)

No data yet? The New custom layer window now offers random points, places, lines or areas, made up on the spot inside your table with columns to colour, size and animate by. Random places come with a day of activity, flows and links and start with a place motion, so you can switch through every place motion, cultural gravity included, straight away.

![Test data in the New custom layer window](docs/screenshots/308-new-layer.png)

![Random places with a gravity well, the activity table already picked](docs/screenshots/308-places-motion.png)

## 0.6.0 (2026-11-24)

### New

#### Artworks that draw themselves, a magnifier and X-ray, and a reveal line (#286, #287, #288, #289)

The Lindholmen artwork is now made of parts any table can use. A plan drawing can trace its lines in, turn to colour and grow viewpoints one at a time, placed on the map by its corners, and shows on the controller too. Pointing at a part of it lights it.

![A drawing tracing in from the middle](docs/screenshots/286-trace.png)

![The drawing in colour with a viewpoint growing in](docs/screenshots/286-viewpoint-growing.png)

![The drawing on the controller](docs/screenshots/286-controller.png)

The new Magnifier is a glass people move with the mouse, the controller or a phone. It shows the table larger, or, as an X-ray, the layers placed inside it, such as pipes and tunnels under the street.

![The Magnifier as an X-ray](docs/screenshots/287-xray.png)

![Moving the glass from the controller](docs/screenshots/287-controller.png)

The new Reveal line is a line people drag across the table, with the layers inside it showing on one side.

![The Reveal line over what is under the ground](docs/screenshots/288-reveal-line.png)

Large parts of the map can now start an animation when a pointer rests over them, ready for the camera's hands later.

![Pointing at a viewpoint lights it](docs/screenshots/289-finale-hover.png)

#### Plans that come to life part by part (#300)

A masterplan drawn with its parts named by what they are now animates each part the way the Chalmers demo's Campus Vision did. The boundary traces and its dashes march, the main axis grows from its middle, routes are drawn one after another, points pop in, nodes grow their rays and green spaces breathe. Phases numbered in their names are revealed in that order. There is a template drawing in the sample kit.

![The boundary tracing in](docs/screenshots/300-boundary.png)

![The main axis growing from its middle](docs/screenshots/300-axis.png)

![Routes, points and nodes coming in](docs/screenshots/300-routes.png)

![The whole plan, with the green spaces breathing](docs/screenshots/300-all.png)

### Fixes

#### The + beside Layers opens a list of layers to add (#305)

In the editor, the **+** next to **Layers** on the left looked like it did nothing. It now opens a short list under it with every layer the table can add, then **Custom layer…** and **Add data…**. Picking one does the same as the ribbon's tool: a layer that needs data first takes you to bring it in, and adding a layer the table already has still asks first. Esc or a click elsewhere closes the list.

![The list under the + beside Layers](https://raw.githubusercontent.com/snjsomnath/mr-studio/claude/project-thread-dfn6dv/docs/screenshots/305-new-layer-menu.png)

## 0.5.0 (2026-11-24)

### New

#### Opening a layer quiets the map at rest (#303)

When a layer is opened from the controller, the life on the map at rest steps aside: traffic, street life, public transport, building lights and trees pause, and the base map stays underneath for context. Close the layer and everything at rest comes back, as Street Life did in the Chalmers demo. The slideshow and picture layers still hide the base map too. Sketch and other tools kept alongside don't count as an open layer.

![Wind open over the base map, with traffic, transit and trees paused](docs/screenshots/303-wind-open.png)

#### Your own layers, with code, in the installed app (#277)
A table can now carry layers its team wrote, with their own drawing on the table and their own panels on the controller, without changing MR Studio. `mrstudio layer new` makes a working layer in the site's `layers/` folder, `mrstudio layer build` gets it ready, and the app loads it next to the built-in layers. Developers write against the same SDK as the core layers. The table's computer runs the built layer and needs no extra tools.

![A site layer drawing rings on the table where it was clicked](docs/screenshots/277-site-layer-table.png)
![The same layer on the controller: its button, primary action, counter and its own panel](docs/screenshots/277-site-layer-controller.png)

## 0.4.2 (2026-11-24)

### Fixes

#### Every table shows its own buildings and trees (#222)

In the desktop app, a table could open with its streets and traffic but no buildings, trees or building lights. All tables use the same addresses for their files, and the app's window kept copies from an earlier table. A table whose files were older than those copies, such as one copied from a repository, was given the earlier table's buildings and trees, which lay somewhere else. The app now always fetches a table's files fresh, and it checks its own pages on every load, so an updated app never shows an earlier version's page.

## 0.4.1 (2026-11-24)

### Fixes

#### Esc always leaves Present (#295)

Esc takes you out of a full-screen Present, back to the editor, also when the table was opened without the editor. The full-screen screens now get the keyboard straight away, and the table shows a "Back to the editor" button when the pointer goes to its top edge. A table that starts by itself with the computer still ignores Esc.

![The way back on the table](docs/screenshots/295-table-way-back.png)

## 0.4.0 (2026-11-24)

### New

#### Phones join on eduroam and mobile data (#275)

Visitors scan the QR code as before, from any network: the code opens a small join page on GitHub Pages that connects to the table over WebRTC, with no router or server of our own. The phone page itself still comes from the table, so it always matches. Join page link v1.

![A phone that joined through the join page](docs/screenshots/275-phone-through-join-page.png)
![The controller follows the phone](docs/screenshots/275-tv-follows-phone.png)
![The join page while it connects](docs/screenshots/275-join-page-connecting.png)

## 0.3.0 (2026-11-24)

### New

#### A Help page for every layer, and what to do when something is wrong (#291)

Every layer now has its own page in the Help window. Each page says what the layer shows and what it is good for, and walks through setting it up step by step. It also lists what data the layer needs, every setting with its range and starting value, and some tips. The settings come from the layer itself, so the page always matches the app. In the editor, **How to use it** beside a layer's settings opens its page.

A new page, **When something is wrong**, goes by what you see. It covers a projection that doesn't line up, a window on the wrong screen, an empty layer, phones that can't join, a slow table, missing map pictures, keys, the first start on a Mac or Windows, and updates.

![The Traffic layer's Help page](docs/screenshots/291-help-traffic.png)

## 0.2.1 (2026-11-24)

### Fixes

#### Present fills the screens you chose (#270)

Present now opens the table and the controller full screen on the screens picked in the Display tab, also on a Mac with a Retina laptop beside a projector or TV, instead of leaving windows half on one screen. A window that ends up off its screen is put back by itself.

![The controller and the table, each full screen on its own display](docs/screenshots/270-present-two-displays.png)

## 0.2.0 (2026-11-24)

### Breaking changes

- Tables saved by this version use site format 3 and do not open in older versions of the app; older tables are upgraded when opened and the original is kept beside them as site.format-2.json. Update the app on every computer that opens a table. (#70, #69)

### New

#### Layers with their own ids, items and sequences (#70, #69)

Every layer in a table has its own id, a layer can hold items that show only while it is open, a slideshow can be a sequence of layers, and custom layers are saved in the table. The editor can also hide some of a layer's controls from visitors.

![Layers with their own ids, items and sequences](docs/screenshots/70-format-3-editor.png)

#### Street life at rest (#195)

Walkers on the footways, cyclists on the cycleways, warm streetlights, glowing streets, taxis, buses and now and then an emergency vehicle, while nobody touches the controller.

![Street life at rest](docs/screenshots/195-at-rest.png)

#### Stormwater, live (#189)

Rain runs off roofs and slopes, gathers in streams and pools in low spots as the storm goes on, computed live on the graphics card.

![Stormwater, live](docs/screenshots/189-stormwater-table.jpg)

#### Isovist with Street View and a green soundscape (#190, #82)

Stand anywhere on the table and see what a person there can see, how green that view is, the Street View picture of the spot, and hear how it sounds.

![Isovist with Street View and a green soundscape](docs/screenshots/190-isovist-table.png)

#### Cool paths by thermal comfort (#196)

Cool paths routes the walk with the least heat stress (PET) beside the shortest one, as in the Chalmers demo.

![Cool paths by thermal comfort](docs/screenshots/196-coolpaths-pet-table.jpg)

#### Sun study: three seasons and sun at a spot (#252, #256, #121)

Sunlight shows winter, equinox and summer side by side, and tells how many hours of sun one spot gets. Fixed: sun data that went stale after a fast toggle.

![Sun study: three seasons and sun at a spot](docs/screenshots/256-tv.png)

#### Guided tours from the guide's phone (#98)

A slideshow of layers gets presenter notes on each step. The guide moves through it from their phone and reads the notes there; visitors never see them.

![Guided tours from the guide's phone](docs/screenshots/98-guide-step1.png)

#### Swedish and English for visitors (#80)

Visitors switch the controller and their phones between Swedish and English. The table's own words are translated under Table settings.

![Swedish and English for visitors](docs/screenshots/80-phone-sv.png)

#### Masterplan, phase by phase (#193)

Import a plan drawing (SVG or a picture) and reveal it on the table one phase at a time.

![Masterplan, phase by phase](docs/screenshots/193-table-3.png)

#### Video walk (#194)

A walk filmed on site plays on the controller while the walker moves along their path on the table.

![Video walk](docs/screenshots/194-tv-playing.png)

#### Undo, redo and a History panel (#72, #57)

Every change to a table is kept. Undo and redo work across the editor, and the History panel goes back to any earlier state.

![Undo, redo and a History panel](docs/screenshots/57-history.png)

#### Phones join from any network (#89)

Visitors' phones join through the relay when they are not on the table's Wi-Fi.

![Phones join from any network](docs/screenshots/89-phone-joined.png)

#### Ribbons in the projector's blank space (#78)

At-a-glance strips beside the model, on any side, sized from the table and the projector, with the visitors' side first.

![Ribbons in the projector's blank space](docs/screenshots/78-table-sunlight-ribbon.png)

#### More base maps (#37, #42)

Free map styles, maps from your Sources (Mapbox, CARTO, Lantmäteriet, WMS, ArcGIS), black and white, brightness, an offline tile store and the map's credit.

![More base maps](docs/screenshots/37-aerial.png)

#### Run a table unattended (#79)

The engine restarts itself, a watchdog keeps the windows up, an operator log records what happened, the table can restart every night and the app can start at login.

![Run a table unattended](docs/screenshots/79-startup.png)

#### One file per table (#85)

Export a table as one .mrstable file and open it on another computer. Keys never travel in the file.

![One file per table](docs/screenshots/85-exported.png)

#### Table settings and app settings apart (#73)

What belongs to the table (name, time zone, welcome line, languages) travels with it; screens, colour and keys stay with the computer.

![Table settings and app settings apart](docs/screenshots/73-table-settings.png)

#### The controller's home and stage (#74, #76, #198)

The home screen loops through the layers by itself and resets after a quiet spell. Each layer's stage has a hero, a legend and large actions, and Map controls and Credits are one tap away.

![The controller's home and stage](docs/screenshots/74-home.png)

#### Table grid (#191)

A glowing grid on the model's tile seams, to check that the projection lines up.

![Table grid](docs/screenshots/191-grid-table.png)

#### Shadow trails over the day (#265)

Sunlight draws where the shadows travel through the day, so one picture shows which places stay in the sun.

![Shadow trails on the table](docs/screenshots/265-table.png)

#### Pictures and videos on the table, and slide transitions (#197, #43)

A picture or video of the site can cover the whole table, on its own or as a slide, and slides move on with a cut, a fade or a dip to black.

![A picture laid over the table](docs/screenshots/197-table-picture.png)

#### What's new, on Home (#267, #268, #258)

When a newer MR Studio is out, Home says so and shows each new feature with its picture. Download gets the installer for this computer. After an update, Home shows what the new version brought, once. Every merge is now a numbered release with these notes, and the build stamp (version, commit, date) shows under the name.

![What's new on Home](docs/screenshots/268-home.png)

#### The MCP server knows what is new (#269)

The MCP server now offers the recent building blocks (marks, place motions, palette, ribbons, sound, languages, guided tours, thermal comfort, isovist and more), a whats_new tool that reads the changelog, and prompts that cover tours, languages and ribbons. Each release carries the matching server as mrstudio-mcp.mjs, and a check keeps the docs and the server in step with what is built.

![What's new through the MCP server](docs/screenshots/269-whats-new.png)

#### Help in the editor (#271)

A Help tab in the editor's ribbon opens a guide in its own window: step-by-step guides (make a table, set up layers, bring in data, slideshows and tours, the controller and phones, calibration, presenting, sharing) and every layer with a picture. It is built from the same docs as the repository, so it matches the version you run.

![The Help window](docs/screenshots/271-help-window.png)

