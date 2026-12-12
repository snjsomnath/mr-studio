---
bump: patch
issues: 1147
---

### Tighter checks behind the scenes

Nothing on screen changes. The app's own windows (Home, Settings, Colour, Sources) are now checked for missing values before they ship, which caught one real case: creating a table from Home with no place chosen now says so instead of failing without a message. Names that nothing used were removed, CI now refuses new ones, and the architecture notes say which of the three back-end channels a new feature should use.
