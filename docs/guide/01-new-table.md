# Make a new table

*From an empty folder to a table on the projector: name, place and size, then the map, the layers and the controller.*

1. On **Home**, choose **New table**.
2. **Your table.** Pick the physical table first: the sizes of your own tables come first, then the usual ones (100 × 60 cm and others), or **Other size…** for its width and height in centimetres. The table is a fact: nothing else on the page changes it. Without a table yet, choose **No table yet** and give the ground's width and height in metres instead; a table to show it is suggested, and picking a table later keeps that ground.
3. **The place.** Type an address or a place name and press **Find** (or Enter), or paste coordinates or a link from Google Maps or OpenStreetMap. The place found names the table until you type a name of your own.
4. **Scale.** Pick a scale (1 : 500, 1 : 1 000, 1 : 1 250…) or type one; a new table starts at 1 : 1 250. The ground the table shows follows: a 100 × 60 cm table at 1 : 1 250 shows 1 250 × 750 m. Dragging the frame's corner on the map is the other way to choose: the scale follows, and the table stays. Turning the map, 3D-printing tiles and the analysis detail are folded away under **Turn, tiles and analysis detail**.
5. When you finish these steps, the editor opens with the guide on the left, at its second step. The guide only starts a table: after that, everything is in the editor, and **Present, Ready to present?** says what is left.
6. **Data.** Bring in the buildings, terrain and trees. **Fetch everything from open data**, at the top, gets buildings, streets, walking paths and trees from OpenStreetMap and the ground from free elevation in one go, with a line for each that says how it went and **Try again** on any that failed. Or drop all your own files at once on **Bring all your files at once**: each one is sorted by what it holds (areas with heights are buildings, lines with a road type are streets or walking paths or both, points with a species column are trees, a GeoTIFF named for heights is the ground, pictures and sounds go to the library), with a menu on each row to change a guess or leave a file out. **Bring in** takes them all; a file the table refuses says why. Files dropped later join the list, so a 3D model added after the rest is kept. A 3D model goes to its own row, where it is sized and fitted to the buildings: **Snap to buildings** tries each quarter turn and keeps the best fit. The rows below still take one file each, chosen or dropped on the row.
7. **Start from….** Pick a starter table: *Climate* (Sunlight, Wind and Cool paths, trees at rest), *Story* (a slideshow, building lights at rest) or *Blank*. Each sets the layers, the map life at rest and a controller theme; pick another to swap. **Open the editor** finishes.
8. In the editor, name the buttons in your visitors' words in each layer's settings, add layers from **Insert**, and press **Present**: the map goes to the projector and the controller to the screen beside the table. The first time, a short tour shows where everything is; **Help, Tour of the editor** shows it again.

![Your table and its place: 100 × 60 cm at 1 : 1 250](docs/screenshots/new-table.jpg)

![Every file in one drop, each sorted by what it holds](docs/screenshots/data-drop.jpg)

![Start from…](docs/screenshots/390-start-from.png)

## Start from a copy

Rather than start blank, start from a table that already works. Point at a card under **Your tables** on Home and choose **Duplicate**: the example that comes with MR Studio, or one of your own tables. The copy is called "… copy", gets its own name and id, and appears on Home outlined; the original is not touched. Open it, then select the table (the first row of the Table list) and use its **Place** tab, and **Data, Open data** or **Add data**, to move it to your own place and bring in your own data.

![Duplicate on a Home card](docs/screenshots/99-duplicate.png)

To rename one of your tables, choose **Rename…** in its card's ⋯ menu (or right-click the card). The new name goes into the table itself, so the editor, the screens and a shared copy show it. Its folder keeps its name. A table that is open is renamed in the editor instead (the table's **Place** tab).

## Change it later

The editor is laid out like PowerPoint: the list of what is on the map on the left, the map and the controller in the middle, and the settings of what you select on the right. The ribbon's tabs hold commands only, so opening a tab never changes what is selected or what the map shows.

- **The table's own row**, the first in the Table list, holds its settings in the Format pane, as a layer's do. Its **Place** tab is the guide's Name and place: rename the table, or move, resize or turn it on the map, with its time zone below. **Room** is where visitors stand, the ribbons and the glow; **Opening** how it comes in; **Sound** its mix. **Design, Place** (and Room, Opening, Table sound) select it at that tab. Nothing moves until you press **Move the table**; **Put back** forgets the changes. The data you brought in and every layer stay, map pictures are fetched again for the new outline, and if the new outline goes past what your files cover you bring them in again. **Undo** puts the table back.
- **At rest** is the first row of the list, with each piece of map life under it. Its eye turns it on or off; select it to change its settings on the right. **Insert, New layer** adds more map life.
- **Design** has the controller's theme as a gallery and the button style (icons, or icons and names). Each button's name, description and icon are on the **Card** tab of its layer's settings; its side is its label's, or for a button without a label, the **Side** in the **On the controller** strip at the top of its settings.

![The table selected in the Table list, its Room tab in the Format pane](docs/screenshots/table-row.jpg)

Tip: everything you change is saved at once, and **Undo** (Ctrl+Z, or ⌘Z on a Mac) takes it back.
