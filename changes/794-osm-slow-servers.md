---
bump: patch
issues: 794
---
### Add data waits for a slow OpenStreetMap instead of timing out

**Add data ▸ From OpenStreetMap** (and **Fetch everything from open data**) gave up when OpenStreetMap's servers were busy, although the same fetch from the command line came through in two or three minutes. The app window drops a request it has waited on for about a minute, so the fetch now runs on its own in MR Studio and the editor checks on it every 15 seconds. If a check is lost, the next one picks up the same fetch instead of asking OpenStreetMap again. While it waits, the dialog says how long it has been and what is being asked now: "Still asking OpenStreetMap, 1 min 20 s… part 1 of 2".

![Add data still asking OpenStreetMap after 50 s](docs/screenshots/794-still-asking.png)
