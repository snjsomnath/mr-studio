---
bump: minor
issues: 921
---
### Events load less, and phones can look ahead on their own

The Events layer is much lighter. The streets and buildings its effects move along are read once per table, keep only their shapes and are shared with the other layers. On Universeum's data that holds about 71 MB instead of 130 MB. The host keeps only what the table reads of a web feed (no pictures, page links or category details, and with a field match only those fields) and sends it gzipped to phones.

On a visitor's phone, What's on still follows the time the guide shows. It also offers **Tonight**, **This weekend** and **Next 7 days**, which list everything on then for that phone alone, while the table keeps its own time. The phone no longer shows a Play switch it can't use, long titles no longer push the page sideways, and items shown inside another layer (such as a slideshow's web maps) no longer get a row of their own.

![A phone listing the next 7 days on its own](docs/screenshots/921-phone-own-list.png)
