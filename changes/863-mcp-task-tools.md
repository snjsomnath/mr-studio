---
bump: minor
issues: 863, 855, 856, 857
breaking: The MR Studio AI server's tools have new names (start_table, edit_layer, add_files and the rest). A script that calls the old names needs --legacy-tools for this release; chatting with Claude needs no change.
---
### Building with Claude: twelve tools instead of forty-two

The MR Studio AI server now offers tools shaped like the jobs an author does:
- explore what is possible
- plan and build an experience
- start a table
- read it
- change a layer
- make a look from data
- bring files in
- change settings
- check it
- go back to an earlier version
- ask the MR Studio team for something

The list Claude reads before every conversation is about a third of the size it was, so answers start sooner and cost less. A new table can fetch its buildings from OpenStreetMap in the same step, and a look made from data goes straight onto the table. The tools for code layers and services are listed only for developers (`--developer`).
