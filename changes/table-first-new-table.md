---
bump: minor
---
### New table starts from your physical table, and the guide's Data step takes every file in one drop

**New table** now asks for the physical table first: the sizes of your own tables come first, then 100 × 60 cm and other usual sizes, **Other size…**, or **No table yet**. The table is a fact, so nothing else on the page changes it. Find the place by an address or a place name (or paste coordinates or a map link, as before); the place found names the table until you type a name. Then pick a scale, or drag the frame's corner on the map: the ground follows and is shown in words ("Shows 1 000 × 600 m of ground at 1 : 1 000"), and the table stays as it is. Turn, 3D-printing tiles and the analysis detail are folded away. Name and place in the guide works the same way.

In the guide's **Data** step, **Bring all your files at once** takes every file together and sorts each by what it holds: areas with heights are buildings, lines with a road type are streets, walking paths or both, points with a species column are trees, a GeoTIFF named for heights is the ground, pictures and sounds go to the library, and anything unsure is data of its own, never known data by default. Each row has a menu to change the guess or leave the file out, then one **Bring in** takes them all and says what came in; a refused file says why. File names are read in English, Swedish, Norwegian, Danish, German, Dutch and French.

The MCP server's `start_table` takes the physical table and a `scale`, and `add_files` takes many `files` at once and sorts them the same way.

![New table: your table first, then the place and the scale](https://raw.githubusercontent.com/snjsomnath/mr-studio/d05ecb7f72c58f618a66cc8e7af986e19f59e1a2/redesign1-new-table.jpg)
