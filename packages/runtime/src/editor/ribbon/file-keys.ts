// The editor's File menu, keys and commands (#130, #540): opening and saving tables, the keyboard
// shortcuts, the menu actions, the command search and adding layers. Moved from editor.ts as
// functions of the one editor state; no change in behaviour.
import type { LayerManifest } from '@mrstudio/sdk';
import { isAmbient } from '../../controller/controls.ts';
import { confirmLeave, actionFor, keys as shortcut, mac } from './file-menu.ts';
import { typing } from '../tree/tree-tools.ts';
import { RIBBON } from './layout.ts';
import { searchable } from './ribbon-layout.ts';
import { commandSearch, shortcutSheet } from './commands.ts';
import type { Command } from './commands.ts';
import type { FileAction } from './file-menu.ts';
import { openStarterPack } from '../data/starter-pack.ts';
import { AT_REST } from '../setup/wizard.ts';
import { copyDiagnostics } from './ribbon-commands.ts';
import { ask, closeDialog } from '../dialogs.ts';
import { Editor } from '../editor.ts';
import { type Context, shell, openHelp, NARROW } from '../editor.ts';
import { closeWizard } from '../setup/setup-guide.ts';
import { askLeave } from '../autosave.ts';
import { SOUND_WORDS, soundFor } from '../format/sound.ts';
import { createAt, inTrip, newPlace, placed } from '../placing.ts';
import type { NewPlace } from '../placing.ts';

/** Stores a picture of the table for its card on Home. Never in the way of leaving. */
export async function keepPicture(ed: Editor): Promise<void> {
  try {
    const blob = await ed.snapshot?.();
    if (blob) await fetch('/api/site/thumbnail', { method: 'POST', body: blob });
  } catch (error) {
    // Home shows a plain card instead.
    console.warn('The picture of the table was not kept:', error);
  }
}

/**
 * One File action, from the File button, the keys or the app's native menu. Save checks
 * that every change has reached the host. Anything that leaves the table also asks
 * before leaving a change that failed, and keeps a picture of the table for Home.
 */
export async function fileAction(ed: Editor, action: FileAction): Promise<void> {
  const now = performance.now();
  if (ed.lastFile && ed.lastFile.action === action && now - ed.lastFile.at < 600) return;
  ed.lastFile = { action, at: now };
  const invoke = shell();
  await ed.settled();
  if (action === 'starter') {
    openStarterPack(invoke, ed.store.state.site.name, Boolean(ed.store.state.site.table?.tile_cm));
    return;
  }
  if (action === 'history') {
    ed.history.open(ed.saved);
    return;
  }
  if (action === 'discard') {
    // File › Discard unsaved changes (#931): back to the saved version, after asking.
    // Nothing unsaved: say so rather than do nothing (#1082).
    if (!ed.autosave.unsaved) {
      ed.history.notify('Nothing to discard', 'Every change is saved. Discard unsaved changes is for when AutoSave is off.');
      return;
    }
    try {
      const done = await ed.autosave.discard();
      const moved = done?.discarded?.moved ?? [];
      if (done) {
        ed.history.undoable(
          'Went back to the saved version.',
          moved.length ? `${moved.length === 1 ? 'One data file' : `${moved.length} data files`} added since then went to ${done.discarded?.folder ?? 'the discarded folder'}.` : undefined,
        );
      }
    } catch (error) {
      ed.setSaved((error as Error).message);
    }
    return;
  }
  if (action === 'autosave') {
    try {
      await ed.autosave.set(!ed.autosave.status.autosave);
    } catch (error) {
      ed.setSaved((error as Error).message);
    }
    return;
  }
  if (action === 'save') {
    // AutoSave off (#931): Save keeps the table as it is now as the saved version.
    if (ed.autosave.off && ed.saving.pending === 0 && !ed.saving.problem) {
      try {
        await ed.autosave.save();
      } catch (error) {
        ed.setSaved((error as Error).message);
        return;
      }
    }
    if (ed.saving.pending > 0) ed.setSaved('Still saving. Is the table connected?');
    else if (ed.saving.problem) ed.setSaved(ed.saving.problem);
    else ed.setSaved();
    ed.saved.classList.remove('is-flash');
    void ed.saved.offsetWidth;
    ed.saved.classList.add('is-flash');
    void keepPicture(ed);
    if (invoke) void invoke('file_action', { action, checked: true }).catch(() => {});
    return;
  }
  if (!invoke) return;
  const leaving = action === 'close' || action === 'home' || action === 'open' || action === 'new' || action === 'save_as';
  if (leaving) {
    const problem = ed.saving.pending > 0 ? 'it is still on its way to the table' : ed.saving.problem;
    if (problem && !(await confirmLeave(problem))) return;
    // AutoSave off with unsaved changes (#931): Save, Don't save or Cancel, as Word asks.
    // Save As keeps the changes in the new table and puts this one back itself.
    if (action !== 'save_as' && ed.autosave.unsaved) {
      const choice = await askLeave(ed.store.state.site.name);
      if (choice === 'cancel') return;
      try {
        if (choice === 'save') await ed.autosave.save();
        else await ed.autosave.discard(false);
      } catch (error) {
        ed.setSaved((error as Error).message);
        return;
      }
    }
    await keepPicture(ed);
  }
  try {
    await invoke('file_action', { action, checked: true });
  } catch (error) {
    // An older app without the File menu: Home is the way out it has.
    if (action === 'home' || action === 'close' || action === 'open') await invoke('open_home').catch(() => {});
    else ed.setSaved(String(error));
  }
}

