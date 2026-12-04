---
bump: minor
issues: 985
---
### Warnings for miswritten columns and rasters that look wrong

Checking a table now catches two kinds of data mistake that used to pass without a word.

A custom layer that names a column its data does not have is warned about, with the nearest name: "the data has no column 'land_use' (did you mean 'use'?)". This covers colour, size, label, direction, time and sound columns, and sounds that are not in the table's sounds folder. Before, such a layer simply drew everything in one colour.

`mrstudio validate`, which Claude runs as **check_table**, also checks every GeoTIFF of values and every frame of a folder. It warns about one with no values on the table, one that covers less than half of it, one value everywhere, -9999 cells the file does not declare as nodata, and frames of one folder on far apart ranges, which usually means mixed units.

Help, under **Bring in your own data › What gets checked**, now lists every check in one table.

![The new warnings from mrstudio validate and check_table](docs/screenshots/985-data-checks.png)
