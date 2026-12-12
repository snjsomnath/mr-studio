---
bump: patch
issues: 1112
---
### Claude's motion blocks are checked before they are saved

A motion that points at a dataset instead of the look it moves is now refused, with the look it probably meant ("did you mean on: …"), because the table could not run it. Settings a place motion does not have, or a street network given as true instead of a dataset, are warned about with the settings it does take.
