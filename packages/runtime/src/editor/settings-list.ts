/**
 * Every setting an author edits, declared once (#392): who it belongs to and its one home
 * (rule 1 of docs/editor-ui.md, "One home per setting"). A field that edits a setting is
 * tagged with `setting(id, home, field)` where it is drawn; test/editor-layout.test.ts reads
 * every such call in the editor and fails when a setting is edited anywhere but its home.
 * This is the task audit of #384, run on every pull request.
 *
 * The new-table guide (wizard.ts) may ask for any of these as it starts a table (rule 9), so
 * its own steps are not placements. Its first step reuses the Table size and place component.
 *
 * Plain data with no page code, so the tests can read it.
 */

/** Where a setting can be edited. */
export type Home =
  /** Design › Table size and place… */
  | 'dialog:place'
  /** Design › Welcome and languages… */
  | 'dialog:welcome'
  /** Design › Controller pages… (#155) */
  | 'dialog:pages'
  /** Present › Screens and calibration… (this computer, #73) */
  | 'dialog:screens'
  /** File › Settings › This computer, the app's own window outside the editor (#393) */
  | 'app:settings'
  /** Design › Palette */
  | 'dialog:palette'
  /** A gallery or toggle on the Design ribbon */
  | 'ribbon:design'
  /** A toggle on the Present ribbon */
  | 'ribbon:present'
  /** The Format pane of a selected layer, map life or item */
  | 'format:layer'
  /** The Button section of a layer's Format pane */
  | 'format:button'
  /** The Format pane of a selected set, reveal or slideshow */
  | 'format:group'
  /** The strip at the top of the Format pane of something inside a group, Base or At rest */
  | 'format:place'
  /** The eye on a row of the left list */
  | 'list:eye'
  /** A row selected in the left list, moved with Move up and Move down */
  | 'list:move';

export type Owner = 'table' | 'layer' | 'group' | 'place' | 'button' | 'computer';

export interface SettingInfo {
  label: string;
  owner: Owner;
  home: Home;
}

