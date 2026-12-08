---
bump: none
issues: 1031
---
### One way in: the Data tab fills the library, New layer makes every layer

The ribbon has a **Data** tab for everything the table is made of, and **Insert** is down to **New layer** and **Starter pack**. The 2026-12-04 Chalmers journey found eight ways to start a layer; now there is one.

- **Data › Add data** takes files of every kind at once: GeoJSON, CSV, GeoTIFF, shapefile zips, GeoPackages, SVG plans, pictures, video and sounds. It works out what each file holds from its name, where it used to default to Buildings and could replace the footprints by mistake. Bringing data in never makes a layer.
- **Known data** has a button for each kind the table knows: Buildings, Ground, Trees, Streets and Walking paths. A pressed button means the table has it. Each one opens Add data at that kind, to bring it in, fetch it from open data, replace it or add another version.
- **Keep up to date** has **Refresh feeds** and **Kept for offline…** (what the table keeps to run without the internet, with Clear). **Sources and keys…** opens the app's Sources window, which the ribbon and command search could not reach before.
- **Insert › New layer** starts from what the library has (**Show your data**: datasets drawn as they lie, rasters, drawings, pictures, video, feeds, ready-made feeds and the web maps of Sources) or from a question (**Ask a question**: *Where does the sun fall?*, *How does the wind move between the buildings?*). A question the table cannot answer yet is greyed out with the known data it needs and one click to add it. **Map life** stays open, so the six pieces of a table's map life go in during one visit instead of six. **For visitors** holds Sketch, Field walk, Table grid and the test data.
- A picture with a side file is placed by it from New layer (*Place it by its side file*), and a video can be shown over the table or played as a video walk.
- A picker's **Add to the library…** fills the library and picks the file when there is one. With several files it no longer picks the last of them.

Removed: Insert › Custom layer and the New custom layer dialog, Insert › Data file, Picture, Video and Sound, the gallery's *Bring in a file*, *Custom layer*, Map data, Magnifier, Reveal line and X-ray glass cards (reveals are made with Home › Make reveal), View › Media library… with its Show on the table buttons, and Add media placing a picture as a layer. Map data layers a table already has keep working.

![The Data tab and New layer, with a question greyed out until its known data is in](https://raw.githubusercontent.com/snjsomnath/mr-studio/61ff416e1994f889372ddf17d639862411606eee/1031-data-and-questions.jpg)