export function listenForFile(ed: Editor): void {
  const invoke = shell();
  window.addEventListener('keydown', (event) => {
    const action = actionFor(event, Boolean(invoke));
    if (!action) return;
    event.preventDefault();
    void fileAction(ed, action);
  });
  // The app's native menu (src-tauri/src/file_menu.rs) asks the page to check first.
  window.addEventListener('mrs-file', (event) => {
    const detail = (event as CustomEvent<{ action: string; then?: FileAction; message?: string; detail?: string }>).detail;
    if (detail.action === 'ask' && detail.then) void fileAction(ed, detail.then);
    if (detail.action === 'problem' && detail.message) ed.setSaved(detail.message);
    if (detail.action === 'sharing') {
      if (ed.shareButton) ed.shareButton.disabled = true;
      if (detail.message) ed.history.notify(detail.message);
    }
    if (detail.action === 'exported' && ed.shareButton) ed.shareButton.disabled = false;
    if (detail.action === 'problem' && ed.shareButton) ed.shareButton.disabled = false;
    if (detail.action === 'exported' && detail.message) ed.history.notify(detail.message, detail.detail);
    // Help > Copy diagnostics in the app's menu (#260).
    if (detail.action === 'diagnostics') void copyDiagnostics(ed);
  });
  // The window's own close button: the app waits a moment for this before it closes.
  (window as { mrsBeforeLeave?: () => void }).mrsBeforeLeave = () => void keepPicture(ed);
}

/**
 * The editor's own keys (#58, #65): Delete removes what is selected, with Undo on the notice;
 * Cmd/Ctrl+D duplicates it; F2 renames a layer's button; Escape closes the guide or selects
 * nothing; the arrow keys move through the list on the left when it has the focus.
 */
export function listenForKeys(ed: Editor): void {
  window.addEventListener('keydown', (event) => {
    const mod = mac ? event.metaKey : event.ctrlKey;
    // A dialog that leaves the editor in view (Screens and calibration) closes with Escape too.
    if (event.key === 'Escape' && ed.dialog && !Editor.DIALOGS[ed.dialog.id].modal && !document.querySelector('dialog[open]:modal')) {
      event.preventDefault();
      closeDialog(ed);
      return;
    }
    // Command search and the shortcut sheet open from anywhere, a field included (#65).
    if (mod && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      menuAction(ed, 'commands', 'key');
      return;
    }
    if (mod && !event.altKey && (event.key === '/' || event.key === '?')) {
      event.preventDefault();
      menuAction(ed, 'shortcuts', 'key');
      return;
    }
    if (typing(event) || event.defaultPrevented || document.querySelector('dialog[open]')) return;
    if (mod && !event.altKey && event.key === 'Enter') {
      event.preventDefault();
      ed.presentButton.click();
      return;
    }
    const picked = !ed.wizard && ed.panel.tree.picked.length > 0;
    // The keys run the same commands as the ribbon (#392).
    const run = (id: 'layer.remove' | 'layer.duplicate' | 'layer.rename' | 'group.set' | 'group.ungroup'): void => {
      event.preventDefault();
      if (ed.handlers[id].disabled?.() === undefined) void ed.handlers[id].run();
    };
    const key = event.key.toLowerCase();
    if ((event.key === 'Delete' || event.key === 'Backspace') && !mod && picked) run('layer.remove');
    else if (mod && event.shiftKey && !event.altKey && (key === 'c' || key === 'v') && picked) {
      // The format painter's keys, as in Office.
      event.preventDefault();
      const id = key === 'c' ? 'look.copy' : 'look.paste';
      if (ed.handlers[id].disabled?.() === undefined) void ed.handlers[id].run();
    } else if (mod && !event.shiftKey && !event.altKey && key === 'd' && picked) run('layer.duplicate');
    else if (mod && !event.altKey && key === 'g' && picked) run(event.shiftKey ? 'group.ungroup' : 'group.set');
    else if (event.key === 'F2' && picked) run('layer.rename');
    else if (event.key === 'Escape' && !document.querySelector('.ed-context, .ed-add-menu, .ed-history')) {
      if (ed.shell.classList.contains('is-drawer-open')) setDrawer(ed, false);
      else if (ed.wizard) closeWizard(ed);
      else if (ed.panel.tree.insideGroup) ed.panel.tree.leave();
      else if (ed.context.kind !== 'home') ed.go({ kind: 'home' });
    }
  });
}