export const SETTINGS = {
  'table.name': { label: 'Name of the table', owner: 'table', home: 'dialog:place' },
  'table.place': { label: 'Where the table is, its ground and its turn', owner: 'table', home: 'dialog:place' },
  'table.size': { label: 'Size of the physical table and its tiles', owner: 'table', home: 'dialog:place' },
  'table.timezone': { label: 'Time zone', owner: 'table', home: 'dialog:place' },
  'table.front': { label: 'Side visitors stand at', owner: 'table', home: 'dialog:place' },
  'table.ribbons': { label: 'Ribbons beside the model', owner: 'table', home: 'dialog:place' },
  'table.glow': { label: 'Ambient glow around the model', owner: 'table', home: 'dialog:place' },
  'table.intro': { label: 'How the table opens', owner: 'table', home: 'dialog:place' },
  'table.intro_sound': { label: 'Opening music', owner: 'table', home: 'dialog:place' },
  'table.intro_length': { label: 'Opening length', owner: 'table', home: 'dialog:place' },
  'controller.title': { label: 'Controller title', owner: 'table', home: 'dialog:welcome' },
  'controller.welcome': { label: 'Welcome line', owner: 'table', home: 'dialog:welcome' },
  'controller.logo': { label: 'Logo', owner: 'table', home: 'dialog:welcome' },
  'controller.idle': { label: 'Back home after', owner: 'table', home: 'dialog:welcome' },
  'controller.loop': { label: 'Welcome loop', owner: 'table', home: 'dialog:welcome' },
  'controller.phones': { label: 'Phones can switch layers', owner: 'table', home: 'dialog:welcome' },
  'controller.two': { label: 'Two layers at once', owner: 'table', home: 'dialog:welcome' },
  'controller.how': { label: 'Show how each layer works when it opens', owner: 'table', home: 'ribbon:present' },
  'controller.about': { label: 'The table’s About page on the controller', owner: 'table', home: 'dialog:welcome' },
  'controller.credits': { label: 'Who made the table (credits)', owner: 'table', home: 'dialog:welcome' },
  'controller.languages': { label: 'Languages for visitors', owner: 'table', home: 'dialog:welcome' },
  'controller.translations': { label: 'The table’s words in Swedish', owner: 'table', home: 'dialog:welcome' },
  'controller.pages': { label: 'Hand-made controller pages', owner: 'table', home: 'dialog:pages' },
  'controller.rotate': { label: 'Time each controller page shows', owner: 'table', home: 'dialog:pages' },
  'controller.follows': { label: 'When a controller page comes up', owner: 'table', home: 'dialog:pages' },
  'controller.artwork': { label: 'Artwork behind a controller page', owner: 'table', home: 'dialog:pages' },
  'controller.panel.tone': { label: 'A controller panel’s colour (by rule)', owner: 'table', home: 'dialog:pages' },
  'controller.panel.show': { label: 'Show a controller panel only when', owner: 'table', home: 'dialog:pages' },
  'controller.panel.empty': { label: 'Hide a controller panel when empty', owner: 'table', home: 'dialog:pages' },
  'controller.panel.link': { label: 'A controller panel linked with the table', owner: 'table', home: 'dialog:pages' },
  'controller.theme': { label: 'Controller theme', owner: 'table', home: 'ribbon:design' },
  'controller.buttons': { label: 'Button style', owner: 'table', home: 'ribbon:design' },
  'table.palette': { label: 'Palette', owner: 'table', home: 'dialog:palette' },
  'place.on': { label: 'On or off where it sits (saved)', owner: 'place', home: 'list:eye' },
  'place.order': { label: 'Drawing, slide and button order', owner: 'place', home: 'list:move' },
  'place.settings': { label: 'Settings of the place: a slide’s time and transition, a supporting layer’s opacity, volume', owner: 'place', home: 'format:place' },
  'layer.settings': { label: 'A layer’s own settings', owner: 'layer', home: 'format:layer' },
  'group.settings': { label: 'A slideshow’s timing and transitions, a reveal’s line or glass', owner: 'group', home: 'format:group' },
  'group.card': { label: 'A group’s name, description and icon', owner: 'group', home: 'format:group' },
  'button.words': { label: 'A button’s name, description and group', owner: 'button', home: 'format:button' },
  'button.icon': { label: 'A button’s icon', owner: 'button', home: 'format:button' },
  'button.credit': { label: 'A layer’s credit line on the controller', owner: 'button', home: 'format:button' },
  'button.info': { label: 'How this works: what visitors read about a layer', owner: 'button', home: 'format:button' },
  'button.legend': { label: 'How a layer’s legend shows on the controller', owner: 'button', home: 'format:button' },
  'button.side': { label: 'A button’s side of the controller', owner: 'button', home: 'format:button' },
  'computer.screens': { label: 'Which screen shows what', owner: 'computer', home: 'app:settings' },
  'computer.calibration': { label: 'Projector calibration', owner: 'computer', home: 'dialog:screens' },
  'computer.colour': { label: 'Colour of each display', owner: 'computer', home: 'app:settings' },
  'computer.quality': { label: 'Drawing quality', owner: 'computer', home: 'dialog:screens' },
  'table.sounds': { label: 'Interface sounds on the table', owner: 'table', home: 'dialog:screens' },
} as const satisfies Record<string, SettingInfo>;

export type SettingId = keyof typeof SETTINGS;

/**
 * Marks `field` as where `id` is edited. `home` must be the setting's home: the type says so,
 * and the test reads these calls to check that no setting has a second editable copy.
 */
export function setting<T extends HTMLElement, S extends SettingId>(id: S, home: (typeof SETTINGS)[S]['home'], field: T): T {
  field.dataset.setting = id;
  field.dataset.home = home;
  return field;
}
