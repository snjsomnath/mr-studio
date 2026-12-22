// The editor (#540): one editor state, wired together around the parts that draw and act on it.
// Each part is a module of functions that take this state: save-state.ts (Saved, Saving…),
// left-panel.ts (the Table tree and the Library), format/ (the right-hand Format pane, one per
// thing picked), canvas.ts (the map, controller and phone previews), dialogs.ts, chrome.ts (title
// and status bars), ribbon-commands.ts, file-keys.ts (File menu, keys, commands), adding.ts,
// setup-guide.ts and ready-checks.ts. Fields the parts share are not private.
import { newPlace, placed } from './placing.ts';
import type { Connection, LayerManifest, LayerState, MediaKind } from '@mrstudio/sdk';

import { el, layerButton } from '../controller/controls.ts';
import { uiVolume } from '../present/ui-sounds.ts';
import type { Store } from '../shared/store.ts';
import './builder/new-layer.css';
import { DisplayTab } from './display-tab.ts';
import { ModelImporter } from './place/model-import.ts';
import { DrawingFrame } from './place/drawing-frame.ts';
import type { MediaItem } from '../shared/media.ts';
import type { BuilderHost } from './builder/builder.ts';
import { icon } from './icons.ts';
import { HistoryControls } from './history.ts';
import { AutoSave, clock } from './autosave.ts';
import { SaveState } from './save-state.ts';
import type { SaveWords } from './save-state.ts';
import { CanvasTools } from './canvas-tools.ts';
import { fitRibbon } from './ribbon/ribbon-fit.ts';
import type { RailFit } from '../controller/rail-fit.ts';
import type { PanelFit } from '../controller/dashboard.ts';

/** The controller's word that an open layer's controls scroll because of its legend (#660). */
export interface LegendFit {
  type: 'mrs-legend-fit';
  layer: string;
  scrolls: boolean;
  mode: string;
}
import { FIRST_TAB, RIBBON } from './ribbon/layout.ts';
import type { CommandHandlers } from './ribbon/ribbon-layout.ts';
import { FetchAll } from './data/fetch-all.ts';
import { TimeBar } from './time-bar.ts';
import { Rehearsal } from './rehearse.ts';
import { Wizard } from './setup/wizard.ts';
import './editor.css';
import { renderInspector } from './format/pane.ts';
import { TABLE_TABS, tableTab } from './format/table.ts';
import type { TableTab } from './format/table.ts';
import { clickToSelect, drawPhone, follow, renderCanvas, show, shrinkControls, soloOnCanvas } from './canvas.ts';
import { LeftPanel } from './left-panel.ts';
import type { Row } from './tree/model.ts';
import { commandHandlers, renderRibbon } from './ribbon/ribbon-commands.ts';
import { inspectorResize, statusBar, titleBar } from './chrome.ts';
import { openDialog } from './dialogs.ts';
import { listenForFile, listenForKeys, menuAction, setDrawer } from './ribbon/file-keys.ts';
import { fixCheck, readyChecks, showChecks } from './ready-checks.ts';
import { addData, addMedia, newLayer, resumeAdded, takeMedia, takesDrops } from './data/adding.ts';
import { closeWizard, drawGuideButton, openWizard, startTour } from './setup/setup-guide.ts';

/**
 * What is being edited. The ribbon, the canvas header and the inspector follow it,
 * so only the tools that fit are on show. MR Studio has three surfaces: the map on
 * the table, which is visual and carries almost no text; the controller, the screen
 * beside it with the layer buttons, controls, legend and dashboard; and phones.
 */
/**
 * What the inspector shows (docs/authoring-model.md, "Selection decides the inspector"): nothing
 * picked (the map at rest), the table itself (its row at the top of the tree, at one of its tabs), a layer or a group picked in the Table tree (in the place `at` it was
 * picked, when it sits in more than one), or one of the surfaces around the table.
 */
export type Context =
  | { kind: 'home' }
  | { kind: 'table'; tab?: TableTab }
  | { kind: 'layer'; id: string; at?: { in: string; index: number } }
  | { kind: 'group'; id: string; at?: { in: string; index: number } }
  | { kind: 'data'; id: string }
  | { kind: 'label'; name: string }
  | { kind: 'controller' }
  | { kind: 'phone' };

type Invoke = (command: string, args?: object) => Promise<unknown>;

/** The desktop app's commands, or undefined in a browser. */
export function shell(): Invoke | undefined {
  return (window as { __TAURI__?: { core?: { invoke?: Invoke } } }).__TAURI__?.core?.invoke;
}
/** The same, for where `shell` names the editor's element. */
export const desktop = (): Invoke | undefined => shell();

/**
 * Opens one view of the table in a window of its own. The desktop app is asked directly,
 * as Present is: macOS does not reliably let `window.open` out of the webview (#51). A
 * browser, or an older app without the command, opens a window the usual way.
 */
export function openView(role: 'table' | 'tv' | 'dev'): void {
  const fallback = () => window.open(`/${role}`, `mrstudio-${role}`);
  const invoke = shell();
  if (invoke) invoke('open_view', { role }).catch(fallback);
  else fallback();
}

