---
bump: patch
issues: 1139
---
### Colour sliders drag smoothly again

The sliders in **Settings › Colour** (colour, layer strength and controller size) follow the mouse again. Each step used to run on the app's main thread, which also delivers the mouse to every window, so the thumb stuck or let go while the screens were listed and the settings saved. That work, and every other slow step in the app's shell (opening Settings, making or copying a table, licences, updates), now runs in the background, and a test keeps new ones off the main thread. Adding a licence file from its dialog no longer risks hanging the app. Each slider now has its name above it and runs the width of the panel.

The dashboard's sliders on a Mac also stay under your finger while the table answers.

![Settings › Colour with full-width sliders](docs/screenshots/1139-colour-sliders.png)
