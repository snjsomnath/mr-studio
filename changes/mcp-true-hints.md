---
bump: patch
issues: 1115
---
### Claude's fixes and suggestions work as written

When the MCP server tells Claude how to fix something or suggests a feature, the call it gives now exists and takes those arguments. Before, it could name tools that were removed, a "button" setting instead of the card, or "pick another icon in the editor" when Claude can do that itself. After making a layer from your data, it no longer asks Claude to place a layer it already placed, and a one-colour look says it has no legend rows instead of claiming the data could not be read.
