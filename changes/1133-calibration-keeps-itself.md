---
bump: patch
issues: 1133
---
### A calibration keeps itself, even without Save

Calibrating the projector no longer depends on pressing **Save**. Once enough points give a fit, MR Studio writes it to the table's `calibration.json` a moment after each move, and again when you stop calibrating. A table that reloads, such as after an Update from git, keeps its calibration. Opening the tool just to look changes nothing. The panel says "It is kept on this computer as you go."

![The calibration panel saying the fit is kept as you go](docs/screenshots/1133-calibration-kept.png)
