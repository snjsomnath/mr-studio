<div align="center">

<img src="https://raw.githubusercontent.com/snjsomnath/mr-studio/db9ac170386d7a2cf1d82366f5eae8a0ca43fd46/801-hero-opening.gif" alt="The Chalmers campus table opening: the frame lights up, the streets draw in, then the buildings and trees" width="800">

# MR Studio

**A real place on a table, for a room full of people to explore together.**

MR Studio projects a living map onto a physical model of a neighbourhood. Sun, wind, rain, traffic and data play out on the model,
a screen beside it holds the buttons and the story, and visitors join from their own phones.
No code needed: bring your data into the app, make layers from it, arrange them into sets, reveals and slideshows, and present.

[**Download**](https://github.com/snjsomnath/mr-studio/releases/latest) ·
[Guide](docs/guide/README.md) ·
[What's new](CHANGELOG.md) ·
[Licence](#licence)

</div>

## Three surfaces, one table

| The table | The controller | The phones |
| --- | --- | --- |
| A projector draws the map over the model, top down. It stays clean and visual, with almost no words. | A screen beside the table, usually a TV. Layers are buttons down the sides; the open layer's story and controls are in the middle. | Visitors scan a QR code to join. They mark places, draw routes and areas, and the guide can lead a tour from a phone. |
| <img src="https://raw.githubusercontent.com/snjsomnath/mr-studio/db9ac170386d7a2cf1d82366f5eae8a0ca43fd46/801-at-rest.gif" alt="The table at rest: traffic, street life and trees on the Chalmers campus" width="300"> | <img src="https://raw.githubusercontent.com/snjsomnath/mr-studio/db9ac170386d7a2cf1d82366f5eae8a0ca43fd46/801-controller.jpg" alt="The controller showing the Sun study layer" width="300"> | <img src="https://raw.githubusercontent.com/snjsomnath/mr-studio/db9ac170386d7a2cf1d82366f5eae8a0ca43fd46/801-phone.jpg" alt="A phone joined to the table, with the Sketch tools open" width="140"> |

## What it can show

<table>
<tr>
<td width="50%" valign="top">
<img src="https://raw.githubusercontent.com/snjsomnath/mr-studio/db9ac170386d7a2cf1d82366f5eae8a0ca43fd46/801-sun.gif" alt="Shadows sweeping across the Chalmers campus from morning to evening">
<h3>Sun and shadow</h3>
Shadows at any moment of any day, hours of direct sun, the seasons side by side, and how much sun one spot gets.
</td>
<td width="50%" valign="top">
<img src="https://raw.githubusercontent.com/snjsomnath/mr-studio/db9ac170386d7a2cf1d82366f5eae8a0ca43fd46/801-wind.gif" alt="Wind ribbons flowing between the buildings at Lindholmen">
<h3>Wind</h3>
How the wind moves between buildings and through trees, computed live on the computer's graphics card, as speed, ribbons or particles.
</td>
</tr>
<tr>
<td valign="top">
<img src="https://raw.githubusercontent.com/snjsomnath/mr-studio/db9ac170386d7a2cf1d82366f5eae8a0ca43fd46/801-stormwater.gif" alt="Rain running off roofs and gathering along the streets at Lindholmen">
<h3>Stormwater</h3>
Rain running off roofs and slopes, gathering and pooling, simulated as it falls.
</td>
<td valign="top">
<img src="https://raw.githubusercontent.com/snjsomnath/mr-studio/db9ac170386d7a2cf1d82366f5eae8a0ca43fd46/801-places.gif" alt="Places on the campus glowing and pulling people towards them">
<h3>Places and stories</h3>
Your own data brought to life: places that pulse and pull people in, routes that draw themselves, buildings revealed group by group.
</td>
</tr>
<tr>
<td valign="top">
<img src="https://raw.githubusercontent.com/snjsomnath/mr-studio/db9ac170386d7a2cf1d82366f5eae8a0ca43fd46/801-epc.gif" alt="Buildings coloured by energy class, revealed one class at a time">
<h3>Your data, coloured and revealed</h3>
Drop in a GeoJSON, CSV, shapefile, GeoPackage or raster. Colour it by a value and reveal it one category at a time.
</td>
<td valign="top">
<img src="https://raw.githubusercontent.com/snjsomnath/mr-studio/db9ac170386d7a2cf1d82366f5eae8a0ca43fd46/801-route.gif" alt="A car-free route drawing itself across the campus">
<h3>Routes and change</h3>
Proposals, walks and phases told step by step, with a slideshow or a guided tour on the guide's phone.
</td>
</tr>
<tr>
<td valign="top">
<img src="https://raw.githubusercontent.com/snjsomnath/mr-studio/6bb74059c26c7b96a0cf84373238b00239caf3e0/docs/screenshots/601-dig.png" alt="Soil depth coloured over the campus, with the Dig cut-off peeling the shallow ground away">
<h3>Ground and underground</h3>
Soil, rock and groundwater as layers you peel back with a Dig slider, a borehole's log on the controller, and a glass or a reveal line that shows what lies under the street.
</td>
<td valign="top">
<img src="https://raw.githubusercontent.com/snjsomnath/mr-studio/6bb74059c26c7b96a0cf84373238b00239caf3e0/docs/screenshots/phase-1-1-waves-rays-sound.png" alt="Direction wedges, rings stopped by buildings, rays bouncing off walls, two scenarios blending, and sound by area">
<h3>Waves, radio and sound</h3>
Signals and noise you can't see: rings that stop at walls, beams from a mast, rays that bounce off buildings, simulation results that blend from today to tomorrow, and the sound of each place under your finger.
</td>
</tr>
<tr>
<td valign="top">
<img src="https://raw.githubusercontent.com/snjsomnath/mr-studio/6bb74059c26c7b96a0cf84373238b00239caf3e0/docs/screenshots/837-effects.png" alt="Six event effects on the table: concert light, paint, snow, a crowd wave, festoon lights and tour travellers">
<h3>Events and city life</h3>
What's on in the city from a live feed, each kind of event with its own effect on the table, and a What's on list on the controller and phones. One play head moves the events, the sun and the walkers together.
</td>
<td valign="top">
<img src="https://raw.githubusercontent.com/snjsomnath/mr-studio/6bb74059c26c7b96a0cf84373238b00239caf3e0/docs/screenshots/526-playback-room.png" alt="The playback room of a recorded workshop: the table, the controller and what happened, with notes">
<h3>People and workshops</h3>
Visitors mark places, draw routes and collect photos and sounds on a field walk with their phones. Record a workshop and play it back, with chapters, notes and an anonymised export for research.
</td>
</tr>
</table>

Plus street glow, swaying trees, and reveals: a magnifier glass, an X-ray or a line people move across the table to see one layer through another. The full list is under [Core layers](#core-layers).

## Domains

| Domain | What the table shows | Made with |
| --- | --- | --- |
| Sun and daylight | Shadows at any hour, sun hours, seasons, golden hour, the sun at one spot | Sunlight |
| Wind | Flow between buildings and through trees, live | Wind |
| Water | Rain running off, gathering and pooling, live | Stormwater |
| Heat and comfort | The coolest walk by thermal comfort (PET), heat and comfort maps from your rasters | Cool paths, layers drawn by blocks |
| Mobility | Traffic, trams, buses, trains and ferries (live from Västtrafik or simulated), trips over time, walkers and cyclists | Traffic, Public transport, Mobility, Street life |
| Views and greenery | What a person can see from a spot, how green and how loud that view is, trees | Isovist, Trees |
| Energy and buildings | Buildings coloured by energy class or any value, lit windows, live numbers and charts on the controller | Layers drawn by blocks (colour by category, one category at a time), Building lights, controller pages |
| Ground and underground | Soil depth, rock surface and geology, a Dig slider, borehole logs, X-ray glass and reveal line | Layers drawn by blocks (raster look), a reveal (X-ray glass, lens or line) |
| Waves, radio and sound | Coverage and noise maps that play over time, beams, pulses stopped by buildings, bouncing rays, sound by area | Layers drawn by blocks (look and motion blocks) |
| Events and city life | A live events feed with an effect per kind of event, What's on, the table's one play head | Layers drawn by blocks from a data feed |
| Plans and history | Masterplans that trace themselves in phase by phase, old maps and photos, aerials, planning maps | Masterplan, Picture or video, Base map, Web map (WMS) |
| Stories and tours | Slideshows, guided tours from the guide's phone, video walks, an opening with music | A slideshow of any layers, Video walk, Present |
| Participation | Phones mark places, routes and areas, field walks with photos and sounds, recorded workshops | Sketch, Field walk, recorded sessions |
| Your own models | A research model or solver run as a service beside the table, layers in code for what blocks can't do | Services, the SDK |

## Make a table without code

<img src="https://raw.githubusercontent.com/snjsomnath/mr-studio/df5b64c5499ea60bca0330a978bbb785e9b52baa/1032-rewalk-editor.jpg" alt="The editor: the Table list on the left with Base, At rest, a labelled wind set and a slideshow; the table map and the controller in the middle; the slideshow's settings on the right">

The editor works like the office apps you know: a ribbon on top, the table's layers on the left, the table and the controller in the middle, the selected thing's settings on the right. It is built on [five plain words](docs/authoring-model.md): data, layers, sets, arrangements and labels.

- **New table** asks for a name, a place on the map and the size of your model, then fetches the buildings, streets, trees and ground from open data in one go, or takes your own files.
- **Data › Add data** brings files into the table's library, several at once, and never makes a layer by itself. Buildings, ground, trees and streets are the table's known data; the simulations work from them.
- **Insert › New layer** shows anything in the library (a dataset, a drawing, a picture, a video, a feed, a ready-made web map) or asks a question such as "Where does the sun fall?". Each layer has one set of tabs: Data, Look, Motion, Sound, Interaction and Card.
- **Arrange** what you select: a **set** keeps context under a layer (trees under the wind), a **reveal** shows one layer through another with a lens, a line or an X-ray, and a **slideshow** plays layers one after another, a guided tour with notes on the guide's phone. One layer can sit in several places without a copy. **Labels** group the buttons on the controller.
- Every change is saved as you make it, with undo and a full history.
- **Present** puts the table, the controller and any dashboards on their screens, full screen. Calibrate the projector to the corners of your model from the controller.
- **Share** packs the whole table into one `.mrstable` file you can email to the computer that runs the table.
- Run it unattended at an exhibition: it starts by itself, resets when nobody is using it and restarts each night.

<img src="https://raw.githubusercontent.com/snjsomnath/mr-studio/db9ac170386d7a2cf1d82366f5eae8a0ca43fd46/748-mac-universeum-wind.jpg" alt="Wind over central Gothenburg on the Universeum table" width="720">

<sub>The Universeum table: wind over central Gothenburg.</sub>

## Download

| | |
| --- | --- |
| **Windows** (64-bit) | `MR-Studio_<version>_windows-x64-setup.exe` from the [latest release](https://github.com/snjsomnath/mr-studio/releases/latest) |
| **macOS** (Apple silicon and Intel) | `MR-Studio_<version>_macos-universal.dmg` from the [latest release](https://github.com/snjsomnath/mr-studio/releases/latest) |

The installers are not code-signed yet. On Windows, SmartScreen asks once: choose **More info**, then **Run anyway**. On a Mac, open the app the first time with right click, **Open**.
After that, Home tells you when a new version is out, shows what it brings, and downloads it with one button.

## Getting started

1. Install the app and open it. Home shows your tables and a sample.
2. Choose **New table**, name it, find your place on the map and enter the size of your physical model.
3. The editor walks you through the map, the layers and the controller. Bring data in from **Data**, then make layers with **Insert › New layer**.
4. Plug in the projector and the TV, then **Present**. Use **Screens and colour…** on the Present tab to pick the screens, and **Calibrate** to line the projection up with the model.
5. Phones join by scanning the QR code on the controller.

The [guide](docs/guide/README.md) (also the Help tab in the app) takes each step in detail, from [your first table](docs/guide/01-new-table.md) to [calibrating the projector](docs/guide/06-display-calibrate.md) and [running an exhibition](docs/guide/07-present-run.md). Stuck? See [troubleshooting](docs/guide/troubleshooting.md).

You can also build a table with an AI assistant: the app ships an MCP server for Claude Desktop and other assistants ([Build with Claude](docs/guide/10-build-with-claude.md), [docs/MCP.md](docs/MCP.md)).

## Core layers

| Layer | What it shows | Package |
| --- | --- | --- |
| Base map | Streets and buildings drawn dark, light, grey or terrain maps, aerial photos, maps from your sources, or plain ground | `basemap` |
| Sunlight | Shadows at any moment, hours of direct sun over a day, three seasons side by side, and how much sun one spot gets | `sunlight` |
| Wind | How the wind moves between buildings and through trees (lattice Boltzmann kernel), as speed, ribbons or particles | `wind` |
| Stormwater | Rain running off roofs and slopes, gathering and pooling, live (shallow-water kernel) | `stormwater` |
| Cool paths | The shortest walk between two points and the one with the least heat (PET) | `coolpaths` |
| Mobility | Trips played over time, and a map of how travel differs from place to place | `mobility` |
| Isovist | What a person standing here can see, how green that view is (with Street View), and how it sounds | `isovist` |
| Traffic | Cars, taxis and buses with headlights on the street network, now and then an emergency vehicle | `cars` |
| Public transport | Trams, buses, trains and ferries, simulated or live from Västtrafik | `transit` |
| Street life | Walkers, cyclists and streetlights along the streets | `street-life` |
| Street glow | Streets glowing by kind, pulsing, with light flowing along them | `street-glow` |
| Building lights | Lit windows that come on and go off | `building-lights` |
| Trees | Tree crowns swaying in a light wind | `trees` |
| Table grid | A glowing grid on the model's tile seams, to check the projection | `grid` |
| Masterplan | A plan drawing (SVG or picture) revealed phase by phase; its lines can trace in and turn to colour, and pointing at a phase lights it | `plan` |
| Video walk | A video on the controller, its walker moving along the path on the table | `walkthrough` |
| Field walk | Spots visitors marked on a walk with their phones, each with a photo or a sound; the controller shows or plays it | `fieldwalk` |
| Picture or video | A picture or video of the site over the whole table: a simulation, an old photo, a film of a sun study | `media` |
| Web map (WMS) | A map from a WMS or ArcGIS service laid over the table | `wms` |
| Sketch | Places, routes and areas marked from a phone; an Apple Pencil draws thin or thick by pressure | `sketch` |
| Spotlight | A light dragged over the table from a phone, the controller or the mouse to say "look here", over any open layer | `spotlight` |

Layers drawn by blocks (data, look, motion and interaction blocks, such as a dataset coloured by a column that reveals one category per Next) are made in the editor and saved in the table itself, not as packages.

Sets, reveals and slideshows are not layers but ways to arrange them. A reveal is drawn as a magnifying glass, an X-ray glass or a line people move across the table (`lens` and `swipe` are its drawings).

## Documentation

| For | Read |
| --- | --- |
| People who make and run tables | [The guide](docs/guide/README.md), [every layer](docs/guide/features.md), [troubleshooting](docs/guide/troubleshooting.md) |
| Teams keeping a table's files in a repository | The [site template](https://github.com/snjsomnath/mr-studio-site-template) (**Use this template** on GitHub) |
| Layer and dashboard authors | [Building blocks](docs/blocks.md), [visualisation](docs/visualisation.md), [dashboards](docs/DASHBOARD.md), [contracts](docs/contracts) |
| Core developers | [For core developers](docs/core-developers.md) (running from source, layout, tests, status), [architecture](docs/ARCHITECTURE.md), [contributing](CONTRIBUTING.md), [releasing](docs/RELEASING.md) |

### Run it from source

You need Rust (stable), Node 22 and pnpm.

```bash
pnpm install
pnpm dev        # the sample table: open http://localhost:5173/edit for the editor, /table, /tv and /dev
pnpm app        # the desktop app from source
```

More in [docs/core-developers.md](docs/core-developers.md).

## Licence

From version 0.55.0, MR Studio is licensed under the [Business Source License 1.1](LICENSE) by
Nodal Works AB. Use for teaching, research at a university or non-profit research organisation, personal
use, evaluation, development and testing is free. Other production use, such as a table in regular use
at a municipality, museum or company, needs a commercial licence from Nodal Works AB. Four years after
each version is released, that version becomes available under the MIT License.

Versions 0.54.0 and earlier were released under the MIT License and remain under it.

These parts are licensed under MIT, each with its own LICENSE file: the MCP server
([packages/mcp](packages/mcp/LICENSE)), the SDK type definitions written into a layer package
(`mrstudio-sdk.d.ts`), the contracts ([docs/contracts](docs/contracts/LICENSE)), the site template
([templates/site](templates/site/LICENSE)) and the samples ([samples](samples/LICENSE)).
