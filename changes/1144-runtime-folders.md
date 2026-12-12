---
bump: none
issues: 1144
---

### The runtime's source files are grouped by screen

Nothing in the app changes. The 62 loose source files of the table, controller and phone pages moved into folders by the screen they belong to (`table`, `controller`, `phone`, `present`, `shared`). Only paths and imports changed; the built pages have the same chunks at the same sizes.
