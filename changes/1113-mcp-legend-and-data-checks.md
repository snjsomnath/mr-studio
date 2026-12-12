---
bump: patch
issues: 1113, 1116, 1117
---

### The MCP's legend follows the look, and the table check speaks up about poor data

A legend worked out for a layer made through the MCP now lists only what the look draws: a look that keeps three kinds of building gets three rows, not every kind in the file, and a number ramp spans the drawn features. The reply names the rows and says how to give friendlier labels.

`mrstudio validate`, and so the MCP's check_table, now warn when most buildings have no height under a layer that works from heights (Sunlight, Wind, Isovist, Cool paths), when Stormwater is used with no soil map, and when most footprints fall off the table. The count of buildings without a height now counts the buildings on the table. check_table also notes files in `data/` that the table no longer uses.

Versions the MCP makes are now named by what changed: a new layer reads "Made the layer", every layer a change touched or removed is named, two changes that land in one version are both named, and data brought in with add_files is credited to the MCP instead of reading "Changed outside MR Studio".
