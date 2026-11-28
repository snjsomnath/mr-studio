---
bump: patch
audience: developers
---
### Licence signing crates updated: ed25519-dalek 3 and getrandom 0.4

The two open dependency updates for `crates/mrs-licence` are folded into one change: ed25519-dalek 2 → 3 (licence file signatures) and getrandom 0.3 → 0.4 (install codes). No code changes were needed. Licence files signed before still read back, and the licence tests pass.
