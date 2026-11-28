---
bump: minor
issues: 523
---
### A recorded session plays back the same every time

Playing back a recording now runs on the recording's own time, so the sun, the next tram and every layer's play head show the moment being played rather than today. Layers that scatter things by chance (the wind's streaks, for one) are seeded by the session, so a replay starts the way the session did. While a session records, the projected table keeps a small picture of itself every 30 seconds and at each chapter, and the playback room shows the nearest one in a corner of the table (click to make it bigger). A layer that cannot be replayed the same, such as a live camera, can say `"replay": false`, and the room then shows the kept picture over the table with a note why.

![The playback room with a kept picture of the table in the corner](docs/screenshots/523-same-playback.png)
