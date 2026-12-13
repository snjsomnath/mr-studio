---
bump: none
issues: 1145
---

### The Look and Interaction tabs' code in named functions

No change in behaviour. The functions that draw the Look and Interaction tabs of a layer drawn by blocks were about 400 lines each, as helpers nested inside one function. The helpers are now functions of their own.
