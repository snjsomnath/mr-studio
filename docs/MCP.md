# MR Studio MCP server

`@mrstudio/mcp` lets a team build an MR Studio project by talking to their own LLM (Claude, or any client that speaks the Model Context Protocol).
The model gets tools that read the core's layers, building blocks and contracts, create and edit a site package with every change validated, and turn ideas the core cannot serve yet into requests for this repository.

It follows the distribution model in [ARCHITECTURE.md](ARCHITECTURE.md): a team keeps only its site, never a fork.
The server writes `site.json`, never layer code. When a project needs a new layer, block, kernel or site setting, the server drafts a module request (an issue on `snjsomnath/mr-studio`) so it is built once, in the core, for everyone.

## What it offers

**Tools.** Since 0.76 (#863) a client sees eleven task tools, plus `read_doc`: about 30 KB of definitions instead of 82 KB. Each one calls the same checks as before. They speak site format 4, the [authoring model](authoring-model.md): a data library, a layer library, groups, and places (Base, At rest, the controller's list). A table in an older format is refused, saying to convert it once with MR Studio 0.88, the last version with `mrstudio convert`.

| Tool | Does |
| --- | --- |
| `explore` | Start here. With a goal in plain words, it ranks everything MR Studio can and cannot do: layers, building blocks, kernels, site features, planned work and constraints. Each comes with why it matched, its status from the code (`available`, `needs_setup`, `planned`, `unsupported`), what it needs, and what the table, controller and phones do. Other actions: `overview`; `describe` (one capability or layer in full, with its controls); `suggest` (features that fit an idea and a table, each with the call that switches it on, #477); `layers` (every layer, plus planned ones); and `whats_new` (the changelog) |
| `plan_experience` | Checks a whole experience plan against the catalogue: title, goal, audience and steps, plus layers at rest and other needs. For each step it gives the layer that serves it, alternatives, setup still needed, `suggested_params`, constraints and gaps. Each step is `buildable`, `needs_setup`, `needs_development` or `unsupported`. With `build: true` it writes the buildable part in one validated change: a layer per step with the step's words as its card, a set for a step with layers under it, a reveal for a swipe or lens step, layers At rest, and a slideshow for two or more steps. Gaps are never written |
| `start_table` | A new table: `site.json`, `data/`, `requests/` and a README for a place. The physical table comes first (`table_width_cm` by `table_height_cm`, 100 × 60 by default) with a `scale`, and the ground follows: 1 : 1 000 on a 100 × 60 cm table shows 1 000 × 600 m. `width_m` and `height_m` are for a table that does not exist yet. `fetch` brings OpenStreetMap buildings, trees, paths or streets, and free elevation, in the same call |
| `get_table` | Reads a table. `summary` (the default) gives the library, where each item sits (Base, At rest, the controller's list, groups) and problems. Other parts: `settings`, `files` (each dataset's features, geometry, columns and values, and what uses it), `layer:<id>` (with the blocks of a layer drawn by blocks) and `full` |
| `edit_layer` | `add`, `set`, `move`, `remove`, `group`, `duplicate`, `separate`, `data` or `describe`, by id. `add` puts a layer in the library and places it (`where`: top, at_rest or base, or `parent`: a group). `set` changes settings (checked against the layer's controls with the host's rules), the card (name, description, icon, credit, source, the guide's `notes`, legend, How this works), labels and side on the controller's list, and on/opacity in a place. `move` places it elsewhere (`to`), or with `also` in a second place too: one layer, reused. `remove` takes it out of one place (`from`) or the whole table. `group` makes or changes a set, reveal or slideshow (`kind`, `members`, `settings`, `card`); a member's `place` holds its timing and transition in a slideshow, the table time it sets (`time`), `on`, `opacity` and `switchable` in a set, and its `volume`  `data` changes a dataset (`layer` is its id): its name, credit and licence (as `card`) and, for what an analysis works out, its `settings`, such as Sunlight's date and hour or Wind's speed. Those are kept on the data, shared by every layer drawing it, never on a layer: `add` and `set` move them there too (docs/contracts/site.md) |
| `design_look` | A layer drawn by blocks: the data ids it `draws`, and look, motion and interaction blocks, checked against the recipe player in `packages/sdk`, with the legend worked out from the data. It goes on the controller's list in the same call (`place: false` leaves it in the library). `layer: null` removes it |
| `add_files` | Brings in data with the editor's own Add data code (`mrstudio data add`). Sources: a file (GeoJSON, CSV, zipped Shapefiles, GeoPackage, GeoTIFF), OpenStreetMap for the table's area, or free elevation. It reprojects the data and reports the count, what lands on the table, the columns and their values, and any blockers. It only checks unless `write` is set. `kind` picture, video or sound copies a file into `data/media/` or `data/sounds/`. `files` takes many at once and sorts each by what it holds, as the setup guide's one drop does (areas with heights are buildings, lines with a road type are streets, walking paths or both, points with a species column are trees, a GeoTIFF named for heights is the ground, pictures and sounds go to the library, anything unsure is data of its own); the sorted list comes back, `write` brings them all in, and a wrong guess is brought in on its own with `file` and `target` |
| `table_settings` | Changes settings other than the scene, such as branding and languages, table (including `sound`, the table's mix: volume, the opening's music, quiet when idle, ducking), basemap, palette, display and tv. It refuses, with nothing written, a change that would break the table. In the editor these are the table's own row (Place, Room, Opening and Sound tabs) |
| `check_table` | Checks the site and layer contracts, plus `mrstudio validate` when the command line is installed. With `preview: true` it also says how to see the table running on this computer |
| `history` | The versions of site.json the app keeps on this computer (#395), and `restore` to go back to one as a new version on top |
| `request_feature` | For what MR Studio cannot do yet. `search` finds issues that already ask for it (0.6 or more is a likely duplicate). `draft` writes an actionable request into `requests/` and sends nothing. `submit` opens the drafts only after the person says yes. Labels: `development-request`, the kind, `needs-triage` |
| `read_doc` | The reference, for clients whose model cannot read resources: `concepts`, `patterns/<id>`, `schema/recipe`, `schema/site`, `data-formats`, every contract and Help guide, the roadmap and the changelog |

**For developers**, listed only with `--developer` (or `MRSTUDIO_DEVELOPER=1`):

| Tool | Does |
| --- | --- |
| `sdk_reference` | What `@mrstudio/sdk` really exports, read from its source, searchable in words or by name |
| `create_layer`, `check_layer`, `build_layer`, `preview_layer` | A site code layer: scaffold it, check it against the layer rules, bundle it and see it in the dev view |
| `add_service` | An outside compute service in `site.json` "services", for layers that call `ctx.service(id)` |
| `add_feed` | A dataset from a web feed in the data library (`data.<id>` with `source: "feed"`, #820), with the mapping of its fields |
| `export_starter_pack` | The table's outline, tiles, buildings and boxes for QGIS, Illustrator, Photoshop and PowerPoint (#450) |

The tools listed above replaced the 42 of earlier versions in 0.76 (#863).

**Prompts**: `design_experience` (from a goal to a plan, its assessment, the build and requests for gaps), `plan_workshop` (a timed workshop with a contribution step), `compare_scenarios` (today and a proposal on a one-layer-at-a-time table), `build_from_data` (a dataset as a layer drawn by blocks and a step), `new_project` (story, place, scene, data, branding and welcome, TV, validation; starts from the experience), `build_code_layer` (a site layer with its own code, like ECOM: no-code options first, a service for a model, then scaffold, check, build and preview), `build_controller_app` (something people do on the controller that changes the table), `brainstorm_layer`, `design_dashboard`, `request_module`.

**Resources**:

| Resource | Holds |
| --- | --- |
| `mrstudio://concepts` (also `read_doc "concepts"`) | How to design an experience: the three surfaces, what goes where, the words and the constraints ([experience-design.md](experience-design.md)) |
| `mrstudio://patterns/<id>` | Experience patterns (compare today and the proposal, map it together, a guided story…), each with the table, controller and phone roles and the capability ids it uses |
| `mrstudio://data-formats` | What a good file looks like for each kind of data a table takes, in the words of the editor's "?" |
| `mrstudio://capabilities`, `mrstudio://capabilities/<id>` | The capability catalogue, and one record in full |
| `mrstudio://schema/site`, `mrstudio://schema/recipe` | The keys `site.json` accepts at each level, and the blocks, props, colours, ramps and icons of a layer drawn by blocks |
| `mrstudio://examples/<id>` | Real sites and samples in the core: their library, groups and places |
| `mrstudio://docs/<name>`, `mrstudio://layers/<id>` | Every doc verbatim, and each layer's `layer.json` |

**Results.** Every tool declares an output schema and returns `structuredContent` (with a text copy for older clients): `ok`, a one-line `summary`, and the tool's own fields; `get_table`, `check_table` and `plan_experience` also declare their main fields (`scene`, `files`, `issues`, `valid`, `verdict`) so a client can rely on them. A refusal has `ok: false` and `error: { code, message, recoverable, next }`, for example `would_invalidate`, `unknown_layer`, `unknown_setting`, `site_invalid` or `not_submitted`; nothing is written when a tool refuses, and the refusal names the errors, never the success line it would have had. A mistyped layer, id, doc or recipe prop gets "Did you mean …?", and the table's readiness checks name the tool call that fixes each one (`table_settings { set: { timezone: … } }`) instead of a place in the editor. Every tool carries MCP annotations (`readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint`); only `request_feature`, and `add_files` and `start_table` when they fetch from OpenStreetMap or elevation, reach outside the computer.

**Changing a table needs the app.** The server changes a table's layers and where they sit through the app's command line (`mrstudio table edit`, the editor's own requests made and checked by the editor's own code, #1143), which the app installer puts beside the app. On a computer without MR Studio the server still reads tables, explores, advises and plans, but a change answers `needs_app` with what to install, and nothing is written. Every `edit_layer` action that changes the table goes this way (add, set, data, group, move, duplicate, separate and remove). Each change is asked twice, first as a dry run: what the server knows beyond the app's rules (a setting that names a file the table does not have) can still refuse it before anything is written. `design_look` saves and removes its layer the same way, and `table_settings`, `add_service` and `add_feed` go through the command line's own `table.set` request (the table's settings by their site.json key). `plan_experience` with build works its plan out on a copy and sends what changed as the same requests. Two tools still write a file themselves, and neither changes a table by rules of the server's own: `start_table` writes a new table, and `history` (restore) puts back a version the app kept, as it was written.

**Bringing data in.** `add_files` runs the `mrstudio` command line, which the app installer puts beside the app (inside `MR Studio.app/Contents/MacOS` on a Mac, the install folder on Windows), so it works with the app closed and uses exactly the editor's checks. Without it, it answers `no_cli` with what to do. The same commands work by hand once the command is on the PATH: in the app, **File › Settings**, **Command line**, **Install command line tool** (also in the MR Studio menu on a Mac and the editor's File menu on Windows). On a Mac it links `/usr/local/bin/mrstudio` to the copy inside the app, asking for the password once; on Windows it adds the install folder to your own PATH. Open a new terminal afterwards.

```sh
mrstudio data add <site> --target buildings --file buildings.geojson            # check only
mrstudio data add <site> --target buildings --file buildings.geojson --write    # save and wire site.json
mrstudio data add <site> --target streets --osm --write                       # OpenStreetMap for the table's area
mrstudio data add <site> --target terrain --elevation --write                    # free elevation
mrstudio data media <site> overlay.png                                           # data/media/overlay.png
mrstudio data sound <site> birds.mp3                                             # data/sounds/birds.mp3
```

`--crop` leaves out what lies well outside the table, `--swap` reads latitude first, `--crs EPSG:3006` names a terrain GeoTIFF's system, and `--json` prints the report as one line. A refusal exits with status 1 and writes nothing. A running app picks the change up as an outside edit.

The server also sends short instructions on connect: build from what exists, configure before coding (a site code layer only for behaviour nothing else gives), edit only through the tools, and submit requests only after the person agrees.

## Where its knowledge comes from

The server describes one core version. It looks, in order, for:

1. `--core <folder>` or `MRSTUDIO_CORE`: a checkout of this repository, read live.
2. A checkout above the project folder, the working folder or the server file itself (so running it from this repository is always current).
3. The snapshot built into `dist/mrstudio-mcp.mjs`: the layers, docs and block status of the commit it was built from.

Layers are read from `packages/layers/*/layer.json`, docs from `docs/`, the changelog from `CHANGELOG.md` and `changes/`, site settings from the structs in `crates/mrs-site/src/manifest.rs`, kernels from `crates/mrs-engine/src/kernels/`, a block counts as built only when its API appears in the SDK, runtime or dashboard source, and what each layer is for (purpose, questions it answers, what it pairs with, limits) from the `about` in its `layer.json`. The capability catalogue is built from all of these; a roadmap row counts as planned only while nothing in the code covers it. A new core layer, doc or site setting shows up without touching the server.

### Keeping it current

`node scripts/check-docs.mjs` runs in CI on every pull request. It fails, saying which file to change, when a layer, a kernel, a site setting, an MCP tool or an SDK module exists that the docs or the server do not cover: every layer must be in `README.md` and `docs/ROADMAP.md`, every kernel in `docs/contracts/engine.md`, every site setting in `docs/contracts/site.md`, every tool in this file, and every SDK module in `packages/mcp/src/blocks.ts` (the building blocks the server offers) or `docs/blocks.md`.
Each pull request also writes a release note in `changes/` (see [RELEASING.md](RELEASING.md)), and `whats_new` reads them, so an LLM connected to the server knows what was added since a team's version.

## Install

The server is published in four forms, all built from the same commit as the app of the same version:

| What | For | Where |
| --- | --- | --- |
| `mr-studio.mcpb`, a Claude Desktop extension | Claude Desktop. Double-click, no Node.js needed | Attached to every [release](https://github.com/snjsomnath/mr-studio/releases/latest) |
| `@mrstudio/mcp` on npm | Every other AI app: `npx -y @mrstudio/mcp@latest` (needs [Node.js](https://nodejs.org) 20 or newer) | [npmjs.com/package/@mrstudio/mcp](https://www.npmjs.com/package/@mrstudio/mcp) |
| `io.github.snjsomnath/mr-studio` in the [MCP Registry](https://registry.modelcontextprotocol.io) | Apps and catalogues that browse the registry | Listed by every release |
| `mrstudio-mcp.mjs`, one file | Offline, or pinned to an exact version: `node mrstudio-mcp.mjs` | Attached to every release |

Every client below uses the same server name, `mrstudio`, and the same command: `npx -y @mrstudio/mcp@latest`.

**Use one of them, not both.** The `@latest` is what keeps the server current: without it `npx` keeps the first version it downloaded. Install either the Claude Desktop extension or the npm server, not the two; with both, Claude sees every tool twice and may call the older one. The server says when it is older than the MR Studio app on the same computer (`overview`).

**Which folder it works in.** Started from the home folder or the root of the disk, which is what desktop apps do, the server works in the app's tables folder, `Documents/MR Studio/sites`, so a table it makes shows up in MR Studio straight away. Started anywhere else, as Claude Code, Codex and Gemini CLI do, it works in that folder. Add `--project <folder>` to choose another one.

Pictures for each step are in the Help guide [Build a table by talking to Claude](guide/10-build-with-claude.md).

### Claude Desktop

1. Download [mr-studio.mcpb](https://github.com/snjsomnath/mr-studio/releases/latest/download/mr-studio.mcpb) from the latest release.
2. Double-click it. Claude Desktop opens and shows MR Studio with its tools. (Or: **Settings**, **Extensions**, **Advanced settings**, **Install Extension…**, and pick the file.)
3. Click **Install**. Leave **Tables folder** as it is, or pick the folder your tables are in.
4. Start a new conversation. The tools menu (the sliders button under the message box) lists **MR Studio**.

The extension carries the server and runs it on the Node.js inside Claude Desktop. To update, install the `.mcpb` of the new release over it.

### Claude Code

From the folder your tables are in (or a team's site repository):

```sh
claude mcp add mrstudio -- npx -y @mrstudio/mcp@latest
claude mcp list          # mrstudio: npx -y @mrstudio/mcp@latest - ✓ Connected
```

Add `--scope user` to have it in every folder, then pass the folder: `claude mcp add --scope user mrstudio -- npx -y @mrstudio/mcp@latest --project "$HOME/Documents/MR Studio/sites"`.

**With the MR Studio skill (recommended).** The `mr-studio` plugin brings the server and the MR Studio skill together. The skill teaches Claude how tables are designed: the three surfaces, the 2D table, worked layers drawn by blocks and what to do when something cannot be built yet. Use it in place of `claude mcp add`, not alongside it:

```sh
claude plugin marketplace add snjsomnath/mr-studio
claude plugin install mr-studio@mr-studio
```

Inside Claude Code the same is `/plugin marketplace add snjsomnath/mr-studio`, then `/plugin install mr-studio@mr-studio`.

### Cursor

[Add to Cursor](https://cursor.com/en/install-mcp?name=mrstudio&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsIkBtcnN0dWRpby9tY3AiXX0=), then **Install** in Cursor. Or **Settings**, **Tools & MCP**, **New MCP server**, which opens `~/.cursor/mcp.json`:

```json
{ "mcpServers": { "mrstudio": { "command": "npx", "args": ["-y", "@mrstudio/mcp@latest"] } } }
```

Use it from the chat in Agent mode.

### VS Code (GitHub Copilot)

Run once in a terminal:

```sh
code --add-mcp '{"name":"mrstudio","type":"stdio","command":"npx","args":["-y","@mrstudio/mcp@latest"]}'
```

Or in VS Code: Command Palette, **MCP: Add Server**, **Command (stdio)**, type `npx -y @mrstudio/mcp@latest`, name it `mrstudio`. Then open Copilot Chat in **Agent** mode; the tools button lists MR Studio. A project-only setup goes in `.vscode/mcp.json`:

```json
{ "servers": { "mrstudio": { "type": "stdio", "command": "npx", "args": ["-y", "@mrstudio/mcp@latest"] } } }
```

### Windsurf

**Settings**, **Cascade**, **MCP servers**, **Add custom server** (or **View raw config**), and add to `~/.codeium/windsurf/mcp_config.json`:

```json
{ "mcpServers": { "mrstudio": { "command": "npx", "args": ["-y", "@mrstudio/mcp@latest"] } } }
```

### ChatGPT Codex (app, CLI and IDE extension)

Codex is OpenAI's agent, part of a ChatGPT plan. Unlike the ChatGPT chat app, it can start a server on your computer. The Codex app, the `codex` CLI and the Codex extension for VS Code and Cursor share one setup, so adding MR Studio once makes it available in all three.

1. Install [Node.js](https://nodejs.org) 20 or newer.
2. Add the server. Either:
   - In the **Codex app** (the ChatGPT desktop app, **Work** tab): **Settings**, **Plugins**, the **MCPs** tab, **Add**, **Add MCP server**. Name `mrstudio`, type **STDIO**, command to launch `npx`, and one argument per row: `-y`, `@mrstudio/mcp@latest`, `--project`, `~/Documents/MR Studio/sites`. **Save**.
   - In a terminal: `codex mcp add mrstudio -- npx -y @mrstudio/mcp@latest`
   - Or by hand, in `~/.codex/config.toml` (`%USERPROFILE%\.codex\config.toml` on Windows):

     ```toml
     [mcp_servers.mrstudio]
     command = "npx"
     args = ["-y", "@mrstudio/mcp@latest", "--project", "/Users/me/Documents/MR Studio/sites"]
     startup_timeout_sec = 60
     ```

3. Check it: the MCPs tab lists `mrstudio`, switched on, and `codex mcp list` lists it too. In a Codex session, `/mcp` shows its tools.
4. Start a new task and describe the table you want.

![The Codex app: Settings, Plugins, MCPs, Add, Add MCP server](screenshots/324-codex-add.png)

![The form filled in for MR Studio](screenshots/324-codex-form.png)

![MR Studio in the list of MCP servers, switched on](screenshots/324-codex-list.png)

**Pick the folder.** Codex starts the server in the folder the session is working in. If that is not your tables folder, add `--project` as in the example above, so new tables show up in MR Studio. Codex runs tasks in a sandbox; if it asks for permission to write to the tables folder, allow it.

The first start downloads the package and can take longer than Codex's default 10 seconds, so `startup_timeout_sec = 60` avoids a "server did not start" message. On Windows, if Codex cannot find `npx`, use `command = "cmd"` and `args = ["/c", "npx", "-y", "@mrstudio/mcp@latest"]`.

### Gemini CLI

```sh
gemini mcp add mrstudio npx -y @mrstudio/mcp@latest
```

Or add `"mcpServers": { "mrstudio": { "command": "npx", "args": ["-y", "@mrstudio/mcp@latest"] } }` to `~/.gemini/settings.json`. `/mcp` in a session lists its tools.

### Zed

Agent panel, **Settings**, **Add Custom Server**, and paste:

```json
{ "mrstudio": { "command": "npx", "args": ["-y", "@mrstudio/mcp@latest"] } }
```

### LM Studio (local models)

**Program** tab in the right sidebar, **Install**, **Edit mcp.json**, and add:

```json
{ "mcpServers": { "mrstudio": { "command": "npx", "args": ["-y", "@mrstudio/mcp@latest"] } } }
```

Pick a model that is good at tool use; small models often call the tools with the wrong arguments.

### ChatGPT

ChatGPT connects only to remote servers on the internet (Settings, Apps & Connectors, developer mode), not to a server on your computer. This server edits tables on your disk, so it does not work in the ChatGPT chat app today. ChatGPT Codex does ([above](#chatgpt-codex-app-cli-and-ide-extension)).

### Any other client

Any client that starts a stdio server works: command `npx`, arguments `["-y", "@mrstudio/mcp@latest"]`. Without npm, download `mrstudio-mcp.mjs` from the release and use command `node`, arguments `["/path/to/mrstudio-mcp.mjs"]`. On Windows, a client that cannot find `npx` needs command `cmd` and arguments `["/c", "npx", "-y", "@mrstudio/mcp@latest"]`.

### Streamable HTTP

For a client that requires a remote MCP URL, install Node.js 20 or newer and start the HTTP entry point on the computer that has the tables and MR Studio command line:

```sh
export MRSTUDIO_MCP_API_KEY="$(openssl rand -hex 32)"
pnpm --filter @mrstudio/mcp build
pnpm --filter @mrstudio/mcp start:http -- --project "$HOME/Documents/MR Studio/sites"
```

The endpoint is `http://127.0.0.1:3333/mcp`. It requires the `x-api-key` header on every request; configure Copilot Studio's API key authentication as a header named `x-api-key`, using the same secret. The server binds to loopback by default and confines tool paths to the configured project folder. To connect from Copilot Studio, expose it through a TLS tunnel or reverse proxy and enter that public HTTPS `/mcp` URL; do not expose the HTTP listener directly to the internet. The tunnel must forward to this local server, and the computer must remain on and connected.

This runs the existing tools against the local project folder. It does not open a table in the MR Studio desktop app, and the API key is a single shared credential rather than per-user identity or project authorization. Use stdio for local clients when possible; use HTTP only for a trusted remote client.

### The MR Studio skill in other apps

The skill is one file, [`plugins/mr-studio/skills/mr-studio/SKILL.md`](../plugins/mr-studio/skills/mr-studio/SKILL.md). In Claude Desktop and claude.ai, zip the `mr-studio` folder that holds it and upload the zip under Settings, Capabilities, Skills. Other apps can be given the same text as project instructions or rules (Cursor rules, Codex `AGENTS.md`). The server works without it. With it, Claude needs fewer tries and fewer questions. `scripts/check-docs.mjs` fails if the skill names a tool the server no longer has.

### Check that it works

Ask the model: "Use the MR Studio overview tool and tell me which core version you see." It should answer with the version of your app and the folder it works in. If the tools are missing, see [Troubleshooting](guide/troubleshooting.md#the-ai-app-does-not-show-the-mr-studio-tools).

### Options

| Option | Environment | Meaning |
| --- | --- | --- |
| `--project <folder>` | `MRSTUDIO_PROJECT` | Folder that relative site paths resolve against. Default: the working folder, or `Documents/MR Studio/sites` when started from the home folder or the root of the disk |
| `--core <folder>` | `MRSTUDIO_CORE` | Read the core live from a checkout instead of the snapshot |
| | `MRSTUDIO_CLI` | Path to the `mrstudio` binary. Without it the server looks on `PATH`, in a core checkout's `target/`, and inside the installed app, which ships it. In the app, File › Settings, Command line, Install command line tool puts it on `PATH` |
| | `MRSTUDIO_REPO` | Repository requests go to. Default `snjsomnath/mr-studio` |
| | `GITHUB_TOKEN`, `GH_TOKEN` | Lets `submit_development_request` open issues directly (otherwise the gh CLI sign-in is used) |

`--version` prints the server's version, which is the MR Studio version it was built with.

## Your first session

For someone who makes tables, with MR Studio installed and no checkout of this repository.

1. Connect the server to your AI app ([Install](#install)). In Claude Desktop that is one download and a double-click.
2. Start a new conversation and ask for the `new_project` prompt, or just describe the table you want. The model asks for the story and the place first, then builds. A table it makes goes in `Documents/MR Studio/sites` unless you chose another folder.
3. Open the table in MR Studio to see it. The app notices every change the server writes, so you can leave the editor open while you talk.

Good habits:

- Make a new table, or a copy (File, Save As), to try things. The server edits `site.json` in place; the app's history (Undo) can take changes back.
- Say what people around the table should understand or decide. The layers, the buttons and the tour follow from that.
- Use the names you want visitors to read. The model keeps your words for buttons, slide titles and notes.
- When the model says something needs a module request, read the draft in the table's `requests/` folder. Nothing is posted until you say yes.

What the tools do not do yet:

- Bring data in. Copy files into the table's `data/` folder yourself, or use Add data and OpenStreetMap in the app, then ask the model to use them (#320).
- Check every detail of a layer drawn by blocks. A misspelt block, colour or ramp name can pass `check_table`; if something does not show, look at it in the editor: select the layer and open its Look in the Format pane (#321).
- Start a preview. `preview_site` gives a command for a checkout of this repository; with the installed app, open the folder in the app instead (#322).

## A sample conversation

From a rough idea and a spreadsheet of points to a table ready for a workshop. Tool calls are in brackets.

> **Person**: I want a table for a workshop on where to put new benches in Lindholmen. I have a spreadsheet of about 40 spots people suggested, with a type and a score.
>
> **Model**: Who stands around the table, and what should they leave having decided? `[overview]`
>
> **Person**: Residents and two planners. They should agree on the ten best spots.
>
> **Model**: Then I'll centre the table on Lindholmen, 1000 × 600 m to match your 100 × 60 cm table, on Stockholm time. Does that cover the area you mean?
>
> **Person**: Yes.
>
> **Model**: The table is made. It has no buildings yet, so it shows flat ground. `[start_table]`
>
> **Person**: The spreadsheet is `spots.csv`, with lat, lon, type and score.
>
> **Model**: Tell me where it is. I'll check it first, then fetch buildings and streets from OpenStreetMap for the table's area.
>
> **Person**: It's in my Downloads folder.
>
> **Model**: 40 spots, all on the table. Buildings: 118 from OpenStreetMap, 104 with a height. The scene now uses them, and your file is the dataset `spots`, with `type` (bench, tree, kiosk) and `score` (1 to 5). `[add_files, get_table]`
>
> **Model**: At rest, while nobody touches the controller, I suggest a dark base map, trees, light traffic and lit windows. Then two buttons: "Morning sun", to see which spots are in shade, and "Suggested spots". `[explore, plan_experience]`
>
> **Person**: Good. Make the spots glow, coloured by type, bigger for a higher score.
>
> **Model**: Saved a layer, "Suggested spots": points coloured by type from the table's palette, 2 to 8 mm by score, with a slow pulse and a Glow slider on the controller. Its button is under a "Workshop" label. `[design_look, edit_layer]`
>
> **Person**: Can people vote for spots from their phones?
>
> **Model**: Not as votes yet. The Sketch layer lets phones drop pins, which works for "a bench here". Real voting would be a change to the Sketch layer; nothing on GitHub asks for it yet, so I've drafted a request in `requests/` for you to read. I won't file it unless you say so. `[plan_experience, request_feature]`
>
> **Person**: Add Sketch, and leave the request for now. For the opening talk I'd like a short slideshow: an old photo, morning sun, afternoon sun, then the spots.
>
> **Model**: Added the photo to `data/media/`. The tour is a slideshow of four slides that dip through the empty map, each with a note for your phone, such as "Ask: which spots are in shade at nine?" The afternoon sun is a second sun study drawing its own sunlight at 16:00, so each keeps its own words. `[add_files, edit_layer with action group]`
>
> **Person**: Swedish first, please, and call it "Bänkar i Lindholmen".
>
> **Model**: The table starts in Swedish, with English one tap away. The title, welcome line, buttons and slide titles are translated. `[table_settings]`
>
> **Model**: The table is valid, and the app's own check reads 118 buildings and 40 spots. Open it in MR Studio to look; tell me what to change. `[check_table]`

What it wrote, in short:

```jsonc
"data": {
  "streets": { "source": "file", "path": "data/streets.geojson", "known": "streets" },
  "spots": { "source": "file", "path": "data/spots.csv" }
},
"layers": {
  "basemap": { "package": "basemap" },
  "trees": { "package": "trees" },
  "cars": { "package": "cars", "settings": { "density": 20 } },
  "building-lights": { "package": "building-lights" },
  "sunlight": { "package": "sunlight", "settings": { "hour": 9 },
    "card": { "name": "Morning sun", "notes": "Ask: which spots are in shade at nine?" } },
  "sunlight-2": { "package": "sunlight", "settings": { "hour": 16 }, "card": { "name": "Afternoon sun" } },
  "spots": { "card": { "name": "Suggested spots", "icon": "pin" }, "draws": ["spots"],
    "look": [ { "id": "dots", "block": "points", "data": "spots",
      "props": { "color": { "by": "type", "kind": "category" },
                 "radius_mm": { "by": "score", "range": [2, 8] }, "glow": 0.6 } } ],
    "motion": [ { "id": "beat", "block": "pulse", "on": "dots", "props": { "period_s": 2.5 } } ],
    "controls": [ { "id": "glow", "type": "range", "label": "Glow", "min": 0, "max": 1, "step": 0.1, "default": 0.6, "bind": "look.dots.glow" } ] },
  "old-photo": { "package": "media", "settings": { "file": "data/media/lindholmen-1950.jpg" },
    "card": { "name": "Lindholmen in 1950" }, "covers_map": true },
  "sketch": { "package": "sketch" }
},
"groups": {
  "tour": { "kind": "slideshow", "settings": { "advance": "tap", "transition": "dip" }, "card": { "name": "Tour" },
    "members": [ { "ref": "old-photo" }, { "ref": "sunlight" }, { "ref": "sunlight-2" }, { "ref": "spots" } ] }
},
"base": [ { "ref": "basemap" } ],
"at_rest": [ { "ref": "trees" }, { "ref": "cars" }, { "ref": "building-lights" } ],
"labels": [ { "name": "Workshop" } ],
"top": [
  { "ref": "sunlight", "labels": ["Workshop"] },
  { "ref": "spots", "labels": ["Workshop"] },
  { "ref": "sketch" },
  { "ref": "tour" }
]
```

## Developing the server

```sh
pnpm --filter @mrstudio/mcp typecheck
pnpm --filter @mrstudio/mcp test       # builds, then drives the bundle over stdio in a scratch folder
```

The allowed `site.json` keys are read from the serde structs in `crates/mrs-site/src/manifest.rs`, so a new site setting reaches the server without a change here. Param checks mirror the host's control validation (`crates/mrs-host/src/layers.rs`); when that changes, change `src/site.ts` in the same pull request. Whether a table opens is decided by the app alone (#1143): `check_table` and every reply that counts a table's problems ask `mrstudio check <site> --stdin --json`, the app's own reading and checks without the bake, and say its problems in its words. The server holds no copy of those rules. What it adds is what only it knows: the shape of each key (generated from the app's types, so an error names the key), settings against a layer's controls, files a setting names, a blocks layer's recipe, data a layer needs and the table lacks, and whether the table is ready to present. Without the app on the computer, the shape and this advice are still given, with a note that the app's rules were not asked. Changes to an existing table go through `mrstudio table edit`, which refuses what the app would not open (`app_would_refuse`); `start_table` asks the same check before it writes a new table.

The direction is for the server to be a thin wrapper over the command line (#1143), so the table's rules exist once. The first step is in: `mrstudio table show` and `mrstudio table edit` read and edit a table with the editor's own requests (docs/contracts/session.md, Editing), made and checked by the same Rust code as the editor. An agent with a shell can use them directly; the server's editing tools move onto them one at a time (`editTable` in `src/tools/table-edit.ts`, `tableEdit` in `src/site.ts`). A tool that has moved holds no rule of its own: it reads the table, words what it is about to ask, and passes the app's answer on. Its tests need the command line built (`cargo build -p mrs-cli`); CI builds it for the MCP job.

The server imports nothing from `packages/runtime`, `packages/dashboard` or the layers (a test in `packages/mcp/test/boundaries.test.ts` fails if it does). What it shares with the editor is in the SDK's source, outside what `@mrstudio/sdk` exports to layers: the file formats (`sdk/src/data/data-formats.ts`), how dropped files are sorted (`sdk/src/data/sort-files.ts`) and the icon set (`sdk/src/draw/icon-paths.ts`).
The block list is `src/blocks.ts`: add a block there when it is planned, with the pattern that will prove it exists.

### The eval set

`packages/mcp/eval` holds 15 real tasks (a new sun-study table, colouring buildings by a column, a guided tour, a vote that has to become a request, a 3D ask, a file 3 km off the table, and others). Each one runs in a fresh copy of the sample district, through Claude Code in headless mode, and its files and reply are checked by a script. Run it before an MCP release, or when tool descriptions or the skill change. It calls a model, so it is not run on every push. See its [README](../packages/mcp/eval/README.md).

### Packaging and publishing

```sh
pnpm --filter @mrstudio/mcp bundle     # builds, then writes dist/mr-studio.mcpb and dist/server.json
```

- `package.json` is the npm package `@mrstudio/mcp`: only `dist/mrstudio-mcp.mjs` and `README.md` are published, and it has no runtime dependencies because the bundle carries them. `mcpName` ties it to the registry entry.
- `mcpb/manifest.json` is the Claude Desktop extension's manifest (MCPB format); `scripts/pack.mjs` stamps the version, adds the bundle and the icon, and packs it with `@anthropic-ai/mcpb`, which also checks the manifest. CI packs it on every pull request.
- `server.json` is the [MCP Registry](https://registry.modelcontextprotocol.io) entry, `io.github.snjsomnath/mr-studio`. The release workflow adds the version and the release's `.mcpb` with its checksum.
- Publishing: after each release the `MCP publish` workflow stages the version on npm, a maintainer approves it on npmjs.com, and the same workflow then lists it in the registry ([RELEASING.md](RELEASING.md#publishing-the-mcp-server)).
