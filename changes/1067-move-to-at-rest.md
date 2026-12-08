---
bump: patch
issues: 1066, 1067
---
### Layers move into At rest in the Mac app, and without a drag too

In the desktop app, dragging a row in the Table tree did nothing: the app's own file-drop handler took every drag before the editor saw it, so a layer could not be dragged into At rest (and on the Mac, files could not be dropped on the editor). The editor window now leaves drops to the page. The right-click menu also has Move to At rest, Move to Base and Move to the controller, so no drag is needed.

A layer no longer closes a second after an edit such as Motion › Pulse. The setup guide, once closed, kept redrawing on every change, and its Data step cleared the open layer, which sent the editor back to At rest. It now stops listening when it closes.

![Right-click on Isovist: Move to At rest and Move to Base under Move up and Move down](docs/screenshots/1067-move-to-at-rest.jpg)
