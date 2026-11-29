---
bump: patch
issues: 803
---
### OpenStreetMap is asked on the no-limit mirrors first

MR Studio now asks the public Overpass mirrors first (overpass.private.coffee, then VK Maps), and the main server overpass-api.de last. Both mirrors say they have no rate limit, while the OpenStreetMap wiki calls the main server overloaded and asks apps to use alternatives where possible. The polite-client rules stay the same: small budgets, waiting for a free turn, and resting after "too many requests".

![Add data still asking OpenStreetMap after 50 s](docs/screenshots/794-still-asking.png)
