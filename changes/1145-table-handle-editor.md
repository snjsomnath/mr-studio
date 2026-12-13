---
bump: none
issues: 1145
---

### The table's drawing handle and the editor's start-up in named parts

No change in behaviour. What a layer may draw on the table was one 225-line function: the drawing canvas is now a method of its own, and sprites, pictures and strokes share the one set of steps they each repeated. The editor's 214-line constructor now reads as seven steps (left side, centre, window, following the table, the window's keys, coming back after a reload, following the host).
