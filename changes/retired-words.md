---
bump: none
issues: 1026
---
### The old words of the authoring model only go down

CI counts the words of the old table format (`items`, `steps`, `custom:`, `mapdata`, `shown_by`, `stack`, `Add inside`, `custom layer`) in source, docs and the MCP server, and fails when a count goes up. Removing uses locks the lower count in with `node scripts/check-retired.mjs --update`. Every count must be 0 before the `authoring-model` branch merges.
