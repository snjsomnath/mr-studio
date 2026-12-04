---
bump: patch
issues: 999
audience: operators
---
### A table's own programs: no terminal window, they stop with the table, and a repository update asks first

On Windows, a table's service (such as the ECOM model) opened a terminal window. Closing that window made it come back. After the table closed, the program kept running and held the table's folder, so the folder couldn't be deleted. Services now start without a window, and closing the table stops everything they started. A table got from a repository is now asked about like a table from a file: **Run them** comes up once, and again whenever "Update from the repository" brings other programs.
