---
bump: minor
issues: 842
---
### A feed without times gets a plain layer

Under **New custom layer, From a data feed**, a feed whose items have times (a start, a list of dates or a repeat rule) still becomes an Events layer, with effects and What's on. Any other feed, such as a list of sensors, now starts as a plain layer of its points, which you style like a file of points. The MCP's `add_feed` offers the Events layer recipe on the same rule.
