---
bump: patch
issues: 915
---

### The X-ray's layers underneath stay inside the glass when it moves fast

Moving the Magnifier's X-ray quickly made the layers underneath come apart from the glass and trail behind it. The glass was drawn as soon as the mouse moved, but the map drew what it reveals on its own next frame, a frame or more later. The layers now run before the map draws, and when a glass or a reveal line moved, the map draws at once in the same frame, so what it reveals stays under it at any speed. It replaces the map's own pending frame, so it costs no extra drawing.

![Fast circles with the X-ray, before (left) and after (right)](docs/screenshots/915-xray-drift.jpg)
