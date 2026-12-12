/**
 * Every editor command, declared once (#392): its name, icon and help text. The ribbon, the
 * right-click menus, command search (Cmd/Ctrl+K, #65) and the shortcut sheet all read these,
 * so a command has the same name and the same tooltip wherever it appears (docs/editor-ui.md,
 * "Right-click" and "Help and hints"). What a command does, and when it is greyed out, the
 * editor gives it by id (`CommandHandlers` in commands.ts); TypeScript makes sure every
 * command here has both.
 *
 * Plain data with no page code, so the tests can read it (test/editor-layout.test.ts).
 */

export interface CommandInfo {
  /** The name on the ribbon and in menus. A trailing … means it opens a dialog. */
  label: string;
  /** The Lucide icon (icons.ts). */
  icon: string;
  /** One line on what it does: the tooltip, and the line under it in command search. */
  tip: string;
  /** The group it is listed under in command search. */
  group: string;
  /** More words command search finds it by. */
  also?: string;
}

export const COMMANDS = {
  // ---- The selection (Home) ----
  'layer.new': { label: 'New layer', icon: 'plus', tip: 'Make a layer: show data from the library, or ask a question such as where the sun falls. Map life and tools for visitors are here too.', group: 'Add', also: 'add gallery show question analysis sunlight wind map life custom builder picture video drawing plan slide' },
  'look.copy': { label: 'Copy look', icon: 'brush', tip: 'Take the look of the picked layer, to paste onto others (Ctrl+Shift+C)', group: 'Clipboard', also: 'format painter style copy colours' },
  'look.paste': { label: 'Paste look', icon: 'brush', tip: 'Give the picked layers the copied look: the parts that apply to their data (Ctrl+Shift+V)', group: 'Clipboard', also: 'format painter style paste apply colours' },
  'layer.duplicate': { label: 'Duplicate', icon: 'layers', tip: 'A copy of what is picked, of its own, just after it', group: 'Selection', also: 'copy' },
  'layer.remove': { label: 'Delete', icon: 'trash', tip: 'Take what is picked out of the table. Something used in several places asks whether only here or everywhere. Undo puts it back.', group: 'Selection', also: 'delete remove' },
  'layer.rename': { label: 'Rename', icon: 'pencil', tip: 'Rename what is picked: its button, its slide’s title or its switch', group: 'Selection', also: 'name button card' },
  'place.up': { label: 'Move up', icon: 'up', tip: 'Draw it over the one above in Base, At rest or a set; an earlier slide; on top in a reveal; higher on the controller', group: 'Selection', also: 'order front earlier' },
  'place.down': { label: 'Move down', icon: 'down', tip: 'Draw it under the one below in Base, At rest or a set; a later slide; underneath in a reveal; lower on the controller', group: 'Selection', also: 'order back later' },
  'layer.reset': { label: 'Reset settings', icon: 'reset', tip: 'Put every setting of the picked layer back to its own value', group: 'Selection', also: 'defaults' },
  'group.arrange': { label: 'Arrange', icon: 'layers', tip: 'Two picked make a reveal, more make a slideshow, in the order picked', group: 'Arrange', also: 'group reveal slideshow combine' },
  'group.set': { label: 'Make set', icon: 'layers', tip: 'A main layer with others drawn under it, such as trees under the wind. The first picked is the main layer.', group: 'Arrange', also: 'layer set group together under' },
  'group.reveal': { label: 'Make reveal', icon: 'contrast', tip: 'One shown through the other by a line or a glass, or one under a glass alone', group: 'Arrange', also: 'swipe lens magnifier x-ray xray line glass compare' },
  'group.slideshow': { label: 'Make slideshow', icon: 'play', tip: 'Two or more, one after another, by Next or on a timer', group: 'Arrange', also: 'slides tour story sequence' },
  'group.ungroup': { label: 'Ungroup', icon: 'layers', tip: 'The members take the group’s place, in order, and the group goes', group: 'Arrange', also: 'split apart' },
  'group.change': { label: 'Change to', icon: 'reset', tip: 'Make the picked group a set, a reveal or a slideshow, keeping its members', group: 'Arrange', also: 'convert kind' },
  'group.use': { label: 'Use in', icon: 'plus', tip: 'Put the picked layer or group in a group as well. It is the same one: a change shows in both places.', group: 'Arrange', also: 'reuse add to slideshow set reveal' },
  'group.separate': { label: 'Make separate', icon: 'layers', tip: 'Give this place a copy of its own, so changing it no longer changes the others', group: 'Arrange', also: 'copy split reuse' },
  'label.set': { label: 'Label', icon: 'bookmark', tip: 'Put the picked buttons under a label on the controller, such as Simulations', group: 'Organise', also: 'category group heading rail' },
  'layer.lock': { label: 'Lock', icon: 'lock', tip: 'Clicks on the map pass through what is picked, so it is not picked by accident', group: 'Organise', also: 'freeze protect' },
  'place.toggle': { label: 'Turn off', icon: 'eye-off', tip: 'Turn what is picked off where it sits: it does not play, and that is saved. Alt-click an eye to see one thing alone.', group: 'Organise', also: 'hide show on off eye' },
  'commands.search': { label: 'Search commands', icon: 'search', tip: 'Find any command, layer or setting by a few words', group: 'Help', also: 'find' },

  // ---- Making layers (Insert) ----
  // Quick adds (#1084): each New layer section as a menu, one click to a common layer.
  'quick.data': { label: 'Your data', icon: 'layers', tip: 'A layer of something in the library, in one click: its files and drawings, or a picture or video', group: 'Add', also: 'quick add from the library' },
  'quick.question': { label: 'Question', icon: 'sun', tip: 'A question the table works out, such as where the sun falls or how the wind moves. Greyed with what it needs until that data is in.', group: 'Add', also: 'quick add analysis sunlight wind cool paths isovist stormwater mobility' },
  'quick.life': { label: 'Map life', icon: 'tree', tip: 'Something always on at rest, with no button: trees, street glow, street life, transit, building lights, traffic', group: 'Add', also: 'quick add ambient at rest trees street glow lights traffic transit' },
  'quick.visitors': { label: 'For visitors', icon: 'people', tip: 'Tools visitors use at the table and on their phones: sketch, field walk, the table grid', group: 'Add', also: 'quick add sketch field walk grid phones' },
  'dialog.starter': { label: 'Starter pack…', icon: 'pencil', tip: 'The table’s outline, tiles, buildings and streets to draw on in QGIS, Illustrator, Photoshop or PowerPoint, with how to bring the result back', group: 'Add', also: 'export template guides svg png geojson pptx qgis illustrator photoshop powerpoint draw outside assets' },

  // ---- The library (Data) ----
  'data.add': { label: 'Add data', icon: 'plus', tip: 'Bring files into the library, many at once: GeoJSON, CSV, GeoTIFF, a zipped shapefile, a GeoPackage, a plan drawing, pictures, video or sounds. MR Studio works out what each is. Make layers from them with New layer.', group: 'Data', also: 'import add file media picture image photo video film sound audio mp3 png jpg geojson csv tif shapefile shp zip geopackage gpkg svg drawing library' },
  'data.feed': { label: 'From a web address', icon: 'globe', tip: 'Data that changes, such as an events list or a calendar: pick its source, fetch a sample and match its fields. MR Studio fetches it again on a timer.', group: 'Data', also: 'feed api events calendar ical ics json live web address url goteborg' },
  'data.open': { label: 'Open data', icon: 'globe', tip: 'Fetch buildings, ground, trees and streets for this place from OpenStreetMap and open elevation data', group: 'Data', also: 'openstreetmap osm fetch download' },
  'dialog.model': { label: '3D model…', icon: 'cube', tip: 'Set a 3D model on the ground, fitted to the buildings', group: 'Data', also: 'mesh obj stl glb' },
  'known.buildings': { label: 'Buildings', icon: 'blocks', tip: 'Building footprints with heights: they cast the shadows and shape the wind', group: 'Known data', also: 'footprints heights known data' },
  'known.terrain': { label: 'Ground', icon: 'map', tip: 'The height of the land, a GeoTIFF: hills shade and shelter, and rain runs downhill', group: 'Known data', also: 'terrain elevation dem height known data' },
  'known.trees': { label: 'Trees', icon: 'tree', tip: 'Where the trees stand: they shade, slow the wind and stand on the map at rest', group: 'Known data', also: 'known data' },
  'known.streets': { label: 'Streets', icon: 'car', tip: 'The street network: traffic, street glow and street life follow it', group: 'Known data', also: 'roads known data' },
  'known.walkways': { label: 'Walking paths', icon: 'footprints', tip: 'Lines people can walk along: cool paths needs them', group: 'Known data', also: 'walkways paths known data' },
  'data.refresh': { label: 'Refresh feeds', icon: 'reset', tip: 'Fetch every data feed of this table again now, not waiting for its timer', group: 'Data', also: 'update reload feeds web address events live' },
  'dialog.kept': { label: 'Kept for offline…', icon: 'save', tip: 'How much this table keeps so it runs without the internet (map tiles, map pictures, service answers, feeds), and Clear', group: 'Data', also: 'cache offline clear storage tiles' },
  'dialog.sources': { label: 'Sources and keys…', icon: 'globe', tip: 'Web maps (WMS, ArcGIS, tiles), Mapbox, CARTO, Lantmäteriet and Västtrafik, with their keys or logins. Keys stay on this computer.', group: 'Data', also: 'keys api key login wms arcgis tiles mapbox carto lantmateriet vasttrafik settings source web map' },

  // ---- How it looks (Design) ----
  'buttons.icons': { label: 'Icons', icon: 'grid', tip: 'Each button is its icon; the name shows when it is pressed', group: 'Design', also: 'button style' },
  'buttons.labelled': { label: 'Icons and names', icon: 'bars', tip: 'Each button shows its icon and its name', group: 'Design', also: 'button style labels' },
  'map.basemap': { label: 'Base map', icon: 'map', tip: 'Select the base map under At rest, to choose its style in the settings on the right', group: 'Design', also: 'style streets satellite' },
  'map.palette': { label: 'Colours', icon: 'palette', tip: 'The table style’s colours one by one: change the accent or a category colour and every look that uses it follows', group: 'Design', also: 'palette colours colors slots accent table style theme' },
  // The table's own settings are its row's tabs in the Format pane: these only pick it there.
  'table.place': { label: 'Place', icon: 'route', tip: 'Pick the table and open its Place tab: its name, where it is, how much ground it covers, its size and time zone', group: 'Design', also: 'name move resize scale tile time zone location where map ground table settings size' },
  'table.room': { label: 'Room', icon: 'ribbon', tip: 'Pick the table and open its Room tab: the side visitors stand at, the ribbons beside the model and the glow around it', group: 'Design', also: 'front visitors side ribbons glow ambient margin blank space table settings' },
  'table.opening': { label: 'Opening', icon: 'sparkle', tip: 'Pick the table and open its Opening tab: how it comes in when it starts and after Reset, its music and its length', group: 'Design', also: 'intro build fade zoom music reveal bloom sunrise length start reset table settings' },
  'table.sound': { label: 'Table sound', icon: 'sound', tip: 'Pick the table and open its Sound tab: how loud every layer plays, and At rest’s sounds while a layer is open or nobody is there', group: 'Design', also: 'volume mix master loud quiet idle duck at rest sounds table settings' },
  'dialog.welcome': { label: 'Welcome and languages…', icon: 'tv', tip: 'What the controller says when nobody is using the table, its logo, and the languages visitors read', group: 'Design', also: 'title logo idle loop swedish english phones table settings' },
  'dialog.pages': { label: 'Controller pages…', icon: 'grid', tip: 'Pages of panels on the controller made by hand: numbers, charts, keys and maps from what layers publish, on the dashboard grid', group: 'Design', also: 'dashboard widgets panels tv screen page rotation budget' },
  'dialog.starters': { label: 'Starter tables…', icon: 'layers', tip: 'Climate, Story or Blank: adds a starter table’s layers, map life and controller theme', group: 'Design', also: 'starter template wizard guide setup climate story blank theme' },

  // ---- Showing it (Present) ----
  'present.check': { label: 'Ready to present?', icon: 'check', tip: 'What to check before presenting, and the way to fix each', group: 'Present', also: 'checks problems missing' },
  'present.rehearse': { label: 'Rehearse', icon: 'people', tip: 'Try the table as a visitor here: press the controller and a phone. Nothing is saved and the real displays are not used.', group: 'Present', also: 'try test practise practice preview' },
  'present.record': { label: 'Record', icon: 'record', tip: 'Record this session to review it afterwards: who did what, on the table, the controller and the phones. Only the controller shows that it is on.', group: 'Present', also: 'recording workshop session replay capture log mrsession chapter' },
  'present.chapter': { label: 'Mark chapter', icon: 'bookmark', tip: 'Mark this moment in the recording, to jump back to it later', group: 'Present', also: 'recording chapter mark bookmark' },
  'dialog.phones': { label: 'Phones…', icon: 'phone', tip: 'The phones at the table: pause them, let one go, end the round, and the session log', group: 'Present', also: 'phones visitors pause let go release end round kick log participants seats' },
  'present.how': { label: 'Show how it works', icon: 'info', tip: 'Opening a layer shows How this works under its controls on the controller, and open on the phones. Off: it waits behind the How this works button.', group: 'Present', also: 'info box how this works method references description explain auto launch' },
  'present.pause': { label: 'Pause phones', icon: 'pause', tip: 'The phones look but change nothing, until you press it again', group: 'Present', also: 'pause phones freeze stop visitors' },
  'dialog.guide': { label: 'Guide’s phone…', icon: 'people', tip: 'The QR code and code for the guide’s phone: tours with notes, chapters and pausing the phones', group: 'Present', also: 'guide host facilitator presenter clicker notes qr code' },
  'present.start': { label: 'Present', icon: 'tv', tip: 'Show the map on the projector and the controller on its screen', group: 'Present', also: 'start show projector' },
  'present.operator': { label: 'Operator mode', icon: 'lock', tip: 'For the exhibition computer: the table runs with a small operator window in place of this editor, and leaving it takes a PIN', group: 'Present', also: 'kiosk exhibition lock pin visitors unattended museum' },
  'present.calibrate': { label: 'Calibrate', icon: 'crosshair', tip: 'Line the projected map up with the physical model: a cross of light on the table, the steps here and on the controller (#935)', group: 'Present', also: 'calibration projector align line up corners' },
  'dialog.computer': { label: 'Screens and colour…', icon: 'settings', tip: 'File › Settings › This computer: which display shows the table and the controller, and the colour of each. They are the same for every table on this computer.', group: 'Present', also: 'display projector monitor colour color settings computer' },
  'dialog.screens': { label: 'Screens and calibration…', icon: 'tv', tip: 'Lining the map up with the table, drawing quality and the table’s sounds. In the app: the drawing quality and the table’s sounds.', group: 'Present', also: 'display projector colour calibrate quality sounds' },
  'file.share': { label: 'Share by email', icon: 'share', tip: 'Email this table as one file, for the studio PC or a colleague. Keys stay on this computer.', group: 'File', also: 'send mail' },
  'file.export': { label: 'Export', icon: 'save', tip: 'Save this table as one .mrstable file', group: 'File', also: 'mrstable file' },

  // ---- What is on screen (View) ----
  'view.map': { label: 'Map', icon: 'map', tip: 'Show the map only in the middle', group: 'View', also: 'canvas' },
  'view.controller': { label: 'Controller', icon: 'tv', tip: 'Show the controller only in the middle', group: 'View', also: 'canvas' },
  'view.phone': { label: 'Phone', icon: 'phone', tip: 'Show a visitor’s phone beside the map, live. Its settings are on the Phones row.', group: 'View', also: 'mobile phone preview app' },
  'view.both': { label: 'Both', icon: 'grid', tip: 'Show the map and the controller side by side', group: 'View', also: 'canvas' },
  'zoom.fit': { label: 'Fit', icon: 'search', tip: 'Fit the map in the window', group: 'View', also: 'zoom' },
  'zoom.100': { label: '100 %', icon: 'search', tip: 'One pixel here for one on the projector', group: 'View', also: 'zoom actual size' },
  'view.outline': { label: 'Table outline', icon: 'grid', tip: 'Show the table’s edge and its tiles over the map', group: 'View', also: 'tiles seams edge' },
  'window.table': { label: 'Map window', icon: 'table', tip: 'Open the map projected on the table in a window of its own', group: 'View', also: 'open preview' },
  'window.tv': { label: 'Controller window', icon: 'tv', tip: 'Open the screen beside the table in a window of its own', group: 'View', also: 'open' },
  'view.meter': { label: 'Frame meter', icon: 'clock', tip: 'Show frames per second and what each layer costs in a corner of the table and the controller, while they are open. Ctrl+Shift+P shows it on one window.', group: 'View', also: 'fps speed performance slow frames per second' },
  'window.dev': { label: 'Developer', icon: 'code', tip: 'The workbench: map, controls, widget gallery, live values, action log and problems', group: 'View', also: 'open workbench' },

  // ---- Help ----
  'help.tour': { label: 'Tour of the editor', icon: 'pointer', tip: 'A short tour of the window: the ribbon, the list, the map and controller, the Format pane, Present and Help. Its tick box decides whether it opens with the editor.', group: 'Help', also: 'tour introduction start welcome orientation' },
  'help.features': { label: 'Everything on the table', icon: 'layers', tip: 'Every layer, what it shows and where to find it', group: 'Help', also: 'guide features' },
  'help.claude': { label: 'Build with Claude', icon: 'sparkle', tip: 'Make and change tables by talking to Claude: how to connect it, with the command line tool it uses', group: 'Help', also: 'claude ai mcp assistant chat command line tool cli install terminal' },
  'dialog.cli': { label: 'Command line tool…', icon: 'code', tip: 'File › Settings › Command line: install mrstudio, which Claude and terminals use to make and change tables', group: 'Help', also: 'cli install terminal mrstudio claude mcp' },
  'help.troubleshooting': { label: 'When something is wrong', icon: 'alert', tip: 'The usual problems and how to fix them: projection, phones, empty layers, speed, updates', group: 'Help', also: 'troubleshooting' },
  'help.shortcuts': { label: 'Keyboard shortcuts', icon: 'info', tip: 'Every key the editor knows', group: 'Help', also: 'keys' },
  'help.report': { label: 'Report a problem', icon: 'alert', tip: 'Opens a new GitHub issue with the version and this computer filled in. You see it before anything is sent.', group: 'Help', also: 'bug issue feedback' },

  // ---- In the title bar and on the keys ----
  'edit.undo': { label: 'Undo', icon: 'undo', tip: 'Undo the last change', group: 'Edit' },
  'edit.redo': { label: 'Redo', icon: 'redo', tip: 'Redo the change just undone', group: 'Edit' },
  'edit.history': { label: 'History of changes', icon: 'undo', tip: 'Every change made to this table, to go back to', group: 'Edit', also: 'revisions earlier versions' },
  'file.save': { label: 'Save', icon: 'save', tip: 'Make sure every change has reached the table folder. With AutoSave off, keep the table as it is now.', group: 'File' },
  'file.autosave': { label: 'AutoSave on or off', icon: 'save', tip: 'On: every change is saved as you make it. Off: changes wait for Save, and Discard goes back to the saved version.', group: 'File', also: 'auto save autosave word keep revert' },
  'file.discard': { label: 'Discard unsaved changes', icon: 'reset', tip: 'With AutoSave off: put the table back to the version you last saved', group: 'File', also: 'revert undo all go back saved version throw away' },
} as const satisfies Record<string, CommandInfo>;

export type CommandId = keyof typeof COMMANDS;
