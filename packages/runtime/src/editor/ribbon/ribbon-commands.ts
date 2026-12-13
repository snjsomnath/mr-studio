// The editor's ribbon as drawn, and what its commands do (#392, #540): the facts each command reads,
// the handlers, the help, theme and diagnostics tools. The commands and layout themselves are data in
// commands.ts, layout.ts and ribbon-layout.ts. Moved from editor.ts as functions of the one editor state.
import { el, visibleControls } from '../../controller/controls.ts';
import { datasetShapes, paletteDialog } from '../builder/builder.ts';
import { copyLook, hasLook, pasteLook } from '../format/many.ts';
import { paletteTheme, paletteThemeChoice } from '../palette-theme.ts';
import { keys as shortcut, mac } from './file-menu.ts';
import { RIBBON } from './layout.ts';
import type { WidgetId } from './layout.ts';
import { columns, drawTab } from './ribbon-layout.ts';
import type { CommandHandlers } from './ribbon-layout.ts';
import { setting } from '../settings-list.ts';
import { styleGallery, styleVariants } from '../table-styles.ts';
import { runTour } from '../setup/tour.ts';
import { START, chosenTheme, themeChoice, themeSwatch } from '../setup/wizard.ts';
import { THEMES } from '@mrstudio/dashboard';
import { resetLayer } from '../format/layer.ts';
import { tableTab } from '../format/table.ts';
import type { TableTab } from '../format/table.ts';
import { eye } from '../tree/arrange.ts';
import type { MenuItem } from '../tree/tree-tools.ts';
import { contextMenu } from '../tree/tree-tools.ts';
import type { Editor } from '../editor.ts';
import { shell, desktop, openView, openHelp, button } from '../editor.ts';
import { ask, askText, openDialog, setPhone } from '../dialogs.ts';
import { fileAction, menuAction } from './file-keys.ts';
import { showChecks } from '../ready-checks.ts';
import { addData, bringIn, keptDialog, newLayer, quickAdd, refreshFeeds } from '../data/adding.ts';
import { targetFor } from '../data/importer.ts';
import { openWizard, closeWizard } from '../setup/setup-guide.ts';

/** What the commands share: shortcuts, the tree's verbs, menus under a ribbon button, and the handlers several commands are made from. */
type CommandKit = ReturnType<typeof commandKit>;

function commandKit(ed: Editor) {
  const k = (key: string, shift = false) => shortcut(key, shift);
  const none = 'Pick something in the Table tab first';
  const app = 'This needs the MR Studio app';
  const tree = () => ed.panel.tree;
  const verb = (key: string) => tree().verbs()[key]!;
  /** A command of the tree: greyed with its reason, run through the tree so reuse asks first. */
  const fromTree = (key: string, structural = false) => ({
    disabled: () => verb(key).why || undefined,
    tip: () => verb(key).hint,
    run: () => {
      const v = verb(key);
      const picked = tree().picked[0];
      return void tree().run(v.request, structural && picked ? tree().parentOf(picked) : null);
    },
  });
  /** A menu under the ribbon button that opened it. */
  const menuAt = (command: string, entries: MenuItem[], label: string) => {
    const anchor = ed.ribbon.querySelector<HTMLElement>(`[data-command="${command}"]`)?.getBoundingClientRect();
    contextMenu(entries.length ? entries : [{ label: 'Nothing fits here', disabled: true, run: () => {} }], { x: anchor?.left ?? 200, y: (anchor?.bottom ?? 120) + 2 }, ed.shell, label);
  };
  const one = () => (tree().picked.length === 1 ? tree().picked[0]! : null);
  const picking = () => (tree().picked.length ? undefined : none);
  const basemap = (): string | undefined => ed.instances().find((i) => i.manifest.id === 'basemap')?.id;
  const view = (v: 'map' | 'controller' | 'both') => ({ pressed: () => ed.canvasTools.shown === v, run: () => menuAction(ed, `view-${v}`) });
  const style = (value: 'icons' | 'labelled') => ({
    pressed: () => (ed.store.state.site.tv?.rail_style ?? 'icons') === value,
    run: () => void ed.send('site.tv', { tv: { rail_style: value === 'icons' ? null : value } }),
  });
  /** One of the table's own tabs: picks the table's row at that tab, pressed while it is open there. */
  const table = (tab: TableTab) => ({
    pressed: () => ed.context.kind === 'table' && tableTab() === tab,
    run: () => ed.openTable(tab),
  });
  /** A kind of known data: pressed when the table has it; opens Add data for that kind (as another version when it has it). */
  const known = (dataset: string) => ({
    pressed: () => dataset in (ed.store.state.site.data ?? {}),
    tip: () => {
      const name = targetFor(dataset)?.name ?? dataset;
      const path = ed.store.state.site.data?.[dataset];
      return path ? `${name} is in the library (${path.split('/').pop()}). Click to replace it or add another version.` : `${name} is not in the library yet. Click to bring a file in or fetch it from open data.`;
    },
    run: () => bringIn(ed, dataset),
  });
  return { k, none, app, tree, verb, fromTree, menuAt, one, picking, basemap, view, style, table, known };
}

