---
bump: none
issues: 1221
audience: developers
---
### Releases when asked for, with a preview of every merge to try first

Merging to main no longer makes a release. Every merge builds a preview that `bash scripts/install-latest-mac.sh --main` installs on a Mac, and `--pr <number>` installs a pull request's build before it merges. A release is made from the notes collected in changes/ when one is asked for: Actions › Desktop app › Run workflow on main, with **release** ticked.
