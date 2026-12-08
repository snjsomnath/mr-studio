---
bump: none
issues: 1026
---
### Tables are site format 4: a library of data and layers, groups, and places

`site.json` now follows the authoring model (docs/authoring-model.md). `data` is the data library (`{ source, path | feed | wms | tiles }`), `layers` is the layer library by id (a `package` with `settings`, or `draws` and blocks), each with a `card` for its words on the controller. `groups` show layers together as a `set`, a `reveal` (lens or line) or a `slideshow`. `base`, `at_rest` and `top` (the controller's list, with `labels`) say where each item sits, and one layer can sit in more than one place. MR Studio reads format 4 only: an older table is refused with the command that converts it once, `mrstudio convert <table folder>`, which keeps the original as `site.format-<n>.json`. Chalmers, Lindholmen and Universeum convert and play as before. The MCP server writes format 4 with `edit_layer` (add, set, move, remove, group) and `design_look`; `set_steps` and custom layer recipes are gone.
