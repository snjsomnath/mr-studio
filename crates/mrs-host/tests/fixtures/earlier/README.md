# Tables as earlier versions saved them

Each file here is a `site.json` exactly as an earlier MR Studio wrote it, for the sample
table's data. `tests/earlier.rs` checks every one (#514, #1026): the host refuses it and names
`mrstudio convert`, and once converted it opens, plays its layers and saves a change.

- `format-1.json`, `format-2.json`: the site formats before format 3.
- `release-<version>.json`: the sample table as that release shipped it (format 3).

Never edit a file here to make a test pass: a table on someone's computer cannot be edited
that way. Change `mrs_site::convert` instead.
