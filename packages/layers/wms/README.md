# Web map (WMS)

Lays one map image from a WMS service over the table: a planning map, an aerial photo, a noise map.

**Built-in maps (#200).** Choose one under **Map** and nothing else is needed: an aerial photo (today, infrared, 1960s, 1970s), the topographic map (normal or toned down), hillshade, terrain slope, property boundaries, and lakes and streams. They are Lantmäteriet's maps from SLU's open mirror (hades.slu.se), need no key, and carry the credit "© Lantmäteriet, via SLU". They are the maps the interactive_map slideshows at Chalmers and Lindholmen use. In a slideshow, **+ Add a slide** lists them too. The list lives in `src/presets.ts` and the `map` control of `layer.json`.

**Another service.** Choose "Your own service" and give the service address and the names of its layers (comma separated), and optionally styles and a source line for the controller.

The table asks the host (`GET /api/wms`) for one GetMap image (WMS 1.1.1, EPSG:4326) of the box around the table and lays it on the table. The host fetches it because most WMS services cannot be read from a browser page, and only passes on a picture: a service error comes back as a note on the controller. For a service that needs a sign-in (Lantmäteriet, SLU, a municipality), set it up once in **Sources** and choose it as **Sign-in**: the host adds the key or login to its own request, so the table and the site folder never hold it. With a sign-in and no address, the source's own address is used.

**Legend (#1194).** The controller shows the map's own legend, as the service draws it, with only the rows for what is on the table: the clay and till under this campus, not all fifty soil types of Sweden. The table asks the host (`GET /api/wms/legend`) for the service's legend as JSON for the box around the table; a GeoServer (SGU, Naturvårdsverket, SCB, Havs- och vattenmyndigheten, Stockholm) leaves out what is not in the box. Then each row's colour is looked for in the map picture inside the table's corners, and a row whose colour is not drawn there is left out. Rows drawn with icons only, and the stops of a colour ramp, stay. Aerial photos have no legend, nor does an ArcGIS service or a WMS that gives no JSON legend. The legend is kept with the map pictures, so it shows offline too. "Legend on the controller" on the layer's card turns it off or makes it compact, as for any layer.

Use it as a layer of its own or as a slide of a slideshow.