export function setDrawer(ed: Editor, open: boolean): void {
  const on = open && NARROW.matches;
  ed.shell.classList.toggle('is-drawer-open', on);
  ed.drawerToggle.setAttribute('aria-expanded', String(on));
}

/** What the native menus, the command search and the keys ask for by name (#65, #88). */
export function menuAction(ed: Editor, action: string, from: 'menu' | 'key' | 'page' = 'page'): void {
  // The app's menu shortcut and the page's own key can both bring the same press: once is enough.
  const now = performance.now();
  const last = ed.lastAction;
  ed.lastAction = { action, at: now, from };
  if (last && last.action === action && last.from !== from && from !== 'page' && last.from !== 'page' && now - last.at < 400) return;
  switch (action) {
    case 'table-settings':
      ed.openTable();
      break;
    case 'starter-pack':
      void fileAction(ed, 'starter');
      break;
    case 'version-history':
      void fileAction(ed, 'history');
      break;
    case 'discard-changes':
      void fileAction(ed, 'discard');
      break;
    case 'commands':
      commandSearch(() => commands(ed), ed.shell);
      break;
    case 'shortcuts':
      shortcutSheet(shortcutGroups(ed), ed.shell);
      break;
    case 'report':
      void reportProblem(ed);
      break;
    case 'help':
      openHelp('');
      break;
    case 'duplicate':
      void ed.panel.tree.duplicatePicked();
      break;
    case 'view-map':
    case 'view-controller':
    case 'view-both':
      ed.canvasTools.setView(action.slice(5) as 'map' | 'controller' | 'both');
      break;
    case 'zoom-in':
      ed.canvasTools.step(1);
      break;
    case 'zoom-out':
      ed.canvasTools.step(-1);
      break;
    case 'zoom-fit':
      ed.canvasTools.setZoom('fit');
      break;
    case 'zoom-100':
      ed.canvasTools.setZoom(1);
      break;
    case 'outline':
      ed.canvasTools.setOutline(!ed.canvasTools.outlined);
      break;
    // The View menu has what the ribbon's View tab has (#1082): the same commands, run the same way.
    case 'view-phone':
      void ed.handlers['view.phone'].run();
      break;
    case 'window-table':
      void ed.handlers['window.table'].run();
      break;
    case 'window-tv':
      void ed.handlers['window.tv'].run();
      break;
    case 'window-dev':
      void ed.handlers['window.dev'].run();
      break;
    case 'frame-meter':
      void ed.handlers['view.meter'].run();
      break;
    case 'help-claude':
      void ed.handlers['help.claude'].run();
      break;
  }
}

/** Every key the editor knows, for the sheet (Cmd/Ctrl+/) and the Help tab. */
export function shortcutGroups(ed: Editor): { name: string; keys: [string, string][] }[] {
  const k = (key: string, shift = false) => shortcut(key, shift);
  return [
    {
      name: 'Anywhere',
      keys: [
        ['Search commands, layers and settings', k('K')],
        ['Keyboard shortcuts', k('/')],
        ['Present', k('Enter')],
        ['Undo', k('Z')],
        ['Redo', mac ? k('Z', true) : 'Ctrl+Y'],
        ['Save', k('S')],
        ['Close the guide, or select nothing', 'Esc'],
      ],
    },
    {
      name: 'The selected layer',
      keys: [
        ['Rename its button', 'F2'],
        ['Duplicate', k('D')],
        ['Remove (Undo puts it back)', mac ? '⌫' : 'Delete'],
        ['Move through the list', '↑ ↓'],
        ['Reset one setting', `${mac ? '⌥' : 'Alt'}+click its name`],
        ['Type a value exactly', 'Click the number'],
      ],
    },
    {
      name: 'The map in the middle',
      keys: [
        ['Zoom in', k('+')],
        ['Zoom out', k('-')],
        ['Fit the map', k('0')],
        ['100 %, as on the projector', k('1')],
        ['Zoom around the pointer', `${mac ? '⌘' : 'Ctrl'}+scroll`],
        ['Move around a zoomed map', 'Space+drag'],
      ],
    },
  ];
}

