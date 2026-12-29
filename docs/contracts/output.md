# The table's output stage

Status: **built** (#1042, 2026-12-05).

Rule (Sanjay, 2026-12-05): **everything that gets projected passes through the calibration.** On the
old table some parts were projected without the calibrated deformation. That can never happen.

The projected table window has one output stage. Through a projector calibration only three lanes
of the table surface can show, and the stage keeps everything else off the projector.

| Lane | What it is | What goes in it |
| --- | --- | --- |
| **Model view** (`canvas.table-model`) | The twin rendered through the solved projector camera ([model.md](model.md)), with the flat map draped on the ground and roofs as a texture. Exact at every height. | Everything layers draw: map layers, shapes, drawings, canvases, sprites, strokes, fields, flows, pictures, video, the opening's build. Through a calibration a layer canvas (`addCanvas`) is always shown inside the map, at the layer's place. |
| **Plan lane** (`.table-plan`) | One element in plan pixels (the flat map's own pixels with the table at rest), carried as a whole by one transform: the projector camera's homography onto the table-top plane, the twin's lowest ground. Exact on that plane. | What goes in the margins and on the table top: the ribbons, the ambient glow, the opening's border light, the "Reconnecting…" notice, the frame meter. They are laid out around the model's plan footprint, in the room the projector reaches (`ModelView.planRoom`). |
| **Calibration tool** (`.calibration`) | The cross, the placed points and, with K, the table's own panel. | Only the tool. It measures the warp, so it is in projector pixels by definition. |

The **curtain** (`.table-curtain`) is the stage's own dark: one colour over the whole projector
picture, as is the surface's background where nothing is drawn.

Without a calibration plan pixels are the surface's pixels: the lanes are untransformed and the
table looks as it always did. The editor and `/dev` use the same stage.

## How it is enforced

- **No way in for layers.** A layer draws only through its map handle and `ctx.model`
  ([layer.md](layer.md)). There is no `addElement`: a layer cannot put a page element on the table.
- **The stage hides the rest.** Through a calibration (`.table-surface.is-projector`) every other
  child of the surface is transparent, and on the projected table (`body[data-role='table']`)
  nothing outside the surface is shown at all (`styles/01-stage-table.css`). Something a layer or
  the runtime appends to the page by mistake never reaches the projector.
- **Moves happen before the warp.** The opening zoom pins the plan to the table at rest
  (`ModelView.pinPlan`) and zooms the map inside it; nothing scales the warped picture.
- **No unwarped fallback.** A calibrated projected table whose model view cannot start (no WebGL)
  stays dark and writes why to the app's log, rather than show the flat map.
- **The test.** `scripts/e2e/output.spec.cjs` renders the projected table through a strong test
  warp (the test projector moved, turned and shrunk in its image, so no point lands within 60 px of
  its flat place). A test layer (`scripts/e2e/fixtures/output-markers`) draws one bright marker
  through each drawing path. Every marker pixel must be where the calibration can put it (between
  the twin's lowest and highest points) and none where the flat map draws it; the plan lane must put
  the model's corners where the projector puts them; every box that paints must be inside a lane;
  and elements appended by hand to the surface, the frame and the page must not show. The mouse
  over each marker must give a pointer sample inside that marker.
- **Input goes back through it too (#1231).** A pointer on the projected table is at a projector
  pixel, not a map pixel. `TableView.locate` follows the projector camera's ray onto the twin (or
  the table-top plane off the model), takes the map pixel the drape shows there and reads table
  metres from the map, so `ctx.pointer` samples and the editor's hit test (`hits`) land under the
  pointer. Never turn a surface pixel into table metres with `fitTable`.

## Adding something to the table

- A layer's drawing: use the map handle (`addDrawing` for still pictures, `addSprites`,
  `addPictures` and `addStrokes` for what moves every frame, `addCanvas` for screen-pixel drawing) or `ctx.model`.
- Runtime content on the table top (a new strip, a notice): append it to `TableView.plan` and lay
  it out in plan pixels around `TableView.footprint()`, inside `TableView.planRoom()`.
- Anything else is not shown on the projected table.
