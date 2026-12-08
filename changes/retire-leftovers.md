---
bump: none
issues: 1032
---
### The old model is gone: no map data layer, no custom layers, one sound model

The last pieces kept only for format 3 tables are removed, and the retired-words count is 0.

- **Map data** is gone as a layer of its own. A layer drawn by blocks does the same: pick the dataset, colour it by a column, and add the Motion **One category at a time** (the new `reveal` motion block), which shows one category per Next and keeps the rest faint. `mrstudio convert` turns a format 3 `mapdata` layer into exactly that.
- **Custom layers** are just layers. The builder saves with `layer.create` and `layer.update` like every other edit; the host's `custom.save` and `custom.remove` are gone, and a layer drawn by blocks is listed as `blocks:<id>`.
- **The isovist's soundscape** is its built-in sound in the Sound tab (`{ "play": { "builtin": "soundscape" } }`), at that tab's volume. Its own Sound and Volume settings are gone, and `mrstudio convert` moves them.
- **Found re-walking the Chalmers build:** data brought in during the setup guide was dropped from the library when the starter added Wind (the host saved its own copy of the library, made before the imports). The host now takes every import into the table it plays.
- **Found converting the real tables:** a reveal shown as a slide of a slideshow now opens its layers (the Chalmers showcase's X-ray drew an empty glass); a table may place up to 256 layers, since every slide and reveal side now counts (Chalmers places 70); and a map data fill coloured by a column converts without an outline.
- **Also from the re-walk:** sounds brought in with Add data are offered in every layer's Sound tab; Shift-click in the Table list picks every row between, as file lists do; New layer names what it makes; a set, reveal or slideshow made from the Table list keeps its first layer's label (the Chalmers wind set lost "Simulations"); and a new layer's id keeps the letters of å, ä and ö (goteborg-co-events, not g-teborg-co-events). A picture or video layer is named from its file (satellite_current.png becomes "Satellite current", not "Picture or video"), and each web map that comes with MR Studio (aerial photos, hillshade, property boundaries…) is its own card under Show your data, made and named in one pick, with no "already on this table" question.
- For layer authors: `ctx.items` is `ctx.members` and `ctx.reveal.item()` is `ctx.reveal.member()`; `ctx.sound` is the layer's Sound. The manifest's `custom` recipe is `recipe`, and the SDK's `CustomLayer` type is `Recipe`.

The retired-words check counts plain-English words (`items`, `steps`, `stack`) only in their old-model forms (`ctx.items`, `steps.sequence`, `"stack": 1`), listed under `forms` in `scripts/retired-words.json`; a layer's own steps (`ctx.steps`) are current vocabulary.
