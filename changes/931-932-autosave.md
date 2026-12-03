---
bump: minor
issues: 931, 932
---
### AutoSave on or off, as in Word, and changes set aside on Update can be brought back

The editor has an **AutoSave** switch at the left of its title bar. On, as before, every change is saved as you make it. Off, the table still changes on the projector and the controller while you work, but the status says **Not saved** until you press **Save** (Ctrl+S or ⌘S, or the button beside the switch). **File › Discard unsaved changes…** puts the table back to the version you saved. **Undo** brings the changes back, and data you added since then is kept in the table's discarded folder. Leaving the table asks **Save**, **Don't save** or **Cancel**. **Save As…** puts your changes in the new table and leaves the original as it was saved. Version history marks the saved version, and turning AutoSave back on saves. Nothing is held only in memory, so after a crash the table opens with its changes still marked Not saved.

For tables kept in a git repository, **Publish** sends only saved work. **Take the repository's, and set mine aside** now keeps your changes where MR Studio can find them: **Set-aside changes…** in the card's ⋯ menu lists them, with **Restore as a separate table**. **Go back to the repository's version…** in the same menu works when only this computer changed.

![AutoSave off in the title bar, and the saved version marked in Version history](docs/screenshots/931-932-autosave.png)
