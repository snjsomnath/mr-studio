---
bump: minor
issues: 674
---
### Your own pictograms on the table

A point look can now use the table's own SVG pictograms as well as the 12 built-in ones. Put an SVG in `data/media/icons/` and it shows up in the Pictogram row of the layer styler. It is checked against the same safe list as drawings, then tinted by the look's colour so it follows the palette, and drawn as one small image per point so the table stays smooth.

![Benches and bike stands drawn on the table with the table's own SVG pictograms, tinted by their looks' colours](docs/screenshots/674-icon-files.png)