/** Layers and the tree: new, quick add, groups, places, labels and looks. */
function layerCommands(ed: Editor, kit: CommandKit) {
  const { k, tree, verb, fromTree, menuAt, one, picking } = kit;
  return {
    'layer.new': { run: () => newLayer(ed) },
    'quick.data': { run: () => menuAt('quick.data', quickAdd(ed, 'data'), 'Your data') },
    'quick.question': { run: () => menuAt('quick.question', quickAdd(ed, 'question'), 'Question') },
    'quick.life': { run: () => menuAt('quick.life', quickAdd(ed, 'life'), 'Map life') },
    'quick.visitors': { run: () => menuAt('quick.visitors', quickAdd(ed, 'visitors'), 'For visitors') },
    'look.copy': {
      keys: k('C', true),
      disabled: () => (one()?.kind === 'layer' ? undefined : 'Pick one layer'),
      run: () => {
        const row = one();
        if (row) ed.history.notify(copyLook(ed, row.ref), 'Pick the layers to give it, then Paste look.');
      },
    },
    'look.paste': {
      keys: k('V', true),
      disabled: () => (!hasLook() ? 'Copy a layer’s look first' : tree().picked.some((r) => r.kind === 'layer') ? undefined : 'Pick the layers to give the look'),
      run: async () => {
        const ids = tree().picked.filter((r) => r.kind === 'layer').map((r) => r.ref);
        const read = async (data: string) => {
          const shapes = await datasetShapes(ed.store, data);
          const props = shapes ? [...shapes.areas, ...shapes.paths, ...shapes.spots].slice(0, 200).map((x) => x.properties ?? {}) : [];
          return [...new Set(props.flatMap((p) => Object.keys(p)))];
        };
        ed.history.notify(await pasteLook(ed, ids, read));
      },
    },
    'layer.duplicate': { keys: k('D'), disabled: picking, run: () => tree().duplicatePicked() },
    'layer.remove': { keys: mac ? '⌫' : 'Del', disabled: picking, run: () => tree().deletePicked() },
    'layer.rename': {
      keys: 'F2',
      disabled: () => (one() ? undefined : 'Pick one layer or group'),
      run: () => {
        const row = one();
        if (row) tree().rename(row);
      },
    },
    'place.up': fromTree('up', true),
    'place.down': fromTree('down', true),
    'layer.reset': {
      disabled: () => {
        const id = ed.target();
        const manifest = id ? ed.store.manifest(ed.store.state.layers[id]?.layer ?? '') : undefined;
        if (!manifest) return 'Pick a layer first';
        const settable = visibleControls(manifest.controls).filter((c) => 'default' in c);
        if (!settable.length) return 'This has no settings to reset';
        // Greyed while every setting already has its own value (#1082: it was always on).
        const params = ed.store.state.layers[id!]?.params ?? {};
        const same = (c: (typeof settable)[number]) => !(c.id in params) || JSON.stringify(params[c.id]) === JSON.stringify((c as { default?: unknown }).default);
        return settable.every(same) ? 'Every setting already has its own value' : undefined;
      },
      run: () => withSelected(ed, undefined, (id) => resetLayer(ed, id)),
    },
    'group.arrange': { disabled: () => verb('arrange').why || undefined, label: () => verb('arrange').label, run: () => tree().group(verb('arrange')) },
    'group.set': { keys: k('G'), disabled: () => verb('set').why || undefined, run: () => tree().group(verb('set')) },
    'group.reveal': { disabled: () => verb('reveal').why || undefined, run: () => tree().group(verb('reveal')) },
    'group.slideshow': { disabled: () => verb('slideshow').why || undefined, run: () => tree().group(verb('slideshow')) },
    'group.ungroup': { keys: k('G', true), disabled: () => verb('ungroup').why || undefined, run: () => void tree().run(verb('ungroup').request, one()) },
    'group.change': {
      disabled: () => (one() && one()!.kind !== 'layer' ? undefined : 'Pick one group'),
      run: () =>
        menuAt(
          'group.change',
          tree().lists().change.map((v) => ({ label: v.label, icon: 'reset', disabled: Boolean(v.why), run: () => void tree().run(v.request, one()) })),
          'Change to',
        ),
    },
    'group.use': {
      disabled: () => (!one() ? 'Pick one layer or group' : tree().lists().use.some((v) => !v.why) ? undefined : 'No group can take it: make a set, a reveal or a slideshow first'),
      run: () => menuAt('group.use', tree().lists().use.map((v) => ({ label: v.label, icon: 'plus', disabled: Boolean(v.why), run: () => void tree().run(v.request) })), 'Use in'),
    },
    'group.separate': fromTree('separate'),
    'label.set': {
      disabled: () => (tree().picked.length && tree().picked.every((r) => r.at.in === 'top') ? undefined : 'Pick buttons of the controller (the Left and Right rails)'),
      run: () => {
        const rows = tree().picked.filter((r) => r.at.in === 'top');
        const put = (labels: string[]) => rows.forEach((r) => void ed.send('place.set', { at: r.at, patch: { labels } }));
        const names = (ed.store.state.labels ?? []).map((l) => l.name);
        menuAt(
          'label.set',
          [
            ...names.map((name) => ({ label: name, icon: rows.every((r) => r.labels.includes(name)) ? 'check' : 'bookmark', run: () => put([name]) })),
            ...(names.length ? ['line' as const] : []),
            {
              label: 'New label…',
              icon: 'plus',
              run: () => void askText(ed, 'New label', 'A heading the buttons sit under on the controller, such as Simulations or Stories.', 'Simulations').then((name) => name && put([name])),
            },
            { label: 'No label', icon: 'close', run: () => put([]) },
          ],
          'Label',
        );
      },
    },
    'layer.lock': {
      disabled: picking,
      label: () => (tree().picked.length && tree().picked.every((r) => tree().isLocked(r.ref)) ? 'Unlock' : 'Lock'),
      run: () => tree().lock(tree().picked),
    },
    'place.toggle': {
      disabled: picking,
      label: () => (tree().picked.length && tree().picked.every((r) => r.off) ? 'Turn on' : 'Turn off'),
      icon: () => (tree().picked.length && tree().picked.every((r) => r.off) ? 'eye' : 'eye-off'),
      run: async () => {
        const rows = tree().picked;
        const off = !rows.every((r) => r.off);
        for (const row of rows) if (row.off !== off) await tree().run(eye(row));
      },
    },
    'commands.search': { keys: k('K'), run: () => menuAction(ed, 'commands') },
  } satisfies Partial<CommandHandlers>;
}