/**
 * Opens the Help window (#271) at a page. The page goes through local storage, so a Help
 * window that is already open turns to it too; a browser opens /help#page.
 */
export function openHelp(page: string): void {
  try {
    localStorage.setItem('mrstudio.help.page', page);
  } catch {
    /* storage off: the window opens at its first page */
  }
  const fallback = () => window.open(`/help#${page}`, 'mrstudio-help');
  const invoke = shell();
  if (invoke) invoke('open_view', { role: 'help' }).catch(fallback);
  else fallback();
}

/**
 * Every button says what it does when the pointer rests on it (#88): one with only an icon and
 * an aria-label shows that label, so no control in the editor is a mystery.
 */
function tooltips(root: HTMLElement): void {
  const fill = (node: Element): void => {
    if (!(node instanceof HTMLButtonElement) || node.title) return;
    const label = node.ariaLabel ?? node.getAttribute('aria-label');
    if (label) node.title = label;
  };
  const all = (node: Node): void => {
    if (!(node instanceof Element)) return;
    fill(node);
    node.querySelectorAll('button[aria-label]:not([title])').forEach(fill);
  };
  all(root);
  new MutationObserver((changes) => {
    for (const change of changes) {
      if (change.type === 'attributes') fill(change.target as Element);
      else change.addedNodes.forEach(all);
    }
  }).observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-label'] });
}

export function button(className: string, label: string, iconName?: string, size = 16): HTMLButtonElement {
  const node = el('button', className);
  node.type = 'button';
  if (iconName) node.append(icon(iconName, size));
  node.append(el('span', undefined, label));
  return node;
}

/** What a layer in trouble shows in words (#259). */
export function troubleText(health: NonNullable<LayerState['health']>): string {
  const again = health.status === 'retrying' ? (health.retry_in ? ` Trying again in ${Math.round(health.retry_in)} s.` : ' Trying again.') : '';
  return `Not running: ${health.reason}.${again}`;
}

/** A tab of the ribbon, as layout.ts names it. Not part of what is being edited: opening one changes the ribbon only (#385). */
type RibbonTab = string;
/** The dialogs of whole-table and this-computer settings (docs/editor-ui.md, rule 5). */
export type DialogId = 'welcome' | 'pages' | 'screens' | 'open-data' | 'model' | 'record' | 'phones' | 'guide';
/** A window too narrow for the list, the map and the settings side by side (#66); the CSS uses the same width. */
export const NARROW = matchMedia('(max-width: 1099px)');
/** The ribbon tab to come back to after the page reloads, as after moving the table. */
const TAB_KEY = 'mrs-ribbon-tab';
/** The dialog to open again after that reload. */
const DIALOG_KEY = 'mrs-dialog';

/**
 * The editor: the authoring window around the live table. Every change goes to the
 * host as a `scene.*` request, which also writes it to site.json, so there is no
 * separate save: File > Save makes sure nothing is still on its way and says so (#130).
 */
/** A picture's side file (#52): the picture's name and its edges on the map. Null for anything else. */
export function sideFile(text: string): { image?: unknown; bounds?: Record<string, unknown> } | null {
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as { image?: unknown; bounds?: Record<string, unknown> }) : null;
  } catch {
    return null;
  }
}

/** Opened read-only from Home (#565): the app runs a copy, so nothing done here reaches the table. */
export function readOnly(): boolean {
  return new URLSearchParams(location.search).get('readonly') === '1';
}

export class Editor {
  /** Where the live table goes. */
  readonly canvas = el('div', 'ed-canvas');
  /** Takes a picture of the table, once the table is up; kept for Home when the table is left (#131). */
  snapshot: (() => Promise<Blob | null>) | null = null;
  /** What drew under a point of the map, topmost first, and which layers read clicks themselves; set once the table is up (#425). */
  picker: { hits(clientX: number, clientY: number): string[]; listens(id: string): boolean; solo(ids: ReadonlySet<string> | null, rest?: number): void } | null = null;
  /** The last File action and when, so one asked for twice at once (menu and keys) runs once. */
  lastFile: { action: string; at: number } | null = null;

  context: Context = { kind: 'home' };
  /** A layer or group this editor just added, to pick once it is in the tree. */
  added: string | null = null;
  /** Layers and groups the canvas does not pick (the lock in the Table tree). */
  locked: ReadonlySet<string> = new Set();
  /** The one item the map shows alone (Alt-click its eye, or editing inside a group). */
  soloRef: string | null = null;
  sync = new Map<string, (state: LayerState) => void>();

