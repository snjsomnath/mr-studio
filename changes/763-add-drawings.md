---
bump: minor
issues: 763
---
### Add a pictogram or a drawing right where it is used

A point look's marks now end with a **+** that adds a pictogram from an SVG file: it is checked against the drawings' safe list, kept in the table's `data/media/icons/` and picked straight away. In Controller pages, a Drawing panel chooses its file from the table's drawings, with a **+** beside it that adds one the same way. A file that cannot be used says why and is not copied. Plan drawings still come in through Add media.

![The + beside the point marks, and the Drawing panel's file choice with its +](docs/screenshots/763-add-drawings.png)
