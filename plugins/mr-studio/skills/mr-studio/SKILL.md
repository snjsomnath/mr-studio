---
name: mr-studio
description: Design and build MR Studio tables (projected city models with a controller and phones) with the MR Studio MCP tools or the mrstudio command line. Use when someone wants a new table, data on a table, a layer, a guided tour or a change to a table's site.json.
---

# Building MR Studio tables

MR Studio puts a real place on a physical table. A projector draws on it from above. A controller
(a TV or touch screen) holds the words and controls, and visitors join with their phones. A table
is a folder: `site.json`, `data/`, and `requests/` for things the core cannot do yet.

## The rules that matter most

1. **Three surfaces.** The table is clean and mostly visual, with almost no text. Words, numbers
   and controls go on the controller and on phones. A presenter's notes go on the guide's phone.
2. **The table is 2D, seen from above.** Nothing is extruded and there is no 3D camera. When
   someone asks for 3D, say so in one line and offer the 2D way: colour or shade buildings by
   height, show their shadows with the sun study, or label heights on the controller.
3. **Configure before you code.** Core layers with params, custom layer recipes and guided tours
   cover most ideas. A code layer is for a developer who asks for one.
4. **Never invent.** Layer ids, controls, site.json keys and recipe blocks come from the tools or
   the docs (`edit_layer` with action `describe`, `read_doc "contracts/site"`). An unknown key is refused, and a
   layer that does not exist shows nothing.
5. **What cannot be built is a request, not a fake.** If nothing in the core does it (voting,
   a 3D view, a new simulation), say so plainly, offer the nearest thing that exists, and draft a
   development request. Never build a stand-in that only looks like it works. Never send a request
   until the person has read it and said yes, because it opens a public GitHub issue.
6. **Check at the end.** Every change finishes with `check_table` (or `mrstudio validate`),
   and every error is fixed before you reply.

## Workflow

1. **Idea.** Who stands around the table, and what should they understand or decide? If you
   can't tell and the person is around, ask one short question.
2. **Explore.** Run `explore` with the goal. Use `get_table` to read an existing table: the
   summary first, part `files` for each data file's columns and values. Then run `edit_layer`
   with action `describe` for each layer you will use.
3. **Plan.** For more than one step, write the steps as an experience plan and run
   `plan_experience`. Read each step's `status`:
   - `buildable`: go ahead.
   - `needs_setup`: bring in what `setup` names first, usually buildings.
   - `needs_development`: this is a request, not something to build.
   - `unsupported`: tell the person, with the reason given.

   `suggested_params` are settings the step's words point to (a time, a day, a height). Set them.
   Run `plan_experience` again with `build: true` to write the buildable steps and the tour.
4. **Start a table.** Use `start_table` with the centre (lat, lon), the size in metres, a rotation
   and a time zone. Match the area's proportions to the physical table (often 5:3). Add
   `fetch: ["buildings"]` to bring OpenStreetMap buildings in with it.
5. **Data.** Use `add_files` for files. It checks them, reprojects them and points site.json at
   them. Read its report before you write: if the features are kilometres away, on their side
   (lat/lon swapped) or missing heights, tell the person and don't write. Buildings, trees and
   paths can also come from OpenStreetMap. Pictures, videos and sounds go in with `add_files` too,
   with `kind` set to picture, video or sound.
6. **Layers.**
   - Use `edit_layer` with action `add`, `set`, `move` or `remove`. The scene runs bottom to top.
     Name a layer by its id, by `#<index>`, or by its layer id when it appears once.
   - A layer with no button that starts `active` plays at rest, when nobody is using the
     controller. Cars, trees and street life work well at rest.
   - Buttons have a `name`, `icon`, `side` and `group`.
7. **Tour.** Use `set_steps` on a slideshow. Each step shows one layer by id, with its own
   `params` for that step (another hour, another date), a `title` and `description` for the
   controller, and `notes` for the guide's phone.
8. **Check.** Run `check_table`. With `preview: true` it also says how to see the table running.
9. **Share.** In the app, use the Share button (top right) to send the table as one
   `.mrstable` file.

In a chat app, the MR Studio tools are all you have: there is no file reader or shell. To see a
file's columns before you change anything, run `add_files` without `write`, which reports the
columns and their values. `get_table` with part `files` shows the files already in a table.

Use `explore` with action `suggest` to find things that fit an idea but that the person might not think to ask
for. Mention each one in a sentence, and switch it on only after the person says yes.

## Recipes for custom layers

