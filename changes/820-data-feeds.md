---
bump: minor
issues: 820
---
### Data feeds: a table's data can come from a web address

Sources has a new kind, **Data feed**, for any web address that answers with data, such as an events list or a calendar, open or with a key. A table names its feeds under `feeds` in site.json, and MR Studio fetches each one through its source, page by page, every hour or as often as you set. It keeps the last good copy, so a table without internet still shows it, and a recorded session plays a feed back as it was. Layers read a feed by name like any dataset. A table opened on a computer without the feed's source says which source to add. This is the second piece of events on the table (#819).

![A Data feed in Sources, beside the other sources and the new Data feed card](docs/screenshots/820-data-feed.png)
