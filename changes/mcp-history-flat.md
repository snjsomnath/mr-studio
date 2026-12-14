---
bump: patch
issues: 1189
---
### Claude sees the table's version history again

The MCP server's history read each kept version in a shape the app never writes, so it always said no versions were kept and could not put one back. It now reads the versions the app keeps in `.mrstudio/history`, so Claude can list them and go back to one.
