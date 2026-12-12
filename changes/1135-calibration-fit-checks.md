---
bump: minor
issues: 1135, 985
---
### A calibration that cannot be right is not kept, and the table no longer goes blank

On the studio PC the Lindholmen table showed only its border and glow after a calibration. The points were nearly all near the ground, so the fit matched them well but placed the projector about 41 km away with a 2° picture. The table cut the whole model away because it measured that distance in a straight line, not along the lens. It now measures along the lens, so even a fit like that shows the map.

The calibration panel now checks every fit. If the projector would be under the table, far away, have a picture under 10° wide or a lens shifted by more than two pictures, the panel says why. Save is then off and nothing is kept. The panel asks for points at different heights spread across the table. If a saved calibration cannot show the model at all, the table shows the flat map and the controller says so until it is calibrated again.

Data checks gained data contracts: a dataset's `expects` lists the columns a handover promises, with type, unit, range, allowed values, and ids that must be found in another dataset (rays `tx` against antennas `id`). `mrstudio validate` and `check_table` warn about every miss, with "did you mean" for a missing column. Every GeoJSON and CSV is also checked for columns that are empty in every row, measures written as text, repeated ids and dates that cannot be read.

![The calibration panel refusing a fit that cannot be a projector](docs/screenshots/1135-calibration-refused.png)
