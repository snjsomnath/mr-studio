---
bump: patch
issues: 806
---
### MR Studio opens again on Windows

Since 0.69, MR Studio on Windows closed by itself a second or two after its window opened, once you had opened a table before. Filling the taskbar's list of recent tables freed the same memory twice. It now opens and stays open, and the recent tables still show in the taskbar. The build check now starts the app with a recent table and makes sure it stays running.
