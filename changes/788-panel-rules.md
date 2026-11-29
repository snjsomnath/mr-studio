---
bump: minor
issues: 788
---
### Colour rules, Show only when, Hide when empty and Linked in Controller pages

A panel's own rules can now be set in **Design › Controller pages…**, under the selected panel's settings, instead of only by asking Claude or editing the table file. **Colour** is none, one of the theme's colours, or **By rule**: choose a value from the layer, the colour below the first step, and each step's number and colour, such as green under 0.8, amber from 0.8 and red from 1. **Show only when** holds a panel back while a value is not more than, less than or equal to a number, and keeps its place. **Hide when empty** leaves a panel out while it has nothing to show. **Linked with the table** picks one of the layer's sets for a Bars, List, Donut or Chart panel. A rule Claude wrote that the fields can't show is kept and edited as JSON.

![A Bars panel's Rules: colour by rule in three steps, shown only while the load is above zero, linked with the buildings](docs/screenshots/788-panel-rules.png)
