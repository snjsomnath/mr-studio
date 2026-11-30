---
bump: patch
issues: 814
---
### Deleting a table on Windows says what to close

When a file in a table was still open, deleting the table on Windows failed with a raw error code. MR Studio now tries again for a few seconds. If a file is still in use, it says to close any File Explorer window or program using the table's files.
