---
bump: none
audience: developers
---
### The scripted Mac run keeps licensed data apart on every side

`scripts/mac-run` now finds the buttons that show licensed data by pressing each one before recording and asking the host what turned on, so a table whose button names differ from its ids (main's site format) is kept apart too. It also opens every "More settings" in a card, tries sliders, skips buttons hidden on purpose, counts the clicks in every scene, and makes MP4 copies of the videos when ffmpeg is installed.
