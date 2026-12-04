---
bump: patch
issues: 975
audience: developers
---
### `mrstudio dev` with a relative table path makes a service's venv in the right folder

`mrstudio dev --site chalmers` made a table service's Python environment under a doubled path, and its install failed. The service folder is now made absolute before anything runs in it. The desktop app always used full paths, so tables opened there weren't affected.
