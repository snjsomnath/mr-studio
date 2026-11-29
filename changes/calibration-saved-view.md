---
bump: patch
issues: 793
---
### Settings shows the table's saved view, not "not calibrated"

A table brought from the old app keeps its calibration: the map view (centre, zoom and bearing) in `calibration.json`. Settings ▸ Calibration said "not calibrated" for it all the same, because it only looked at the projector's corners. Now a compact compass pill shows the saved view (north as it lies on the table, the bearing and the zoom), and the tab says the projector's corners can still be set on the table.

![Settings ▸ Calibration for a table with a saved view](docs/screenshots/793-calibration.jpg)
