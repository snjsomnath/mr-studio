# Scripted test run on the Mac

One command gets the Mac ready, one command runs the test. The run plays the Chalmers table on
main and on the authoring model button by button, opens the EPC card, walks the redesigned editor
with a click count, and records everything as captioned video: every click is ringed on screen and
a bar under the picture says what the author is doing, so a good run doubles as a tutorial.

It drives the app's own pages headlessly (Playwright WebKit, the engine of the Mac app's window)
against `mrstudio dev` hosts. Nothing takes over the screen, so the Mac stays usable, and it works
from a Remote Control session, which cannot use computer use.

## 1. Prepare (about 20 minutes, once per branch update)

```bash
cd ~/GitHub/mr-studio && git fetch origin authoring-model
git show origin/authoring-model:scripts/mac-run/prepare.sh | bash
```

This leaves your own clones as they are and works in `~/GitHub/mr-studio-test-run`:

| Folder | What |
|---|---|
| `main`, `port` | Fresh checkouts of `main` and `authoring-model`, built (web + release `mrstudio`) |
| `chalmers-main`, `chalmers-port` | The Chalmers table on its `main` and on the converted branch (site PR 12) |
| `/Applications/MR Studio.app` | Replaced by the authoring-model build (`--no-install` skips it) |

The ug-* underground data and other files that are not in git are **hard-linked** from
`~/GitHub/mr-studio-site-chalmers` into both table copies: no second copy is made, and nothing
leaves the Mac. The script also says how many Chalmers `main` commits the converted branch lacks,
and lists uncommitted changes in your own table (those are in neither copy).

## 2. Run (about 30 to 45 minutes)

```bash
R=~/GitHub/mr-studio-test-run
node $R/port/scripts/mac-run/run.cjs \
  --main $R/main --main-site $R/chalmers-main \
  --port $R/port --port-site $R/chalmers-port \
  --out $R/out-$(date +%Y%m%d-%H%M)
```

Then open `report.html` in the out folder.

| Scene | What it does | Video |
|---|---|---|
| Compare (main, then port) | The opening, the map at rest, then every controller button: open it, every step of a slideshow or reveal, up to 10 controls in its card, close it. Map controls (Reset view, Sound, Ribbon) are pressed and put back; Full screen and Calibrate are never pressed. Then the controller's own buttons (language…). Frame rate and costliest layers from `/api/performance` after each press. | `compare-main.webm`, `compare-port.webm` |
| EPC card | Opens the layer with a Tap to read headline, clicks across the table until three buildings opened their card, and keeps each card. | `epc-card.webm` |
| Redesign flows | On a scratch table from the sample kit, never the Chalmers table: New table (100 × 60 cm, 1 : 1 250), one drop of 5 files, Start from Climate, New layer with three ticked at once, two layers credited in one Format pane, a table style (hover preview, pick, a variant), the table row's Place/Room/Opening/Sound tabs. Each flow's clicks are counted. | `redesign-flows.webm` |

The report puts main and the port side by side for every button with the share of the picture
that changed, lists buttons that exist on only one side, every page error, the controls that
failed, the EPC cards and the click counts beside the earlier walks (`counts.txt` has them as text).
A step that fails is written down with a screenshot and the run goes on.

Useful options: `--scenes epc,flows` (some scenes only), `--only "wind|sun"` (some buttons),
`--settle 5000` (longer wait before each picture), `--no-video`, `--browser chromium`.

### The Chalmers tutorial

`--scenes tutorial --data <folder of the table's data>` records a how-to: it shows each data file
as it is on disk (a drawing, its size and first rows; `preview.py` draws the model and the ground
heights when Python has numpy and Pillow), then builds the Chalmers campus table from a blank New
table in the port's editor: one drop of six files, the 3D model snapped, Climate, the turn, energy
classes with a tap card, pictures and sounds, a slideshow, Wind and Isovist sounds, and a try-out.
It reads only the files it names and never touches ug-* data. Add `--place "57.688384, 11.977771"`.

## Licensed data stays on the Mac

Pictures and videos of buttons that show ug-* data are named **PRIVATE** (`compare-port-PRIVATE.webm`,
`shots/port/PRIVATE-…`) and flagged in the report. The SGU data is under FUK: keep them on this
Mac. Do not upload, attach, commit or copy them to project files. The rest may be shared.

## 3. At the real table (by hand, about 10 minutes)

The headless run cannot see the projector, the room or the sound. With the installed app, present
Chalmers on the studio setup and check:

- [ ] **Opening zoom, calibrated**: the opening grows from the middle of the *physical* model and ends exactly on it, through the calibration (#1042), no jump at the end.
- [ ] **Margins**: info panels and ribbons sit in the blank margins on the side you set, clear of the model, readable from where visitors stand; nothing spills onto the model.
- [ ] **Edges**: building outlines and GeoJSON overlays sit on the printed buildings at the corners and the middle (#650).
- [ ] **Under Chalmers** on the real model: surface, dig, bedrock and wells line up; the X-ray lens and Peel back follow the pointer without lag.
- [ ] **EPC card** on the TV: readable from 2 m, the badge colour matches the building on the table.
- [ ] **Sound**: opening music, street sound, wind and rain play, duck and go quiet when idle.
- [ ] **Smoothness** on the projector: Sun study play and the slideshow transitions have no judder or flicker (compare `/api/performance` in the report).
- [ ] **Idle reset** brings the table and controller home together.

## In the cloud

The same script runs on Linux with stand-in tables, which is how it was tested: `--browser chromium`,
and set `MRS_PLAYWRIGHT` to a Playwright whose browsers are installed when the repository's own
are not.
