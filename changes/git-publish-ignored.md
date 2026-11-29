---
bump: patch
issues: 748
---
### Publish works when the repository ignores calibration, and a quiet "Signed in" pill

**Publish to the repository** stopped with git's "The following paths are ignored…" on a table whose repository leaves `calibration.json` and `.mrstudio` out in its .gitignore, as the site template does (Lindholmen on Chalmers GitLab). It now sends exactly the files the card lists, so it works with or without those lines, and **Take the repository's version** sets aside the same files. If the sending fails, nothing is left half-staged.

A card no longer shows **Sign in…** beside Publish just because the table changed: git's own sign-in is enough. When this computer keeps a token for the server, the card shows a quiet **Signed in to github.com** pill instead (press it to change or forget the token). **Sign in to …** is always in the card's ⋯ menu, for a token that may read but not publish.

![A changed table's card: Publish, and the Signed in pill when a token is kept](docs/screenshots/748-signin-pill.png)
