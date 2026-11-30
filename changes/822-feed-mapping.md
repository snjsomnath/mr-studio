---
bump: minor
issues: 822
---
### Match a feed's fields to what the table shows

**Insert, Data feed** adds data from a web feed to the table: pick its source from Sources and keys, say where the feed is and how it pages, and fetch a sample. Then match its fields to the title, when it starts and ends (or a list of dates), where it is, its category and its link, with pickers. MR Studio guesses most of them, shows the first item as it reads it, and says how many have a place on the map. A custom layer shows a feed like a file of points, through time included. Pictures from feeds are never brought to the table. The MCP server does the same with `add_feed`. Fourth piece of events on the table (#819).

![Insert, Data feed: the fields of an events feed matched, with the first item as the table reads it](docs/screenshots/822-match-fields.png)
