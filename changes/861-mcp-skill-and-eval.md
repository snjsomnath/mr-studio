---
bump: patch
issues: 861, 862, 857
---
### Building with Claude: the MR Studio skill

A new MR Studio skill teaches Claude how tables are designed:
- the three surfaces and the 2D table
- worked recipes for colouring areas, points and lines by a column
- the layer that answers common asks
- what to do when something cannot be built yet

In Claude Code, the `mr-studio` plugin installs the skill together with the MCP server. In Claude Desktop and claude.ai, upload the skill under Settings, Capabilities, Skills (docs/MCP.md says how).

When Claude checks a file before bringing it in, it now sees the file's columns and their values, so it can plan a look without changing the table. A set of 15 real tasks in `packages/mcp/eval` measures whether a change to the server or the skill helps.
