# Bring in your own data and make a layer

*Show your own maps, points and areas without writing code: bring the data into the library, then make a layer of it and style it.*

1. On the **Data** tab, choose **Add data**. Drop files (GeoJSON, a zip of shapefiles, a GeoPackage, CSV with coordinates, GeoTIFF, a picture, an SVG plan); several at once is fine. Files dropped anywhere on the editor come in too: data opens Add data, pictures and sounds go straight to the library, and a 3D model opens **3D model…** with it.
2. MR Studio shows where each lies against the table and works out what it is from its name. A CSV without positions is kept as a table, for place motions. The data goes into the library; nothing is drawn yet.
3. To make it a layer, open **Insert › New layer** and pick the dataset under **Show your data**. It starts with a look that fits it, and its settings on the right have four parts: **Data**, **Look** (points, lines, zones, colours by a column), **Motion** (glow, pulses, particles, flows along streets) and **Interaction**. **New layer**'s search box narrows the cards to what you type.
4. No data yet? In **New layer**, under **For visitors**, choose the **Test data** **Random points**, **Random places**, **Random lines** or **Random areas**. They are made up on the spot inside the table, with columns to colour and size by, and become datasets of the table (`test-points` and so on) that you can remove later. **Random places** come with a day of activity, flows and links, and start with a place motion, so you can switch through every place motion, cultural gravity included, straight away.
5. **Look** opens with the **Look gallery**: looks written for what your data is (streets, buildings, water, signal strength, antennas, soil depth, geology units, faults, wells, groundwater…), worked out from its name and columns, and **More looks** after them. Hover a look to see it on the map at once; nothing changes until you click it.
6. Every look follows the **table style** (**Design › Table styles**: Night, Ember, Harbour, Quiet or Bold, with **Lines**, **Glow**, **Backdrop**, **Pace** and **Colours** beside it), so the whole table changes together. Change a look's colour, width or glow by hand and it is drawn exactly as you set it; **Follow the table style again** under the gallery brings it back. Colours that mean something, such as energy classes A to G, signal strength or soil depth, keep their own scale whatever the style. Map life follows it too (#1086): once a style is chosen, **Street glow**, **Street life** and **Building lights** take its colours (a light colour you set yourself stays), and all three follow **Lines**, **Glow** and **Pace**. A table that never chose a style keeps their classic colours. Analyses such as Sunlight and Wind keep the colours that carry their meaning.
7. It is saved with the table as you go. A layer placed nowhere stays in the **Library** tab, to be put back on the table.

![New layer: your data and the questions the table can answer](docs/screenshots/new-layer.jpg)

