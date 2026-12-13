---
bump: patch
issues: 1143
---

### One set of table rules: the app's

When Claude checks a table, whether it opens is now decided by MR Studio's own check and said in the app's words. The MCP server no longer keeps its own copy of those rules, which could drift from the app's. It still adds what only it knows: settings a layer does not have, files that are missing, data a layer needs, and whether the table is ready to present. On a computer without MR Studio it checks the shape of the file and says the app's rules were not asked.
