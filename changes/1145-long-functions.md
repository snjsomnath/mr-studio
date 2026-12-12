---
bump: none
issues: 1145
---

### No new function over 200 lines

Nothing in the app changes. The lint step now refuses a new function longer than 200 lines of code. The 30 files that already hold one are listed in `eslint.config.mjs` and come off the list as each is split.
