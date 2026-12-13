---
bump: none
issues: 1145
---

### Nine more long functions in named parts

No change in behaviour. The heroes of Wind, Sunlight and Field walk, the table drawing of Cars, Base map and Isovist, the dashboard's chart and map panels and the SDK's controller map each had one function over 200 lines. Parts that need nothing from the rest (a painter, a frame of empty parts, a set of scales, the gestures on a map) are now functions of their own. Four layers keep one long function each, named in the lint settings: Transit, Cool paths, Plan and Sunlight.
