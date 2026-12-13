---
bump: none
issues: 1145
---

### The Motion tab's code in one function per motion

No change in behaviour. The function that draws the Motion tab of a layer drawn by blocks was 519 lines. The rows of each motion (sound, sound by area, place motions, a network, through time) are now functions of their own, and the tab only lists the looks and their toggles.
