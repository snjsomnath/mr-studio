---
bump: patch
issues: 1136
---
### The table comes back by itself when the graphics card drops it

If the graphics card drops the table window's drawing, for example part way through a long slideshow of map slides, the table now loads itself again a second later and carries on where it was. It used to stay white. The controller and the host never stopped, so nothing else is lost. If it happens three times in ten minutes, the table stops reloading and the app's log says so. Map slides also let go of each downloaded map as soon as it is drawn, so they hold less graphics memory.
