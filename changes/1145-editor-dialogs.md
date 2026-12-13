---
bump: none
issues: 1145
---

### The feed editor, New layer and Controller pages code in named functions

No change in behaviour. Each of these three editor dialogs was one function of 350 to 400 lines with its helpers nested inside. Each now keeps what its parts share in one small object, and every helper is a function of its own.
