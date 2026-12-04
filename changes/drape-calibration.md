---
bump: patch
issues: 1002
---
### Rings, rays and paths land on the model under a projector

![Top: before, flat over the model. Bottom: now, draped on the buildings](../docs/screenshots/1002-drape-calibration.png)

With a projector calibration, what a custom layer draws (rings, rays, direction wedges, paths, points) is now draped on the model through the projector camera, like the base map. Before, it was placed on a flat ground plane, so on a slope like Chalmers it landed beside the buildings it should meet. Direction wedges now also stop at walls when the point's rings do.
