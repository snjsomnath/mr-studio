---
bump: minor
---
### Table styles and a gallery of looks for each kind of data

Design › Table styles sets the look of the whole table in one click: Night, Ember, Harbour, Quiet or Bold, each a set of colours with its own line weight, glow, backdrop and pace. Variants beside the styles change one of those for the table (Lines Fine/Regular/Bold, Glow, Backdrop, Pace), and hovering a style shows it on the map before you pick it. Every layer's look follows the table style until you change a line width, glow or speed by hand; the Look tab then says "Changed by hand" and offers "Follow the table style again". Colours that carry a meaning, such as signal strength in dBm or energy classes A–G, stay as they are.

The Look tab now opens with a gallery of looks chosen for the kind of data, guessed from its name, units and columns: signal strength, coverage, coverage change, antennas, rays, soil depth, geology units, faults, wells and groundwater, as well as city data (streets, trees, water, footprints, flows) and plain numbers or categories. Hovering a look shows it on the map; a click keeps it. A new layer starts from the first look that fits its data. The looks live in the SDK (`LOOK_PRESETS`, `looksFor`, `guessDataKind`), and the MCP server's `save_blocks_layer` takes the same names (`"look": "signal"`, or `"auto"`).

For table authors: `site.json` `palette` takes `lines`, `glow`, `backdrop` and `pace` beside `set`; a look records the look it came from in `preset` and turns the table style off with `own_style: true`.

![Design › Table styles with Quiet picked and the Variants beside it; the Look tab shows the looks for antennas](docs/screenshots/table-styles.jpg)
