---
bump: minor
issues: 1030
---
### One Format pane for every layer

Every layer now has the same six tabs on the right: Data, Look, Motion, Sound, Interaction and Card. The tab you pick stays picked as you go from layer to layer. The builder's own tab bar and its Button tab are gone: a layer drawn by blocks shows its data, look and motion in those same tabs, and every button's name, words, icon, credit and guide's notes are on the Card tab. Groups have Settings, Members and Card. A dataset has Source, Columns, Credit and Used by. A label (pick it in the Table tab) has Name, Side and Order. An item inside a group shows its "In this reveal" or "In this slideshow" strip on top, and a button with no label shows its side in an "On the controller" strip. More settings folds are gone.

Sunlight, Wind, Stormwater, Cool paths and Isovist are no longer special panels. What they work out is data in the Library, under **Worked out by the table**, with its own settings (the date and hour, the wind speed, the rain), what it needs, and the layers that draw it. Two layers drawing the same sunlight share its date. Analyses the table cannot work out yet are greyed in the Library, with what they need. Undoing a change to that data no longer reloads the editor.

For tables and tools: an analysis's settings live in `data.<id>.analysis.settings` and are refused on a layer; `layer.create` and `layer.update` move them there. The host has a new `data.update` request, `label.update` takes `order`, and `library.data` is in the session state. `layer.json` controls say their tab with `tab`. The MCP server's `edit_layer` gains action `data`.

![The Sunlight analysis's settings in the Format pane, with the Library's Worked out by the table section](docs/screenshots/1030-format-pane.jpg)
