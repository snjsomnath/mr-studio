# Web map (WMS)

## What it shows

A map from an online map service laid over the table: aerial photos (also from the 1960s and 70s), the topographic map, hillshade, property boundaries, SGU's soil types, soil depth, groundwater aquifers and wells, or your municipality's planning maps.

![Choosing a built-in map](docs/screenshots/200-add-slide.png)

## Good for

Then-and-now comparisons, official maps and plans, and data you do not want to download.

## Set it up

1. Add **Web map (WMS)** from **Insert › New layer**, under **Show your data**. A WMS or ArcGIS source set up in **Data › Sources and keys…** is listed there by its name, ready to use.
2. Under **Map**, choose one of the built-in Swedish maps. They need no key.
3. For another service, choose **Your own service**, paste its **Service address**, and type the names of its **Layers** (comma separated). Its owner can tell you them.
4. If the service needs a login, add it once under **Settings, Sources and keys** and choose it under **Sign-in**.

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
