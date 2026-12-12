# Displays, colour and projector calibration

*Make the projection land on the model and look right.*

1. On the editor's **Present** tab, **Calibrate** lines the projection up in one click: it presents first if the map is not on the projector, then starts. **Screens and colour…** opens File › Settings › This computer in the app; these settings belong to this computer, so they are the same for every table on it. **Quality and sounds…** holds the rest. In a browser, where there is no Settings window, **Screens and calibration…** holds them all. On the controller, **Calibrate** under Map controls starts it too.
2. **Screens**: choose which display is the table (the projector) and which is the controller. **Identify** shows a number on each screen.
3. **Calibrate** shows a cross of light on the table. The panel that goes with it is in the middle of the controller and in the editor's calibration guide: it names the corner to find and shows it on a small plan. Move the cross onto that corner of the physical model (drag it, or use the nudge pad on a touch screen), then **Next**; **Back** and **Skip** move between corners. The result keeps itself: once enough points give a fit, MR Studio writes it to the table's `calibration.json` a moment after each move and again when you stop calibrating, so a reload or an Update from git never loses it (#1133). **Save** keeps it and closes the tool; **Use flat table** goes back to the flat table. `calibration.json` stays on this computer: git tables leave it out and every update keeps it. The table itself shows only the cross and the corners already placed, so nothing covers the model. With no controller screen, press K on the table to show the panel there.
   - With building footprints, the corners to find are real corners of buildings, at their roof height, outlined on the plan. Without footprints, MR Studio picks corners from the ground heights.
   - The tallest building always gets a point on its top: it pins the heights down best (#933).
   - **Your own points** (#934): tap the plan anywhere the table looks off. Near a building corner the point snaps to it, at the roof's height; elsewhere it sits on the roof or the ground under your tap. Place it like any other, and it is saved with the calibration. Tapping near a point already in the list goes to it.
   - **A fit that cannot be right is not kept** (#1135). Points nearly all at one height can give a fit that matches them and is still no real projector (very far away, with a tiny picture). The panel then says why, Save is off and nothing is kept: place points at different heights spread across the table, such as roof corners of tall buildings near the edges, and check that each light sits on the corner it names. If the twin has no buildings, or roofs at other heights than the model, add the buildings first. A saved calibration that cannot show the model at all is not used: the table shows the flat map and the controller says so until you calibrate again.
   - On a model made of tiles (the table's tile size is set), every point where four tiles meet is in the list too, row by row from the top left, so the whole table gets points. Skip the ones you cannot see, such as a crossing under a building.
4. **Colour**: boost saturation, contrast and brightness for each display, set midtones and white balance, and save it as a preset. A test card helps.
5. **Layer strength** dims or brightens a single layer on the projector only.
6. **Quality**: Draft keeps a slow computer smooth, Best gives a strong one finer detail.

![The Present tab in the app, with Quality and sounds open](docs/screenshots/382-screens-and-calibration.png)

![The calibration panel on the controller](docs/screenshots/594-controller-calibration.png)
