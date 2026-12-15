---
bump: patch
issues: 1192
---
### OpenStreetMap is asked politely, one query at a time per computer

Overpass banned a Mac that used MR Studio. The app, the `mrstudio` command line and the MCP servers each asked on their own, sometimes at the same time, and busy or refusing servers were asked again after 3 s. Now every MR Studio program on a computer takes turns, one query at a time. Answers are kept on disk for a week, so reopening a table or trying again asks nothing new. A server that is busy or refuses is left alone for 30 s, doubling each time, and the computer remembers that across restarts. A wrong query or a block is never asked again, and when every server asks us to wait, the fetch stops and says when to try again.

![Open data says when to try again instead of asking a server that asked us to wait](docs/screenshots/1192-overpass-wait.jpg)
