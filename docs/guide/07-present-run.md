# Present, and run a table on its own

*Put the table on the displays, and keep it running for days.*

1. Press **Present** in the title bar. The map opens fullscreen on the projector and the controller on its screen. **Stop presenting** ends it.
2. While presenting, Ctrl+Shift+E brings the editor back.
3. For an exhibition: under **File, Settings…**, **Phones and startup**, let the app start with the computer and open the last table by itself, and choose a nightly restart time. If the engine or a window stops, MR Studio starts it again and writes what happened in the operator log.
4. **Operator mode** keeps visitors away from the editor on the exhibition computer. Its **Table** choice picks which table it runs, with no PIN. Turn on **Start in operator mode** in the same place, or press **Operator mode** on the Present tab (or **Open operator mode** on Home). The table is presented, and a small operator window stands in for the editor: **Present** and **Stop presenting**, **Show which screen is which**, **Open the screens again**, and whether each screen is running and how many phones are connected. Esc on a screen does nothing, and Ctrl+Shift+E brings the operator window, not the editor. Set a PIN there: **Leave operator mode…** and **Quit MR Studio…** ask for it.
   - **Forgot the PIN?** asks for this computer's password (on a Mac, the logged-in account's; on Windows, the Windows account's), then sets a new PIN.
   - Starting MR Studio with **Shift** held also asks for the computer's password, then opens the editor.
   - `mrstudio operator off` in a terminal turns operator mode off and forgets the PIN; start the app again afterwards.
5. For a demo or a test that must leave the table as it is, choose **Open read-only** in its card's ⋯ menu on Home (or right-click the card). MR Studio opens a copy, the title bar says **Read-only**, and nothing changed in the editor, on the controller or on phones reaches the table. **File, Save As…** keeps the changes as a new table.
6. **Sources and keys** (in **Settings**, from Home or **File, Settings…**) holds the keys for live data and maps (Västtrafik, Lantmäteriet, Mapbox, CARTO), and any **Licence or key** a table's own service needs, such as a solver licence (the table names it; the key is handed to the service when the table starts). They stay on this computer, in its keychain.
7. **The opening.** When presenting starts, and after Reset on the controller, the table opens dark and builds itself from its own data: streets trace in from the middle, buildings fill in, trees appear, then the layers fade in, with a short piece of opening music. Choose how it opens under **Design, Table size and place…**, **Opening** (the place builds itself, layers fade in one by one, or zoom in from the city around it), and the music under **Opening music** (Grand reveal, Bloom or Sunrise), with **Listen** to hear it. A table without streets or buildings fades in instead, as does a browser set to reduce motion. The app itself ignores the computer's reduce-motion setting, since a managed PC often has it off for its own desktop (#808): to keep a table calm, choose the fade opening.
8. **Interface sounds.** The table plays a soft tap when a layer button is pressed and the chime when it opens, on the table's speakers only. Set them to Off, Soft (the default) or Normal under **Present, Quality and sounds…** (Screens and calibration… in a browser), **Interface sounds**. The controller's sound switch silences them.

![The app starting a table by itself](docs/screenshots/79-startup.png)

![Operator mode: the operator window, its switch in Settings and the Present tab button](docs/screenshots/394-operator-mode.png)
