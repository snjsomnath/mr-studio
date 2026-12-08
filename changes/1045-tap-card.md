---
bump: minor
issues: 1045
---
### A short card for the feature a visitor taps

Tapping a building (or any feature of a layer with Tap to read) now opens a short card on the controller instead of a list of values. In the layer's **Interaction** tab, **Read big, in its colour** puts one column in a badge beside the name, in the colour the feature has on the table, such as an energy class as a big **E** in its class colour. **Compare** beside a number draws a strip from the lowest to the highest on the table, with the middle marked, and says "Higher than 72 % of the 289 others on the table". Several yes/no columns can read as one fact, such as the kinds of ventilation a building has ("FTX + Exhaust"). The card is picked on the table alone, with no list beside it. It slides in on each new pick, and years read as years (1997, not 1,997). The table itself stays free of words. Nothing in this is about energy: any dataset layer can have a card.

For layer authors: an entity set has `headline` (`{ column, label?, unit?, colour? }`), and a fact may have `compare: true` or `flags` (docs/contracts/layer.md). In a layer drawn by blocks, `tap-info` takes `headline`, and the host colours it with the look it is tapped `on`.

![The EPC card on the controller: a big E in its colour, kWh per m² on a strip, year built and heated area](docs/screenshots/1045-epc-card.jpg)