/** The library and the table's own settings: data, known data, the map, sources, the starter tables, the buttons. */
function tableCommands(ed: Editor, kit: CommandKit) {
  const { k, app, basemap, style, table, known } = kit;
  return {
    // The library (Data tab, #1031): bringing data in never makes a layer.
    'data.add': { run: () => addData(ed) },
    'data.feed': { run: () => addData(ed, { tab: 'web' }) },
    'data.open': { run: () => openDialog(ed, 'open-data') },
    'dialog.model': { run: () => openDialog(ed, 'model') },
    'known.buildings': known('buildings'),
    'known.terrain': known('terrain'),
    'known.trees': known('trees'),
    'known.streets': known('streets'),
    'known.walkways': known('walkways'),
    'data.refresh': {
      disabled: () => (Object.keys(ed.store.state.site.feeds ?? {}).length ? undefined : 'This table has no data from a web address yet'),
      run: () => void refreshFeeds(ed),
    },
    'dialog.kept': { run: () => void keptDialog(ed) },
    // Sources and keys belong to this computer, in the app's Sources window (#41), one click from the ribbon.
    'dialog.sources': { disabled: () => (desktop() ? undefined : app), run: () => void desktop()?.('open_sources').catch(() => {}) },
    'buttons.icons': style('icons'),
    'buttons.labelled': style('labelled'),
    'map.basemap': {
      disabled: () => (basemap() ? undefined : 'This table has no base map. Insert › New layer › Map life adds one.'),
      run: () => {
        const id = basemap();
        if (!id) return;
        if (ed.wizard) closeWizard(ed);
        ed.panel.tree.pick(id);
      },
    },
    'map.palette': { run: () => paletteDialog(ed.builderHost(), ed.shell) },
    'table.place': table('place'),
    'table.room': table('room'),
    'table.opening': table('opening'),
    'table.sound': table('sound'),
    'dialog.welcome': { run: () => openDialog(ed, 'welcome') },
    'dialog.pages': { run: () => openDialog(ed, 'pages') },
    // The starter tables have a home outside the guide (#469): the guide opens at Start from….
    'dialog.starters': { run: () => (ed.wizard ? undefined : openWizard(ed, false, START)) },
    'present.check': { run: () => showChecks(ed) },
    'present.rehearse': {
      label: () => (ed.rehearsal.on ? 'Finish rehearsal' : 'Rehearse'),
      icon: () => (ed.rehearsal.on ? 'check' : 'people'),
      pressed: () => ed.rehearsal.on,
      tip: () => (ed.rehearsal.on ? 'Put every layer back as it was (Esc)' : undefined),
      run: () => (ed.rehearsal.on ? void ed.rehearsal.finish() : ed.rehearsal.start()),
    },
    'present.start': {
      keys: k('Enter'),
      label: () => (ed.presenting ? 'Stop presenting' : 'Present'),
      icon: () => (ed.presenting ? 'stop' : 'tv'),
      pressed: () => ed.presenting,
      run: () => ed.presentButton.click(),
    },
  } satisfies Partial<CommandHandlers>;
}

