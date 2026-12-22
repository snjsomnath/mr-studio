# The library: bring data in and keep it up to date

*Everything the table is made of is in its library: known data (buildings, ground, trees, streets, walking paths), other datasets, drawings, pictures, video, sounds and data feeds. The **Data** tab brings it in; **New layer** on the **Insert** tab shows it.*

1. On the **Data** tab, choose **Add data**. Choose or drop as many files as you like: GeoJSON, CSV, GeoTIFF, zipped shapefiles, GeoPackages, SVG plans, pictures, video and sounds. MR Studio works out what each file holds from its name (**buildings.geojson** is Buildings, anything else a dataset named after the file), and you can pick another kind in **The file holds** before it comes in. Map data goes through the check that shows where it lies against the table; for a zip or a GeoPackage you choose which of its layers comes in. Pictures, video and sounds are shown one at a time with **Its name**, the name they are kept under (the file's own to start with, or the name you typed under **Something else**), and are kept as they are.

   When the files are in, the notice at the foot of the editor offers **Show on the table**: one layer each, ready to pick together and right-click › **Make a slideshow**. Opened from **Insert › New layer**, Add data goes back to New layer instead, with what you added marked **Just added**.

   The **Library** tab lists them under **Pictures, video and sound**, with how many layers use each. Double-click a row (or F2, or right-click › **Rename…**) to give it a name of its own: the file keeps its name, so every layer and slide that shows it keeps working, and Undo takes the name back. Datasets are renamed the same way.
2. Bringing data in never makes a layer. To show something, open **Insert › New layer**: everything the library can show is under **Show your data**.
3. **Known data** on the Data tab has a button for each kind the table knows the meaning of: **Buildings**, **Ground**, **Trees**, **Streets** and **Walking paths**. A pressed button means the table has it; its tooltip names the file. Press one to bring that kind in, fetch it from OpenStreetMap or free elevation data, replace it, or add another version (Buildings 2035). **Open data** fetches them all for this place in one go, and **3D model…** sets a model on the ground.
4. **From a web address** adds a data feed (an events list, a calendar), fetched again on a timer. **Refresh feeds** fetches every feed again now.
5. **Kept for offline…** says how much the table keeps so it runs without the internet: map tiles, map pictures, service answers and feeds, within a limit (500 MB of maps, 200 MB and 2000 answers per service), the oldest removed first. **Clear** empties it; your own files are never touched.
6. **Sources and keys…** opens Sources, where WMS and ArcGIS services, map tiles, data feeds, Mapbox, CARTO, Lantmäteriet and Västtrafik are added with their keys. Keys stay on this computer. A WMS or ArcGIS source then shows under **New layer › Show your data**.
7. The **Library** tab on the left lists it all, known data first, with how many layers use each. Right-click a dataset to show it on the table, replace it or take it out.

## Pick, don't type

Every setting that names a dataset, a file, a column or a WMS layer is a list. Click it, or start typing and the list narrows to what matches. A name that is not in the table is refused and the setting keeps what it had, so a typo never leaves a layer empty. A setting whose file has gone missing says so in orange. **Add to the library…** at the foot of the list brings files in; with one file, it is picked.

![A dataset list, narrowed by typing](docs/screenshots/306-picker-typing.png)
