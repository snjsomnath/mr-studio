# When something is wrong

*The usual problems, what causes them and how to fix them. Find yours by what you see.*

## The projection does not line up with the model

1. Add the **Table grid** layer and look at the model: the lines should sit on the seams between the tiles.
2. If they do not, press **Present › Calibrate**. Follow the panel on the controller: move the cross of light onto each corner it names on the physical model, then **Save**.
3. If the map is turned or mirrored, check the table's place and turn (the table's own row at the top of the Table list, **Place** tab), and how the projector is mounted.

## The map or the controller opens on the wrong screen

1. Open **Present › Screens and colour…** (Screens and calibration… in a browser) and press **Identify**. Every screen shows its number.
2. Under **Screens**, choose which number is the table (the projector) and which is the controller.
3. If a screen is missing, check that the computer sees it in its own display settings, then open Present, **Screens and colour…** again.

## A layer stays empty

- Most layers need data from the place: Traffic and Street life need **streets**, Building lights and Sunlight need **buildings**, Cool paths needs **walking paths**, Trees needs **trees**. The editor says what is missing beside the layer and takes you to **Add data**.
- In **Add data**, **From OpenStreetMap** fetches buildings, streets, walking paths and trees around the table. **Ground** fetches free ground heights.
- Live layers (live public transport, web maps, map styles from your sources) need the internet and, for some, a key under **Settings, Sources and keys**.
- A layer with a **red dot** in the editor's Table tab is on but not running: its settings start with why ("couldn't read trees.geojson") and a **Retry** button. It also tries again by itself, sooner at first and then every minute, so putting a missing file back is enough. On the controller its button is dimmed and says "Not available right now" until it runs again.

## OpenStreetMap takes a long time or fails

OpenStreetMap's servers are shared and sometimes busy. MR Studio asks each one for a small share, waits for its turn when a server says when one frees, leaves a server alone for 30 seconds after it says "too many requests", and moves to the other public servers by itself. When they are busy this can take two or three minutes: the dialog keeps waiting, shows how long it has been and which part it is asking for, and the fetch carries on even if you close the dialog. Parts that already came back are kept, so trying again asks only for what is missing. **Fetch everything from open data** asks OpenStreetMap once for all its datasets, which is kinder to the servers than one at a time. If it still fails, press **Try again** on that line later, or bring in a file of your own instead.

## A terminal says "mrstudio: command not found"

The `mrstudio` command comes inside the app, but a terminal only finds it once it is installed for terminals. Open **File, Settings…**, the **Command line** page, and press **Install command line tool** (on a Mac it is also in the **MR Studio** menu, on Windows in the editor's **File** menu). A Mac asks for your password once. Then open a **new** terminal window: ones that were already open do not see it.

## The map pictures or the Help pictures are missing

The aerial photo, ready-made map styles, web maps and the pictures in this Help come from the internet. The first time needs a connection; MR Studio keeps map pictures for the table afterwards, so a table that has been shown once works offline.

## A key or a source does not work

1. Open **Settings, Sources and keys** (on Home, or **File, Settings…** in the editor) and press **Test** beside the source. It says whether the key is accepted.
2. Copy the key again from the provider's site; a missing character is the usual cause.
3. Keys are kept in this computer's keychain and never travel with an exported table, so a table moved to another computer needs its keys added there.

## Phones cannot join

1. Visitors scan the code on the controller. On the same Wi-Fi as the table's computer, phones join directly.
2. On another network (mobile data, eduroam, guest Wi-Fi), the code opens the join page, which reaches the table over the internet. It needs the table's computer to be online.
3. If the phone says **Can't reach the table**, its last line says what the network lets through. "TURN: no" means the network blocks the usual relay port, as eduroam can. Add **Phone link through TURN** under **Settings, Sources and keys** (a free Cloudflare TURN key, which also works over port 443), then close and open the controller so the code picks it up.
4. To check a network without a table, open `https://snjsomnath.github.io/mr-studio/v1/?check` on a phone on that network.
5. Networks that block WebRTC altogether need the **phone relay**, a server of your own ([relay.md](../relay.md)).

## The table is slow or jerky

1. In **Present › Quality and sounds…** (Screens and calibration… in a browser), set **Quality** to **Draft**.
2. In heavy layers (Wind, Stormwater), set **Detail** to **Coarse** or lower the number of drops or particles.
3. Close other programs, and keep the laptop on its charger: many computers slow down on battery.

## A window went blank or froze

MR Studio watches its windows while presenting and reloads one that stops drawing. It writes what happened in the **operator log**: Home, **Settings**, **Show the operator log**. While presenting, Ctrl+Shift+E brings the editor back.

## The PIN for operator mode is forgotten

In the operator window, **Leave operator mode…**, then **Forgot the PIN?**: this computer's password sets a new PIN. Or quit and start MR Studio with **Shift** held, which asks for the password and opens the editor. With no password at hand, `mrstudio operator off` in a terminal turns operator mode off and forgets the PIN.

## On Windows the app closes a second or two after it opens

MR Studio 0.69 to 0.73.0 closed by itself on Windows as soon as you had opened a table before: filling the taskbar's list of recent tables crashed it. Install **0.73.1** or newer from the releases page; your tables and settings are kept.

## The table only fades in, with no light round the border and no build

The opening builds the place from its streets, buildings and trees. It fades in instead when the table's **Opening** (the table's row, **Opening** tab) is set to fade, or when the table has no streets or buildings. Before 0.73.2 it also faded when Windows' **Settings › Accessibility › Visual effects › Animation effects** was off, which managed PCs often do: turn it on, or update.

