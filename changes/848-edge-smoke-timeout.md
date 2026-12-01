---
bump: none
issues: 848
---
### CI: a hung Edge smoke test stops after 20 minutes

The Edge smoke check stops after 20 minutes instead of 45, so a hung browser fails fast and no longer holds up a release. A normal run takes about 10 minutes.
