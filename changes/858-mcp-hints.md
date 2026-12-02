---
bump: patch
issues: 858
---
### Claude gets clearer answers from MR Studio

When Claude builds a table and something is off, MR Studio now tells it exactly how to fix it, so it needs fewer tries. A mistyped layer, layer id, doc or look setting gets "Did you mean sunlight?". The table's checks name the call that fixes each one (for example the time zone or the welcome line), not a place in the editor. A look that could not be saved says "Not saved" and names the setting that was wrong, never "Saved". The main tools also describe what they return.

![What Claude reads back: did you mean, the fix for each check, and an honest refusal](docs/screenshots/858-mcp-hints.png)