![A layer's settings: Data, Look, Motion and Interaction](docs/screenshots/161-builder.png)

## Data that changes: a data feed

Events, a calendar or a sensor service change from day to day. Instead of a file, bring them in as a **data feed**, which MR Studio fetches again on a timer:

**Göteborg & Co events** take one click: on the **Insert** tab, choose **New layer** and pick **Göteborg & Co events** (Ready-made) under **Show your data**. That adds the feed and makes its layer of dots that show while each event is on, with an effect for each kind of event and What's on for phones. A visitor's phone follows the time the guide shows, and can also list **Tonight**, **This weekend** or the **Next 7 days** for itself without moving the table. Events up to 500 m off the table show at its edge with a small arrow pointing their way (change it with **Nearby, off the table** in the layer's Look). The credit `Source: goteborg.com/Göteborg & Co` comes with it. A table with these events works on any computer as it is: the studio PC does not need the source added. Photos from the feed are never fetched or shown. While the events are on, their play head is the whole table's time: Sunlight and Cool paths move to the same day and hour, and Cultural gravity's walkers follow it, so the guide scrubs one strip and everything moves together.

Any other feed:

1. Under **Settings, Sources and keys**, add a **Data feed** with the feed's address and any key, and press **Test**. Keys stay on this computer.
2. On the **Data** tab, choose **From a web address**. Pick the source, say where the feed is on its server (such as `/v1/events?lang=en`) and how it pages, and press **Fetch a sample**. Fill in **Credit** with what the source asks you to show, such as `Source: goteborg.com/Göteborg & Co`, and its **Licence** if it has one. Any layer showing the feed then carries the credit on the controller.
3. Match the fields: for each of **Title**, **Starts**, **Ends** (or **Dates**, a list), **Longitude** and **Latitude**, **Place**, **Category** and **Link**, pick the field that holds it. MR Studio guesses most of them, shows the first item as it reads it ("Sat 5 Dec 2026, 19:00, Stockholm time"), and says how many items have a place on the map. Pictures from feeds are never brought to the table.
4. Press **Add the feed**. It is a dataset of the table by its name. Under **New layer, Show your data**, a feed whose items have times (a start, dates or a repeat rule) becomes a layer of events like the Göteborg & Co one; any other feed starts as a layer of its points, styled like a file of points. The table keeps the last copy it fetched, so it still shows it without internet.
5. If the feed has categories, fold them into a few **Groups**, such as Music & stage or Christmas. Add a group, give it a name and a colour, and pick each category's group in the list below. Groups are tried from the top, and a group with a season (Christmas, 15 Nov to 6 Jan) only takes items on in that season. Out of season they fall to the next group, or to the other group. Points coloured by group on the table use these colours. Press **Add the feed** or **Save the feed**.
6. Some feeds only name a place, such as "Ullevi", without coordinates. Those places are listed under **Places**, with how many items name each. Paste a position (`57.7058, 11.9866`) or a map link for each one (**Find on a map** opens a map search) and press **Save the places**. MR Studio never guesses a position. The places are kept with the table in `data/<feed>-venues.csv`, so each one is placed only once, and later items there show at once.

## What gets checked

MR Studio never assumes a file comes in right. Everything is checked when it comes in and again when the table is checked (`mrstudio validate`, or Claude's `check_table`). Problems that stop the file are refused with the reason, and the rest are warnings that come with the file. Keep this list current when a check is added (#985).

| When | What is checked |
| --- | --- |
| Add data, any file | It can be read and is not empty. The geometry is the kind the target needs, and mixed kinds are reported. The coordinate system is read, guessed (and said so) or asked for, and data is reprojected. Latitude and longitude may be swapped. A file that lands kilometres away is refused, and one partly off the table is reported and can be cropped. Decimal commas are read as points |
| Add data, columns | Each column's type (number, text, date) and its values or range, shown before anything is saved. Buildings without heights, points without positions |
| Add data, GeoTIFF | It covers the table at all (refused if not), and how much of it. Its range of values |
| Table check, rasters | A GeoTIFF or frame with no values on the table, or that covers under half of it. A single value everywhere. A nodata value the file does not declare (-9999 drawn as data). Frames of one folder on far apart ranges (mixed units) |
| Table check, GeoJSON and CSV | A column empty in every row. Measures written as text ("12.5"). Ids that repeat in an `id` column. Values of a date or time column (`date`, `time`, `*_at`, `tid`…) that do not read |
| Table check, data contracts | With a dataset's `expects` (what a handover says it holds, docs/contracts/site.md): a missing column with "did you mean" (case, `_`, å/ä/ö), values of the wrong type, outside the range of their unit, or not among the allowed values, ids that match nothing in the dataset they refer to (rays `tx` against antennas `id`), and a raster's cells outside its range |
| Table check, layers drawn from data | Every block and setting the player knows, with "did you mean" for near misses. Datasets and files that exist. Columns a look or motion names that the data does not have ("no column 'land_use' (did you mean 'landuse'?)"). Sounds a Sound by area names that are not in `data/sounds/` |

## What a good file looks like

Every row of the guide's Data step and of Add data has a **?**. It shows what the file should hold, with a short example, and **Download an example**: a small file of that kind around your own table, to open and look at, or bring straight back in to see it on the table. The same words are below, and the MCP server has them as `mrstudio://data-formats`.

![The ? on Buildings, with Download an example](docs/screenshots/36-download-example.png)

### Buildings (GeoJSON)

GeoJSON polygons, one per building, with a height in metres (height, höjd) or a number of storeys (building:levels, våningar). WGS84 or SWEREF99 are both fine.

```
{ "type": "Feature",
  "properties": { "height": 18 },
  "geometry": { "type": "Polygon", "coordinates": [[[11.970, 57.690], …]] } }
```

### Ground (GeoTIFF)

A GeoTIFF of ground heights in metres, such as a Lantmäteriet elevation model. It may be larger than the table and on a national grid; if it does not say which, you will be asked for its EPSG code (3006 for SWEREF99 TM). If the file is a surface model with the buildings in it, Add data notices the raised footprints and offers **Take the buildings out of the ground**, which keeps only the ground under them.

### Trees (GeoJSON or CSV)

GeoJSON points, or a CSV with a row per tree: lat and lon (or x and y, or latitud and longitud), and a height if you have one.

```
lat;lon;höjd
57,7001;11,9701;9,5
```

### Water (GeoJSON or GeoTIFF)

GeoJSON areas where there is water: a river, a lake, a harbour, the sea. Thermal comfort counts it as cool, stormwater lets the rain run into it, and the base map draws it. A GeoTIFF mask works too (water cells 1, land 0), as the known `water` dataset in site.json.

```
{ "type": "Feature",
  "properties": { "natural": "water" },
  "geometry": { "type": "Polygon", "coordinates": [[[11.970, 57.690], [11.975, 57.690], [11.975, 57.688], [11.970, 57.690]]] } }
```

OpenStreetMap can fill it too: Add data, Water, From OpenStreetMap takes the rivers, lakes and basins mapped as areas.

### Buildings around (GeoJSON)

GeoJSON footprints around the table, reaching up to 500 m past its edge (scene.context.reach_m in site.json sets how far). The wind simulation puts them around the table, so wind arriving at the table has passed real buildings. Nothing is drawn. Footprints on the table itself are left to Buildings.

```
{ "type": "Feature",
  "properties": {},
  "geometry": { "type": "Polygon", "coordinates": [[[11.955, 57.700], [11.956, 57.700], [11.956, 57.7005], [11.955, 57.7005], [11.955, 57.700]]] } }
```

### 3D model (STL, OBJ or GLB)

A model of the ground and buildings, so shadows and wind follow its real heights. Media, 3D model, Choose a file shows it from above against the table and the footprints to scale, turn and move it, or **Snap to buildings**. A model exported in map coordinates (SWEREF 99 TM, a SWEREF 99 local zone or UTM metres) needs none of that: it is placed where it belongs as it comes in.

### Streets (GeoJSON)

GeoJSON lines along the middle of each street. An optional width in metres and a kind (street, primary…) help traffic look right.

```
{ "type": "Feature",
  "properties": { "width": 8 },
  "geometry": { "type": "LineString", "coordinates": [[11.970, 57.690], [11.972, 57.691]] } }
```

### Walking paths (GeoJSON)

GeoJSON lines along footpaths, pavements and squares people cross. Cool paths finds the shadiest way along them.

### GIS files (zipped shapefiles or a GeoPackage)

A zip of shapefiles, each with its `.shp`, `.dbf`, `.prj` and, if there is one, `.cpg`; or a GeoPackage (`.gpkg`). Add data lists the layers in the file with how many shapes of each lie on the table, and takes the one you choose; add the file again for another layer. Files in SWEREF99 TM, its local zones, UTM or WGS84 are placed on their own.

![Add data lists the layers of a GeoPackage](docs/screenshots/600-import-layers.png)

### Rasters of values (GeoTIFF)

A GeoTIFF that holds a value in each cell rather than ground heights: soil depth, the height of the rock surface, noise. It comes in as data. In a layer of it (New layer, Show your data), its look is **Raster**: coloured by value with the palette's ramps (the **Dig away** style is a good start). **Clip from lowest** leaves out what is under a value, **Clip from highest** what is over one, and **Glow along the cut** lights the cut. Tick either under **Interaction** and visitors get it as a slider on the controller: on soil depth they peel the ground away, so the layers under it show through; on a noise map they keep only where it is louder than the level they choose. A GeoTIFF that does not say where it is gets placed the way ground heights are.

![Dig: the raster cut at 55 m with a glowing edge](docs/screenshots/601-dig.png)

**A stack of rasters.** Put several GeoTIFFs in one folder under `data/` and name them in the order they play: `01_today.tif`, `02_upgrade.tif`, or `noise_06.tif` to `noise_22.tif`. Point a dataset at the folder and give its Raster look the **Time** motion: the table plays through them on one colour scale, blending (or cutting) from one to the next, and the controller shows each one's name (the number and underscore are left off) with **Play** and **When** to hold one. Good for scenarios, hours, heights or depths of the same place.

### Waves, rays, directions and sound by area

Four options in the builder for things you cannot see: signals, noise, light and sound (#980 to #984). None is a new kind of layer; each is a setting on a look or motion you already know.

- **Direction** (Look, points): a soft wedge from each point along a bearing column, in degrees clockwise from north, as wide and as long as you set or as two columns say. A list such as `30,150,270` gives one wedge each: a mast with three sectors. Antennas, loudspeakers, cameras, views.
- **Stopped by buildings** (Motion, Pulse on points): the rings stop at walls, so each building casts a shadow; **Through walls** sets how faint a ring carries on behind it.
- **Cast rays** (Motion, points): rays leave each point, or the mouse, and bounce off the buildings up to three times, fainter at each bounce, with lights running along them. **Aim** at a dataset of points keeps only the paths that reach one. It is a picture of the idea, not a simulation: paths from a real ray tracer come in as lines.
- **Sound by area** (Motion, zones): pick the column (land use, say) and a sound for each value. Moving the mouse or a finger over the table blends the sounds by how much of each kind of area is around it, with a ring showing what you hear.

**Test data** in New layer also offers a **Field** (a GeoTIFF of decibels), **Sources** (points with a bearing, width and reach) and **Walkers** (points with a time), to try these on your own table before you have data.

### A card for the building a visitor taps

Buildings with energy certificates, schools with pupil numbers, zones with a population: in the layer's **Interaction** tab, tick **A tap on one shows it on the controller**. Tapping one on the table then opens a short card on the controller, never on the map. Keep it short: a name, one value read big and two or three facts. Ticked, it starts with the column the layer is coloured by read big, and leaves out ids and bookkeeping columns. A mouse click on the table window picks too, for trying it without a touch table.

- **Read big, in its colour** puts one column in a badge beside the name, in the colour the feature has on the table. For energy certificates that is the energy class: a big **E** in the class's own colour.
- **Compare**, beside a number under **How each fact reads**, draws a strip from the lowest to the highest on the table, with the middle marked and the tapped one's place, and says "Higher than 72 % of the 289 others on the table".
- The other ticked columns are listed under it as plain facts. Years read as years (1997, not 1,997).
- The card is chosen on the table, so it has no list of its own.

![Tap to read in a layer's Interaction tab: its name, what one is called, the value read big and the facts](docs/screenshots/tap-to-read.jpg)

![The EPC card on the controller: a big E in its colour, kWh per m² on a strip, year built and heated area](docs/screenshots/1045-epc-card.jpg)

### Well and borehole logs (CSV or GIS file)

Points for the wells, and a second dataset with a row per layer of each well: which well, from what depth, to what depth, the material, and a remark if any. In the layer of the wells, under **Interaction**, tick **A tap on one shows it on the controller**, then under **A log of layers under each one** choose the log's dataset and its columns. A tap on a well then draws its layers on the controller from the top down, coloured by material (fill, clay, sand, rock, in Swedish or English), with the depths.

![A well's log on the controller, under the Dig slider](docs/screenshots/602-well-log.png)

### Trips (trips.json)

The Mobility layer's trips.json: journeys in groups to compare (on foot, by tram…), each a list of legs with a start and a duration in seconds and the [lon, lat] points it passes. See packages/layers/mobility/README.md.

```
{ "format": 1,
  "groups": [{ "id": "walk", "label": "On foot" }],
  "trips": [{ "group": "walk", "legs": [
    { "start": 0, "duration": 120, "coordinates": [[11.970, 57.690], [11.972, 57.691]] } ] }] }
```
