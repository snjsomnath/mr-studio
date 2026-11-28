---
bump: minor
issues: 776
---
### Publish a table back to its git repository

A table got from a git repository now has **Publish to the repository** on its Home card once it is changed in the app. It lists the changed files, asks for a few words on what changed, and sends them with git's own sign-in, so no password passes through MR Studio. Calibration and the app's history on this computer are never sent.

It never mixes two versions. When the repository has something newer, Publish waits for Update. When both the repository and this computer changed the table, Home asks what to keep: yours as a separate table beside the repository's, or just the repository's (yours is set aside, not deleted). A repository this computer may only read says so plainly. Make a table on one computer and let the others press Update. **Share** by email stays the way to send a table without git.

![The Publish button on a table's card, the Publish dialog, and the choice when both changed](docs/screenshots/776-publish.jpg)