/** Presenting and the app around it: record, phones, calibrate, what the editor shows, edit, file, windows, help. */
function appCommands(ed: Editor, kit: CommandKit) {
  const { k, app, view } = kit;
  return {
    // Record this session (#839): the form, the time, chapters and the wrap-up are in its dialog.
    'present.record': {
      label: () => (ed.store.state.session.recording ? 'Recording' : 'Record'),
      pressed: () => Boolean(ed.store.state.session.recording),
      tip: () => (ed.store.state.session.recording ? 'A recording runs: its time, chapters and Stop' : undefined),
      disabled: () => (ed.store.state.session.playback ? 'This is a recorded session, played back' : undefined),
      run: () => openDialog(ed, 'record'),
    },
    // The phones at the table and the guide's phone (#847), beside Record.
    'dialog.phones': { run: () => openDialog(ed, 'phones') },
    'present.pause': {
      // Its words say the state, not only a faint highlight (#1082).
      label: () => (ed.store.state.session.phones_paused === true ? 'Phones paused' : 'Pause phones'),
      icon: () => (ed.store.state.session.phones_paused === true ? 'play' : 'pause'),
      pressed: () => ed.store.state.session.phones_paused === true,
      tip: () => (ed.store.state.session.phones_paused ? 'The phones look but change nothing. Press to let them change the table again.' : undefined),
      run: () => void ed.connection.request('phones.pause', { paused: ed.store.state.session.phones_paused !== true }).catch(() => {}),
    },
    // Show how it works on opening (#1023): a table setting, on unless switched off.
    'present.how': {
      pressed: () => ed.store.state.site.tv?.show_how !== false,
      run: () => void ed.send('site.tv', { tv: { show_how: ed.store.state.site.tv?.show_how === false ? null : false } }),
    },
    'dialog.guide': { run: () => openDialog(ed, 'guide') },
    'present.chapter': {
      disabled: () => (ed.store.state.session.recording ? undefined : 'Starts when a recording runs'),
      run: () => void ed.connection.request('recording.chapter', {}).catch(() => {}),
    },
    // Calibrate in one click (#935): it presents first when the map is not on the projector yet.
    'present.calibrate': {
      label: () => (ed.displayTab.isCalibrating ? 'Stop calibrating' : 'Calibrate'),
      pressed: () => ed.displayTab.isCalibrating,
      run: () => ed.displayTab.quickCalibrate(document.querySelector<HTMLElement>('[data-command="present.calibrate"]')),
    },
    // This computer's screens and colour have one home, the app's Settings window (#393): straight there, no dialog between (#935).
    'dialog.computer': { disabled: () => (shell() ? undefined : app), run: () => void desktop()?.('open_settings', { page: 'setup' }).catch(() => {}) },
    // In the app the dialog keeps what belongs to the table here: its quality and its sounds.
    'dialog.screens': {
      label: () => (desktop() ? 'Quality and sounds…' : 'Screens and calibration…'),
      // In the app the screens and calibration are elsewhere: the tooltip said they were here (#1082).
      tip: () => (desktop() ? 'How finely this table is drawn, and its sounds. Screens and calibration are in Screens and colour… and Calibrate.' : undefined),
      run: () => openDialog(ed, 'screens'),
    },
    // Operator mode (#394): the app's own window takes over from this editor until the PIN is given.
    // It takes the editor away until the PIN is given, so it asks first (#1082).
    'present.operator': {
      disabled: () => (shell() ? undefined : app),
      run: async () => {
        // What brings the editor back depends on whether a PIN is set (#1082: it named a PIN there was not).
        const pin = await shell()?.('operator_state')
          .then((s) => (s as { pin_set?: boolean }).pin_set)
          .catch(() => undefined);
        const back =
          pin === false
            ? 'No operator PIN is set yet, so anyone can leave it from the operator window. Set a PIN there to lock it.'
            : 'Only the operator PIN brings the editor back.';
        const go = await ask(ed, 'Operator mode', `The editor closes and the operator window takes over: it starts and stops the show. ${back} Start operator mode?`, [
          { id: 'go', label: 'Start operator mode', primary: true },
          { id: 'cancel', label: 'Cancel' },
        ]);
        if (go === 'go') await shell()?.('open_operator').catch(() => {});
      },
    },
    'file.share': { disabled: () => (shell() ? undefined : app), run: () => fileAction(ed, 'share') },
    'file.export': { disabled: () => (shell() ? undefined : app), run: () => fileAction(ed, 'export') },
    'dialog.starter': { run: () => fileAction(ed, 'starter') },
    'view.map': view('map'),
    'view.controller': view('controller'),
    'view.both': view('both'),
    'view.phone': { pressed: () => ed.phoneShown, run: () => setPhone(ed, !ed.phoneShown) },
    'zoom.fit': { keys: k('0'), run: () => menuAction(ed, 'zoom-fit') },
    'zoom.100': { keys: k('1'), run: () => menuAction(ed, 'zoom-100') },
    'view.outline': { pressed: () => ed.canvasTools.outlined, run: () => menuAction(ed, 'outline') },
    'window.table': { run: () => openView('table') },
    'window.tv': { run: () => openView('tv') },
    'window.dev': { run: () => openView('dev') },
    // The frame meter on the table and controller for this session (#262). It draws there, not
    // in the editor, so turning it on says where to look (#1082).
    'view.meter': {
      pressed: () => ed.store.state.session.performance === true,
      run: () => {
        const on = ed.store.state.session.performance !== true;
        void ed.connection.request('session.performance', { on }).catch(() => {});
        if (on) ed.history.notify('Frame meter on', 'It shows in a corner of the table and the controller while they are open (View › Map window, or Present).');
      },
    },
    'help.tour': { run: () => void runTour(ed.shell) },
    'help.features': { run: () => openHelp('features') },
    'help.claude': { run: () => openHelp('build-with-claude') },
    // The tool Claude and terminals use, which was only in the Mac app menu (#1084).
    'dialog.cli': { disabled: () => (shell() ? undefined : app), run: () => void desktop()?.('open_settings', { page: 'cli' }).catch(() => {}) },
    'help.troubleshooting': { run: () => openHelp('troubleshooting') },
    'help.shortcuts': { keys: k('/'), run: () => menuAction(ed, 'shortcuts') },
    'help.report': { run: () => menuAction(ed, 'report') },
    'edit.undo': { keys: k('Z'), run: () => void ed.history.step('undo') },
    'edit.redo': { keys: mac ? k('Z', true) : 'Ctrl+Y', run: () => void ed.history.step('redo') },
    'edit.history': { run: () => ed.history.toggle(ed.saved) },
    'file.save': { keys: k('S'), run: () => fileAction(ed, 'save') },
    'file.autosave': { run: () => fileAction(ed, 'autosave') },
    'file.discard': { run: () => fileAction(ed, 'discard') },
  } satisfies Partial<CommandHandlers>;
}