  readonly store: Store;
  readonly connection: Connection;
  readonly ribbon = el('div', 'ed-ribbon');
  /**
   * The ribbon's tabs, from the layout file (layout.ts, #392). They hold commands only: the
   * selection, the canvas and the map are the editor's state, and no tab changes them (#382, #385).
   */
  private readonly tabs = el('div', 'ed-tabs');
  ribbonTab: RibbonTab = FIRST_TAB;
  /** What every command does, by its id in commands-list.ts (#392). */
  readonly handlers: CommandHandlers;
  /** The open dialog of whole-table or this-computer settings, if any. */
  dialog: { id: DialogId; element: HTMLDialogElement } | null = null;
  /** The table's Place tab: the guide's first step, made once so a half-typed place survives (format/table.ts). */
  placePanel: Wizard | null = null;
  modelImporter: ModelImporter | null = null;
  /** Open data, made once so a fetch under way survives closing its dialog (#310). */
  fetchAll: FetchAll | null = null;
  /** The Help tab's list of guides, from help.json (#271); fetched the first time the tab opens. */
  helpPages: { id: string; kind: string; title: string; summary: string }[] | null = null;
  /** Screens and calibration (#382, was the Display tab): this computer's displays, in a dialog. */
  displayTab!: DisplayTab;
  /** A Masterplan's frame on the map, to place its drawing by hand (#301). */
  readonly drawingFrame = new DrawingFrame({
    site: () => this.store.state.site,
    place: (corners) => {
      const id = this.framedDrawing;
      if (id) void this.send('layer.update', { layer: id, patch: { settings: { corners } } });
    },
    drawing: () => {
      const params = this.framedDrawing ? this.store.state.layers[this.framedDrawing]?.params : undefined;
      return params ? { dataset: String(params.dataset ?? ''), turn: Number(params.turn ?? 0) || 0 } : null;
    },
  });
  /** The Masterplan whose frame is shown. */
  framedDrawing: string | null = null;
  /** Each Masterplan's turn when last seen, to keep its shape when it changes. */
  readonly drawingTurns = new Map<string, number>();
  /** The Table and Library tabs on the left. */
  panel!: LeftPanel;
  readonly canvasHead = el('header', 'ed-canvas-head');
  readonly surfaces = el('div', 'ed-surfaces');
  /** Map, controller or both in the middle, the map's zoom and its outline (#60). */
  canvasTools!: CanvasTools;
  /** Scrubs a layer that runs on time through the day in the preview (#61). */
  private timeBar!: TimeBar;
  readonly notice = el('div', 'ed-notice');
  /** The one thing this table still lacks, with the way to it. */
  private readonly next = el('div', 'ed-next');
  readonly inspector = el('aside', 'ed-inspector');
  readonly saved = el('button', 'ed-saved');
  /** Changes on their way to the host, and what the saved button says about them (#68). */
  readonly saving = new SaveState((words) => this.drawSaved(words), readOnly);
  /** Undo, redo and the History panel, on the host's revision history (#57, #72). */
  history!: HistoryControls;
  /** AutoSave on or off (#931). */
  autosave!: AutoSave;
  readonly titleName = el('strong');
  readonly shell = el('div', 'ed');
  readonly body = el('div', 'ed-body');
  /** The live controller, shown in the middle in place of the map. */
  readonly preview = el('div', 'ed-preview');
  presentButton!: HTMLButtonElement;
  /** Whether the desktop app is presenting, as the title bar's Present button last heard. */
  presenting = false;
  /** Share by email (#372), in the app only; off while the table is being packed. */
  shareButton?: HTMLButtonElement;
  guideButton!: HTMLButtonElement;
  wizard: Wizard | null = null;
  /** The guide step to come back at after the next reload, when it is not the one on show. */
  resumeStep: number | null = null;
  /** While held, a change of site waits to reload the page; `true` once one came in. */
  private held = false;
  /** The projector calibration (calibration.json `projector`) is saved on this computer (#657). */
  projectorCalibrated = false;
  private reloadWaiting = false;
  lastAction: { action: string; at: number; from: string } | null = null;
  /** Rehearse (#97): the table as a visitor sees it, from here, with nothing saved. */
  rehearsal!: Rehearsal;
  /** Ready to present? (#63): the count of what is left to check, and the list behind it. */
  readonly checksButton = el('button', 'ed-checks');
  /**
   * Buttons that do not fit on a side of the controller (#614), as the live controller in the
   * canvas measures them: it is laid out like the TV, so it fits as many as the TV does.
   */
  readonly railNote = el('button', 'ed-rail-note');
  railFits: Partial<Record<'left' | 'right', RailFit>> = {};
  /** The open layers whose controls scroll on the controller because of their legend (#660). */
  legendScrolls = new Map<string, string>();
  /** Panels on the live controller whose content spills out of their box, by canvas (#681). */
  panelSpills = new Map<string, PanelFit['panels']>();
  /** How many were out of sight when the author was last told, so a warning comes once, and again only if it gets worse. */
  railWarned = 0;
  railRetry = 0;
  /** In a narrow window the inspector is a drawer over the right of the map, opened from here (#66). */
  readonly drawerToggle = el('button', 'ed-button ed-drawer-toggle');

