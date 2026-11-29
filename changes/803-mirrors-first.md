---
bump: patch
issues: 803
---
### OpenStreetMap is asked on the fastest mirror first, and a silent server is skipped

MR Studio now asks VK Maps' Overpass mirror first, then the main server overpass-api.de, then overpass.private.coffee. The OpenStreetMap wiki calls the main server overloaded and asks apps to use alternatives where possible. In a real test on the Chalmers campus table, VK Maps fetched each dataset in about 30 s, the main server took 90 to 110 s with retries, and private.coffee didn't answer at all. A server that doesn't answer is now left alone for the rest of the fetch, so a dead mirror costs one wait instead of one per try. The polite-client rules stay the same: small budgets, waiting for a free turn, and resting after "too many requests".

![Add data still asking OpenStreetMap after 50 s](docs/screenshots/794-still-asking.png)
