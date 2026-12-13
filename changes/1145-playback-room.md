---
bump: none
issues: 1145
---

### The playback room's code in named sections

No change in behaviour. The function that builds the room where a recording is played back was 318 lines. Its sections (banner, the three views, the event list, notes, the timeline, Play on the table) and its helpers are now functions of their own over what they share.
