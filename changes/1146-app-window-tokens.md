---
bump: none
issues: 1146
---

### One colour file for the app's own windows

No change in how anything looks. Home, the launcher, Settings, Sources, the operator window and About each repeated the same eleven colours in their own stylesheet. They now read them from one file, `apps/studio/ui/tokens.css`, and each stylesheet keeps only the colours it alone uses.
