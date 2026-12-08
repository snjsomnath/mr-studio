# Editor UI design logic

The rulebook for the MR Studio editor: the window where an author builds a table (map, controller and phones) and presents it. It decides where any new button, panel or setting goes. A design or pull request that breaks a rule here changes the rule first (with Sanjay's yes) or gets changed.

Agreed with Sanjay on 2026-11-24. Living copy with comments: [UI design logic](https://claude.ai/artifact/5J5nYAajHJxsu6KKKwUVf2). Background and screenshots: [docs/design/journey](design/journey/).

What the things in the list are (data, layers, layer sets, arrangements, labels) and which settings belong to each is decided by [authoring-model.md](authoring-model.md) (agreed 2026-12-05). This rulebook decides where they go in the window; where the two disagree, the authoring model wins and this page is updated.

**In one line:** a PowerPoint shell around a GIS-style layers list, with a Unity-style Rehearse. Every setting has exactly one place where it is edited.

The first test is the user flow: an author should never wonder which of two places is the real one.

## The three parallels

| Borrowed from | What we take | Where it stops |
| --- | --- | --- |
| PowerPoint (the shell) | Ribbon of commands, a canvas that never moves, a Format pane for the selection, dialogs for whole-file settings (Slide Size, Set Up Slide Show), Present and Share at the top right | No running order. A table is a menu of buttons visitors pick in any order. Only the Slideshow layer has slides. |
| QGIS / kepler.gl (the list) | A layers list: things stacked on one map, top draws over bottom, each with its own style and an eye to hide it | No GIS jargon, projections or attribute tables in the main flow. |
| Unity (the preview) | Layers are live simulations with settings; Rehearse runs the table inside the editor and stops back where you were | No scripting or scene graph for authors. Code layers stay in the SDK. |

## The layout

Six regions. Their places never change, whatever tab is open or whatever is selected.

| Region | Holds | Never holds |
| --- | --- | --- |
| Title bar | File, AutoSave and Save (#931), Undo/Redo, the table's name and saved state, Help (?), Share, Present | Settings, tool buttons |
| Ribbon | Commands, grouped by tab. Galleries (themes, layers). Buttons that open dialogs, with a trailing … | Fields you type into, toggles that duplicate a list row, panels |
| Left panel | Two tabs (#1029). **Table**: a tree of layers and groups. Base and At rest are pinned at the top, then the Left and Right rails under their labels, then Controller and Phones. **Library**: the table's data (known data first) and the layers and groups placed nowhere | Settings, button words |
| Canvas | What the visitor sees: the map, the controller, or both (View tab), live. In Both, Shrink controller on the controller's header docks it as a small live thumbnail (#388). A click on the map selects the layer that drew there, topmost first; a layer that reads clicks itself (CoolPaths, Sunlight) keeps them while it is open (#425). Rehearse runs here. | Forms, galleries, file lists, hints |
| Format pane (right) | The settings of what is selected, and the only place they are edited. Its left edge drags it wider (#639), remembered on this computer; a double click puts it back. Text settings have their name above the box. Tabs by what is selected, as docs/authoring-model.md "Format pane" lists them; every layer has the same six (Data, Look, Motion, Sound, Interaction, Card), and the tab picked stays picked from layer to layer | Anything about something not selected; folds such as More settings |
| Status bar | Saved, connection, engine, "N things to check before presenting" | Actions that change the table |

## The rules

1. **One home per setting.** Every setting is edited in exactly one place. Two editable copies of one setting is a bug.
2. **Mirrors are read-only and link home.** A setting may be shown elsewhere ("Button: Wind, left side"), only as text with a link to its home.
3. **Tabs hold commands, not places.** Opening a tab changes the ribbon only. It never changes the canvas, the left list, the selection or what the map shows.
4. **Select, then format.** Select something (in the list or on the canvas) and edit it in the Format pane. The ribbon acts on the selection; it never carries its own copy of the selection's settings.
5. **The table is selectable; other table-wide settings are dialogs.** The table itself is the first row of the Table tree: select it and its Place, Room, Opening and Sound tabs show in the Format pane, as a layer's do (redesign change 6). Design › Table's Place, Room, Opening and Table sound only select that row at that tab. The rest of the table-wide settings open as a dialog from the ribbon (like Slide Size): Welcome and languages, Controller pages, Quality and sounds (Screens and calibration in a browser). A dialog closes back to where you were.
6. **This computer is not the table.** Screens, calibration, colour and phones joining on this network belong to the computer (#73): they live in File › Settings › This computer (#393), never in the table's settings.
7. **Every move is a command; dragging is a shortcut.** A button's side of the controller is set in one place: the Side switch in its layer's Format pane (with the authoring model, its label). Order is set with Move up and Move down (Home › Selection, the right-click menu). In the layers list, dragging reorders items and moves them into and out of groups, as in Photoshop, Illustrator and QGIS (Sanjay, 2026-12-05), but nothing is drag-only: every drag has a command that does the same. The earlier no-drag rule (2026-11-25) was about a hidden drag between the Left and Right groups, which stays removed.
8. **Rehearse in place.** Trying the table as a visitor happens on the canvas, one key away, and stops back where you were. Windows are for real displays (Present).
9. **The wizard only starts a table.** Like PowerPoint's start screen. Once the table exists, it is edited in the editor.
10. **Data in on Data, layers from Insert** (#1031). Data, pictures, video, sound and models enter the library through **Data › Add data**, file first: pick or drop files and MR Studio works out what each is. Bringing data in never makes a layer. **Insert › New layer** is the one way to make one: from data in the library, or from a question.
11. **Greyed, not gone.** A command that doesn't apply right now stays in place, greyed out, with the reason in its tooltip (#182).
12. **Nothing off screen.** The ribbon folds to fit the window (small buttons, then a More menu) and never scrolls sideways (#383).

## The ribbon

| Tab | Groups and commands | PowerPoint's |
| --- | --- | --- |
| Home | Clipboard: Copy look, Paste look · Selection: Duplicate, Delete, Rename, Move up/down, Reset settings (greyed while every setting has its own value) · Arrange: Arrange (2 picked make a reveal, more a slideshow), Make set (Ctrl+G), Make reveal, Make slideshow, Ungroup (Ctrl+Shift+G), Change to, Use in, Make separate · Organise: Label, Lock, Turn off. Search commands (⌘K, #65) is in the title bar and on Help, not here (#1082) | Home |
| Insert | Layers: **New layer** (#1031): Show your data (every dataset, drawing, picture, video, feed and web map in the library, plus the web maps that come with MR Studio; a picture is named from its file, a built-in map by its name), Ask a question (an analysis and its layer together, greyed out with the known data it needs and one click to add it), Map life (stays open for several picks), For visitors (sketch, field walk, table grid, test data) · Draw elsewhere: Starter pack… (#450, the table's basics for QGIS, Illustrator, Photoshop, PowerPoint; also File › Export starter pack) | Insert |
| Data | Add: **Add data** (many files at once, any kind, #1027), From a web address (a data feed from Sources, its fields matched with pickers, #820, #822, #841), Open data (OpenStreetMap, elevation), 3D model… · Known data: Buildings, Ground, Trees, Streets, Walking paths (pressed when the table has it; opens Add data at that kind) · Keep up to date: Refresh feeds, Kept for offline… (#516) · Sources: Sources and keys… (the app's Sources window) | none: PowerPoint has no library |
| Design | Table styles gallery (hover tries a style on the map) · Variants: Lines, Glow, Backdrop, Pace, Colours, Base map (selects the base map, whose style is in its Format pane) · Controller theme gallery · Controller: Icons / Icons and names, Controller pages… (#155) · Table: Place, Room, Opening, Table sound (each selects the table's row at that tab), Welcome and languages…, Starter tables… (#469) | Design |
| Present | Check: Ready to present? (#63) · Start: Rehearse, Present, Operator mode (#394, asks first) · Session: Record, Mark chapter (#839), Phones…, Pause phones, Show how it works (#1023, a table switch, on by default), Guide's phone… (#847) · Set up: Calibrate (#935), Screens and colour… (the app's Settings), Quality and sounds… (Screens and calibration… in a browser). Share and Export are file work: the title bar's Share and File › Export table… (#1082) | Slide Show |
| View | Show: Map / Controller / Both · Phone (#389, a toggle beside whichever is shown) · Zoom: Fit, 100 %, Table outline · Open in a window: Map window, Controller window · Developer: Developer, Frame meter (#262) | View |
| Help | Start: Tour · Guide · Features · Claude: Build with Claude (the guide, with the command line tool) · Problems: When something is wrong, Report a problem, Copy diagnostics, Open log folder (#88, #260) · Keys: Search commands, Keyboard shortcuts · What's new | Help |

In no tab: button names and words (the Card tab of the button's Format pane), button sides (the label's Format pane, or the button's On the controller strip) and order (Move up and Move down), map life switches (the eye on each At rest row), table name and place (the table's row, Place tab). The controller theme lives only on the Design ribbon; the Controller row's Format pane shows the welcome screen and links there.

## Where every setting lives

| Task | Home | Ways before #382 |
| --- | --- | --- |
| Rename the table, move or resize it | The table's row › Place | 3 |
| Time zone | The table's row › Place | 1 |
| Visitors' side, ribbons, ambient glow | The table's row › Room | 1 |
| Opening, its music and length | The table's row › Opening | 1 |
| The table's mix (volume, At rest under a layer, quiet when idle) | The table's row › Sound | 0 (had no home) |
| Controller title, welcome line, logo, languages | Design › Welcome and languages… | 1 (in Table settings) |
| Controller theme and button style | Design ribbon | 2 |
| Hand-made controller pages, their panels and page time | Design › Controller pages… (#155) | 0 (site.json only) |
| Turn a piece of map life on or off | Eye on its At rest row | 4 |
| Base map style | Format pane of the Base map row | 2 |
| A layer's settings | Format pane of the layer, in its tab (Data, Look, Motion, Sound, Interaction) | 1 |
| An analysis's settings (wind speed, sun hour…) | Format pane of the analysis's data: the Data tab of a layer that draws it, or its row in the Library | 1 (on each layer, copied) |
| A button's name, words, icon | Format pane › Card | 4 |
| A button's side | Its label's Format pane › Side; unlabelled, Format pane › On the controller › Side | 2 |
| A button's order | Select the row, then Move up or Move down | 2 |
| Drawing order on the map | Select the row, then Move up or Move down | 2 |
| Order of slides, or of the two sides of a reveal | Select the row inside the group, then Move up or Move down | 2 |
| Make a reveal or a slideshow | Pick the rows (Shift or Ctrl), then Home › Arrange | 3 (a slideshow layer, then its slides one by one) |
| Show one layer alone while editing | Alt-click its eye | 0 |
| Group settings (slideshow timing, reveal shape) | Select the group's row, Format pane | 1 (inside the slideshow layer) |
| Seconds, transition, opacity, volume in one place | Select the row inside its group, Format pane › In this reveal / In this slideshow strip | 0 (per slide only) |
| Add a layer | Insert › New layer | 8 (#1031) |
| Bring in a file | Data › Add data (file first; fills the library only) | 4, two behaviours |
| Bring in one kind of known data | Data › Known data | 2 |
| Check before presenting | Present › Ready to present? | 0 (#63) |
| Try it as a visitor | Present › Rehearse (on the canvas) | 3 windows |
| Record a session | Present › Record; who is responsible in File › Settings › This computer › Recording (#839) | 1 (the Developer window) |
| Look after the phones in a session | Present › Phones…, Pause phones (#847) | 1 (the Developer window) |
| The guide's phone code | Present › Guide's phone… (#847) | 1 (under a slideshow) |
| Calibrate the projector | Present › Calibrate, one click: presents first if needed (#935); also Settings › This computer, and the controller's Calibrate | 1 |
| Screens, colour | File › Settings › This computer (#393); Present › Screens and colour… opens it directly (#935). In a browser, Present › Screens and calibration… holds calibration itself | 2 |
| Drawing quality, table sounds | Present › Quality and sounds… (Screens and calibration… in a browser) | 2 |
| Sources and keys | Data › Sources and keys… (the app's Sources window, also in File › Settings) | 1 window (#593) |
| Updates, command line | File › Settings | 1 window (#593) |
| Back to the list of tables | File › Open… (the logo runs it) | 3 |
| Share with the studio PC | Share (title bar) | 0 (#372) |

The same audit, task by task with the shortcuts to each command, is kept in [docs/design/journey/task-audit.md](design/journey/task-audit.md) (#384). Add a row there when a feature adds a task.

## Right-click

Right-click is a shortcut, never a home. A command may run from several places (ribbon, right-click, keyboard, ⌘K) as long as it is the same command with the same name. The menu shows the commands for what is under the pointer, most common first, and ends with **Settings…**, which selects the thing and opens its Format pane. Nothing in it exists only there.

| Right-click on | Menu |
| --- | --- |
| A row in the Table tree | Arrange (when 2 or more are picked), Make set, Make reveal, Make slideshow, Ungroup, Change to, Use in, Make separate (a reused item), Move up/down, Rename, Duplicate, Delete, Settings… |
| A data row in the Library | Show on the table, Replace, Take out of the table |
| A button on the controller preview | Rename, Hide from the controller, Settings… |
| Something drawn on the map | Select the layer that drew it, then that layer's menu (needs layers to report what they drew, #60) |
| Empty map | Add a layer…, Base map style, Settings… for At rest |
| The place map in the table's Place tab | Turn the table (right-drag), as today |

## Help and hints

Three depths, each in one place, like Office's ScreenTips, the info button and the Help pane. Each help text is written once (layer manifest or help.json) and read from there by the tooltip, the ? popover, the guide and the MCP server.

| Depth | Answers | Where | Shows |
| --- | --- | --- | --- |
| Tooltip (hover, ~0.5 s, and keyboard focus) | What is this? | Everything clickable: ribbon commands, list rows, eyes, Format pane fields, controller preview buttons | **Name** and shortcut, one line on what it does, why it's greyed out (rule 11), "Learn more" when a guide page exists |
| ? popover (click) | How do I fill this in? | Only beside a Format pane section or dialog field that needs a format or concept: data files, scale, time zone, base map keys | Two or three lines, an example, **Download a sample** from the sample kit (#36), a link to the guide |
| Guide (Help tab, ? in the title bar) | Walk me through it | Its own window, opened at the page a tooltip or popover links to | Step-by-step guides and every feature (#88, #271) |

- Tooltips on everything; ? marks are rare. A ribbon command never needs a ?.
- A ribbon label may shorten; its tooltip gives the full name.
- No help text in panel code. A tooltip with no text in the manifest or help.json fails `scripts/check-docs.mjs` (#269).
- No hints on the canvas: the map and the controller preview show what visitors see, nothing more.

## File and Settings

Like Office's File screen and Options (#393). **File** holds the table's file actions: New, Open…, Save (with AutoSave off), Save As, Discard unsaved changes…, Export, Share, Show in folder, Close, then **Settings…**. The **AutoSave** switch sits at the left of the title bar, as in Word (#931): off, the status says Not saved until Save (Ctrl+S or ⌘S), and leaving asks Save, Don't save or Cancel. Open… is the list of tables; the MR Studio logo runs it. In the app a gear beside Share opens **Settings** (#1082), and **Saved** at the top opens **Version history**. The menu bar's View menu has what the View tab has, its Window menu lists every open MR Studio window (macOS), and Help has **Build with Claude**. **Settings** is one window for the app, in two groups: *This computer* (Screens, Calibration, Colour, Phones and startup, Recording) and *MR Studio* (Updates, Command line, Sources and keys). Present › Screens and colour… opens its This computer pages in the app (#935); in a browser, where there is no Settings window, Present › Screens and calibration… lines up the projector itself.

## The wizard

PowerPoint's new-presentation screen: three steps to a working table, then the editor (#390).

1. **Name and place**: the same component as the table's Place tab
2. **Data**: fetch open data in one go, or bring in files (the Data › Add data component).
3. **Start from…** a starter table: Climate (sunlight, wind, cool paths), Story (slideshow), or Blank. Each sets the layers, the map life and a controller theme.

After that, **Present › Ready to present?** (#63) is the guide: each missing item links to its one home. There is no Setup guide button; New table on Home starts the wizard.

## Settled in #388, #389, #395, #396, #397, #399

- **Empty table**: the map shows one card, "No layers yet" with **Insert a layer**. The map and controller carry no other hints.
- **Several layers**: Ctrl-click (⌘-click on a Mac) adds a row to the selection or takes it out, in the order picked; Shift-click picks every row from the last one picked, as file lists do. Show, Hide, Delete and the Arrange verbs act on all of them; the Format pane says how many are picked and offers the Arrange verbs that fit.
- **Mac and Windows**: shortcuts use ⌘ on a Mac and Ctrl elsewhere; dialogs put the confirming button last on a Mac and first on Windows (`editor/platform.ts`).
- **Units and formats** (#397): one formatter in the SDK (`formatUnit`, `formatDecimal`, `formatClock`, `formatDate`, `parseNumber`). Visitors' screens follow their language (5,0 m/s in Swedish); the editor stays in English. Typed numbers read with a point or a comma.
- **Version history** (#395): File › Version history… (also the Saved status) lists every kept version, who made it and when; *What changed* says what it did ("Wind: wind speed 5 → 8 m/s"), and *Go back* restores it as a new version on top. The MCP server has `list_versions` and `restore_version`.
- **Two authors at once** (#396): a change from the MCP server, another editor or the controller updates the list, canvas and Format pane in place, with a notice and Undo. The field being typed in is never replaced: the other value is offered (*Use theirs*), and the author's wins when they finish.
- **Room for the map**: *Shrink controller* on the controller's caption docks it as a small live picture in the corner; click it to enlarge. **View › Phone** shows a visitor's phone beside the map, live. Both are remembered on this computer, not in the table.

## The Table tree

The Table tab is the one place the table's structure is edited (#1029, [authoring-model.md](authoring-model.md)).

- **Rows**: a kind badge (Set, Reveal, Slideshow), *used N×* for a reused item, ♪ when it plays sound, and a dot when Ready to present has something to say about it. Inside Base and At rest the top row draws last, as in Photoshop.
- **Eye**: really turns the item off, and it is saved. In a reveal the member is skipped, in a slideshow the slide is passed over, in a set it starts off. **Alt-click** the eye shows that item alone on the canvas while editing (not saved).
- **Lock** stops canvas clicks from picking a layer (kept on this computer). **Double-click** a group to work inside it: the rest of the map dims and a *Whole table* crumb leads back. Double-click a layer to rename it.
- **Filter**: type to filter by name, or pick a kind, a label, *sound* or *problems* from its menu.
- **Move up and down** mean drawing order in Base and At rest, button order on a rail, and slide or side order inside a group.
- **Drag** is a shortcut for Move and Use in: drop between rows to move, onto the middle of a group to put it inside. **Alt-drag** reuses the item instead of moving it. A Library row dragged onto the tree places it.
- **Delete, Duplicate and edits on a reused item** ask *Only here* (it is made separate first) or *Everywhere*.
- **Selecting** a slideshow, a reveal or a set shows that group's settings, its members and its card; a row inside a group adds an *In this group* strip (seconds and transition in a slideshow; on, opacity and switchable in a set, Base and At rest; volume for an item that sounds).

## Insert where you are, select many, change once

The 2026-12-05 journey redesign: most of the actions left in the Chalmers rebuild told the editor something it could have worked out, or made the same choice again for each item. Three Office habits take them away.

- **A new layer goes after the row picked**, as PowerPoint's New Slide goes after the slide picked: in the same list, and on the controller's list under the same labels and rail (`layer.create` with `like`). A slideshow picked inside takes it in. A layer picked inside a set puts it after the set: a set's members are its main layer's context, added with Add to set. A reveal, Base or At rest does not take it. A rail's heading in the tree (Left, Right, or an empty rail's line) or a label picked puts it at the end of that rail or label (`layer.create` with `side`). Nothing picked is the end of the controller's list. New layer's foot says where it will go.
- **Several in one trip**: tick cards in New layer, then *Add N layers*. They are made in the order ticked, each after the one before, with no question between them. They take the neighbour's rail but not its label (`like_labels: false`), since several new layers are usually made into a slideshow or set next, which gets its own. Clicking a card still adds that one at once.
- **New things arrive finished**: a layer from the library is named as the library names its data; a new set is named after its main layer; a layer with sounds of its own (the Isovist) plays them; Wind and Stormwater take a sound file of the table named for them (wind, vind, rain, regn…), as loud as what they show; on a layer that has one already, Sound › Plays › *A sound file* starts on that file too, or on one sharing a word with the layer's name. A 3D model dropped with the other files in the guide's Data step opens in its 3D model row once they are in, to set its size and fit it to the buildings. By data offers the column that tells the most first (a known scheme such as energy classes, then a few kinds, then numbers), and never starts on one that names each row: that is judged by the values, so it holds for column names in any language (`rankColumns`, `namesRows` in the SDK).
- **Pictures fill the table and turn to match it** by default (Fit *Fill the table, cropping*, Turn *To match the table*).
- **Several picked layers**: the Format pane shows the settings they share and their Card's credit, source and description. A field whose values differ says *Mixed*. A change sets all of them in one request and one undo (`layer.update` with `layers`). Names stay their own.
- **Copy look / Paste look** (Home › Clipboard, Ctrl+Shift+C / V), Office's format painter: the look of one layer onto the picked ones, the parts that apply. A colour by a column the other layer's data lacks is left out, and the notice says so.

## Still to design

- **Layer builder**: its Data, Look, Motion and Interaction are the Format pane's tabs of the same names (#1030); its button is the Card tab, like any layer's.
- **Table styles and the Look gallery** (redesign change 5): Design › Table styles works like PowerPoint's Themes and Variants. A style is a palette set with its own lines, glow, backdrop and pace; the Variants change one of them for this table, and Colours… changes single colours. Format › Look of a layer drawn by blocks opens with the Look gallery: looks written for the kind of data the layer holds first (guessed from its name, columns and unit; Waves and radio, Underground, City), More looks after. Hovering a look or a style shows it on the map at once, on this page only; moving off leaves nothing changed, and a click keeps it. Changing a style setting of a look by hand stops it following the table style, said under the gallery with "Follow the table style again"; colours that carry meaning keep their own scale and say so.
- **Controller panels and widgets** (#155, #357): select a panel on the controller preview, edit it in the Format pane.
- **The operator**: running a table at an exhibition (Present controls, a lock so visitors can't reach the editor, idle reset) is a different person from the author, and not designed yet.
- **One place for messages**: saved state, live data sources, performance warnings (#262), layer buttons that do not fit on the controller (#614) and readiness report in the status bar; a change that can be undone shows one notice with Undo.

## The user test

The rulebook is a hypothesis until people use it. Before #382 is built, and again after, three newcomers who have never seen MR Studio do the tasks below on the sample table, thinking aloud. We note where they look first, wrong turns, and time per task. A task that takes a wrong turn for two of three people means its home is in the wrong place. Script and notes: [docs/design/user-test.md](design/user-test.md).

## Built to change

The layout is data, so a future change of philosophy is a layout change, not a rebuild (#392). Commands and settings are each declared once (name, icon, help, when greyed out, owner, home). The ribbon, right-click, ⌘K, the Format pane, dialogs, the wizard and the MCP all read those declarations. Which tab and group a command sits in is a layout file. A test checks that each setting has exactly one editable placement, and end-to-end tests address command and setting ids, not screen text.

Where it lives in the code (`packages/runtime/src/editor/`):

| File | Holds | Change it to |
| --- | --- | --- |
| `layout.ts` | The tabs, their groups and which command sits in each | Move a command, add a tab, try another layout |
| `commands-list.ts` | Every command once: name, icon, tooltip, search words | Add a command (then give it a handler in `ribbon-commands.ts`; TypeScript says if one is missing) |
| `settings-list.ts` | Every setting once: owner and its one home | Add a setting. Fields are tagged `setting(id, home, field)`; the type only accepts the setting's own home |
| `ribbon-layout.ts` | Draws a command wherever it appears: ribbon, right-click, ⌘K | Change how commands look or behave everywhere |

`packages/runtime/test/editor-layout.test.ts` checks the layout against the declarations and that no setting is edited outside its home. Ribbon buttons carry `data-command`, fields `data-setting`, so tests address them by id.

## How to check a change

Every editor pull request answers these in its description:

1. Which tab and group does the new command go in, and is it a command (not a setting)?
2. Where is the new setting's one home? If it shows anywhere else, is that copy read-only with a link?
3. Does opening any tab still leave the canvas, the list, the selection and the map as they were?
4. Does it fit at 1280 × 800 with nothing scrolling off the ribbon?
5. Does "Where every setting lives" still show one home per task? Add a row for any new task.

## What changes from today

| Today | Becomes | Issue |
| --- | --- | --- |
| Edit tab | Home (selection) and Insert (adding) | #382, #383 |
| Name and place tab | The table's row › Place tab (was the Table size and place… dialog of #382) | #382 (was #313), redesign change 6 |
| At rest tab | At rest rows in the list, each with an eye; Base map style in its Format pane | #382 (was #312) |
| Design tab | Design (themes, button style); button words only in the Format pane | #382 (was #311), #384 |
| Display tab | Present › Calibrate, Screens and colour… (File › Settings › This computer in the app) and Quality and sounds… | #382, #73, #393, #935 |
| Media tab | The Library tab on the left; adding through Data › Add data | #382, #52, #306, #1029, #1031 |
| Help tab | Help tab, and the ? button | #88 |
| Table settings (gear) | The two Design dialogs | #382, #62 |
| Preview, Open in a window | Present › Rehearse on the canvas; windows under View | #97 |
| Setup guide (6 steps) | Wizard of 3 steps for new tables only | #390 |
| Tabs change selection and map | Fixed by rule 3 | #385 |
