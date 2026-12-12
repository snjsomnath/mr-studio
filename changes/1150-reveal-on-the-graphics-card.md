---
bump: minor
issues: 1150
---
### A drawing's phases and its turn to colour play smoothly

The plan layer, which draws the Lindholmen artwork, no longer repaints its whole drawing and sends it to the graphics card again on every frame of a phase growing in, a fade or the turn to colour. Each part of the drawing and its colour version now go to the graphics card once, and a frame only draws them again with their strength, the circle a phase grows inside and the glowing ring at its edge. Only the lines tracing in at the opening are still painted as they go. The table looks the same, a little crisper, and a phase growing in no longer stutters.

For layer authors, `ctx.map.addPictures` is the new block behind this: large pictures kept on the graphics card, placed, faded, cut to a circle or lit, with soft rings.

![A phase of the sample kit's plan growing in inside its glowing ring](docs/screenshots/1150-phase-growing.png)
