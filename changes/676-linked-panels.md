---
bump: minor
issues: 676
---
### Panels linked with the table

A bars, list, donut or chart panel can now set `"link": "buildings"` (one of the layer's entity sets). Tapping a bar picks that building on the table, where it is outlined and the attention cue plays, and a building picked on the table lights up its bar on every linked panel while the rest step back. A dataset panel can follow the pick (`follow_pick`), so a headline shows the picked building's own number, and `label_by` names grouped bars by a column such as `name`. A layer made only of layer.json now gets its entities picked and outlined on the table too.

![A bar tapped on the TV, and the same building outlined on the table](docs/screenshots/676-linked-panels.png)
