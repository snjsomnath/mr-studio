---
bump: minor
issues: 1027
---
### Analyses say what known data they need

Sunlight, Wind, Stormwater, Cool paths and Isovist now say which known data about the place they need before they can run: building footprints with heights, terrain, trees, streets, walkways or water. New layer greys an analysis out until the table has what it needs, and says what is missing ("Needs building heights", "Needs terrain"). A 3D model of the site counts as building heights. Bringing in known data re-runs the analyses that read it, and the import's report names them. Streets are now one kind of known data called `streets`: tables, layers and the OpenStreetMap fetch no longer call them `roads`, and `mrstudio convert` renames a table's `roads` to `streets`.

For layer authors: `layer.json` names known data in `needs` (`{ "streets": [] }`) and the analysis it draws in `analysis`; `requires.data` and `requires.kernels` are gone. The analyses and their needs are one list, `crates/mrs-site/analyses.json`, which the app, `GET /api/analyses` and the MCP server's layer list read.

![New layer with Sunlight, Cool paths and Stormwater greyed out, each saying what the table lacks](docs/screenshots/1027-analysis-needs.jpg)
