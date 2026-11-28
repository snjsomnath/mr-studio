---
bump: minor
issues: 680
---
### Code layers in plain JavaScript, with no build

A site layer can now be plain JavaScript: an `index.js` beside its `layer.json`, loaded as it is, so no computer needs Node to make or run it. `mrstudio layer new <id> --plain` (or the MCP's `create_layer` with `plain: true`) writes a working one, and the SDK is `globalThis.MRStudio.sdk`. The app still asks before it runs a table's code, and the plain file counts as code. Building TypeScript inside the app is #768.

![A plain index.js and the rings it draws on the table](docs/screenshots/680-plain-layers.png)
