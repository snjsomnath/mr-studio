---
bump: minor
issues: 673
---
### Drawings that move with the table

A panel can now show an SVG drawing from the table folder and bring it to life without code. Its shapes can follow live values: a needle turns, a number updates, a ring changes colour by rule, a dot shows only while something is true. Its own CSS or SMIL animation plays and can be paused. Shapes marked as buttons press a layer's action or set one of its controls from the controller. Every drawing is checked against a safe list first (no scripts, links out, images, glows or blur, at most 200 kB). A drawing that breaks a rule isn't shown, and the panel says why.

![A solar dial drawn from an SVG: the ring, needle and number follow the roofs' output, with Today and 2030 buttons; beside it, a refused drawing says it has a script](docs/screenshots/673-svg-panel.png)
