---
bump: minor
issues: 1143
---

### The MCP server changes tables through the app

Adding, changing, grouping, moving, duplicating, separating and removing a layer or group with Claude, and changing a dataset's name or settings, now go through MR Studio's own command line, so the change is made and checked by the same code as the editor instead of a second copy of the rules. Changing a table therefore needs MR Studio installed on the same computer; without it Claude still reads tables, explores and plans, and says the app is needed when asked to change one. Adding a service whose folder is not in the table yet is refused with what to do, instead of saving a table the app would not open.
