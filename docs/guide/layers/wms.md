# Web map (WMS)

## What it shows

A map from an online map service laid over the table: aerial photos (also from the 1960s and 70s), the topographic map, hillshade, property boundaries, SGU's soil types, soil depth, groundwater aquifers and wells, or your municipality's planning maps.

![Choosing a built-in map](docs/screenshots/200-add-slide.png)

## Good for

Then-and-now comparisons, official maps and plans, and data you do not want to download.

## Set it up

1. Open **Insert › New layer** and go to **Web maps**. Each card is one built-in map, with a small picture of it over your table; pick one and it is added, named for its map. A WMS or ArcGIS source set up in **Data › Sources and keys…** is listed under **Show your data** by its name, ready to use.
2. To change the map later, choose another under **Map** in the layer's Data settings. The built-in maps need no key.
3. For another service, choose **Your own service**, paste its **Service address**, and type the names of its **Layers** (comma separated). Its owner can tell you them.
4. If the service needs a login, add it once under **Settings, Sources and keys** and choose it under **Sign-in**.

## The built-in maps

- 44 open maps, grouped by theme: aerial photos (today, infrared, 1960s, 1970s, and Göteborg's own), maps, terrain, property, water (flood and cloudburst maps, water bodies), soil and geology, nature (land cover, noise, protected areas), forest, heritage, population and streets. A map with nothing at your table, such as a nature reserve far away, says so on its card and is listed last.
- They come from Lantmäteriet (via SLU), SGU, Naturvårdsverket, Skogsstyrelsen, Riksantikvarieämbetet, SCB, Havs- och vattenmyndigheten, Göteborgs Stad and Stockholms stad. Each was tested with a real request and chosen because it tells something about a place and reads well from above.
- A city's own maps are offered only for a table in that city.
- 11 more are feature services (population grid, statistical areas, traffic counts, cycle routes, street lights, EV charging and others). They are not pictures: find them in **Add data**, where picking one brings its features around the table in as data for any layer.

## Lantmäteriet maps

- The built-in Swedish maps come from SLU's open copy of Lantmäteriet's services (hades.slu.se). They need no login, and the credit "© Lantmäteriet, via SLU" is shown with them.
- Lantmäteriet's own services (maps.lantmateriet.se), such as Ortofoto Visning and Topowebb, need a user name and password even though the data is open. Create a free account on Geotorget (geotorget.lantmateriet.se), order the service there (for example **Ortofoto Visning**), and type the user name and password it gives you under **Lantmäteriet** in **Sources and keys**.
- Then choose **Your own service**, paste the address, for example `https://maps.lantmateriet.se/ortofoto/wms/v1.3` with the layer `Ortofoto_0.5`, and choose **Lantmäteriet** under **Sign-in**. The same login works for every address on maps.lantmateriet.se.
- SLU's GET download service needs an SLU student or staff login and gives files to download, not a map service, so it cannot be a source.

## SGU geology maps

- **Soil types**, **Soil depth**, **Groundwater aquifers** and **Wells** come from the Geological Survey of Sweden (SGU, maps3.sgu.se). SGU's data has been open (CC0) since June 2024: no login, and the credit "© SGU" is shown with them.
- Soil types is the 1:25 000–1:100 000 map of the soil at the surface (clay, till, sand, fill…). Soil depth is the depth to bedrock. Groundwater aquifers shows all of SGU's aquifer kinds together.
- SGU has more open services (bedrock, coastal erosion, marine geology); add them with **Your own service**.

## Tips

- The computer must be online the first time; after that, the map picture is kept for the table.
- If the map stays empty, the controller shows the service's message, often a misspelt layer name.
