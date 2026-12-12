---
bump: none
issues: 1143
---

### The MCP server no longer reaches into the runtime

Nothing in the app or the MCP server's answers changes. The three things the MCP server shared with the editor by importing the editor's own files (the file formats, how dropped files are sorted, the icon names) now live in the SDK's source, and a test fails if the server imports from the runtime again.
