# Reveal line

A line across the table that people move (#288). It is the drawing of a reveal group with `shape: line` (site.md, Groups). On one side of it the reveal's member that is not on top shows, such as what is under the ground; on the other the table stays as it is. Drag it on the table (a press anywhere jumps it there), on the controller's pad, or with a phone's Move the line tool.

It uses the same reveal core as the Magnifier's X-ray (docs/contracts/layer.md, Reveals): the runtime clips the members to the side the layer sets, so any layer can be in the reveal.

Left alone for 8 seconds with `sweep` on, the line sweeps slowly across the table to invite people in; the sweep is drawn by each view on its own.

The member on top (`settings.top`, #606) is the surface and shows on the other side of the line: the surface on one side, what is underneath on the other. With two members, one shows on each side: then and now, such as the 1960 aerial photo beside today's (#349).

Params: `at` (percent across or down), `axis` (`vertical`, `horizontal`), `side` (which side shows the member underneath: `before` is left or above), `split` (the other member on the other side), `cover` (hide the map on that side), `sweep`, `colour`. Tool: `move` (a point).
