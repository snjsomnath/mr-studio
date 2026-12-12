---
bump: minor
issues: 1141, 1142
---
### A drawing and its magnifier fill the controller, and use a quarter of the memory

A layer set with a drawing and a magnifier, such as the Lindholmen artwork, is now shown on the controller as a gallery. The controller shows what the table can't. With the magnifier off, the whole drawing fills the centre on black. With it on, the glass fills it instead, and visitors drag the glass itself to look around, so the small navigator beside it is gone. The steps, In lines / In colour and the Magnifier switch sit in one slim row under the picture. More settings and the legend stay out of this view.

The drawing also needs far less memory. Each phase is now pictured only over the part of the drawing it covers, the colour version is kept at the size the table draws it, and the controller keeps small copies. For Lindholmen the pictures went from 288 MB to 71 MB on the table and from 142 MB to 7 MB on the controller, and they are let go as soon as the artwork closes. The table looks the same.

![The drawing filling the controller, with the steps, the look and the Magnifier switch in one row under it](docs/screenshots/1141-gallery.png)
