---
bump: patch
issues: 1124
---
### The format 3 converter is gone

Every table is on site format 4 now, so `mrstudio convert` and the format 3 reader behind it are removed. A table in an older format is still refused, and the message says to convert it once with MR Studio 0.88, the last version that converts.
