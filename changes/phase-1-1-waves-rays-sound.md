---
bump: minor
issues: 979, 980, 981, 982, 983, 984
---
### Waves, rays, directions and sound by area for custom layers

Custom layers can now show things you can't see, such as radio signals, noise, light and sound. None of this adds a new kind of layer: each is an option on a look or motion you already know.

- **A stack of rasters.** Put a folder of GeoTIFFs, named in the order they play (`1_today.tif`, `2_upgrade.tif`), behind a Raster look and give it the **Time** motion. The table plays them on one colour scale and blends from one to the next. The controller's **When** names each one.
- **Stopped by buildings.** A **Pulse** on points can stop at walls, so each building casts a shadow. **Through walls** sets how much carries on behind it. A source on a roof starts at the roof's edge.
- **Direction.** A points look can draw a soft wedge along a bearing column (degrees from north). Width and length are fixed or come from columns, and `30,150,270` gives a mast with three sectors.
- **Cast rays.** Rays leave each point, or the mouse, and bounce off the buildings up to three times, fainter at each bounce. Aimed at a dataset of points, only the paths that reach one are kept.
- **Sound by area.** Give each kind of area (park, road, water) a sound. Moving the mouse or a finger over the table blends them by how much of each is around, with a ring that shows the mix.
- **Test data.** New layer also offers a **Field** (a GeoTIFF of decibels), **Sources** (with bearing, width and reach) and **Walkers**, so you can try all of this before you have data.

Claude, through the MCP server, knows the new options. Help, the site contract and the SDK blocks list describe them.

![Direction wedges and rings stopped by buildings, rays that bounce, two scenarios blending, and sound by area](docs/screenshots/phase-1-1-waves-rays-sound.png)