/** What each command in commands-list.ts does and when it is greyed out. TypeScript checks none is missing. */
export function commandHandlers(ed: Editor): CommandHandlers {
  const kit = commandKit(ed);
  return { ...layerCommands(ed, kit), ...tableCommands(ed, kit), ...appCommands(ed, kit) };
}

/** Runs `act` on `target`, or on the selection. */
export function withSelected(ed: Editor, target: string | undefined, act: (id: string) => unknown): void | Promise<void> {
  const id = target ?? (ed.wizard ? null : ed.target());
  if (!id) return;
  const result = act(id);
  if (result instanceof Promise) return result.then(() => {});
}

/** The parts of the ribbon the editor draws itself, named by the layout file. */
export function widgets(ed: Editor): Record<WidgetId, () => HTMLElement[]> {
  return {
    themes: () => [themeGallery(ed)],
    'table.styles': () => [styleGallery(ed)],
    'table.variants': () => {
      // Two by two, so the four read as one set beside Colours.
      const grid = el('div', 'ed-variants');
      grid.append(...styleVariants(ed));
      return [grid];
    },
    'help.guides': () => {
      // Build with Claude has its own button (Help › Claude).
      const guides = help(ed).filter((p) => p.kind === 'guide' && p.id !== 'build-with-claude');
      const open = helpTool(ed, 'Open the guide', 'info', guides[0]?.id ?? '', 'Every feature and step-by-step guides, in a window of their own', true);
      // The pages as one menu, not five columns of small buttons that tipped the tab over (#1084).
      const pages = button('ed-tool', 'Guide pages', 'route', 16);
      pages.dataset.command = 'help.pages';
      pages.title = 'Every page of the guide, step by step';
      pages.addEventListener('click', () => {
        const box = pages.getBoundingClientRect();
        contextMenu(
          guides.map((g) => ({ label: g.title, icon: 'route', run: () => openHelp(g.id) })),
          { x: box.left, y: box.bottom + 2 },
          ed.shell,
          'Guide pages',
        );
      });
      return [open, pages];
    },
    'help.diagnostics': () => columns(diagnosticsTools(ed)),
    'help.news': () => {
      const latest = help(ed).find((p) => p.kind === 'release');
      return [helpTool(ed, latest ? latest.title.replace('MR Studio ', 'Version ') : 'What’s new', 'sparkle', latest?.id ?? 'features', 'What the newest versions brought', true)];
    },
  };
}

