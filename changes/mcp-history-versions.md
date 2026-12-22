---
bump: patch
issues: 1189
---
### The MCP lists and restores a table's kept versions again

The `history` tool said no versions were kept for every table, and going back to one failed. It read each kept version in a shape the app never writes. It now reads the app's own files, so `history` lists the versions the editor's History panel shows and can put one back.
