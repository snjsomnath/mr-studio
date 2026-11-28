---
bump: patch
issues: 570
---
### Home sees a new table version without a restart, and a dropped download says Try again

Home asks a git-linked table's repository again whenever MR Studio comes back to the front (at most every 20 seconds), every five minutes while Home is shown, and when you pick **Check the repository now** from the card's ⋯ menu. A version pushed while Home is open no longer waits for a restart.

When a download from the repository is cut off partway, Home says so in plain words instead of git's own message, and the button becomes **Try again**.

![A card checked again after a push, and Get a table saying the download was cut off](docs/screenshots/570-recheck-try-again.jpg)
