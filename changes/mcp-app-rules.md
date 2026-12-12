---
bump: minor
issues: 1118, 1122
---
### Claude saves only what the app opens

The MCP server now asks MR Studio's own rules before it writes a table, with the new `mrstudio check` command, so a change the app would refuse is turned down with the app's reason and nothing is written. It used to check against its own copy of the rules, which had drifted: building an experience with a sun study for a set day saved a table the app would not open. That is fixed too, and the day and hour now go on the sun study's data. With an older MR Studio that has no `mrstudio check`, the server says it checked with its own rules only.
