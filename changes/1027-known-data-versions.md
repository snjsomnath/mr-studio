---
bump: minor
issues: 1027
---
### Buildings: today and Buildings: 2035, and Add data fills the library

Buildings, terrain, trees and water now live in the table's library as known data, like streets and walkways. Each kind can have more than one version, such as Buildings today and Buildings 2035, and the table uses one of them at a time. Add data offers to keep what the table has and add the new file as another version. Building and tree heights can come from a column, from storeys (3 m each), or from one height for all.

Add data now only fills the library. It never makes a layer, and New layer makes one from what is there. You can choose several files at once, and each one is checked and added in turn.

Data can be marked to stay on this computer. It is then left out of an exported or shared table, a recording's export and a publish to git. Visitor data, such as the field walk's spots, can be kept for one visit only, and it clears when the table goes back to rest.

For tables and layer authors: `scene.buildings`, `scene.terrain`, `scene.trees` and `scene.water` no longer hold files. They are `data` entries with `known`, plus `height`, `crs` and `cells`. A top-level `known` picks the version in use. `scene` keeps only how they are baked (`extrude`, `crown_radius_m`, `flatten_buildings`). `mrstudio convert` moves them. Data entries also gain `variant`, `local` and `keep`. `POST /api/data/import` takes `variant`, and `GET /api/media` marks known data, its versions and local data.

Removes: the colouring step of Add data, and with it "Add and show on the table" for plan drawings, videos and rasters. Use New layer instead.

![Add data with two files: the table has buildings already, and this file is kept as another version called 2035](docs/screenshots/1027-known-versions.jpg)
