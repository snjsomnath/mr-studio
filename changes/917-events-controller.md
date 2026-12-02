---
bump: minor
issues: 917, 918, 919
---

### Events on the controller: one Show choice, a strip to scrub, Close, and a lighter controller

Tested on Universeum, the Events controller was hard to read and slow. Shows and Pace are now one choice, **Show: Now · Tonight · This weekend · Next 7 days**. Now is live, and each stretch plays at a pace that fits it, so the table is never stuck in a quiet hour. The time strip is the scrubber: press and drag it, with a handle on the play head, and Next start sits beside the time. The map of every event this week is gone from the top, because the table only showed what was on at that moment, so What's on is the list. Every open layer has a **Close** button on the controller. Each event stays on the table for at least 10 seconds, so its effect plays out at a fast pace. A glow in its kind's colour sits under each effect, and the snow falls in a round patch. The controller's grey text is brighter.

The controller dropped from 60 to about 25 fps while Events played, because the layer sent its clock about 54 times a second and every update redrew the whole panel. The clock now goes out at most 5 times a second, the strip and What's on redraw only when they change, and only the table view publishes. Moving When, Play, Show or a pace no longer rebuilds the layer: on Universeum each of those froze the table for about 3.5 s while it worked out walking routes from every event again. Before, the editor's map or a dev view could publish too and make the time jump.

![The Events controller: Show, Play and the strip to scrub, with Close at the top right](docs/screenshots/917-events-controller.png)
