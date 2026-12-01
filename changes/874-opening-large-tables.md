---
bump: patch
issues: 874
---

### The opening builds the whole of a large table, with a finer border

On a large table like Universeum the opening stopped part way: it drew at most 6,000 streets, buildings and trees, and took the first ones in each file, so only part of the city ever built. It now keeps the longest streets, the largest buildings and an even spread of trees, so the whole table builds, and a file named twice (Universeum's roads are its walkways) is loaded once. The light round the table's border, and the streets, building edges, trees and sparks, are now sized in millimetres on the table, so the border is as fine on a 3.2 m table as on the 1 m Chalmers model instead of three times thicker.

![Universeum's opening before (top) and after (bottom), mid-build and just before the reveal](docs/screenshots/874-opening-compare.jpg)
