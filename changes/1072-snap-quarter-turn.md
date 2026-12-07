---
bump: patch
issues: 1072
---
### Snap to buildings finds a 3D model that starts a quarter turn out

Snap to buildings only tried small turns around the model's first guess, so a model that came in a quarter turn out (a printed model whose long side runs across the table, or a table turned after the model was placed) stayed 90° off at a low match. It now tries each quarter turn as well, and the Chalmers model snaps into place before the table is turned (51 % from 29 %, turned −93°). The footprints are filled without a canvas, so the fit is tested on its own.

![The 3D model step after Snap to buildings: the model turned −93° onto the footprints](docs/screenshots/1072-snap-quarter-turn.jpg)
