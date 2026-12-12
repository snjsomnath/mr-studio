---
bump: patch
issues: [1153]
---

### Calibrate pressed straight after Stop stays open

When a controller stopped the projector calibration, the table announced the close a second time. Pressing **Calibrate** again straight away could meet that late message and shut the tool that had just opened, leaving the controller without its panel. The table now only announces a close made on the table itself (Esc, Save, Use flat table).

A **Stop calibrating** that the host refuses now says so on the controller's panel instead of doing nothing.