## The app will not open the first time

- **Mac**: macOS may say the app is from an unidentified developer. Open **System Settings**, **Privacy and Security**, and press **Open Anyway** beside MR Studio. You only do this once per version.
- **Windows**: if Windows protected your PC, choose **More info**, then **Run anyway**.

## An update does not install by itself

Home says when a new version is out. Press **Download**, open the file it saves, and install it over the old version: your tables and keys stay as they are. Keep every computer that shares tables on the same version, since a table saved by a newer version may not open in an older one.

## The AI app does not show the MR Studio tools

1. Start a new conversation, or restart the app. Most AI apps only look for tools when they start.
2. In Claude Desktop, open **Settings**, **Extensions**: MR Studio should be there and turned on. If it shows an error, install the newest `mr-studio.mcpb` again.
3. In other apps, the server needs **Node.js** 20 or newer. In a terminal, `npx -y @mrstudio/mcp@latest --version` should print a version. If it says `npx` is not found, install Node.js from nodejs.org and restart the app.
4. If Claude says it made a table but MR Studio does not show it, ask it for the folder (the overview tool says), and open that folder in MR Studio, or add `--project` with your tables folder to the app's settings.

## Claude says MR Studio is needed, or is too old

Claude changes a table through MR Studio itself, so the app must be installed on the same computer. It can still read a table, suggest and plan without it.

1. **"Needs the MR Studio app"**: install MR Studio on this computer, then ask again. Nothing was changed in the meantime.
2. **"The app is older than this server"**: update MR Studio (Home says when a new version is out), then ask again. Claude's tools update by themselves; the app waits for you.
3. If MR Studio is installed somewhere unusual, set `MRSTUDIO_CLI` in the AI app's settings to the `mrstudio` program inside it.

## Still stuck

Note what you did, what you expected and what happened. Then choose **Help › Copy diagnostics** in the app's menu (or **Copy diagnostics** on the editor's Help tab): it copies one report with the version, the table, how each layer is doing, errors in the windows, the displays and the end of the app's log, ready to paste into an issue or an email to whoever looks after your MR Studio. Keys are never in it. **Save diagnostics…** writes the same report to a file, and **Open log folder** shows the app's log and the day's operator log.

## A table from GitHub or GitLab says it wants a sign-in, or will not publish

1. The repository is private. Press **Sign in…** on the table's card on Home and paste an access token from the website.
2. If the card says the token was not accepted, it has expired or was made for another repository. Make a new one and paste it with **Signed in**, then the new token.
3. If it may read but not publish, the token is read-only: make one that may write.
4. *Keep a table on GitHub or GitLab* says which boxes to tick on each website.