/** The guides, from help.json (#271), fetched the first time they are needed. */
export function help(ed: Editor): { id: string; kind: string; title: string; summary: string }[] {
  if (!ed.helpPages) {
    ed.helpPages = [];
    fetch('/help.json')
      .then((r) => r.json())
      .then((help: { pages: { id: string; kind: string; title: string; summary: string }[] }) => {
        ed.helpPages = help.pages;
        if (ed.ribbonTab === 'help') renderRibbon(ed, ed.instances());
      })
      .catch(() => {});
  }
  return ed.helpPages;
}

export function helpTool(ed: Editor, label: string, iconName: string, page: string, tip: string, large = false): HTMLButtonElement {
  const node = button(large ? 'ed-tool is-large' : 'ed-tool', label, iconName, large ? 20 : 16);
  node.title = tip;
  node.addEventListener('click', () => openHelp(page));
  return node;
}

/** The controller's theme as a gallery, as PowerPoint's Design tab has: the one home of the theme (#382). */
export function themeGallery(ed: Editor): HTMLElement {
  const chosen = chosenTheme(ed.store.state.site.tv);
  const gallery = setting('controller.theme', 'ribbon:design', el('div', 'ed-themes'));
  gallery.setAttribute('role', 'radiogroup');
  gallery.ariaLabel = 'Controller theme';
  const card = (id: string, name: string, title: string, swatch: HTMLElement, pick: () => void): HTMLElement => {
    const node = el('button', 'ed-theme');
    node.type = 'button';
    node.dataset.theme = id;
    node.setAttribute('role', 'radio');
    node.setAttribute('aria-checked', String(chosen === id));
    node.title = title;
    node.append(swatch, el('span', undefined, name));
    node.addEventListener('click', pick);
    return node;
  };
  // The table's palette as a theme (#93): the controller in the map's own colours.
  const own = paletteTheme(ed.store.state.site.palette);
  gallery.append(card(own.id, own.name, `${own.name}: ${own.description} It follows the palette when the palette changes.`, themeSwatch(own), () => void ed.send('site.tv', paletteThemeChoice(ed.store.state.site.palette))));
  THEMES.forEach((theme, index) => gallery.append(card(theme.id, theme.name, `${theme.name}: ${theme.description}`, themeSwatch(theme), () => void ed.send('site.tv', themeChoice(index)))));
  return gallery;
}