  static readonly DIALOGS: Record<DialogId, { title: string; lead: string; modal: boolean }> = {
    welcome: { title: 'Welcome and languages', lead: 'What the controller says when nobody is using the table, and the languages visitors read.', modal: true },
    pages: { title: 'Controller pages', lead: 'Pages of panels made by hand: numbers, charts, keys and maps that read what layers publish. Without pages, the controller shows the open layers’ own panels.', modal: true },
    screens: { title: 'Screens and calibration', lead: 'This computer’s screens, projector, colour and quality. They are the same for every table on this computer.', modal: true },
    model: { title: '3D model', lead: 'A model of the buildings, from Rhino, SketchUp or a scan. It is set on the ground and fitted to the buildings, and gives them their heights.', modal: true },
    record: { title: 'Record this session', lead: 'Keeps what happens at the table, the controller and the phones, to review afterwards. Only the controller shows that it is on.', modal: false },
    phones: { title: 'Phones', lead: 'The visitors’ phones at the table now. Pause them, let one go, end the round, or keep a log of what they did.', modal: false },
    guide: { title: 'Guide’s phone', lead: 'A phone for whoever runs the session: tours with each slide’s notes, chapter marks while recording, and pausing the visitors’ phones.', modal: false },
    'open-data': { title: 'Open data', lead: 'Fetch what this place has in OpenStreetMap and open elevation data, in one go. It is copied into the table and stays on this computer.', modal: true },
  };

  /** View › Phone (#389): a visitor's phone beside the map, live. Remembered on this computer. */
  phoneShown = false;

  readonly phoneBox = el('section', 'ed-surface is-phone');

  /** The empty table's card on the map (#399). */
  readonly emptyCanvas = el('div', 'ed-canvas-empty');

  constructor(root: HTMLElement, store: Store, connection: Connection) {
    this.store = store;
    this.connection = connection;
    this.history = new HistoryControls(connection, () => store.surface, (problem) => this.setSaved(problem));
    // AutoSave on or off (#931): the status says Not saved, and Version history marks the saved version.
    this.autosave = new AutoSave(connection);
    this.saving.autosave = () =>
      this.autosave.off && !readOnly() ? { unsaved: this.autosave.status.unsaved, savedAt: this.autosave.status.saved_at ? clock(this.autosave.status.saved_at) : '' } : null;
    this.autosave.onChange((status) => {
      this.saving.redraw();
      this.history.saving(status.autosave ? undefined : (status.saved ?? null));
    });
    // The panel names layers and settings as the editor does (#395).
    this.history.names = {
      layer: (use) => store.manifests.find((m) => m.id === use)?.name,
      control: (use, id) => {
        const control = store.manifests.find((m) => m.id === use)?.controls?.find((c) => c.id === id);
        return control ? { label: control.label, unit: 'unit' in control ? (control.unit as string | undefined) : undefined, default: 'default' in control ? control.default : undefined } : undefined;
      },
    };
    this.saved.type = 'button';
    this.saved.addEventListener('click', () => this.history.toggle(this.saved));
    this.handlers = commandHandlers(this);

    const left = this.buildLeft();
    const centre = this.buildCentre();
    this.mountShell(root, left, centre);
    this.followStore();
    this.followWindow();
    this.reopenWhereLeft();
    this.followHost();
  }

  /** The left side: the table's name over the tree of what is on it. */
  private buildLeft(): HTMLElement {
    const { store } = this;
    const left = el('aside', 'ed-left');
    const name = el('header', 'ed-left-head');
    // The table's name picks the table, as its row at the top of the tree does.
    const tableName = el('button', 'ed-table-name');
    tableName.type = 'button';
    tableName.title = 'The table’s settings: where it is, how it stands in the room, how it opens and its sound';
    const drawName = (): void => tableName.replaceChildren(el('strong', undefined, store.state.site.name), icon('settings', 14));
    drawName();
    tableName.addEventListener('click', () => this.openTable());
    store.onSettings(() => {
      drawName();
      this.titleName.textContent = store.state.site.name;
      if (this.dialog?.id === 'welcome') openDialog(this, 'welcome', true);
    });
    // The app's native menu (src-tauri/src/file_menu.rs) asks for these by name.
    window.addEventListener('mrs-edit', (event) => menuAction(this, (event as CustomEvent<{ action: string }>).detail.action, 'menu'));
    name.append(tableName);
    this.panel = new LeftPanel(this);
    left.append(name, this.panel.element);
    return left;
  }

