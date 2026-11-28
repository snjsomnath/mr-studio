---
bump: minor
issues: 674
---
### Your own pictograms on the table

A point look can now use the table's own SVG pictograms as well as the 12 built-in ones. Put an SVG in `data/media/icons/` and it shows up in the Pictogram row of the layer styler. It is checked against the same safe list as drawings, then tinted by the look's colour so it follows the palette, and drawn as one small image per point so the table stays smooth. An SVG with `{{column}}` placeholders is a marker template: each point fills in its own values (a bike stand shows how many spaces it has), and `{{color}}` takes the look's colour. Each distinct marker is drawn once and reused.

![Benches with the table's own pictogram, and bike stands as a marker template showing each stand's number of spaces](docs/screenshots/674-icon-files.png)
