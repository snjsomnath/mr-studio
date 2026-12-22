---
bump: minor
issues: 1223
---
### Number legends read as one colour bar, smooth ramps as one gradient

A legend of number classes or a ramp is now drawn on the controller as one bar of joined colours, low to high, with each class's range under its colour, the way printed noise and flood maps show theirs. A unit every label shares is written once, in the heading ("Road noise, 24-hour average (dB)"), instead of after every number. A look's own Legend name now always heads its legend, also when the layer has only one scale. A smooth ramp is one gradient with its values along it. Categories keep their list of swatches.

![A noise legend as one colour bar on the controller](docs/screenshots/1223-legend-bar.png)
