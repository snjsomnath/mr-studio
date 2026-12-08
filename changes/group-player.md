---
bump: none
issues: 1028
---
### One group player for sets, reveals and slideshows, place settings, and one sound model

The host plays site.json's groups as they are, with no expansion into the old model: a set shows its main layer with the others under it, a reveal shows its members through its lens or line (the Magnifier or Reveal line is the reveal's drawing, and `settings.top` is the surface, shown outside the shape), and a slideshow shows one member at a time. A layer's own steps, such as a masterplan's phases, play before the slideshow's Next moves on. Each place has its own settings: `opacity`, `volume`, `seconds`, `transition`, `then`, `time` (the table time a slide sets as it comes in), `on` and `switchable` (a set's member that visitors switch from their phones). The controller, the TV pages and the guide's phone follow the member that is showing.

The editing requests are `layer.create`, `layer.update`, `layer.remove`, `layer.duplicate`, `group.make`, `group.update`, `group.convert`, `group.ungroup`, `group.move`, `group.separate`, `group.remove`, `group.duplicate`, `place.set`, `place.remove` and `label.update`; the playing requests are `group.activate`, `group.step`, `group.play`, `group.switch` and `group.set`. Editing an open layer or its place leaves it open with the new settings.

Every layer has one `sound` (a file, a column or a built-in, played while it shows or as loud as its values say), and `table.sound` is the table's mix: master volume, the opening's music (`intro`, which replaces `table.intro_sound`), `quiet_when_idle`, and how far At rest sounds duck while something is open. The converter moves Wind's, Stormwater's and Street life's own sound settings into it.

Removed: the `slideshow` layer package, the `scene.*` requests, `layer.substeps` (now `layer.steps`), `shown_by`, `parent`, `stack` and `steps` in the session state, the `sequence` field of layer.json, and `table.intro_sound`. The MCP's `edit_layer` sets a layer's `sound` and checks place `volume`, `time` and `switchable`.
