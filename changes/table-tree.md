---
bump: none
issues: 1029
---
### The Table and Library tabs: arrange layers into sets, reveals and slideshows

The editor's left panel has two tabs. **Table** is a tree of everything on the table: Base and At rest pinned at the top, then the Left and Right rails under their labels, each set, reveal and slideshow opening onto its members, then Controller and Phones. **Library** lists the table's data, known data first, and the layers and groups placed nowhere.

- Pick rows with Shift or Ctrl and choose **Home › Arrange**: two make a reveal, more make a slideshow, in the order picked. Make set, Make reveal, Make slideshow, Ungroup, Change to, Use in and Make separate are on the Home ribbon and the right-click menu.
- **Move up and down** mean drawing order in Base and At rest, button order on a rail, and slide order inside a slideshow. Dragging is a shortcut for the same commands; Alt-drag shows the same item in a second place.
- The **eye** really turns an item off and is saved. Alt-click it to see one item alone while editing. Rows can be locked, filtered, and double-clicked to work inside a group.
- Rows show their kind, *used N×* for a reused item, ♪ for sound and a dot for a problem. Delete, Duplicate and edits on a reused item ask *Only here* or *Everywhere*.
- Selecting a slideshow, reveal or set shows that level's settings; a row inside a group shows its *In this group* settings (seconds and transition, on and opacity, volume).
- The MCP server's `edit_layer` gains `duplicate` and `separate`.

Removed: the old layers list with its items, the slides list, Insert › Add inside…, and Hide from the controller (the eye replaces it).

![Two picked rows arranged as a reveal, with its settings](https://raw.githubusercontent.com/snjsomnath/mr-studio/59a7c8daef0e2142498c4fc2f6c9143985a4a07f/1029-reveal.jpg)
