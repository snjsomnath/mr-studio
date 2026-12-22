# The authoring model

This is the guiding model for what an author builds in MR Studio. It defines the things a table is made of, how they nest, which settings belong to which thing, and how the code, `site.json`, the host, the MCP server and the editor name them. When a design, a setting, a host request or a module does not fit this model, change the model first (with Sanjay's agreement) or change the work.

Agreed with Sanjay on 2026-12-05 as the direction, and built on the `authoring-model` branch in seven steps (#1026 to #1032, tracking #1033): site format 4, the library and known data, the group player and one sound model, the editor's Table and Library tree, one Format pane, the Data tab with one New layer, and the clean-up. "Where today differs" below was the gap list; each row says what closed it. Living copy with comments: [What a layer is: the MR Studio authoring model](https://claude.ai/artifact/Whp9QesjmVukbG1CiBiVb3). The evidence behind it is the Chalmers rebuild journey of 2026-12-04, tested against all 69 layer placements on the Chalmers table.

[editor-ui.md](editor-ui.md) decides **where** things go in the editor window. This document decides **what** the things are. When the two disagree, this document wins and editor-ui.md is updated.

**In one line:** data is material, a layer draws data, a layer set shows layers together, an arrangement makes them take turns, and labels sort it all.

**Why:** to remove ambiguity. Every concept has one name, one definition, one type in the code and one inspector in the editor.

**The test for every change:** fewer clicks and clearer steps, with no capability lost. Every feature built so far has a place in this model (the living copy lists each one); a change that removes a capability without a replacement is not accepted.

## The things

| Thing | What it is | What it holds | Chalmers example |
| --- | --- | --- | --- |
| Data | Material in the table's library. It is never drawn by itself. | A file, a live feed, a map service (WMS), something made by visitors, or the result of an analysis | trees, the EPC register, the Göteborg & Co feed |
| Layer | One thing drawn on the table: data + look + motion + interaction | The datasets it draws, plus look, motion, interaction, legend, controls and a card | EPC classes by colour |
| Layer set | A main layer with supporting layers drawn under it at the same time | One main layer and supporting layers, each switchable live (a switch per supporting layer in the set's controller card) | CFD wind with trees under it |
| Arrangement | A rule for how its members share time or space | Layers, layer sets or other arrangements | The Under Chalmers slideshow; X-ray the ground |
| Label | A category on a top-level item. It never changes how anything plays. | A name, a rail side and an order | Simulations, Underground |

Layer sets and arrangements are both **groups**. A set shows its members together; an arrangement makes them take turns or split the table. One group can be converted between kinds without being rebuilt.

### Data

- Everything that comes in goes to the library first. Bringing data in never creates a layer.
- Data carries its own facts: columns, units, time range, credit and licence. Every layer that draws it shows the same credit.
- One dataset can feed many layers. Removing data that a layer draws is refused, with a list of the layers that use it.
- Sources: a file, a live feed, a map service, visitors (field walk, sketch), or an analysis.

### Known data and analyses

- **Known data** describes the place itself, and the table knows what its content means: building footprints with heights, terrain, trees, streets and walkways. Each kind has one slot in the library and is baked into the engine's scene.
- **Other data** is anything else (EPC classes, events, SGU soils, radio coverage). The table draws it but does not know what it means.
- **An analysis** is a calculation the engine runs on known data, with settings such as date, wind direction or rain: Sunlight, CFD wind, Stormwater, Cool paths, Isovist. Its result is computed data in the library, which a layer draws like any other data. There is no special kind of layer for analyses.
- An analysis is available only once the known data it needs is in. The editor offers it greyed out with what is missing ("Needs building footprints"), one click from Add data with that kind picked.
- Changing known data re-runs every analysis that uses it, and the editor says which.
- At rest layers depend on known data the same way: street glow, street life and traffic need streets; building lights need footprints; trees need trees.
- Every analysis and every layer that depends on known data **declares what it needs**: an analysis in `crates/mrs-site/analyses.json`, a layer in `needs` in its `layer.json` (plus the needs of the analysis it draws, named in `analysis`). `GET /api/analyses` says what a table still lacks.

### Layer

- A layer is the smallest thing that can be shown on the table. Every layer has the same tabs: Data, Look, Motion, Interaction.
- A layer draws one dataset, or several when they move and are controlled together (Dig down clears soil over rock; the beam timeline runs people and walks together). Data that is only context, and could be switched off on its own, is a separate layer in a set. Data used only for lookups (well logs behind tap info, a path for a video) is an **input** and is not drawn.
- A controller control can drive the layer's look or the settings of the computed data it draws (the sun's date and hour).
- A layer exists once. It can be used in several places, but there is never a copy to keep in step.
- A layer whose look is made by code (a plugin, ECOM) is still a layer; only its Look is code.

### Layer set

- One main layer plus supporting layers drawn underneath for context. Holds layers only, never an arrangement.
- Supporting layers can be switched on and off live, by the operator or by visitors.
- The main layer gives the set its legend and name.

### Arrangement

- **Slideshow:** two or more members of any kind play one after another, advanced by a tap or a timer.
- **Reveal:** one or two members. With two, one is shown through the other by a line, a lens or an X-ray. With one, it is shown through the table as it is (the pipes X-ray over the live campus).
- Only these two kinds for now. More kinds (choice, side by side) wait until a real table needs them.

### Base and At rest

Two groups are pinned at the top of the list:

- **Base** stays under everything (the base map).
- **At rest** plays when the table is idle and steps aside when any layer opens (traffic, lights, trees, street life).

A layer that covers the whole table (a picture, a video, an aerial photo) hides Base while it is open: a picture, a video or a web map does so on its own, and any other layer that fills the table turns on **Hide Base while open** (Look) (#1219).

### Labels

- Labels decide grouping and side on the controller rail and the phone grid, and filtering in the editor list.
- An item can carry several labels. Structure (what is inside what) is the job of groups, never of labels.

## How they nest

1. A layer set holds layers only.
2. A reveal holds one or two members; a slideshow holds two or more. A member can be a layer, a set or an arrangement.
3. Data never appears in the tree. It stays in the library, and layers point at it.
4. Labels sit on top-level items only.
5. Everything is referenced by id. **Moving** an item moves it; **using it again** (Alt-drag) places the same item in a second place, so editing one edits both. "Make separate" splits a copy off. This covers groups as well as layers.

## Selection decides the inspector

What is selected is what is edited. Each setting has exactly one home.

| Selected | The inspector shows | It never shows |
| --- | --- | --- |
| The table | Place (name, where, size, scale, time zone), Room (visitors' side, ribbons, glow), Opening (style, music, length), Sound (the table's mix) | Any layer's settings |
| Data | Source, refresh, columns and units, time range, credit and licence, analysis settings, where it is used | Colours, motion, buttons |
| Layer | Data, Look, Motion, Interaction, Legend, Controls | Slideshow timing, reveal shape |
| Layer set | Main layer, which supporting layers start on, which visitors may switch | Any layer's look |
| Slideshow | Order, advance (tap or timer), transition, loop | Any layer's look |
| Reveal | Kind (line, lens, X-ray), direction, starting position, which member is on top | Any layer's look |
| Label | Name, side, order | Anything about playback |

### The card

Every layer and group has a **card**: name, icon, description, info boxes (What you are seeing, How it is worked out, Built on) and notes for the guide. Where the item sits decides how the card is used: at the top level it is the controller button and phone grid icon; inside a slideshow it is the slide's title, caption and source; inside a set or reveal it is the name on the visitor's switch. A slide has no fields of its own.

### Settings of the place

A few settings belong to where an item sits, not to the item: how long a slide stays up, its transition, and the opacity of a supporting layer. They appear in one strip at the top of the item's inspector, labelled "In this slideshow", "In this set" or "In this reveal". The place never changes anything else about a layer. A slide that needs a different sun time uses a second layer, not an override.

## The verbs

| Selection | Right-click offers |
| --- | --- |
| Data | Show on the table (one layer each), Show together (one set) |
| One layer | Add a layer under it (makes a set), Use in…, Move to At rest / Base / the controller, Duplicate, Label… |
| Two items | Make a reveal, Make a layer set (first picked is main), Make a slideshow |
| Three or more | Make a slideshow, Make a layer set |
| A group | Change to… (where the member count fits), Ungroup, Label… |
| Top-level item | Label…, Hide from the controller, Delete |

- Shift-click and Ctrl/Cmd-click select. Drag in and out of groups. Ctrl/Cmd+G makes a set, Ctrl/Cmd+Shift+G ungroups.
- Every grouping has an inverse, Change to… keeps the members, and every step is one undo.
- The ribbon has two adding buttons: **Add data** (fills the library, many files at once) and **New layer** (from data you have, or from a question such as "Where does the sun fall?", which creates the analysis and its layer together).
- A picker inside a layer lists library data; adding from a picker adds to the library and fills the picker. It never creates a layer.
- Building a table goes: known data, then analyses, then everything else.

## Edge-case rules

From the stress test of 2026-12-05 (44 cases across structure, data, the other tables and MCP):

1. **No cycles.** A group can never contain itself, directly or through reuse.
2. **Drawn once.** A layer that is already on (in Base, At rest or another member) is not drawn a second time.
3. **Reuse asks.** Changing the structure of a reused item asks "everywhere or only here"; only here makes a separate copy first. Deleting a reused item lists its places.
4. **Variants of known data.** "Buildings: today" and "Buildings: 2035" are two variants of one kind (`variant` on each dataset; the site's `known` picks the one in use, which the scene is baked from). An analysis picks a variant; comparing them is a reveal of two analysis layers.
5. **Needs name columns,** such as building heights, and offer a fix (storeys, OSM levels, one height).
6. **The table itself is known data** (outline and extent), so a grid or edge glow has something to draw.
7. **Tools run alongside.** A layer marked "Runs alongside" (sketch, spotlight) stays on over whatever is open. Otherwise one item is open at a time, over Base and At rest.
8. **Settings of the place** are opacity, volume, timing, transition and the table time on entry (date and hour, which are table state, not a layer's look).
9. **At rest may hold one slideshow** as an attract loop. Base holds layers only.
10. **Data can stay on this computer** (licensed data such as SGU, `local`): never shared, exported or committed.
11. **Visitor data has a lifetime** (`keep`): this visit (cleared at the idle reset) or kept.
12. **Groups below their minimum** (a slideshow with one slide) are flagged by the readiness check, not removed.
13. **No slideshow directly inside a slideshow** for now; a reveal or a set inside one is fine.
14. **Plugins are top-level** unless they declare they can be nested. The TV and phones follow the member that is showing.
15. **A layer can have its own steps** (masterplan phases). Inside a slideshow, Next plays the layer's steps first, then moves on, as PowerPoint plays a slide's animations.

Out of scope or impossible: 3D extrusion or a camera (the table is 2D top-down), different views for different people on one table, branching stories (deferred with a Choice arrangement), combining items live during Present (deferred), and changing the physical model.

## The editor

The window keeps the PowerPoint layout of [editor-ui.md](editor-ui.md). What changes:

### Ribbon

| Tab | On this model |
| --- | --- |
| Home | **Selection:** Duplicate, Delete, Rename, Move up, Move down, Reset · **Arrange:** Make set, Make reveal, Make slideshow, Ungroup, Change to…, Use in… · **Organise:** Label…, Lock, Turn off · Find |
| Insert | **New layer** (from data you have, or from a question; analyses whose known data is missing are greyed out with what they need) · Starter pack |
| Data (built in #1031) | **Add:** Add data (files of every kind at once: data, pictures, video, sound), From a web address (a feed), Open data, 3D model… · **Known data:** Buildings, Ground, Trees, Streets, Walking paths, each pressed when filled · **Keep up to date:** Refresh feeds, Kept for offline… · **Sources and keys…** (web maps are set up there and listed in New layer). Replace is on the Library row; analyses re-run by themselves when known data changes, so they have no button |
| Design | As today, plus **Labels…**; the base map style lives on the base map layer. **Table:** Place, Room, Opening and Table sound pick the table's row at that tab |
| Present | As today; Quality and sounds becomes **Sound and quality…** |
| View | As today, without the media library (it is the Library tab). Closed by #1031 |

### Left panel

Two tabs: **Table** (what plays) and **Library** (what it is made of).

- The Table tree's first row is **the table itself** (redesign change 6). Picking it shows the table's own settings in the Format pane; there is no dialog for them. The Design ribbon's Place, Room, Opening and Table sound only pick this row at that tab, and so does the table's name above the tree.
- Under it, Base and At rest are pinned, then top-level items in rail order under Left and Right with their labels, then Controller and Phones. Items used only inside a group appear only there.
- A row shows its kind (Set, Reveal, Slideshow; a plain row is a layer), "used 3×" when reused, ♪ when it sounds, a dot when something needs attention, and a chevron for groups.
- Order means one thing per place: drawing order in a set, slide order in a slideshow, top and bottom in a reveal, button order at the top level.
- **The eye really turns an item off,** as in every layers tool: an item that is off does not play, and that is saved. Alt-click the eye to preview one item alone. **Lock** stops canvas clicks from picking an item.
- Shift-click and Ctrl/Cmd-click select; dragging reorders and moves into and out of groups, always with a command behind it. Double-click a group on the canvas to edit inside it, with the rest dimmed. The tree can be filtered by label, kind, sound or needs attention.
- The Library lists known data first (with variants), then analyses with their status, then other data by source; each row says how many layers use it, and data that stays on this computer has a lock.

### Format pane

| Selected | Tabs |
| --- | --- |
| The table | Place · Room · Opening · Sound |
| Data | Source · Columns · Credit · Used by |
| Analysis | Settings · Needs · Used by |
| Layer | Data · Look (with legend) · Motion · Sound · Interaction (tap info, visitor controls) · Card |
| Set, slideshow, reveal | Settings · Members (order and place settings) · Card |
| Base, At rest | Members · how At rest steps aside (fade, sound ducking) |
| Label | Name · Side · Order |
| Several items | What they share, and the Arrange commands that fit the count |

An item inside a group shows its place strip ("In this reveal") above its own tabs.

## Sound

Sound gets one home at each level, replacing today's five forms (Sound and Sound volume on wind and stormwater, Street sound, the isovist Soundscape, the points Sound motion, and the opening music):

1. Sound files are data in the library; a dataset can name a sound per feature in a column.
2. A layer sounds through its **Sound tab**, the same for every layer: what plays (a file, a column of files, a built-in), when (loops while showing, follows a value such as wind speed or rain, on a motion event, on tap), volume, and reach for point sounds.
3. A layer can be sound only (a city ambience).
4. The place sets volume.
5. A slideshow plays its current member's sound, a set plays its members at their place volumes, a reveal plays the member on top.
6. At rest sounds duck to a set level when anything opens.
7. The table's mix (master volume, how far At rest ducks, quiet when idle) is the table row's **Sound** tab, and the opening music its **Opening** tab. Sound plays from the table's speakers; phones stay silent.
8. Items with sound show ♪ on the controller and phone grid, with one mute for the table.

## Architecture

The code says the same thing as the editor. One concept, one word, one type.

### Naming

- The words in this document are the words in the UI, the code, `site.json`, host requests, MCP tools and the docs: `data`, `layer`, `group` (kind `set`, `reveal` or `slideshow`), `label`, `card`, `place`, `analysis`, `known data`.
- Old words go when their part is rebuilt and do not come back as synonyms: `custom layer`, `map data`, `items`, `steps`, `Add inside`, `shown_by`, `stack`.
- A name that needs a comment to say which concept it means is the wrong name.

### site.json

A future format, one top-level key per concept, each thing defined once and referenced by id:

```json
{
  "format": 4,
  "data":   { "<id>": { "source": "file | feed | service | visitors | analysis", "known": "buildings | terrain | trees | streets | walkways | water", "variant": "2035", "height": { "column": "height" }, "local": false, "keep": "visit | always", "analysis": { "kind": "sunlight", "settings": {} } } },
  "known":  { "buildings": "<data id of the version in use>" },
  "layers": { "<id>": { "draws": ["<data id>"], "inputs": ["<data id>"], "look": [], "motion": [], "interaction": [], "legend": [], "controls": [], "card": {}, "covers_map": false } },
  "groups": { "<id>": { "kind": "set | reveal | slideshow", "members": [{ "ref": "<layer or group id>", "place": {} }], "settings": {}, "card": {} } },
  "base": ["<layer id>"],
  "at_rest": ["<layer or group id>"],
  "top": [{ "ref": "<layer or group id>", "labels": ["<label>"], "hidden": false }],
  "labels": [{ "name": "Simulations", "side": "left", "order": 1 }]
}
```

`top` is the controller's list. A layer used in two places appears twice as a reference, never as two definitions. Core layer packages stay, as the code behind a Look or an analysis, not as a second kind of layer. MR Studio has no users yet, so the move needs a converter for the existing tables (Chalmers, Lindholmen, Universeum), not a compatibility layer.

### Modules

Each concept has one home per part of the system, named after it:

| Concept | mrs-site (Rust) | SDK types | Runtime | Editor | Host requests and MCP tools |
| --- | --- | --- | --- | --- | --- |
| Data | `model/data.rs` | `Data`, `KnownData` | data loading | `editor/library/` | `data.add`, `data.update`, `data.remove` |
| Analysis | `model/analysis.rs` (needs) | `Analysis`, `needs` | engine jobs | `editor/library/` | `analysis.run` |
| Layer | `model/layer.rs` | `Layer`, `Card` | `layer-player` | `editor/tree/` (rows), Format pane | `layer.create`, `layer.update`, `layer.remove` |
| Group | `model/group.rs` | `Group`, `Place` | `group-player` (one player for set, reveal, slideshow) | `editor/group/` (settings, place strip), `editor/tree/` (arrange verbs, drag) | `group.make`, `group.update`, `group.convert`, `group.ungroup`, `group.move`, `group.separate`, `place.set` |
| Label | `model/label.rs` | `Label` | rail and phone grid | `editor/tree/` (rail sections, Label menu) | `label.update` |

Rules for the code:

1. **One definition per concept.** A concept's fields are declared in one Rust struct and one SDK type; the host validates against them, the editor's inspector is built from them, and the MCP server uses the same types.
2. **References, not copies.** Anything used in two places is referenced by id. Code never clones a layer to show it somewhere else.
3. **One player per kind.** Slideshow, reveal and set behaviour lives in the group player, not in special cases spread across the runtime (today "slideshow" is named in 43 source files and "steps" in 101).
4. **Needs are declared.** An analysis or layer that needs known data says so in its manifest; the editor, the readiness check and the MCP server read the same list.
5. **Settings of the place live on the member,** in `place`, never on the layer.

## Building it

The move is a breaking change: `site.json` becomes format 4, host requests and MCP tools are renamed, and the editor is rebuilt around the model. MR Studio has no users yet, so there is no compatibility layer, only a converter for the existing tables.

- The work happens on the long-lived branch **`authoring-model`**, cut from main on 2026-12-05. Main keeps taking bug fixes and releases as usual; nothing on `authoring-model` is released until the branch merges to main as a whole.
- Every pull request goes to `authoring-model`, not main, and is one step of the port.
- **Every pull request updates the docs and the MCP server for what it changes,** in the same pull request: the contracts (site.md, layer.md, session.md, present.md), the guide pages, docs/MCP.md and packages/mcp. `scripts/check-docs.mjs` must pass on every pull request, so the branch is always consistent with itself.
- Every pull request still adds its `changes/` note; they all go out in the release made when the branch merges.
- Main is merged into `authoring-model` regularly (at least after each main release), so fixes reach the branch and the final merge stays small.
- The converter for the Chalmers, Lindholmen and Universeum tables lands on the branch before it merges, and those tables are checked on it.

### Keeping legacy out

Nothing from the old model stays behind on the branch. Each step removes what it replaces, and CI enforces it:

1. **Replace and remove in the same pull request.** A step that builds the new way deletes the old way, its tests and its docs in that pull request. No feature switches, no second code path, no "legacy" folders. Every pull request to the branch has a **Removes** list beside what it adds.
2. **A retired-words ratchet.** `scripts/check-retired.mjs` runs in CI on the branch. It holds the old words and keys (`items`, `steps`, `custom:`, `mapdata`, `shown_by`, `stack`, `Add inside`, `custom layer`) with how many times each still appears in source, docs and the MCP server. A count may only go down, and a pull request that adds a use fails. Every count must be 0 before the branch merges.
3. **Format 4 only.** The host reads format 4 and refuses anything older. The converter (`mrstudio convert`) was a separate command, never part of loading. It shipped in 0.88 only and was removed once every table was converted (#1124).
4. **Unused code fails CI.** Unused exports and files fail the TypeScript checks (knip or the same in a small script), Rust's dead-code warning is an error on the branch, and `scripts/unused-css.mjs` already covers styles.
5. **One registry per concept.** Every editor command, setting and host request names the concept it belongs to (data, layer, group, label, place). A test fails on any that names none or names a retired one.
6. **The gap list is the merge gate.** The "Where today differs" table is the branch's checklist. The branch merges when every row is closed, every retired-word count is 0, the three tables are converted, and the full Chalmers journey has been re-run with click counts.
7. **Promotion needs shown evidence** (Sanjay, 2026-12-05: "only promote to main when we have demonstrably shown easier working, better ui, fewer clicks and cleaner codebase"). Before the merge, Sanjay gets and approves: the Chalmers rebuild journey re-run with time and steps compared to the 2026-12-04 walk; before and after screenshots of the same steps; click counts against that baseline; and the retired-words counts at 0 with lines, files and special-case counts before and after.

## Where today differs

The gap list the port closed (it started from main at 0.86.0). Every row is closed; each says by what.

| Today | In this model |
| --- | --- |
| Eight ways to start a layer (New layer, Custom layer, Bring in a file, Data file, Map data, Add inside, Add a slide, a picker's Add media…) | Add data, New layer, and the right-click verbs. Closed by #1031: Data › Add data fills the library, Insert › New layer (from data or a question) is the one way to make a layer |
| Three kinds of layer with different panels (core, builder `custom`, `mapdata`) | One layer; analyses are data. Panels closed by #1030: every layer has the same six Format pane tabs, the builder's Data, Look and Motion are those tabs, and its Button tab is the Card tab. Closed by #1032: the map data package is gone (a layer drawn by blocks with the `reveal` motion does the same: one category at a time), and the host's `custom.save` and `custom.remove` are gone (the builder saves with `layer.create` and `layer.update` like any edit) |
| Sunlight, Wind, Stormwater, Cool paths and Isovist keep their date, hour, speed and rain on the layer, in their own panel | Closed by #1030: an analysis's settings (`settings` in analyses.json) live on the computed data it makes (`data.<id>.analysis.settings`), edited in that data's Format pane (Settings · Needs · Used by); the layer that draws it is an ordinary layer and the sun study drawing is one of its Look options. Two layers drawing the same analysis share its settings |
| A button's name, words, icon and side in a Button section, the rail side again on the layer, a More settings fold | Closed by #1030: the Card tab holds the words, the side of an unlabelled button is in its "On the controller" place strip, a labelled one takes its label's side (Label pane: Name · Side · Order). No folds: Look shows its settings, at most 12 per layer |
| Slideshow, lens and swipe are layer types with `items` and `steps` | Groups of kind slideshow and reveal. Closed by #1028: one group player; the slideshow package is gone, lens and swipe are a reveal's drawing |
| The same ground surface defined three times (uc-surface, xray-surface, peel-surface) | One layer, referenced. Closed by #1026 and #1028: X-ray and Peel back draw the same surface layer; the Under Chalmers slideshow keeps a second one only because its slide has its own card (no per-slide overrides, so a different card is a second layer) |
| Slide title, description and source in `steps.sequence` | The member's card. Closed by #1028 |
| Rail `side`, `group` and `order` on each button | Labels. Closed by #1026: `top` lists the controller's items in order with their `labels`, and `labels` holds each label's side and order (Label pane: Name · Side · Order, #1030) |
| Five sound forms (per-layer `sound` and `soundVolume` settings, the isovist's soundscape, `table.intro_sound`) | One Sound per layer and the table's mix. Closed by #1028; the isovist's soundscape by #1032: it is the isovist's built-in sound in its Sound tab (`{ "play": { "builtin": "soundscape" } }`), at that tab's volume |

## How to check a change

- Does it add a second way to do something the model already has a way for? Then reuse the existing way.
- Does a new setting belong to data, a layer, a group, the place or a label? Put it there and nowhere else.
- Does it introduce a word for something this document already names? Use this document's word.
- Does it copy a layer, a group or data to show it in a second place? Reference it instead.
