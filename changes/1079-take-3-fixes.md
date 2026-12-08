---
bump: minor
issues: 1079, 1080
---
### New tables start at 1 : 1 250, and files can be dropped anywhere

New table offers 1 : 1 250 beside 1 : 500, 1 : 1 000, 1 : 2 000 and 1 : 5 000, and starts there: a 100 × 60 cm table shows 1 250 × 750 m. The MCP server's `create_site` uses the same scale when none is given.

Files dragged from Finder or Explorer now come in wherever they land. A file dropped after the others joins the Data step's list, so a 3D model added late is kept. Files dropped on a row such as Buildings or 3D model go into that row. Files dropped anywhere else in the editor go to the library. Text boxes no longer autocorrect, so "epc" stays "epc". The controller and the table take the first click even when their window is not in front. Isovist no longer shows visitors setup notes about Street View keys or sources (the controller in the editor still shows them), and it says "1 building". The legend note reads "Energy classes: the legend does not fit on the controller", and no longer shows for a few pixels of overflow.

![New table starting at 1 : 1 250, the scale picked among the others](docs/screenshots/1080-scale-1250.jpg)
