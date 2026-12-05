/**
 * The editor's layout as data (#392): which tabs the ribbon has, which groups each tab holds
 * and which commands sit in each group. The commands themselves are declared once, in
 * commands-list.ts, and the editor gives each one its action. Moving a command to another tab,
 * or trying a different UI philosophy, is an edit of this file, not of the editor.
 *
 * This file is plain data with no page code, so the tests can read it (test/editor-layout.test.ts).
 * The layout today is the PowerPoint shell agreed in docs/editor-ui.md (#382).
 */
import type { CommandId } from './commands-list.ts';

/** A piece of a ribbon group the editor draws itself: a gallery or a list that changes with the table. */
export type WidgetId = 'themes' | 'table.styles' | 'table.variants' | 'help.guides' | 'help.news' | 'help.diagnostics';

/** One thing in a group: a command, large (icon over its name) or small (three to a column), or a widget. */
export type LayoutItem = CommandId | { command: CommandId; large?: boolean } | { widget: WidgetId };

export interface LayoutGroup {
  name: string;
  items: LayoutItem[];
  /** Stays in full when the window is narrow; other groups fold first (#66). */
  keep?: boolean;
}

export interface LayoutTab {
  id: string;
  label: string;
  tip: string;
  groups: LayoutGroup[];
}

const large = (command: CommandId): LayoutItem => ({ command, large: true });

/**
 * The PowerPoint shell (docs/editor-ui.md, "The ribbon"). Tabs hold commands only: opening one
 * never changes the canvas, the list, the selection or the map (rule 3).
 */
export const RIBBON: LayoutTab[] = [
  {
    id: 'home',
    label: 'Home',
    tip: 'Work on what is picked: arrange it into sets, reveals and slideshows, move it, label it, duplicate or delete it',
    groups: [
      // Adding is Insert's (rule 10, #460): Home works on what is already there.
      // The format painter (Office's Clipboard group): one look carried onto many layers.
      { name: 'Clipboard', items: ['look.copy', 'look.paste'] },
      { name: 'Selection', items: ['layer.duplicate', 'layer.remove', 'layer.rename', 'place.up', 'place.down', 'layer.reset'], keep: true },
      { name: 'Arrange', items: [large('group.arrange'), 'group.set', 'group.reveal', 'group.slideshow', 'group.ungroup', 'group.change', 'group.use', 'group.separate'], keep: true },
      { name: 'Organise', items: ['label.set', 'layer.lock', 'place.toggle'] },
      { name: 'Find', items: [large('commands.search')] },
    ],
  },
  {
    id: 'insert',
    label: 'Insert',
    tip: 'Make a layer: from data in the library, or from a question such as where the sun falls',
    groups: [
      // The one way to make a layer (docs/authoring-model.md, "The verbs"); data comes in on the Data tab.
      { name: 'Layers', items: [large('layer.new')], keep: true },
      { name: 'Draw elsewhere', items: [large('dialog.starter')] },
    ],
  },
  {
    id: 'data',
    label: 'Data',
    tip: 'The table’s library: bring data in, see which known data the table has, keep it up to date, and the sources and keys',
    groups: [
      // Bringing data in fills the library and never makes a layer (#1027).
      { name: 'Add', items: [large('data.add'), 'data.feed', 'data.open', 'dialog.model'], keep: true },
      { name: 'Known data', items: ['known.buildings', 'known.terrain', 'known.trees', 'known.streets', 'known.walkways'] },
      { name: 'Keep up to date', items: ['data.refresh', 'dialog.kept'] },
      { name: 'Sources', items: [large('dialog.sources')] },
    ],
  },
  {
    id: 'design',
    label: 'Design',
    tip: 'The table style every look follows, how the controller looks, and the table’s place, room, opening, sound and welcome',
    groups: [
      // Themes and Variants, as PowerPoint's Design tab: a style, then its lines, glow, backdrop and pace.
      { name: 'Table styles', items: [{ widget: 'table.styles' }], keep: true },
      { name: 'Variants', items: [{ widget: 'table.variants' }, 'map.palette'], keep: true },
      { name: 'Controller theme', items: [{ widget: 'themes' }] },
      { name: 'Controller', items: ['buttons.icons', 'buttons.labelled', 'dialog.pages'] },
      { name: 'Map', items: [large('map.basemap')] },
      { name: 'Table', items: ['table.place', 'table.room', 'table.opening', 'table.sound', 'dialog.welcome', 'dialog.starters'], keep: true },
    ],
  },
  {
    id: 'present',
    label: 'Present',
    tip: 'Check the table, rehearse it here, present it, set up the screens and send it',
    groups: [
      { name: 'Check', items: [large('present.check')] },
      { name: 'Start', items: [large('present.rehearse'), large('present.start')], keep: true },
      // Running a session (#839, #847): recording, the phones and the guide's phone, while the table is shown.
      { name: 'Session', items: [large('present.record'), 'present.chapter', large('dialog.phones'), 'present.pause', 'present.how', 'dialog.guide'] },
      { name: 'Set up', items: [large('present.calibrate'), 'dialog.computer', 'dialog.screens', large('present.operator')] },
      { name: 'Send', items: ['file.share', 'file.export'] },
    ],
  },
  {
    id: 'view',
    label: 'View',
    tip: 'Map, controller or both in the middle, the zoom and windows',
    groups: [
      { name: 'Show', items: ['view.map', 'view.controller', 'view.both', 'view.phone'] },
      { name: 'Zoom', items: ['zoom.fit', 'zoom.100', 'view.outline'] },
      { name: 'Open in a window', items: ['window.table', 'window.tv', 'window.dev'] },
    ],
  },
  {
    id: 'help',
    label: 'Help',
    tip: 'Every feature and step-by-step guides, in a window of their own',
    groups: [
      { name: 'Start', items: [large('help.tour')] },
      { name: 'Guide', items: [{ widget: 'help.guides' }] },
      { name: 'Features', items: [large('help.features')] },
      { name: 'Problems', items: [large('help.troubleshooting'), { widget: 'help.diagnostics' }] },
      { name: 'Keys and feedback', items: ['commands.search', 'help.shortcuts', 'help.report'] },
      { name: 'What’s new', items: [{ widget: 'help.news' }] },
    ],
  },
];

/** The tab the editor opens on. */
export const FIRST_TAB = RIBBON[0]!.id;

/** The command an item names, if it names one. */
export function commandOf(item: LayoutItem): CommandId | null {
  if (typeof item === 'string') return item;
  return 'command' in item ? item.command : null;
}
