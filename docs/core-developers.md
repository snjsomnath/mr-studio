# For core developers

What you need to work on MR Studio itself: the engine, the host, the runtime, the core layers and
the desktop app. A team making a table for its own site does not need any of this: it starts
from the [site template repository](https://github.com/snjsomnath/mr-studio-site-template) and the
[author's guide](guide/README.md), and installs the app.

To run it from source, see [Run it from source](#run-it-from-source) below. The design is in
[ARCHITECTURE.md](ARCHITECTURE.md) and the interface contracts are in [contracts](contracts).
Releasing is in [RELEASING.md](RELEASING.md).
The working rules (issues, pull requests, release notes) are in [CONTRIBUTING.md](../CONTRIBUTING.md).

## Run it from source

You need Rust (stable), Node 22 and pnpm.

```bash
pnpm install
pnpm dev
```

Open <http://localhost:5173/dev>. That is the layer dev mode: the table view of the sample site with the generated controls beside it, with hot reload.

Open <http://localhost:5173/edit> for the editor, the authoring window around the live table: add layers, reorder them and edit their settings. The sample site starts as a dark base map with traffic, public transport, building lights and trees. Every change is saved to the site's `site.json`.
`/table`, `/tv` and `/phone?c=<session code>` are the real surfaces; the session code is printed when the host starts.
To join from a real phone, run `pnpm dev -- --lan` and scan the QR code shown on `/tv` or `/dev`.

```bash
cargo run -p mrs-cli -- validate sites/sample      # check a site and report its scene
pnpm dev -- --site ../mr-studio-site-chalmers     # the Chalmers campus (its own repository) instead of the sample
cargo run -p mrs-cli -- new-site sites/mysite --lon 11.94 --lat 57.706
cargo run --release -p mrs-cli -- bench sites/sample   # time the kernels on GPU and CPU (--town 4000: a city-sized made-up town)
```

## The desktop app

```bash
pnpm app          # build the surfaces and run the app from source
pnpm app:build    # make an installer for this computer (target/release/bundle), with the mrstudio command line inside
```

The app opens on Home: your tables, **New table** (a short wizard: name, place, size, then the editor takes you through the map, the layers and the controller) and **Open a folder**. A table opens in the editor; **Present** there puts it on the displays you chose under Displays and settings, one borderless fullscreen window each.
The display choice is remembered, and a table can be set to start by itself. While presenting, Ctrl+Shift+E goes back to the editor, Ctrl+Shift+S brings the Settings window and Ctrl+Shift+Q quits.
Settings (File › Settings…, or **Screens and colour…** on the editor's Present tab) picks the screens. Its Colour page boosts or corrects the colours of each display (saturation, contrast, brightness, gamma, white balance), live on the running table, with presets and a test card.
Its Calibration page starts the projector calibration: the table shows a cross of light, and the panel that names the corner to find, with its plan and a nudge pad, is on the controller (K shows it on the table when there is no controller). With building footprints the corners are real building corners at roof height.
**Operator mode** (Phones and startup page, the Present tab or Home) runs an exhibition computer with a small operator window in place of the editor, behind a PIN. **Open read-only** on Home opens a copy of a table for a demo, so nothing changed reaches the table itself.
**Share** at the top right of the editor packs the table into one `.mrstable` file and attaches it to a new email; another computer opens it and asks before it updates a table it already has. A table names the MR Studio version it needs (`mrstudio.version`) and asks before it runs programs it brought with it.
The Command line page puts the `mrstudio` command that ships inside the app on the PATH (also MR Studio > Install command line tool on a Mac, File > Install command line tool on Windows), for validating tables, bringing data in and building site layers from a terminal, a script or an AI assistant.
Each pull request writes a release note with screenshots in `changes/`. Every merge to `main` builds a preview to install and try; when a release is asked for, the "Desktop app" workflow raises the version, builds the Windows and macOS installers and publishes them with the notes. Home shows **What's new** when a newer version is out, each new feature with its picture, and a button that downloads the installer for this computer; after an update it shows what the new version brought, once. The Updates page in Settings has the full notes and the build stamp. See [RELEASING.md](RELEASING.md).
Pull request builds attach their installers to the run as artifacts.
The installers are not signed yet: Windows SmartScreen asks once ("More info", "Run anyway"), and on macOS open the app the first time with right click, Open.

## Layout

```
crates/mrs-engine    compute engine: scene on the GPU, WGSL kernels, CPU reference
crates/mrs-site      site.json, validation, scene baking
crates/mrs-host      local host: surfaces, session hub, engine streams
crates/mrs-cli       the `mrstudio` command
crates/mrs-relay     the phone relay, for phones on another network (docs/relay.md)
apps/studio          desktop shell (Tauri): one window per display
packages/sdk         @mrstudio/sdk: layer API, connection, engine client
packages/runtime     the surfaces: table, tv, phone, dev, and the editor
packages/dashboard   TV panels and widgets (docs/DASHBOARD.md)
packages/layers      core layers (listed below)
packages/mcp         MCP server: build a site by talking to an LLM
packages/join        the join page on GitHub Pages that phones open from the QR code (docs/join-page.md)
sites/sample         a small synthetic site for tests and dev mode
samples              a kit of sample data, and small examples: a Python service, a controller map, a map stage
templates/site       the source of the site template repository
changes              release notes waiting for the next version (docs/RELEASING.md)
```

## Adding things

- **A layer**: copy `packages/layers/sunlight`. A layer is `layer.json` (id, controls, tools) plus `src/index.ts`. The TV and phone controls are generated from the manifest. List the layer in a site's `site.json`. See [docs/contracts/layer.md](docs/contracts/layer.md). Draw what stays still with `ctx.map.addDrawing` and what moves every frame with `ctx.map.addSprites` or `ctx.map.addStrokes` (on the graphics card, #609); WebKit on a Mac draws canvases on the processor.
- **A kernel**: add `crates/mrs-engine/src/kernels/<id>/` with `kernel.wgsl`, `cpu.rs` and `mod.rs`, register it in `kernels/mod.rs`, and add `tests/<id>.rs` with physics tests on the CPU reference and a GPU/CPU parity test. See [docs/contracts/engine.md](docs/contracts/engine.md).
- **A layer of your own site**: `mrstudio layer new <id> --site <site>`, then `mrstudio layer build`. It lives in the site's `layers/` folder and runs in the installed app, with no change to the core. See "Site layers" in [docs/contracts/layer.md](docs/contracts/layer.md#site-layers).
- **A site**: `mrstudio new-site`, add data, `mrstudio validate`. See [docs/contracts/site.md](docs/contracts/site.md).
- **A site, with an LLM**: connect the MCP server and use its `new_project` prompt. Ideas the core cannot serve become module requests to this repository. See [docs/MCP.md](docs/MCP.md).

## Tests

```bash
pnpm test        # cargo test, typecheck, SDK tests
pnpm test:e2e    # build, then every end-to-end case in Chromium against the real host
pnpm e2e -g "slideshow"  # only the cases whose names match (after a build)
pnpm smoke webkit  # every core layer on and off in one engine: chromium, webkit or msedge
pnpm lint        # promises nobody awaits or catches
cargo fmt --check && cargo clippy --all-targets -- -D warnings
```

What is written from what, and checked by the tests so neither side drifts alone:

| Written file | From | Rewrite with |
| --- | --- | --- |
| `docs/contracts/site.schema.json` | mrs-site's types (#537) | `UPDATE_SCHEMA=1 cargo test -p mrs-site --test schema` |
| `packages/sdk/src/site-types.ts` (one copy, read by the MCP server too) | `site.schema.json` (#543) | `pnpm --filter @mrstudio/mcp site-types` |
| `docs/contracts/protocol.schema.json` | the host's types (#538) | `UPDATE_SCHEMA=1 cargo test -p mrs-host --test protocol_schema` |
| `apps/studio/ui/app-commands.d.ts` | the commands in `apps/studio/src-tauri/build.rs` (#544) | `pnpm --filter @mrstudio/studio app-commands` |
| `crates/mrs-cli/templates/layer/types/mrstudio-sdk.d.ts` | the SDK's types | `pnpm --filter @mrstudio/sdk types` |

The app's own pages (`apps/studio/ui/*.js` and the scripts the shell puts into windows) are type-checked as JavaScript, so calling an app command that does not exist fails `pnpm typecheck`.

The runtime's styles are split into parts: `packages/runtime/src/styles/` for the table, controller, TV and phone pages, and `packages/runtime/src/editor/styles/` for the editor (#741). `style.css` and `editor.css` only import them, and the order of the imports is the order of the cascade, so a new part goes where it belongs rather than at the end.

Unit tests run under plain Node (`node --test --experimental-strip-types`), with no browser. Every runtime module loads there; `registry.ts` then has no core layers, since Vite's `import.meta.glob` exists only in a build (#742). Put rules that need no page, such as which rail a button goes on, where a unit test can reach them.

The end-to-end cases are in `scripts/e2e/`, one file per area: the controller, the table and its layers, the phones, the editor's scene list, the editor's flows, the setup guide, and import and new tables. Every case starts its own host on a fresh copy of `sites/sample`, so no case depends on another and they run side by side (`E2E_WORKERS` sets how many). A failed case keeps a screenshot of each page it had open, a trace and the host's log in `e2e-results/`, and the others still run. `pnpm e2e:shots` also keeps the screenshots the release notes and the docs use, in `e2e-screenshots/`.

CI runs all of these on every pull request: the end-to-end check in Chromium on Linux, and the engine smoke with WebKit on macOS (as the Mac app draws) and Edge on Windows (as WebView2 does). The smoke fails on any error a page throws, a frame slower than 5 s, and known engine traps such as large SVG filters, which WebKit draws in software. A size guard (`scripts/size-guard.mjs`, #738) fails a pull request that adds a file over 1,500 lines or grows one past it, or adds a picture over 1 MB to `docs/screenshots`, and writes lines of code per package to the job summary; `node scripts/size-guard.mjs --report` prints the same table. Dependabot opens grouped dependency updates monthly, and a weekly security audit warns about known advisories.

Measured on an Apple M4 Pro (Metal), 2026-11-14, sunlight kernel:

| Grid | Sun hours over a day, GPU | CPU reference | One instant, GPU | CPU reference |
| --- | --- | --- | --- | --- |
| 1000 x 600 | 72 ms | 390 ms | 5.8 ms | 3.0 ms |
| 2000 x 1200 | 261 ms | 2838 ms | 11.8 ms | 24.0 ms |

The GPU wins clearly on accumulated work. A single instant on a small grid is dominated by the round trip to the GPU, which is the next thing to optimise (keep the field on the GPU instead of reading it back).

The GPU tests need a Vulkan, Metal or DirectX 12 adapter. Without one they are skipped and the CPU reference tests still run. CI installs a software Vulkan driver so they always run there.

## Status

As of 2026-11-27 (0.53.0). What changed release by release is in [CHANGELOG.md](../CHANGELOG.md).

| Part | State |
| --- | --- |
| Engine: scene, jobs, kernels on GPU and CPU with parity tests: `sunlight`, `wind`, `stormwater`; point questions (`engine.probe`) | Working |
| Site format 3, validation, migration, bake from footprints, meshes (STL), 3D models, terrain (raw or GeoTIFF) and trees; GeoJSON, CSV, zipped shapefiles, GeoPackages and rasters of values; OpenStreetMap fetches through three Overpass servers, one query at a time per computer, answers kept on disk for a week; one-file `.mrstable` export; starter packs for QGIS, Illustrator, Photoshop and PowerPoint (`mrstudio starter-pack`) | Working |
| Host: session state, roles, validated params, field streaming, revision history with undo and redo, one idle timer for the whole table, a shared play head (`layer.clock`) | Working |
| Phones: QR join on the local network, through the join page on GitHub Pages over WebRTC (eduroam, mobile data; no server of our own), or through the relay, point, line and polygon tools, field walk spots with a photo or a sound, the guide's phone | Working; tested in desktop browsers, not yet on a real phone |
| Controller: layer rails, stage with heroes and legends, attract loop and idle reset, map controls, credits, Swedish and English | Working |
| Table: projector calibration (panel on the controller, footprint corners), colour per display, ribbons in the blank margins, table grid; everything that moves drawn on the GPU (`addSprites`, `addStrokes`) | Working; on a Mac the presented Chalmers table is still to be measured after 0.53.0 |
| Editor (`/edit`): Home, New table wizard, layers, buttons, slideshows and tours, layers drawn from data (incl. raster looks with Dig, well logs, two-stack X-rays), the Data tab and the library, New layer, styling, history and AutoSave, Calibrate and Screens and colour, Table settings, Share | Working; the main authoring tool |
| Core layers (table above) | Working |
| Base map tiles: free styles, Sources maps (Mapbox, CARTO, Lantmäteriet, WMS, ArcGIS), offline tile store | Working |
| Sources and keys (OS keychain, host-signed requests) | Working |
| Desktop app: Home, editor window, fullscreen per display, unattended running (watchdog, nightly restart, start at login), operator mode, read-only open, What's new | Working on Linux and on macOS (Apple M4 Pro); the first run on the Windows studio PC is still to do |
| Releases: a version when asked for, a preview build of every merge, notes with screenshots, installers for Windows and macOS | Working; the installers are not code-signed |
| MCP server for building sites with an LLM | Working; CI runs it on Linux, Windows and macOS |
| Lindholmen and Universeum tables | Built as tables of their own (`.mrstable`), outside this repository; the Chalmers campus has its own repository too (`mr-studio-site-chalmers`, #740); only the sample is in `sites/` |
| Python services gateway (ECOM) | Not started; ECOM is left for later |