/**
 * The command search's list (#65): going to each layer and place, adding each layer, the
 * ribbon's tools, the view of the map, and Help. Asked afresh each time it opens.
 */
export function commands(ed: Editor): Command[] {
  const list: Command[] = [];
  const goTo = (context: Context) => () => {
    if (ed.wizard) closeWizard(ed);
    ed.go(context);
  };
  // Every layer and group of the library, by its name in the tree.
  const library = ed.store.state.library ?? { layers: {}, groups: {} };
  for (const ref of [...Object.keys(library.layers ?? {}), ...Object.keys(library.groups ?? {})]) {
    const group = library.groups?.[ref];
    const pkg = library.layers?.[ref]?.package;
    list.push({
      id: `go:${ref}`,
      label: ed.panel.tree.nameOf(ref),
      group: 'Go to',
      icon: group ? { set: 'layers', reveal: 'contrast', slideshow: 'play' }[group.kind] : (pkg && ed.store.manifest(pkg)?.icon) || 'layers',
      also: `open edit ${group ? group.kind : 'layer'} ${ref} ${pkg ?? ''}`,
      run: () => {
        if (ed.wizard) closeWizard(ed);
        ed.panel.tree.pick(ref);
      },
    });
  }
  list.push(
    { id: 'go:home', label: AT_REST, group: 'Go to', icon: 'home', also: 'home map life', run: goTo({ kind: 'home' }) },
    { id: 'go:controller', label: 'Controller', group: 'Go to', icon: 'tv', also: 'buttons screen dashboard', run: goTo({ kind: 'controller' }) },
    { id: 'go:phone', label: 'Phones', group: 'Go to', icon: 'phone', also: 'visitors mobile', run: goTo({ kind: 'phone' }) },
  );
  // Every command of the ribbon, by the same name and with the same reason when it is greyed out (#392).
  list.push(...searchable(ed.handlers));
  for (const manifest of ed.store.manifests.filter((m) => !isAmbient(m))) {
    list.push({ id: `add:${manifest.id}`, label: `Add ${manifest.name}`, group: 'Add a layer', icon: manifest.icon, also: `new ${manifest.description ?? ''}`, run: () => {
      if (ed.wizard) closeWizard(ed);
      void addChecked(ed, manifest);
    } });
  }
  for (const manifest of ed.store.manifests.filter((m) => isAmbient(m))) {
    list.push({ id: `life:${manifest.id}`, label: `Add ${manifest.name} at rest`, group: 'Map life', icon: manifest.icon, also: 'ambient home', run: () => {
      if (ed.wizard) closeWizard(ed);
      void addChecked(ed, manifest);
    } });
  }
  for (const tab of RIBBON) list.push({ id: `tab:${tab.id}`, label: `${tab.label} tab`, group: 'Ribbon', icon: 'next', also: tab.tip, run: () => ed.setRibbonTab(tab.id) });
  for (const page of ed.helpPages ?? []) list.push({ id: `help:${page.id}`, label: page.title, group: 'Help', icon: 'info', also: `guide ${page.summary}`, run: () => openHelp(page.id) });
  return list;
}

/**
 * Report a problem (#88): a GitHub issue, filled in with the version, the system and what is
 * on the table, for the person to finish and send. Nothing leaves this computer until they do.
 */
export async function reportProblem(ed: Editor): Promise<void> {
  const invoke = shell();
  let version = '';
  try {
    version = invoke
      ? ((await invoke('presenting_state')) as { version: string }).version
      : ((await (await fetch('/help.json')).json()) as { version: string }).version;
  } catch {
    // The version is left for the person to fill in.
  }
  const layers = ed.instances()
    .map((i) => i.manifest.id)
    .join(', ');
  const body = [
    '**What happened**',
    '',
    '',
    '**What I expected**',
    '',
    '',
    '**Steps to see it**',
    '1. ',
    '',
    '---',
    `- MR Studio: ${version || '(version)'}`,
    `- System: ${navigator.userAgent}`,
    `- Screen: ${screen.width}×${screen.height} at ${devicePixelRatio}×`,
    `- Layers: ${layers || 'none'}`,
  ].join('\n');
  const url = `https://github.com/snjsomnath/mr-studio/issues/new?labels=bug&body=${encodeURIComponent(body)}`;
  if (invoke) await invoke('open_link', { url }).catch(() => window.open(url, '_blank', 'noopener'));
  else window.open(url, '_blank', 'noopener');
  // The form opens in the browser, out of sight of the editor: say so (#1082).
  ed.history.notify('Report a problem opened in your browser', 'A new GitHub issue with this computer and table filled in. Describe what happened there and submit it.');
}