  /** The centre: the map and the controller side by side, the phone, the time bar and rehearsal. */
  private buildCentre(): HTMLElement {
    const { store, connection } = this;
    const centre = el('main', 'ed-centre');
    this.notice.hidden = true;
    // The two surfaces an author shapes, side by side and live: what the table shows, and what a visitor gets to press.
    const surface = (kind: string, title: string, detail: string, content: HTMLElement) => {
      const box = el('section', `ed-surface is-${kind}`);
      const caption = el('h3', 'ed-surface-caption');
      caption.append(el('strong', undefined, title), el('span', undefined, detail));
      box.append(caption, content);
      return box;
    };
    const controllerBox = surface('controller', 'Controller', 'The screen beside the table. Buttons, words and controls.', this.preview);
    const mapBox = surface('map', 'Map', 'Projected on the table. Visual only.', this.canvas);
    // An empty table (#399): the one hint the canvas carries, and the way to its first layer.
    const go = button('ed-button is-primary', 'Insert a layer', 'plus');
    go.dataset.command = 'layer.new';
    go.addEventListener('click', () => newLayer(this));
    this.emptyCanvas.append(el('strong', undefined, 'No layers yet'), el('span', undefined, 'Each layer becomes a button on the controller.'), go);
    mapBox.append(this.emptyCanvas);
    this.surfaces.append(mapBox, controllerBox);
    shrinkControls(this, controllerBox);
    this.surfaces.append(this.phoneBox);
    try {
      this.phoneShown = localStorage.getItem('mrs-phone-preview') === '1';
    } catch {
      // No storage: the phone starts hidden.
    }
    this.timeBar = new TimeBar({
      site: () => store.state.site,
      connection,
      save: (layer, params) => this.send('layer.update', { layer, patch: { settings: params } }),
    });
    centre.append(this.canvasHead, this.next, this.surfaces, this.timeBar.element, this.notice);
    this.canvasTools = new CanvasTools({
      site: () => store.state.site,
      surfaces: this.surfaces,
      canvas: this.canvas,
      changed: () => {
        if (!this.wizard && this.ribbon.isConnected) renderRibbon(this, this.instances());
      },
    });
    clickToSelect(this);
    this.rehearsal = new Rehearsal({
      store,
      connection,
      shell: this.shell,
      centre,
      buttons: () =>
        // The controller's buttons in rail order: left, then right.
        this.panel.tree.railRefs().flatMap((id) => {
          // A set, reveal or slideshow is a button too (#1082: the summary left the slideshow out).
          const state = store.item(id);
          const manifest = state && store.manifest(state.layer);
          return state && manifest ? [{ id, name: layerButton(id, manifest, state).name, manifest }] : [];
        }),
      checks: () => readyChecks(this),
      showChecks: () => showChecks(this),
      changed: (on) => {
        if (on && this.wizard) closeWizard(this);
        setDrawer(this, false);
        renderRibbon(this, this.instances());
        if (!on) this.render();
      },
    });
    return centre;
  }

  /** Puts the window together: title bar, ribbon, the three columns and the status bar; takes dropped files. */
  private mountShell(root: HTMLElement, left: HTMLElement, centre: HTMLElement): void {
    const { connection, shell, body } = this;
    body.append(left, centre, inspectorResize(this), this.inspector);
    const invoke = desktop();
    this.displayTab = new DisplayTab(invoke, connection, this.canvas);
    this.displayTab.onCalibrating = () => {
      if (!this.wizard) renderRibbon(this, this.instances());
    };
    this.displayTab.setQuality(this.store.state.site.display?.quality ?? 'good');
    this.store.onDisplay((quality) => this.displayTab.setQuality(quality));
    // The table's interface sounds (#703), Soft when site.json does not say.
    const sounds = () => this.displayTab.setSounds(uiVolume(this.store.state.site.display));
    sounds();
    this.store.onDisplay(sounds);
    this.tabs.setAttribute('role', 'tablist');
    this.tabs.ariaLabel = 'Ribbon';
    this.ribbon.setAttribute('role', 'tabpanel');
    shell.append(titleBar(this), this.tabs, this.ribbon, body, statusBar(this));
    this.drawTabs();
    root.append(shell);
    // Files from the desktop dropped anywhere else in the editor go to the library (#1079): data
    // through Add data, pictures and sounds straight in, a 3D model to its dialog.
    takesDrops(shell, (files) => void takeMedia(this, files).catch((error: Error) => this.setSaved(error.message)));
    listenForFile(this);
    // A picker of files in a layer's settings adds to the library (#306, #1031); it never makes a layer.
    (window as { mrsAddsMedia?: boolean }).mrsAddsMedia = true;
    window.addEventListener('mrs-media-add', (event) => {
      const { kinds, done } = (event as CustomEvent<{ kinds: MediaKind[]; done: (item: MediaItem | null) => void }>).detail;
      event.preventDefault();
      void addMedia(this, kinds).then(done);
    });
  }

  /** Draws once, then again whenever the table, its layers or the session change. */
  private followStore(): void {
    const { store } = this;
    this.setSaved();
    drawGuideButton(this);
    this.render();
    store.onScene(() => this.render());
    // A new theme or button style shows as chosen on the Design tab.
    store.onTv(() => renderRibbon(this, this.instances()));
    // Present › Record shows whether a recording runs (#839).
    let recording = Boolean(store.state.session.recording);
    let phonesPaused = store.state.session.phones_paused === true;
    let meter = store.state.session.performance === true;
    store.onParticipants(() => {
      const paused = store.state.session.phones_paused === true;
      const meterNow = store.state.session.performance === true;
      if (Boolean(store.state.session.recording) === recording && paused === phonesPaused && meterNow === meter) return;
      recording = Boolean(store.state.session.recording);
      phonesPaused = paused;
      meter = meterNow;
      if (!this.wizard) renderRibbon(this, this.instances());
    });
    // A layer drawn by blocks was saved or removed: it is offered on the ribbon (the builder in the inspector keeps its own copy).
    store.onCatalog(() => {
      // A look or a style tried on hover changes the map only; the ribbon under the pointer stays.
      if (!this.wizard && !store.previewing) renderRibbon(this, this.instances());
    });
    // A button that moved, was renamed or hidden can come after the scene event: the list follows it.
    const buttons = new Map(Object.entries(store.state.layers).map(([id, state]) => [id, JSON.stringify(state.button ?? {})]));
    let redraw = 0;
    store.onLayer((id, state) => {
      const button = JSON.stringify(state.button ?? {});
      if (buttons.get(id) !== button) {
        cancelAnimationFrame(redraw);
        redraw = requestAnimationFrame(() => this.render());
      }
      buttons.set(id, button);
      this.sync.get(id)?.(state);
      this.timeBar.sync(id, state);
      follow(this, id, state);
    });
  }

