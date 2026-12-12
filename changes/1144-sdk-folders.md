---
bump: none
issues: 1144
---

### The SDK's source files are grouped by purpose

Nothing in the app or for layer authors changes. 65 of the SDK's loose source files moved into folders by what they are for (`draw`, `data`, `analysis`, `time`, `recipe`, `feeds`, `motions`, `sound`); the six event effects now sit beside the other place motions. `@mrstudio/sdk` exports the same names with the same types, and every built chunk is the same size as before.