/**
 * The ribbon: the open tab of the layout file, drawn from the commands (#392). It is the same
 * whatever is selected (#182): a command that does not apply right now is greyed out with the
 * reason, never taken away.
 */
export function renderRibbon(ed: Editor, _instances?: unknown): void {
  const tab = RIBBON.find((t) => t.id === ed.ribbonTab) ?? RIBBON[0]!;
  const groups = drawTab(tab, ed.handlers, widgets(ed));
  // The button style is a setting of the table, edited only here (docs/editor-ui.md).
  const buttons = groups.find((g) => g.dataset.group === 'Controller');
  if (buttons) setting('controller.buttons', 'ribbon:design', buttons);
  const how = groups.flatMap((g) => [...g.querySelectorAll<HTMLElement>('[data-command="present.how"]')])[0];
  if (how) setting('controller.how', 'ribbon:present', how);
  ed.ribbon.replaceChildren(...groups);
}

/**
 * Copy diagnostics (#260): one report of how the table is doing, to paste into an issue. In the
 * desktop app it also has the computer, its displays and the end of the app's log; Save and
 * the log folder are there too.
 */
export function diagnosticsTools(ed: Editor): HTMLElement[] {
  const invoke = desktop();
  const copy = button('ed-tool', 'Copy diagnostics', 'file');
  copy.title = 'Copy a report of how the table and this computer are doing, to paste into an issue. Keys are never in it.';
  copy.addEventListener('click', () => void copyDiagnostics(ed));
  if (!invoke) return [copy];
  const logs = button('ed-tool', 'Open log folder', 'folder');
  logs.title = "The app's log and the operator log, one file per day";
  logs.addEventListener('click', () => void invoke('open_operator_log').catch(() => {}));
  return [copy, logs];
}

/**
 * Gathers the diagnostics report, copies it and shows it (#260), so it can be read before it
 * is pasted anywhere. Also from Help > Copy diagnostics in the app's menu, where the copy may
 * need the dialog's own Copy button.
 */
export async function copyDiagnostics(ed: Editor): Promise<void> {
  const invoke = desktop();
  let report: string;
  try {
    report = invoke
      ? ((await invoke('diagnostics_report')) as string)
      : await fetch('/api/diagnostics?format=text', { cache: 'no-store' }).then((r) => (r.ok ? r.text() : Promise.reject(new Error(`HTTP ${r.status}`))));
  } catch (error) {
    ed.setSaved(`The diagnostics could not be gathered: ${(error as Error).message}`);
    return;
  }
  document.querySelector('.ed-diagnostics')?.remove();
  const dialog = el('dialog', 'im-dialog ed-ask ed-diagnostics');
  dialog.ariaLabel = 'Diagnostics';
  const head = el('header', 'im-dialog-head');
  const close = el('button', 'ed-icon-button', '\u00d7');
  close.type = 'button';
  close.ariaLabel = 'Close';
  close.addEventListener('click', () => dialog.close());
  head.append(el('h2', undefined, 'Diagnostics'), close);
  const lead = el('p', 'wz-lead');
  const text = el('textarea', 'ed-diagnostics-text');
  text.readOnly = true;
  text.spellcheck = false;
  text.value = report;
  const copied = async (): Promise<boolean> => {
    try {
      await navigator.clipboard.writeText(report);
      return true;
    } catch {
      // Without a click (from the app's menu) the clipboard can refuse: copy what is selected instead.
      text.focus();
      text.select();
      return document.execCommand('copy');
    }
  };
  const say = (ok: boolean) =>
    (lead.textContent = ok
      ? 'Copied. Paste it into an issue or an email: it says how the table and this computer are doing. Keys are never in it.'
      : 'Press Copy, then paste it into an issue or an email. Keys are never in it.');
  const again = button('ed-button is-primary', 'Copy');
  again.addEventListener('click', async () => say(await copied()));
  const actions = el('div', 'ed-ask-actions');
  if (invoke) {
    const save = button('ed-button', 'Save as a file…');
    save.addEventListener('click', () => void invoke('save_diagnostics').catch(() => {}));
    actions.append(save);
  }
  actions.append(again);
  dialog.append(head, lead, text, actions);
  dialog.addEventListener('close', () => dialog.remove());
  ed.shell.append(dialog);
  dialog.showModal();
  say(await copied());
}