  /** Back and Forward, the keyboard, tooltips, and the settings drawer of a narrow window. */
  private followWindow(): void {
    // Back and Forward move between what was being edited (#47).
    window.addEventListener('popstate', () => {
      if (this.wizard) closeWizard(this);
      if (!this.goTo(location.hash)) this.go({ kind: 'home' }, false);
    });
    listenForKeys(this);
    tooltips(this.shell);
    // A 13-inch laptop (#66): the ribbon folds its big tools, and a narrow window turns the settings into a drawer.
    fitRibbon(this.ribbon);
    this.drawerToggle.type = 'button';
    this.drawerToggle.append(icon('settings', 14), el('span', undefined, 'Settings'));
    this.drawerToggle.title = 'Show the settings of what is selected';
    this.drawerToggle.addEventListener('click', () => setDrawer(this, !this.shell.classList.contains('is-drawer-open')));
    this.surfaces.addEventListener('pointerdown', () => setDrawer(this, false));
    NARROW.addEventListener('change', () => setDrawer(this, false));
  }

  /** Opens the guide for a new table, or comes back to the tab and dialog a reload left. */
  private reopenWhereLeft(): void {
    // A new table opens in the guide (#390). The guide only starts a table: an empty one shows Insert a layer instead.
    const query = new URLSearchParams(location.search);
    const created = query.has('welcome') || query.has('setup');
    // After data is brought in the page reloads; the guide comes back at the step it was on.
    let resume: number | undefined;
    try {
      const kept = sessionStorage.getItem('mrs-setup-step');
      sessionStorage.removeItem('mrs-setup-step');
      if (kept !== null) resume = Number(kept);
    } catch {
      // No session storage: the guide starts over.
    }
    if (resume !== undefined || created) openWizard(this, created, resume);
    else {
      startTour(this);
      // After a reload (moving the table, bringing data in), the editor comes back on the tab and the dialog it was on.
      let tab: string | null = null;
      let dialog: string | null = null;
      try {
        tab = sessionStorage.getItem(TAB_KEY);
        dialog = sessionStorage.getItem(DIALOG_KEY);
        sessionStorage.removeItem(DIALOG_KEY);
      } catch {
        // As above.
      }
      if (tab && RIBBON.some((t) => t.id === tab)) this.setRibbonTab(tab);
      // A reload comes back to what was being edited.
      if (location.hash) this.goTo(location.hash);
      if (dialog === 'model') openDialog(this, dialog);
      // Data just brought in (#1203): back to New layer at it, or a notice with Show on the table.
      resumeAdded(this);
    }
  }

  /** Follows the host: the projector's calibration, and a table changed from elsewhere. */
  private followHost(): void {
    const { connection } = this;
    // The 2.0 calibration lives under `projector` in calibration.json, kept by the host (#657):
    // asked once and followed on every save, so the readiness warning clears without a reload.
    const projectorCalibrated = (p: { projector?: unknown } | null | undefined): void => {
      const now = Boolean(p?.projector);
      if (now === this.projectorCalibrated) return;
      this.projectorCalibrated = now;
      this.renderNext();
    };
    connection.on('calibration', projectorCalibrated);
    connection.on('welcome', () => void connection.request<{ projector?: unknown }>('calibration.get', {}).then(projectorCalibrated, () => {}));
    void connection.request<{ projector?: unknown }>('calibration.get', {}).then(projectorCalibrated, () => {});
    connection.on('site.changed', (p: { site?: { table?: unknown }; table_only?: boolean; feeds_only?: boolean }) => {
      // A feed added or changed (#822): main.ts takes it into the store; the editor stays where it is.
      if (p?.feeds_only) return;
      // The table's front edge or ribbons (#62): taken in place, the projector redraws on its own.
      if (p?.table_only && p.site) {
        // The map's own code takes the new table (main.ts); the outline follows it.
        requestAnimationFrame(() => this.canvasTools.apply());
        return;
      }
      if (this.held) {
        this.reloadWaiting = true;
        return;
      }
      this.reload();
    });
  }

  /** Whether the page is waiting to reload for a change of site that came in while held. */
  get reloadPending(): boolean {
    return this.reloadWaiting;
  }

  /** Two changes that must land as one (move the table, then bring in a file) hold back the reload in between. */
  hold(on: boolean): void {
    this.held = on;
    if (!on && this.reloadWaiting) this.reload();
  }

