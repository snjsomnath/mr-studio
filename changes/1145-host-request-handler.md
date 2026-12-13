---
bump: none
issues: 1145
---

### The host's request handler in named pieces

No change in behaviour. The function that answers every request from the table's screens was one function of 551 lines; it is now a short list of steps, each a named function for one family of requests (table settings, the session, the phones, a layer's steps, a layer's live state).
