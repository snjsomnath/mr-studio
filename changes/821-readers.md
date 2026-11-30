---
bump: minor
issues: 821
audience: developers
---
### Readers for JSON, GeoJSON, CSV, iCal and schema.org events

The SDK reads a file or a feed's answer into rows whatever its format: JSON (the list it names, or the longest), GeoJSON, CSV, iCal calendars (.ics, with each time in its own zone and repeating events kept) and schema.org events in JSON-LD, the shape Visit Sweden and many venue sites publish. Nested values become dotted names such as `information.place`, so the next step, matching fields, can point at any of them. Third piece of events on the table (#819).