  /** Starts again with the site as it now is, coming back to the guide's step. */
  private reload(): void {
    try {
      const step = this.resumeStep ?? this.wizard?.step;
      if (step !== undefined) sessionStorage.setItem('mrs-setup-step', String(step));
      // Moving the table or bringing a file in reloads the page: it comes back in the same dialog.
      if (this.dialog) sessionStorage.setItem(DIALOG_KEY, this.dialog.id);
    } catch {
      // As above.
    }
    location.reload();
  }

  /** The ribbon's tabs, as the layout file has them (#392). */
  private drawTabs(): void {
    this.tabs.replaceChildren(
      ...RIBBON.map(({ id, label, tip }) => {
        const node = el('button', 'ed-tab', label);
        node.type = 'button';
        node.setAttribute('role', 'tab');
        node.setAttribute('aria-selected', String(this.ribbonTab === id));
        node.dataset.tab = id;
        node.title = tip;
        node.addEventListener('click', () => this.setRibbonTab(id));
        return node;
      }),
    );
  }

  /**
   * Opens a tab of the ribbon. It changes the ribbon and nothing else: not the selection, the
   * canvas, the list or what the map shows (rule 3 of docs/editor-ui.md, #385).
   */
  setRibbonTab(id: RibbonTab): void {
    if (id === this.ribbonTab || !RIBBON.some((t) => t.id === id)) return;
    this.ribbonTab = id;
    try {
      sessionStorage.setItem(TAB_KEY, id);
    } catch {
      // No session storage: the editor opens at the first tab.
    }
    this.drawTabs();
    renderRibbon(this, this.instances());
  }

  // ---- Requests -------------------------------------------------------------

  async send(method: string, params: object): Promise<any> {
    return this.saving.send(() => this.connection.request(method, params));
  }

  setSaved(problem?: string): void {
    this.saving.saved(problem);
  }

  /** Draws the saved button: a spinner while saving, else its icon, and the words. */
  private drawSaved(words: SaveWords): void {
    let mark: Element;
    if (words.icon) mark = icon(words.icon, 14);
    else {
      mark = el('span', 'ed-spinner');
      mark.setAttribute('aria-hidden', 'true');
    }
    this.saved.replaceChildren(mark, el('span', undefined, words.text));
    this.saved.title = words.title;
    this.saved.classList.toggle('is-error', words.error);
  }

  /** Waits until every change sent to the host has been answered, for up to five seconds. */
  async settled(): Promise<void> {
    await this.saving.settled();
  }

  /** What the layer builder and the palette need from the editor. */
  builderHost(): BuilderHost {
    return {
      store: this.store,
      send: (method, params) => this.send(method, params),
      addData: () => addData(this),
      hold: (on) => this.hold(on),
      place: () => newPlace(this),
      placed: (place) => placed(place),
      added: (id) => {
        this.added = id;
        this.render();
      },
    };
  }

  // ---- What is in the scene -------------------------------------------------

  /** Scene instances with their manifests, top of the scene first. */
  instances(): { id: string; manifest: LayerManifest; state: LayerState }[] {
    const { store } = this;
    const list = [];
    for (const id of [...store.state.scene].reverse()) {
      const state = store.state.layers[id];
      const manifest = state && store.manifest(state.layer);
      if (manifest) list.push({ id, manifest, state });
    }
    return list;
  }

  /** The layer whose settings show, when a layer is picked. */
  target(): string | null {
    return this.context.kind === 'layer' ? this.context.id : null;
  }

  /** The Table tree's picking changed: the first picked opens its settings, its own level's (a layer's, a slideshow's…). */
  picked(rows: Row[]): void {
    const first = rows[0];
    if (!first) this.go({ kind: 'home' });
    else this.go({ kind: first.kind === 'layer' ? 'layer' : 'group', id: first.ref, at: first.at });
  }

  /** The map shows one item alone, or everything again. */
  solo(ref: string | null): void {
    this.soloRef = ref;
    soloOnCanvas(this);
  }

  /** Picks the table itself, its row at the top of the Table tree, at `tab` or the tab it was last on. */
  openTable(tab?: TableTab): void {
    if (this.wizard) closeWizard(this);
    this.panel.show('table');
    this.go({ kind: 'table', tab: tableTab(tab) });
  }

  go(context: Context, remember = true): void {
    if (context.kind !== 'layer' && context.kind !== 'group') this.panel.tree.clear();
    // The place form keeps what was typed, but draws only while the Place tab is open.
    if (context.kind !== 'table') this.placePanel?.setShown(false);
    this.context = context;
    if (remember) this.remember();
    // Choosing something in a narrow window brings its settings out; At rest and the surfaces open the same way.
    if (remember && NARROW.matches) setDrawer(this, true);
    // Choosing a layer shows it on the map, the way pressing its button does; the home screen is the map at rest.
    if (context.kind === 'layer' || context.kind === 'group') show(this, context.id, context.at);
    if (context.kind === 'home') show(this, null);
    this.render();
  }

  /**
   * What is being edited goes into the window's history (#47), so Back and Forward (the mouse's
   * side buttons, Alt+arrows, a swipe) move between what was looked at instead of leaving the editor.
   * The address keeps it too, so a reload comes back to the same place.
   */
  private remember(): void {
    const where = this.where();
    if (location.hash === where) return;
    const url = new URL(location.href);
    url.hash = where;
    history.pushState({ editor: where }, '', url);
  }

