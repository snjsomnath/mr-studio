---
bump: patch
issues: 863
---
### Building with Claude: one set of tool names

The MCP server no longer offers the old tool names behind `--legacy-tools`. The task tools are the only ones, plus the developer set behind `--developer`. `edit_layer` with action `describe` no longer needs a table.
