---
bump: minor
issues: 1207, 1216, 1217, 1218, 1219
---
### A road noise look, own class edges that stay, and rasters that fade in

- A new **Road noise** look for rasters of noise in dB: the 5 dB scale noise maps use, < 35 to ≥ 80 dB, each band in its own colour. A file named for noise (noise, buller, LAeq, Lden, dB(A)) gets it first in the gallery. The `noise` ramp is also there for any look (#1207).
- My own class edges take up to ten edges, enough for eleven 5 dB bands.
- Picking Bands (or any look of any data) keeps your own class edges. A smooth look keeps them aside, so going back to bands brings them back (#1216).
- Fade in now fades a raster in from when its picture is drawn, so a large GeoTIFF no longer pops in, and a layer with nothing set fades in as the editor says (#1217).
- A layer drawn only by rasters has no small map at the top of its controller card (#1218).
- Look › Covers the map is gone from picture, video and web map layers, which hide Base on their own. Elsewhere it reads **Hide Base while open**, with a line saying what Base is (#1219).
- Motion › Comes on reads **Fades in** / **Appears at once** on every layer, as it already did for pictures and code layers.
