---
bump: minor
issues: 675
---
### Charts described in a few lines of JSON

A new Chart panel draws stacked bars, lines, areas, points, target lines, rings and heat cells from a short description, without code. It takes the rows a layer publishes or a dataset query. Up to three marks share one set of axes, such as bars with a target line. It is drawn by MR Studio itself, so it always uses the theme's type and colours. A description that asks for raw colours or fonts is refused, and its reading cost comes from what it draws, so a chart can't overload its panel.

![Stacked bars with a target line, solar and demand areas, visitors as heat cells, a scatter of use by size and a ring by source](docs/screenshots/675-chart-spec.png)
