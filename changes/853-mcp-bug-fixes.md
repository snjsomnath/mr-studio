---
bump: patch
issues: 852, 853, 865
---
### Building with Claude: honest plans, one current server

When Claude plans an experience with MR Studio's AI server, it no longer promises more than the table can do. Sun, wind and rain studies now list the site's buildings as something to add first, a step that needs new development is never written into the table, and a before-and-after swipe with nothing to compare is flagged instead of built empty. When a step mentions a time, a day or a building height, Claude is pointed at the matching setting.

`mrstudio validate` now fails when the scene names a layer that does not exist, as the editor's own check does. The server tells Claude when it is older than the MR Studio app on the same computer, the setup guides use `@mrstudio/mcp@latest` so `npx` stays current, and an installer built on your own computer now carries the `mrstudio` command line too. Answers are sent as compact JSON, about half the size.
