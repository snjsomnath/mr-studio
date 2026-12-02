---
bump: minor
issues: 926, 927
---
### Controls that can't do anything are greyed out, and the magnifier glass can be switched off

Routes and Stops on Public transport used to look like they worked while doing nothing: they draw the table's own routes and stops, and a live Västtrafik feed sends only the vehicles. Now they grey out on the controller, the phones and in the editor, and say why. Any layer can do the same for its own controls.

The magnifier has a new **Glass** switch. Off hides the glass, the darkening and what it shows, while the layer it belongs to (such as the Lindholmen artwork) stays on. On again, it comes back where it was.

![Routes and Stops greyed out with the reason, and the Glass switch](docs/screenshots/926-927-routes-glass.png)
