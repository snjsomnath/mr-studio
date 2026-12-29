---
bump: patch
issues: 1231
---
### Mouse picks land under the cursor on a calibrated table

On a table with a projector calibration, a click or drag with the mouse (the isovist viewer, Rays, CoolPaths' ends, Sunlight's spot, any layer that reads the pointer) now lands exactly where the cursor points on the model. Before, the mouse position was read as if the picture were flat and unwarped, so picks drifted away from the cursor the further it was from the table's middle, and more on roofs. The pointer is now followed through the projector onto the model, the same way the picture is.

![Mouse picks on markers through a warped test projector](docs/screenshots/1231-pointer-calibrated.png)
