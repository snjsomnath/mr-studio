---
bump: patch
issues: 1143
---

### Design look saves through the app

A layer Claude draws with blocks (design look) is now saved and removed by MR Studio's own command line, like every other layer edit, so the app makes and checks the change. A layer saved again still replaces the old one whole. A legend given as label and colour only is now accepted: each row gets the id the app asks for, where before the app refused it.
