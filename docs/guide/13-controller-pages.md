# Controller pages without code

*Make the controller's pages show live numbers, words, drawings and charts, react to the table, and look like a poster. Everything is set in the editor and kept in the table.*

## How it works

Without pages, the controller lays itself out: each layer's button on the rails and an open layer's own panels in the middle. **Controller pages** are pages you make by hand that show in the middle instead. Each page is a grid, 12 cells wide and 6 high, of **panels**: a number, a gauge, bars, a chart, words, a picture, a layer's own slider, or buttons that open layers. A panel reads what a layer publishes, or a file of the table, so it stays live.

## Make a page, step by step

1. **Open the pages.** On the **Design** tab, press **Controller pages…**. The dialog has the pages on the left, the page's grid in the middle and the selected panel on the right.

   ![The Controller pages dialog before any page](docs/screenshots/pages-1-empty.jpg)

2. **Add a page and name it.** Press **Add page** and type its title. **Comes up** decides when it shows: with a layer or a slideshow step it comes up when the table gets there; otherwise pages take turns (**Each page shows for**, 6 to 60 s). **Artwork behind** puts one of the table's pictures softly behind it.

   ![A page named Homes planned, coming up with its layer](docs/screenshots/pages-2-page.jpg)

3. **Add a panel.** Under the grid, choose a kind of panel and press **Add panel**. It goes in the first free place at its smallest size; select it to move it with the arrows or by clicking a highlighted cell, and choose a larger **Size** where it fits.

   ![Choosing the kind of panel](docs/screenshots/pages-3-add-panel.png)

   The kinds: **Stat** (one number), **Gauge**, **Bars**, **List**, **Donut**, **Compare**, **Trend**, **Timeline**, **Colour key**, **Legend**, **Map**, **Control** (one of the layer's own sliders, switches, choices or buttons), **Layer buttons** (buttons that open layers), **Picture or video**, **Note** (words), **Drawing**, **Chart** and **Decoration**.

4. **Give it a layer and a value.** Choose the panel's **Layer**: its values fill the panel, and the panel is up while that layer is on. Then each of the panel's own settings is typed in, or ticked **From the layer** and picked from what the layer publishes (the list suggests them).

   ![A Stat panel reading a value from its layer](docs/screenshots/pages-4-from-layer.jpg)

5. **Set its rules (optional).** Under **Rules**: **Colour** gives the panel a theme colour, fixed or **By rule** (green, amber, red as a value passes your steps). **Show only when** holds it back while a value is not what it says. **Hide when empty** leaves it out while it has nothing to show.

   ![Colour by rule with its steps](docs/screenshots/pages-5-rules.png)

6. **Buttons that change the table.** A **Layer buttons** panel holds up to four buttons. For each, choose a layer or group of the table and the words on it. On the controller a button opens its layer (and the one before closes, as the rails do), and is lit while it is open; pressed again, it closes. For scenarios, make one picture layer per scenario (Insert › New layer › Your data, a picture each) and give each a button: *Today*, *2050*, *2050 with trees*. A **Control** panel instead puts one of a layer's own controls on the page, such as its year slider.

   ![Layer buttons, each with its layer and its words](docs/screenshots/pages-6-buttons.jpg)

7. **See it on the controller.** Every change is saved at once; the controller shows the page as soon as it comes up.

   ![The page on the controller, with its two buttons](docs/screenshots/pages-7-controller.jpg)

## More you can do

1. **A value from the layer, worked out, or read from a file.** A value can be typed in, come **From the layer** (what the layer publishes), be worked out with a formula such as `{ "expr": ["/", ["bind", "shared.kwh"], ["bind", "shared.area"]] }` (use per m²), or be read straight from one of the table's CSV or GeoJSON files with no layer at all: `{ "data": "energy", "sum": "kwh" }`. A file can be added up (`sum`), averaged (`average`), give its smallest or largest value (`min`, `max`), count rows (`count`) or show its latest value (`latest`). It can keep only some rows (`where`) and be grouped into a list for Bars, List or Donut (`group_by`, named by `label_by`). With `time` and `at` it follows the play head, so a number can be "energy used so far today". A formula that goes wrong shows an empty value, never a broken table.
2. **Words with live numbers.** A Note panel's text can write values in: "The roofs made **{{kwh}}** today." Each `{{name}}` is one of the note's values, written with its unit and in the visitors' number style (5,0 in Swedish). Words between `**` are bold, and a value can take the accent colour. A tile holds 64 characters and two values, a wide box 128 and four. Longer text is refused, never drawn smaller.
3. **Colour by rule.** Select a panel: its **Rules** follow its own settings. **Colour** gives the panel a colour from the theme: one fixed colour, or **By rule**, which follows one of the layer's values in steps, such as green while the load is under 0.8, amber from 0.8 and red from 1. Choose the value, the colour below the first step, then each step's number and colour (**Add step** adds one). Only the theme's colours are offered. **Show only when** holds a panel back while a value is not what it says, such as "Exporting now" only while the export is more than 0; it keeps its place, so nothing else moves. **Hide when empty** leaves a panel out while it has nothing to show (no marks drawn yet), and the others close the gap. A rule Claude wrote that the fields can't show, such as one with several conditions, is kept and shown as JSON. In `site.json` these are `tone` (`{ "expr": ["step", ["bind", "shared.load"], "good", 0.8, "warn", 1, "bad"] }`), `showIf` and `hideWhenEmpty`.
4. **Drawings that move.** A Drawing panel shows an SVG from the table folder. Choose the file, or press **+** beside it to add one: the file is checked first (no scripts, links out, images, glows or blur, at most 200 kB), and a refused file says why. Inside the drawing, shapes can follow live values (a needle turns, a number updates, a ring changes colour), its own animation plays, and shapes marked as buttons press a layer's action or set one of its controls from the controller. The attributes are listed in the developer docs (contracts, dashboard, Drawings).
5. **Charts.** A Chart panel draws bars (stacked), lines, areas, points, target lines, rings and heat cells from a short description, up to three marks on the same axes, from what a layer publishes or from a file. It always uses the theme's type and colours. Raw colours and fonts are refused.
6. **Panels linked with the table.** A Bars, List, Donut or Chart panel can be linked to one of the layer's sets of buildings under **Linked with the table** in its Rules (`"link": "buildings"`); the choice shows only when the panel's layer has such sets. Tapping a bar picks that building on the table, where it is outlined, and a building picked on the table lights up its bar on every linked panel. A number can follow the pick (`follow_pick`), so a headline shows the picked building's own value.
7. **Pages that follow the table.** **Comes up** makes a page appear while a layer is on, or while a slideshow is at one of its steps, and stay while the table is there. Pages without a rule take turns as before. On the guide's phone, **Controller page** pins any page while they talk; Reset lets go of the pin.
8. **A page like a poster.** **Artwork behind** puts one of the table's pictures behind the page, kept soft enough that the numbers always read. Tick **No card, straight on the page** on a panel to drop its box, and add **Decoration** panels for rings, arcs, dots, waves, stripes, circles and lines in the theme's colours.
9. **Your own pictograms on the map.** In a layer's look for points, the **Pictogram** row offers the 12 built-in pictograms and the table's own: press **+** to add an SVG, which goes to `data/media/icons/`. It is tinted by the look's colour. An SVG with `{{column}}` placeholders is a marker template, so each point fills in its own values (a bike stand shows its free spaces).
10. **Fit.** The bar over the grid shows how much the page asks visitors to read, and the editor's status bar says when a panel spills on the real controller. The controller can be drawn larger or smaller on each screen under **Settings, Colour, Controller size** (80 to 150 %); panels that no longer fit move to another page.

![Choosing a drawing for a panel, and adding one](docs/screenshots/763-add-drawings.png)
