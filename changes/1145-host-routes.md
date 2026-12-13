---
bump: none
issues: 1145
---

### The host's routes in one file per area

No change in behaviour. The host's main file held every route in 2,300 lines. The routes now sit in `crates/mrs-host/src/routes`, one file per area (maps and sources, web feeds, the table's own files, services, status), and the main file keeps what starts the host and the list of which address reaches which.
