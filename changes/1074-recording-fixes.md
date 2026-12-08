---
bump: patch
issues: 1071, 1074
---
### Steadier first steps: scale, dropped files and New layer search

Typing a scale digit by digit in New table no longer shrinks the table: 1:1250 typed into a 100 × 60 cm table keeps it 100 × 60 cm. Files dragged from Finder or Explorer onto Add data or the Library now come in as if chosen, and a dropped file no longer fails with "The object can not be found here" in the Mac app. When two dropped files could both be buildings, the plain one (buildings.geojson) or the one with heights wins whatever order they arrive in. A table name already in use says so and puts you back in the name box. New layer redraws when the library changes, and its search hides cards that do not match. Tap to read starts with the column the layer is coloured by and leaves out bookkeeping columns such as ids and versions. The wizard's footer buttons no longer cut their words.

![New layer filtered to the one card that matches "isovist"](docs/screenshots/1074-new-layer-search.jpg)
