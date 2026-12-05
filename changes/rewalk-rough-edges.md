---
bump: minor
issues: 1033
---
### New layers land where you meant, and a dropped 3D model opens by itself

Four rough edges from the Chalmers re-walk on the redesigned editor:

- A 3D model dropped with the other files in the guide's Data step opens in its 3D model row once they are in, instead of asking for the same file again.
- Click a rail's heading in the Table tree (Left, Right, or an empty rail) to put the next new layer at its end, or a label to put it under that label. A layer picked inside a set now puts the new one after the set, not into it.
- Several layers made in one trip take their neighbour's rail but not its label, so a slideshow made from them starts without a stranger's label.
- Sound › Plays › A sound file starts on the file named for the layer (wind.mp3 for Wind, rain.mp3 for Stormwater, following their values), or one sharing a word with its name.

`layer.create` takes `side` and `like_labels`; the MCP's `after` on a set's member means after the set.