A custom layer is data plus looks. `design_look` checks it, saves it and adds it to the scene as
`custom:<id>`. Looks are `points`, `lines` and `fill`. Sizes are millimetres on the
physical table.

A colour can be:
- a palette slot (`"@accent"`, `"@cat2"`)
- a hex value (`"#rrggbb"`)
- a column: `{ "by": "<column>", "kind": "category" }`, or
  `{ "by": "<column>", "kind": "number", "ramp": "<ramp>", "classes": "quantile", "count": 5 }`

A size can follow a column: `{ "by": "<column>", "range": [2, 8] }`.

Fill polygons by a category column:

```json
{ "name": "Building use",
  "data": [{ "id": "b", "path": "data/buildings.geojson" }],
  "look": [{ "id": "fill", "block": "fill", "data": "b", "props": { "color": { "by": "kind", "kind": "category" } } }] }
```

Fill zones by a number, from low to high:

```json
{ "name": "Noise",
  "data": [{ "id": "z", "path": "data/zones.geojson" }],
  "look": [{ "id": "fill", "block": "fill", "data": "z",
             "props": { "color": { "by": "noise_db", "kind": "number", "classes": "quantile", "count": 5 }, "opacity": 0.7 } }] }
```

Points coloured by category and sized by a number:

```json
{ "name": "Places",
  "data": [{ "id": "p", "path": "data/places.geojson" }],
  "look": [{ "id": "dots", "block": "points", "data": "p",
             "props": { "color": { "by": "category", "kind": "category" }, "radius_mm": { "by": "weight", "range": [2, 8] } } }] }
```

Lines coloured by a type:

```json
{ "name": "Streets by type",
  "data": [{ "id": "s", "dataset": "streets" }],
  "look": [{ "id": "streets", "block": "lines", "data": "s", "props": { "color": { "by": "kind", "kind": "category" }, "width_mm": 1 } }] }
```

Bring the file in first with `add_files`, with a target of `data:<name>`. Then the recipe
names it with `"dataset": "<name>"`, or with `"path"` set to the file it wrote. Take the column
names and values from `get_table` part `files`, never from a guess. Motions (a timeline, place motions, networks) and interactions are
in `read_doc "contracts/site"`, under Custom layers.

## Common asks, and the layer that answers them

| Ask | Use |
| --- | --- |
| Sun and shadows at a time and day | `sunlight` with `date` and `hour`. Needs buildings. `whatIfHeight` tries a building taller or shorter |
| Wind around buildings | `wind`. Needs buildings |
| Rain, flooding | `stormwater`. Needs buildings and ground |
| Compare two states with a line people drag | `swipe` with the two layers inside it as items, for example a `plan` of the masterplan |
| A glass people move to see underneath | `lens` with what it shows inside it |
| A masterplan or a plan drawing (SVG) | `plan`, after `add_files` of the SVG as `data:<name>` |
| Buses and trams | `transit`. Moving cars: `cars`. People: `street-life`. Trees: `trees` |
| Pictures or a video | `media`. A sequence of slides: `slideshow` |
| Phones draw or place ideas | `sketch` |
| Visitors' language | `branding.languages` (the first is where the table starts) and `branding.translations` for the table's own words, with `table_settings` |

## Things that are not there yet

- **Voting, polls and scoreboards.** Use `sketch` for placing ideas. Draft a request for the vote
  itself.
- **3D views, extrusion and a free camera.** See rule 2.
- **Live databases (PostGIS and the like).** Export a query to GeoJSON or CSV, then use
  `add_files`.

Before drafting anything, run `request_feature` with action `search`, because someone may have
asked already. Action `draft` writes the draft into `requests/`. Show it to the person, and use
action `submit` only after they say yes.

## With a terminal: the mrstudio command line

Coding agents (Claude Code, Codex) can do the same work on the files. Edit `site.json` directly,
following `docs/contracts/site.md` and each layer's `layer.json`, and use the command line:

```sh
mrstudio new-site <folder> ...                          # a new table with a valid site.json
mrstudio data add <site> --target buildings --file b.geojson          # check only
mrstudio data add <site> --target data:zones --file zones.geojson --write --json
mrstudio data add <site> --target buildings --osm --write              # from OpenStreetMap
mrstudio data media <site> <file>   |   mrstudio data sound <site> <file>
mrstudio validate <site>                                 # always, before you finish
mrstudio export <site>                                   # one .mrstable file to share
```

`mrstudio validate` fails on a layer id that does not exist. It does not check custom recipes as
closely as the MCP's `check_table` does, so prefer the MCP tools when both are available.
