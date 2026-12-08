---
bump: minor
issues: 1042
---
### Everything on the projector goes through the calibration

The projected table now has one output stage, so nothing reaches the projector without the calibrated warp. Before, each drawing decided for itself: the strips in the margins, the "Reconnecting…" notice and Present's closing curtain were never warped, the sun's path only followed the ground, and the calibrated opening zoom scaled the picture after the warp, so it slid off the model. Through a calibration only three things show. What layers draw is draped on the model through the projector. The margins (ribbons, glow, the opening's border light, notices) are carried onto the table top as one sheet, so a ribbon lands square and at its size however the projector is placed. The calibration tool's cross stays in projector pixels, because it is what measures the warp. The opening zoom now happens inside the picture, before the warp. A calibrated table whose model view cannot start stays dark rather than project the flat map. A new test renders the table through a deliberately extreme warp and fails if any drawing skips it.

For layer authors: `ctx.map.addElement` and the SDK's `canvasSurface` are gone. Draw with `addDrawing`, `addSprites`, `addStrokes`, `addCanvas` (or `mapSurface` on it) or `ctx.model`. Anything a layer appends to the page itself never shows on the projected table. The rules are in docs/contracts/output.md.

![A test table through a steep, turned projector: each coloured marker, drawn a different way, lands on the model where the calibration puts it, and the join strip in the margin is keystoned to sit square on the table](docs/screenshots/1042-output-stage.jpg)
