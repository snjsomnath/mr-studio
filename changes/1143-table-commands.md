---
bump: minor
issues: 1143
---

### Edit a table from the command line

`mrstudio table show` lists a table's data, layers and groups and where each sits, and `mrstudio table edit` makes the editor's own editing requests on a table folder: add, change, duplicate, move and remove layers and groups, place settings and labels. Several requests are one change, all or nothing. They are made by the same code as the editor and checked by the rules that open the table before anything is written, so an AI agent with a shell changes a table the same way the editor does. This is the first step of making the MCP server a thin wrapper over the command line.
