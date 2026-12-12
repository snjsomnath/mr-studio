---
bump: patch
issues: 1075, 1076
---

### Starter packs name their data's credits, and work without the table's other files

A starter pack is now made even when the computer lacks files the pack never reads, such as restricted data kept on one computer or a service's folder. The pack only needs the table's frame, buildings and streets, and says in a note how many other files were not there.

The pack's `README.md` has a new part, **Data and credits**: where the buildings and the streets came from, their licence and the credit to keep with anything made from them (for example "© OpenStreetMap contributors"). `pack.json` has the same under `data`. A file marked not to be shared is left out of the pack, and when the table does not say where a file came from, the README asks you to check before passing the pack on.
