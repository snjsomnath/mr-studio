---
bump: none
audience: developers
---
### Pictures nothing uses leave docs/screenshots

271 pictures (128 MB) in `docs/screenshots` that no page, release note, script or open link used are moved to the `screenshots` branch (commit b667f45), so a checkout of main is that much lighter. Pictures that the docs, Help, release notes or the installer slides show stay, and so do 60 that issue and pull request comments still link through `main`. History still holds them all, so links by commit SHA keep working. CONTRIBUTING.md now says to link screenshots by commit SHA only, since a `main` link breaks once its picture is pruned.
