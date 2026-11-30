---
bump: minor
issues: 825
---
### Feed items that only name a place get a spot on the map

Some event feeds say where an event is ("Ullevi", "Konserthuset") but give no coordinates. **Insert, Data feed** now lists those places under **Places**, with how many items name each one. Paste a position or a map link once for each place and press **Save the places**. The table keeps them in `data/<feed>-venues.csv` and from then on every item at that place shows on the map, also in later fetches. Matching ignores case, accents and punctuation and tries the address too. A position is never guessed. Sixth piece of events on the table (#819).

![Places in the Data feed dialog](docs/screenshots/825-places.png)
