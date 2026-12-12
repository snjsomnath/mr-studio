---
bump: patch
issues: 1143
---

### Table settings, services and feeds save through the app

Changing a table's settings, adding a service and adding a data feed with Claude now go through MR Studio's own command line, like the layer edits: the app makes the change and checks the whole table before anything is written. `mrstudio table edit` takes a new request for this, `table.set`.