  /** The address of what is being edited: #layer=wind, #group=tour, #controller... */
  private where(): string {
    const c = this.context;
    if (c.kind === 'layer' || c.kind === 'group' || c.kind === 'data') return `#${c.kind}=${c.id}`;
    if (c.kind === 'label') return `#label=${encodeURIComponent(c.name)}`;
    if (c.kind === 'table') return `#table=${c.tab ?? tableTab()}`;
    if (c.kind === 'home') return '#rest';
    return `#${c.kind}`;
  }

  /** Goes to an address made by `where`, as Back and a reload do. False when it names nothing on the table. */
  private goTo(hash: string): boolean {
    const [kind, id] = hash.replace(/^#/, '').split('=');
    const library = this.store.state.library;
    if ((kind === 'layer' && id && library?.layers?.[id]) || (kind === 'group' && id && library?.groups?.[id])) this.panel.tree.pick(id);
    else if (kind === 'data' && id && library?.data?.[id]) this.pickData(id, false);
    else if (kind === 'label' && id) this.go({ kind: 'label', name: decodeURIComponent(id) }, false);
    else if (kind === 'rest') this.go({ kind: 'home' }, false);
    else if (kind === 'controller' || kind === 'phone') this.go({ kind }, false);
    else if (kind === 'table') this.go({ kind: 'table', tab: tableTab(TABLE_TABS.some(([t]) => t === id) ? (id as TableTab) : undefined) }, false);
    else return false;
    return true;
  }

  /** Picks a dataset or an analysis: the Library tab comes up with its row, and the Format pane shows it. */
  pickData(id: string, remember = true): void {
    this.panel.show('library');
    this.go({ kind: 'data', id }, remember);
  }

  /** Draws the Format pane again (a tab picked), leaving the rest of the window as it is. */
  renderPane(): void {
    const instances = this.instances();
    this.sync.clear();
    renderInspector(this, instances);
    for (const { id, state } of instances) this.sync.get(id)?.(state);
  }

  // ---- Render ---------------------------------------------------------------

  render(): void {
    const instances = this.instances();
    const library = this.store.state.library;
    // The picked item may have been removed, here or by someone else.
    const c = this.context;
    if ((c.kind === 'layer' && !library?.layers?.[c.id]) || (c.kind === 'group' && !library?.groups?.[c.id]) || (c.kind === 'data' && !library?.data?.[c.id])) this.context = { kind: 'home' };
    this.sync.clear();
    // The list first: the ribbon's words (Turn on or Turn off) read its rows (#1094).
    this.panel.draw();
    renderRibbon(this, instances);
    // A layer or group just added is picked, and opens on the map as if its button had been pressed.
    if (this.added && (library?.layers?.[this.added] || library?.groups?.[this.added])) {
      const added = this.added;
      this.added = null;
      this.panel.tree.pick(added);
      return;
    }
    renderCanvas(this, instances);
    this.emptyCanvas.hidden = this.wizard !== null || (this.store.state.top ?? []).length > 0;
    drawPhone(this);
    renderInspector(this, instances);
    this.renderNext();
    // The time bar follows the open layer, in the editor proper (not the guide, not Media).
    const timed = this.wizard || this.context.kind !== 'layer' ? null : this.context.id;
    const timedState = timed ? this.store.state.layers[timed] : undefined;
    this.timeBar.open(timed, timedState && this.store.manifest(timedState.layer), timedState);
    for (const { id, state } of instances) this.sync.get(id)?.(state);
  }

  /**
   * A table that is not ready yet says the first thing it must have, with the way to it, and the
   * Checks button in the status bar counts everything else (#63). Both read the same rules.
   */
  private renderNext(): void {
    const checks = readyChecks(this);
    const first = checks.find((c) => c.level === 'must');
    this.next.hidden = !first || this.wizard !== null;
    if (first) {
      const go = button('ed-button is-primary', first.action, 'route');
      go.addEventListener('click', () => fixCheck(this, first));
      const more = checks.length > 1 ? el('button', 'ed-link', `${checks.length - 1} more to check`) : null;
      if (more) {
        (more as HTMLButtonElement).type = 'button';
        more.addEventListener('click', () => showChecks(this));
      }
      this.next.replaceChildren(el('strong', undefined, 'Next'), el('span', undefined, first.text), ...(more ? [more] : []), go);
    }
    const counted = checks.filter((c) => c.level !== 'nice').length;
    const worst = checks[0]?.level;
    this.checksButton.replaceChildren(icon(counted ? 'alert' : 'check', 12), el('span', undefined, counted ? `${counted} to check` : 'Ready to present'));
    this.checksButton.className = `ed-checks${worst === 'must' ? ' is-must' : counted ? ' is-should' : ' is-ready'}`;
    this.checksButton.title = counted ? 'What to check before presenting, and the way to fix each' : checks.length ? 'Ready to present. A few nice-to-haves are listed here.' : 'Nothing left to check';
  }
}