/**
 * Adds a layer to the library, named when a name is given, and places it: a base map in Base, map life in At rest, any other
 * layer at the end of the controller's list, or, while working inside a group, into that group.
 */
/** `quiet`: added without being picked, so it does not open on the map (a starter's slides, #1065). */
export async function add(ed: Editor, manifest: LayerManifest, into?: string, settings?: Record<string, unknown>, name?: string, quiet = false): Promise<string | null> {
  const place = placeFor(ed, manifest, into);
  // A name from what it shows (a file, a built-in map) saves renaming every new layer by hand.
  const layer = { package: manifest.id, ...(settings ? { settings } : {}), ...(name ? { card: { name } } : {}), ...(await startingSound(manifest)) };
  const result = await ed.send('layer.create', { layer, ...createAt(place) });
  // The reply can arrive before the scene event that brings the new layer; it is picked when it does.
  if (result?.id) {
    if (!quiet) ed.added = result.id;
    placed(place);
  }
  ed.render();
  return result?.id ?? null;
}

/**
 * Adds from the ribbon, but asks first when the same kind is already where it would go (#183):
 * the controller's list, At rest, Base or the group being worked inside.
 */
export async function addChecked(ed: Editor, manifest: LayerManifest, into?: string): Promise<void> {
  // Several ticked in New layer go in one trip, with no question between them.
  if (inTrip()) return void (await add(ed, manifest, into));
  const where = placeFor(ed, manifest, into).at.in;
  const library = ed.store.state.library?.layers ?? {};
  const refs = where === 'top' ? (ed.store.state.top ?? []) : where === 'base' ? (ed.store.state.base ?? []) : where === 'at_rest' ? (ed.store.state.at_rest ?? []) : (ed.store.state.library?.groups?.[where]?.members ?? []);
  const same = refs.map((r) => r.ref).find((ref) => library[ref]?.package === manifest.id);
  if (!same) return void (await add(ed, manifest, into));
  const name = ed.panel.tree.nameOf(same);
  const place = where === 'top' ? 'on this table' : where === 'base' ? 'in Base' : where === 'at_rest' ? 'on the map at rest' : `in ${ed.panel.tree.nameOf(where)}`;
  const detail = where === 'top' ? `It already has a button${name !== manifest.name ? `, named ${name}` : ''}. A second one gets a button of its own.` : 'A second one draws on top of the first.';
  const choice = await ask(ed, `${manifest.name} is already ${place}`, detail, [
    { id: 'show', label: 'Show the one I have' },
    { id: 'add', label: 'Add another', primary: true },
  ]);
  if (choice === 'add') return void (await add(ed, manifest, into));
  if (choice === 'show') ed.panel.tree.pick(same, where);
}

/**
 * Where a new layer of a package goes: the list it is added into (map life into the group worked
 * in), a base map into Base, map life At rest, and anything else right after the row picked
 * (placing.ts), else at the end of the controller's list.
 */
function placeFor(ed: Editor, manifest: LayerManifest, into?: string): NewPlace {
  if (into) return { at: { in: into } };
  if (manifest.category === 'base') return { at: { in: 'base' } };
  if (isAmbient(manifest)) return { at: { in: 'at_rest' } };
  return newPlace(ed) ?? { at: { in: 'top' } };
}

/**
 * The sound a new layer starts with, so it arrives finished instead of silent: a package with
 * sounds of its own (the Isovist's nature and city) plays them; Wind and Stormwater take a sound
 * file of the table named for them, following their values. Nothing for the rest.
 */
async function startingSound(manifest: LayerManifest): Promise<{ sound?: Record<string, unknown> }> {
  if (manifest.controls?.some((c) => c.tab === 'sound')) return { sound: { play: { builtin: 'default' }, when: 'showing' } };
  if (!SOUND_WORDS[manifest.id]) return {};
  const files = await fetch('/api/data/sounds')
    .then((r) => (r.ok ? (r.json() as Promise<{ sounds?: string[] }>) : {}))
    .then((a: { sounds?: string[] }) => a.sounds ?? [], () => [] as string[]);
  const fit = soundFor(manifest.id, [], files);
  return fit ? { sound: { play: { file: fit.file }, when: 'value' } } : {};
}
