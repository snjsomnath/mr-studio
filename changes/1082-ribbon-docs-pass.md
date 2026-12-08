---
bump: patch
issues: 1082
---
### Every ribbon button checked; Help pages and their pictures brought up to date

Every ribbon button was pressed, in a browser and in the Mac app. While presenting, the ribbon's **Present** button reads **Stop presenting**, as the title bar's does. **Pause phones** reads **Phones paused** while they are paused, and a pressed button now has an outline as well as a tint. **Operator mode** asks before it takes the editor away. When you leave operator mode, it only says the table stays on the screens if one is being presented. Settings, Home and the operator window open on the screen the editor is on. The editor opens again where you left it, at the same size. The rehearsal summary counts sets, reveals and slideshows. The "legend does not fit" note only shows when the legend is what makes the controller scroll.

The Help pages describe the editor as it is now: New table at 1 : 1 250, files dropped late joining the list, New layer's search, Tap to read's defaults, **File, Version history…**. Their pictures are retaken from the editor, with four new ones (New table, the one drop, New layer, Tap to read). `node scripts/docs-pictures.mjs <folder>` copies them in again from an e2e run with `E2E_SHOTS`.

![The Present tab with Show how it works pressed, and Quality and sounds open](docs/screenshots/382-screens-and-calibration.png)
