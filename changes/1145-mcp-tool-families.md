---
bump: none
issues: 1145
---

### The MCP server's tools in one file per family

Nothing changes for anyone using Claude with MR Studio: the server lists the same tools, prompts and resources, word for word, and answers the same.

For whoever maintains it: `createServer` was one function of about 2,500 lines. The tools now live in `packages/mcp/src/tools`, one file per family (knowledge, capabilities, experiences, tables, layers, data, developers, requests, task tools, prompts and resources), over a small shared kit, and `server.ts` only puts them together. No function in the server is longer than 200 lines any more, so `server.ts` is off the lint allowlist.
