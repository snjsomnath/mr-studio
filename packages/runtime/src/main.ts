import { reloadOnLostContext } from './shared/context-lost.ts';
import { Connection, setSiteFeeds } from '@mrstudio/sdk';
import { reportErrors } from './shared/diagnostics.ts';
import { meter } from './shared/perf.ts';
import { fitRail } from './controller/rail-fit.ts';
import type { Role, SiteInfo } from '@mrstudio/sdk';

import { luminance, themeVariables } from '@mrstudio/dashboard';
import '@mrstudio/dashboard/src/dashboard.css';

import { Controller, languageSwitch } from './controller/controls.ts';
import { mountDashboard } from './controller/dashboard.ts';
import { guideCode, guideDoor, guideScreen } from './phone/guide.ts';
import { browserLanguage, keepOwnLanguage, language, offered, ownLanguage, setLanguage, speak, t } from './shared/i18n.ts';
import type { Language } from './shared/i18n.ts';
import { joinPanel, pausedBanner, recordingNotice, watchingBanner } from './phone/join.ts';
import { recordingDot } from './present/record.ts';
import { LayerManager } from './shared/layer-manager.ts';
import { followTableTime } from './shared/table-time.ts';
import { loadSiteModules } from './shared/registry.ts';
import { fieldCard } from './phone/field-phone.ts';
import { leftTheTable, phoneBadge, phoneCode, refusedScreen, rememberSeat, rememberedSeat } from './phone/phone.ts';
import { Store } from './shared/store.ts';
import { collectProblems, Workbench } from './workbench.ts';
import './style.css';
import { el } from './shared/dom.ts';

/** How often a screen tells the host someone is touching it (#604), at most. */
const INPUT_EVERY_MS = 5000;

// A stylesheet that comes with code loaded later (the map's, with the table) can fail to load
// while the page reloads or the host restarts; WebKit then failed the whole import and the table
// stayed blank (#261's smoke). The code still runs, so the page carries on without it until the
// next reload brings it. Failed code still fails, and is reported (#260).
window.addEventListener('vite:preloadError', (event) => {
  const message = String((event as Event & { payload?: Error }).payload?.message ?? '');
  if (/preload CSS/i.test(message)) {
    event.preventDefault();
    console.warn(message);
  }
});

const ROLES: Role[] = ['table', 'tv', 'phone', 'dev', 'guide'];

/** What every part of a joined page works with: who it is, its connection and the table as it was at the start. */
interface Page {
  app: HTMLElement;
  role: Role;
  /** The editor: the authoring window around the live table. */
  editing: boolean;
  phone: boolean;
  connection: Connection;
  store: Store;
  site: SiteInfo;
  /** Set by the table once it draws: a new front edge or ribbons (#62) moves them in place. */
  tableChanged: (() => void) | null;
}

type Welcome = Awaited<ReturnType<Connection['connect']>>;
type TableView = import('./table/table.ts').TableView;

async function main() {
  const app = document.getElementById('app')!;
  // Through the join page (#275) the page lives under the page's own path, such as
  // /mr-studio/v1/t/<link>/phone; the join page says which part to leave out.
  const base = (window as { __MRS_BASE__?: string }).__MRS_BASE__;
  const path = base && location.pathname.startsWith(base) ? location.pathname.slice(base.length - 1) : location.pathname;
  const segment = path.split('/').filter(Boolean)[0];
  if (await staticPage(app, segment)) return;
  // The editor is the authoring window around the live table. It joins with the dev role too.
  const editing = segment === 'edit';
  const role: Role = ROLES.includes(segment as Role) ? (segment as Role) : 'dev';
  // The workbench lists what the page complained about since it started (#358).
  if (role === 'dev') collectProblems();
  // The editor has its own Present, Stop and Sites controls, so the desktop app adds no bar of its own.
  if (editing) (window as { mrsShellControls?: boolean }).mrsShellControls = true;
  document.body.dataset.role = editing ? 'edit' : role;
  // ?size=1.2 draws the controller larger in a browser, as the app's per-display setting does (#682).
  const size = Number(new URLSearchParams(location.search).get('size'));
  if (size >= 0.8 && size <= 1.5 && size !== 1) document.documentElement.style.setProperty('--mrs-ui-scale', String(size));

  const phone = role === 'phone';
  // The guide's phone (#98) has a code of its own, from the operator's screens.
  const guiding = role === 'guide';
  const code = phone ? phoneCode() : guiding ? guideCode() : undefined;
  // A phone turned away at the door speaks the language it chose, or its browser's (#80).
  if (phone) setLanguage(ownLanguage() ?? browserLanguage());
  if (phone && !code) {
    app.append(refusedScreen('no code'));
    return;
  }
  if (guiding && !code) {
    app.append(guideDoor());
    return;
  }
  const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
  const connection = new Connection({
    url: `${scheme}://${location.host}/ws`,
    role,
    code,
    // A phone that reloads within the hold returns to its slot.
    resume: phone ? rememberedSeat(code!) : undefined,
  });
  // Errors in this window reach the app's log (#260), from the moment it is connected.
  reportErrors(connection, (window as { __MRS_WINDOW__?: string }).__MRS_WINDOW__);
  // A table or TV whose graphics were dropped loads itself again rather than stay blank (#1136).
  if (role === 'table' || role === 'tv') reloadOnLostContext();
  // How fast this window draws, and what each layer costs (#262).
  if (!phone) meter.start();
  if (phone) {
    connection.on('welcome', (message: { resume?: string }) => message.resume && rememberSeat(code!, message.resume));
    // Refused at the door, or later: the session ended, or this phone joined again in another tab.
    connection.on('refused', (reason: string) => {
      document.querySelector('.connection')?.remove();
      app.replaceChildren(refusedScreen(leftTheTable() ? 'left' : reason));
    });
  }

  let welcome;
  try {
    welcome = await connection.connect();
  } catch (error) {
    if (guiding) app.append(guideDoor((error as Error).message));
    else if (!phone) app.append(el('p', 'notice', `Could not join: ${(error as Error).message}.`));
    return;
  }
  const store = new Store(connection, welcome);
  // The playback room (#526): a recording played back, read only, beside its timeline.
  if (segment === 'playback') {
    const { playbackRoom } = await import('./present/playback.ts');
    await playbackRoom(app, store, connection);
    return;
  }
  // The controller (or, without one, the table) carries phones in from the join page on GitHub
  // Pages (#275), for venues where they cannot reach this computer. The host takes one bridge
  // and decides whether it is on. The controller goes first: it draws less than the table, so
  // phones' requests wait less for its page.
  if ((role === 'tv' || role === 'table') && !editing) {
    window.setTimeout(() => void import('./shared/bridge.ts').then(({ startBridge }) => startBridge()), role === 'tv' ? 0 : 5000);
  }
  const site = store.state.site;
  // The site's own code layers (#277) load before anything asks for a layer's code. Phones need none.
  if (!phone) {
    await loadSiteModules(store.manifests);
    store.onCatalog(() => void loadSiteModules(store.manifests));
  }
  if (guiding) {
    document.title = `Guide · ${site.name}`;
    app.append(guideScreen(store, connection));
    return;
  }
  document.title = `${site.branding.title ?? 'MR Studio'} · ${site.name}`;
  const page: Page = { app, role, editing, phone, connection, store, site, tableChanged: null };
  followLanguage(page);
  const status = watchHost(page, welcome);
  followTheme(page);

  // The table (and the table half of dev) renders layers. Dev shows the TV's dashboard under it.
  const stage = el('div', 'stage');
  if (role === 'table' || role === 'dev') {
    await mountTable(page, stage, status);
    if (editing) return;
  }
  const bench = mountDash(page, stage);

  // Everything except the bare table gets the controller.
  if (role !== 'table') {
    await mountController(page, stage, bench);
  }
}

/** The pages that need no session: Help, the first step of a new table, the bridge alone. True when this was one. */
async function staticPage(app: HTMLElement, segment: string | undefined): Promise<boolean> {
  // The Help window (#271): the guides and every feature, from help.json. It needs no session.
  if (segment === 'help') {
    document.body.dataset.role = 'help';
    document.querySelector('meta[name="color-scheme"]')?.setAttribute('content', 'light');
    (window as { mrsShellControls?: boolean }).mrsShellControls = true;
    const { helpWindow } = await import('./help/help.ts');
    await helpWindow(app);
    return true;
  }
  // The first step of the setup wizard, for a table that does not exist yet. It needs no session.
  if (segment === 'new') {
    document.body.dataset.role = 'edit';
    document.querySelector('meta[name="color-scheme"]')?.setAttribute('content', 'light');
    (window as { mrsShellControls?: boolean }).mrsShellControls = true;
    const { newTable } = await import('./editor/setup/new-table.ts');
    newTable(app);
    return true;
  }
  // The join page's bridge alone (#275), with no surface drawn: for a window that only carries phones in.
  if (segment === 'bridge') {
    document.title = 'MR Studio · phones';
    const { startBridge } = await import('./shared/bridge.ts');
    startBridge();
    return true;
  }
  // The old scene composer is retired (#87): the editor is the one authoring page.
  if (segment === 'compose') {
    location.replace(`/edit${location.search}${location.hash}`);
    return true;
  }
  return false;
}

/**
 * The visitors' screens speak the session's language (#80); a phone may keep one of its own.
 * The controller and the phones draw their words once, so they start again in a new language;
 * the table only redraws its ribbons.
 */
function followLanguage(page: Page): void {
  const { role, editing, phone, connection, store } = page;
  const visitors = !editing && (role === 'tv' || role === 'phone' || role === 'table');
  if (visitors) {
    const wanted = (): Language => {
      const languages = offered(store.state);
      const pick = (phone ? ownLanguage() : null) ?? (store.state.session.language as Language | undefined) ?? languages[0]!;
      return languages.includes(pick) ? pick : languages[0]!;
    };
    speak(store, wanted());
    const follow = () => {
      if (wanted() === language()) return;
      if (role === 'table') speak(store, wanted());
      else location.reload();
    };
    connection.on('session.changed', follow);
    connection.on('site.settings', () => (role === 'table' ? speak(store, wanted()) : follow()));
  }
}

/** What the host tells every screen: start again, the table changed, the connection is away. It answers with who is here. Returns the "Reconnecting" notice. */
function watchHost(page: Page, welcome: Welcome): HTMLElement {
  const { role, editing, phone, connection, store, site } = page;
  const status = el('div', 'connection', t('Reconnecting…'));
  status.hidden = true;
  // New data was brought into the site: layers read their data once, so every surface starts again. The editor does this itself.
  // A new front edge or ribbons (#62) only moves the ribbons: the table takes it in place.
  connection.on('site.changed', (p: { site?: SiteInfo; table_only?: boolean }) => {
    // The editor stays open: a feed added or changed (#822) is mapped as it now says.
    if (p?.site) {
      setSiteFeeds(p.site.feeds);
      if (editing) store.state.site.feeds = p.site.feeds;
    }
    if (p?.table_only && p.site) {
      store.state.site.table = p.site.table;
      page.tableChanged?.();
    } else if (!editing) location.reload();
  });
  // The engine failed and a new one took over (#79): its streams are gone, so the page starts again.
  if (!editing && !phone) connection.on('engine.restarted', () => location.reload());
  // A table or controller says it is alive, with its frame rate and what its layers cost, so the
  // desktop app's watchdog can reload one that went blank or froze (#79) and the editor can warn
  // when the table cannot keep up (#262). Outside the app the window is named by its role.
  const windowName = (window as { __MRS_WINDOW__?: string }).__MRS_WINDOW__;
  // The editor's live controller preview is a frame inside the editor, not a window of its own.
  if ((role === 'table' || role === 'tv') && !editing && window.top === window) {
    let frames = 0;
    const count = () => {
      frames++;
      requestAnimationFrame(count);
    };
    requestAnimationFrame(count);
    let since = performance.now();
    window.setInterval(() => {
      const now = performance.now();
      const budget = meter.report();
      connection.alive(windowName ?? role, (frames * 1000) / (now - since), { worst_ms: budget.worst_ms, layers: budget.layers.slice(0, 5) });
      frames = 0;
      since = now;
    }, 2000);
    // The frame meter on screen: Ctrl+Shift+P, or the editor's Show frame meter for the session.
    void import('./shared/perf-overlay.ts').then(({ frameOverlay }) => frameOverlay(store, connection, () => planLane ?? document.body));
  }
  // The controller's title, logo and welcome line changed (Table settings, #73): it draws them once, so it starts again.
  if (role === 'tv' && !editing) connection.on('site.settings', () => location.reload());
  // Hand-made pages or their time changed (#155): the dashboard lays out its pages once, so it starts again.
  if ((role === 'tv' || role === 'dev') && !editing) {
    const pagesOf = (tv: typeof site.tv) => JSON.stringify([tv?.pages ?? null, tv?.rotate_s ?? null]);
    let pages = pagesOf(site.tv);
    store.onTv((tv) => {
      if (pagesOf(tv) !== pages) location.reload();
      pages = pagesOf(tv);
    });
  }
  store.onSettings(() => (document.title = `${store.state.site.branding.title ?? 'MR Studio'} · ${store.state.site.name}`));
  // A reconnect that lands on a restarted host (another table opened, the app relaunched) starts the page again:
  // layers read their data once, and reads made while the host was down came back empty (#222).
  if (!phone) {
    const first = welcome.state.session.id;
    connection.on('welcome', (message: typeof welcome) => message !== welcome && message.state.session.id !== first && location.reload());
  }
  connection.on('disconnected', () => (status.hidden = false));
  connection.on('welcome', () => (status.hidden = true));
  document.body.append(status);
  // Someone is at this screen (#604): the host keeps one idle timer for the whole table, so a
  // touch anywhere (the controller, the table, the editor, a phone) holds off the idle reset.
  let told = -Infinity;
  const touched = () => {
    const now = performance.now();
    if (now - told < INPUT_EVERY_MS) return;
    told = now;
    void connection.request('session.input', {}).catch(() => {});
  };
  for (const kind of ['pointerdown', 'keydown', 'wheel'] as const) window.addEventListener(kind, touched, { capture: true, passive: true });
  return status;
}

/**
 * The site's theme also colours the controls, so the rail and the dashboard read as one screen.
 * It follows the setup guide live: a theme picked there restyles this screen at once.
 */
function followTheme(page: Page): void {
  const { editing, store, site } = page;
  const names = { '--bg': '--mrs-bg', '--panel': '--mrs-panel', '--card': '--mrs-panel', '--line': '--mrs-line', '--text': '--mrs-text', '--muted': '--mrs-muted', '--accent': '--mrs-accent', '--accent-ink': '--mrs-accent-ink' };
  const applyTv = (tv: typeof site.tv) => {
    const theme = themeVariables(tv?.theme).variables;
    for (const [own, token] of Object.entries(names)) {
      if (tv?.theme && !editing) document.documentElement.style.setProperty(own, theme[token]!);
      else document.documentElement.style.removeProperty(own);
    }
    // The look beyond colour (#126): the surface, the layer buttons and how much chrome there is.
    const themed = Boolean(tv?.theme) && !editing;
    document.body.dataset.surface = themed ? theme['--mrs-panel-style']! : 'filled';
    document.body.dataset.railLook = themed ? theme['--mrs-rail-look']! : 'tiles';
    document.body.dataset.density = themed ? theme['--mrs-density']! : 'comfortable';
    document.documentElement.style.colorScheme = themed && luminance(theme['--mrs-bg']!) > 0.4 ? 'light' : '';
    document.body.dataset.rail = tv?.rail ?? 'left';
    document.body.dataset.railStyle = tv?.rail_style === 'labelled' ? 'labelled' : 'icons';
  };
  applyTv(site.tv);
  store.onTv(applyTv);
}

/** The table (and the table half of dev and of the editor): the map, its model, its layers, its opening and its ribbons. */
async function mountTable(page: Page, stage: HTMLElement, status: HTMLElement): Promise<void> {
  const { app, role, editing, connection, store, site } = page;
  let editor: import('./editor/editor.ts').Editor | null = null;
  const frame = el('div', 'table-frame');
  const surface = el('div', 'table-surface');
  surface.style.aspectRatio = `${site.extent.width_m} / ${site.extent.height_m}`;
  surface.style.setProperty('--aspect', String(site.extent.width_m / site.extent.height_m));
  frame.append(surface);
  if (editing) {
    // The editor's chrome is light whatever the site's theme; only the table inside it is dark.
    document.querySelector('meta[name="color-scheme"]')?.setAttribute('content', 'light');
    const { Editor } = await import('./editor/editor.ts');
    editor = new Editor(app, store, connection);
    editor.canvas.append(frame);
  } else {
    stage.append(frame);
    app.append(stage);
  }
  // The map library is large; phones and the TV never load it.
  const { TableView } = await import('./table/table.ts');
  const view = new TableView(surface, site, role === 'table');
  // The projected table stays under its curtain until its opening starts (#775), so the map
  // never shows for a moment before it is built.
  const opens = role === 'table' && new URLSearchParams(location.search).get('intro') !== '0';
  if (opens) void view.closeCurtain();
  await view.ready;
  view.setQuality(site.display?.quality ?? 'good');
  store.onDisplay((quality) => view.setQuality(quality));
  // The editor keeps a picture of the table for Home when it is left (#131).
  if (editor) editor.snapshot = () => view.snapshot();
  // A click on the map selects the layer that drew there (#425).
  if (editor) editor.picker = { hits: (x, y) => view.hits(x, y), listens: (id) => view.listens(id), solo: (ids, rest) => view.solo(ids, rest) };
  const { installModel } = await import('./model/index.ts');
  await installModel(view, connection, role, { remoteCalibration: !editing });
  new LayerManager(store, connection, view);
  // One table time (#836): an events layer's play head moves Sunlight and the others that keep an hour.
  if (role === 'table' && !editing) followTableTime(store, connection);
  // While a session records, the projected table keeps a small picture of itself every 30
  // seconds and at each chapter (#523): what people really saw, for the playback room.
  if (role === 'table' && !editing) {
    const { recordingPictures } = await import('./present/record-pictures.ts');
    recordingPictures(store, connection, () => view.snapshot(480));
  }
  // The projected table opens with its layers fading in one after another, or, when the table
  // says so, zoomed out over its surroundings and slowly zooming in (#446). The controller's
  // Reset plays it again. `?intro=0` leaves it out, for scripted screenshots.
  // A tap for a layer button and a chime when the table opens (#703), on the table's speakers only.
  const sounds = role === 'table' ? (await import('./present/ui-sounds.ts')).tableSounds(store) : null;
  if (opens) await startOpening(page, view, sounds);
  await mountRibbons(page, view, frame, surface, status);
}

/**
 * The projected table opens with its layers fading in one after another, or, when the table
 * says so, zoomed out over its surroundings and slowly zooming in (#446). The controller's
 * Reset plays it again. `?intro=0` leaves it out, for scripted screenshots.
 */
async function startOpening(page: Page, view: TableView, sounds: ReturnType<typeof import('./present/ui-sounds.ts').tableSounds> | null): Promise<void> {
  const { connection, store } = page;
  // The signature build (#697) is the default: from the table's own streets, buildings and
  // trees. A table without them, or a room asking for less motion, fades instead.
  const { loadOpening, hasShape } = await import('./present/opening/opening.ts');
  const { openingLength, CURTAIN_MS } = await import('./present/opening/opening-time.ts');
  const built = loadOpening(store.state.site);
  const calm = (await import('./present/opening/calm.ts')).asksCalm();
  let replay = false;
  let latest = 0;
  const opening = async () => {
    const run = ++latest;
    // A replay closes the curtain over the table first (#775), unless the host has already
    // closed it, as the idle reset does; the first opening starts under it.
    if (replay) await view.closeCurtain(CURTAIN_MS);
    replay = true;
    if (run !== latest) return;
    const table = store.state.site.table;
    const length = openingLength(table);
    const { layers, scene } = store.state;
    const resting = scene.filter((id) => layers[id]?.active);
    if (table?.intro === 'zoom') {
      sounds?.opened(length);
      return view.playIntro();
    }
    if (table?.intro === 'fade' || calm) {
      sounds?.opened(length);
      return view.playFade(resting);
    }
    const plan = await built;
    if (run !== latest) return;
    // The music starts with the build, so its big moment lands as the dark lifts.
    sounds?.opened(length);
    if (hasShape(plan)) view.playBuild(resting, plan, length);
    else view.playFade(resting);
  };
  void opening();
  connection.on('table.intro', () => void opening());
  // The idle reset closes the curtain before it puts the table back (#775).
  connection.on('table.curtain', (p: { ms?: number } | undefined) => void view.closeCurtain(typeof p?.ms === 'number' ? p.ms : CURTAIN_MS));
}

/**
 * The ribbons in the projector's blank space around the model (#78). The projected table draws
 * them where the free space is; the editor and dev keep room beside the map and preview them there.
 */
async function mountRibbons(page: Page, view: TableView, frame: HTMLElement, surface: HTMLElement, status: HTMLElement): Promise<void> {
  const { role, connection, store, site } = page;
  const { Ribbons } = await import('./table/ribbon.ts');
  const { previewReserve } = await import('./table/ribbon-bands.ts');
  if (role === 'table') {
    // Both live in the output stage's plan lane, laid out in plan pixels around the model, so
    // the projector's calibration carries them onto the table top with everything else (#1042).
    const inPlan = () => ({ footprint: view.footprint(), surface: view.planRoom() });
    const ribbons = new Ribbons(view.plan, store, connection, inPlan);
    view.onViewChange(() => ribbons.layout());
    page.tableChanged = () => ribbons.layout();
    // The ambient glow in the same blank space (#476), under the ribbons. It reads the site's
    // setting every frame, so a change from the editor shows at once.
    const { AmbientGlow } = await import('./table/ambient-glow.ts');
    new AmbientGlow(view.plan, view, inPlan, () => store.state.site.table);
    // Whatever else this window shows goes through the stage too: the notice that the host is
    // away, the frame meter and Present's closing curtain.
    view.plan.append(status);
    planLane = view.plan;
    projectedCurtain = (ms) => void view.closeCurtain(ms);
  } else if (site.table) {
    const reserve = (): void => {
      if (!store.state.site.table) return;
      for (const [side, fraction] of Object.entries(previewReserve(store.state.site.table))) surface.style.setProperty(`--ribbon-${side}`, String(fraction));
    };
    reserve();
    frame.classList.add('has-ribbons');
    const ribbons = new Ribbons(frame, store, connection, () => {
      const f = frame.getBoundingClientRect();
      const r = surface.getBoundingClientRect();
      const footprint: [number, number][] = [
        [r.left - f.left, r.top - f.top],
        [r.right - f.left, r.top - f.top],
        [r.right - f.left, r.bottom - f.top],
        [r.left - f.left, r.bottom - f.top],
      ];
      return r.width > 0 ? { footprint, surface: { width: f.width, height: f.height } } : null;
    }, true);
    new ResizeObserver(() => ribbons.layout()).observe(frame);
    // The ambient glow previewed in the same room beside the map (#476).
    const { AmbientGlow } = await import('./table/ambient-glow.ts');
    new AmbientGlow(frame, view, () => {
      const f = frame.getBoundingClientRect();
      const r = surface.getBoundingClientRect();
      const footprint: [number, number][] = [
        [r.left - f.left, r.top - f.top],
        [r.right - f.left, r.top - f.top],
        [r.right - f.left, r.bottom - f.top],
        [r.left - f.left, r.bottom - f.top],
      ];
      return r.width > 0 ? { footprint, surface: { width: f.width, height: f.height } } : null;
    }, () => store.state.site.table);
    page.tableChanged = () => {
      reserve();
      requestAnimationFrame(() => ribbons.layout());
    };
  }
}

/** The TV's dashboard, also shown under the table on the developer page. Returns it there, for the workbench. */
function mountDash(page: Page, stage: HTMLElement): import('@mrstudio/dashboard').DashboardView | undefined {
  const { app, role, connection, store } = page;
  let bench: import('@mrstudio/dashboard').DashboardView | undefined;
  if (role === 'tv' || role === 'dev') {
    const dash = el('main', 'dash');
    // On the controller screen the open layer's words and controls sit above its panels.
    if (role === 'tv') stage.append(fitHeroes(el('div', 'open-layers')));
    stage.append(dash);
    if (role === 'tv') app.append(stage);
    const view = mountDashboard(dash, store, connection, role === 'dev');
    if (role === 'dev') bench = view;
  }
  return bench;
}

/** The controller: the layer buttons and what goes with them, on the TV, a phone and the developer page. */
async function mountController(page: Page, stage: HTMLElement, bench: import('@mrstudio/dashboard').DashboardView | undefined): Promise<void> {
  const { app, role, editing, phone, connection, store, site } = page;
  const side = el('aside', 'controller');
  const header = el('header', 'controller-header');
  const title = el('div', '');
  title.append(el('h1', '', t(site.branding.title ?? 'MR Studio')), el('p', '', t(site.name)));
  // The site's logo beside its title on phones and the developer page (#156); the controller screen shows it on its welcome.
  if (site.branding.logo) {
    const logo = document.createElement('img');
    logo.className = 'controller-logo';
    logo.alt = '';
    logo.src = `/site/${site.branding.logo.replace(/^\/+/, '')}`;
    logo.addEventListener('error', () => logo.remove());
    const brand = el('div', 'controller-brand');
    brand.append(logo, title);
    header.append(brand);
  } else header.append(title);
  if (phone) header.append(phoneBadge(store, connection));
  // A phone can speak another language than the table (#80): the visitor's own choice, kept on the phone.
  const languages = offered(store.state);
  if (phone && languages.length > 1) {
    header.append(
      languageSwitch(languages, language(), (next) => {
        keepOwnLanguage(next);
        location.reload();
      }),
    );
  }
  side.append(header);
  // What to do, for a first-time visitor (#1012); the grid only, not a layer's page.
  if (phone) side.append(el('p', 'phone-intro', t('Tap a layer. It shows on the table.')));
  if (phone) side.append(watchingBanner(store), pausedBanner(store), recordingNotice(store, connection));
  const cards = el('div', 'cards');
  if (phone) {
    // A field walk (#445) sits above the layers, outside the cards the controller redraws.
    const scroller = el('div', 'cards');
    cards.className = 'cards cards-inner';
    scroller.append(fieldCard(store, connection), cards);
    side.append(scroller);
  } else side.append(cards);

  // The controller screen has the layer buttons down both sides of the dashboard.
  const second = role === 'tv' ? el('aside', 'controller controller-right') : null;
  const rightCards = el('div', 'cards');
  const controller = new Controller(cards, store, connection, role, second ? rightCards : undefined, second ? (stage.querySelector<HTMLElement>('.open-layers') ?? undefined) : undefined);

  if (!phone) {
    const foot = second ?? side;
    // No Home button: pressing the open layer's button again closes it and leaves the map at rest (#74).
    if (second) second.append(rightCards);
    // A recording played back takes no phones, so it shows no way to join (#528).
    if (!store.state.session.playback) foot.append(joinPanel(store));
    // While a session is recorded the controller, and only the controller, shows a red dot (#522).
    if (role === 'tv') stage.append(recordingDot(store));
    // The session and the engine are for whoever runs the table: the developer page has them, the visitors' controller does not.
    if (role === 'dev') {
      const footer = el('footer', 'controller-footer');
      const info = await connection.request<{ backend: string; adapter: string | null }>('engine.info').catch(() => null);
      footer.append(el('span', '', `Session ${store.state.session.code}`), el('span', '', info ? `Engine: ${info.adapter ?? `${info.backend} reference`}` : ''));
      foot.append(footer);
      // The workbench for layer and widget authors (#358), beside the live table.
      if (bench) {
        const workbench = new Workbench(store, connection, bench);
        const toggle = document.createElement('button');
        toggle.className = 'workbench-toggle';
        toggle.textContent = 'Workbench';
        toggle.type = 'button';
        const open = (on: boolean) => {
          workbench.root.hidden = !on;
          toggle.setAttribute('aria-pressed', String(on));
          try {
            localStorage.setItem('mrs-workbench', on ? '1' : '0');
          } catch {
            // Remembering is a convenience.
          }
        };
        // Open unless it was closed here before: the Developer window is the workbench.
        let remembered = true;
        try {
          remembered = localStorage.getItem('mrs-workbench') !== '0';
        } catch {
          // Open by default.
        }
        toggle.onclick = () => open(workbench.root.hidden);
        open(new URLSearchParams(location.search).has('bench') || remembered);
        footer.prepend(toggle);
        stage.after(workbench.root);
      }
    }
  }
  // In step with the table's opening (#775): the controller's buttons come in with the
  // reveal, from the first opening when Present starts, and a joined phone pulses once.
  if (role === 'tv' && !editing) {
    const { controllerFollows } = await import('./present/opening/opening-follow.ts');
    controllerFollows(store, connection, firstOpening());
  } else if (phone) {
    const { phoneFollows } = await import('./present/opening/opening-follow.ts');
    phoneFollows(store, connection);
  }
  // The dashed core buttons (Reset, About) sit at the foot of the rail the buttons start on.
  if (second) (site.tv?.rail === 'right' ? second : side).append(controller.actions());
  app.append(side);
  if (second) app.append(second);
  // Every button stays reachable however many a side has (#576).
  if (second) {
    fitRail(side, cards, 'left');
    fitRail(second, rightCards, 'right');
  }
}


/**
 * Whether this page plays the first opening with the table: in the app when Present opens it,
 * not when it reloads during the show (a TV reloads on a settings change), nor with `?intro=0`.
 */
function firstOpening(): boolean {
  if (!(window as { __MRS_SHELL__?: boolean }).__MRS_SHELL__ || new URLSearchParams(location.search).get('intro') === '0') return false;
  try {
    if (sessionStorage.getItem('mrs-opened')) return false;
    sessionStorage.setItem('mrs-opened', '1');
  } catch {
    // Without storage, every load plays it.
  }
  return true;
}

/**
 * The curtain at the end of Present (#775): the app asks every screen to fade to dark before it
 * closes them, so the projector goes out softly rather than cutting to the desktop.
 */
(window as { __mrsCurtain?: (ms: number) => void }).__mrsCurtain = (ms: number) => {
  // The projected table closes its own curtain, inside its output stage (#1042).
  if (projectedCurtain) return projectedCurtain(ms);
  const curtain = document.createElement('div');
  Object.assign(curtain.style, { position: 'fixed', inset: '0', zIndex: '2147483647', pointerEvents: 'none', background: '#000' });
  document.body.append(curtain);
  curtain.animate([{ opacity: 0 }, { opacity: 1 }], { duration: ms, easing: 'ease-in', fill: 'forwards' });
};

/** On the projected table, once its view is up: its own curtain, and its output stage's plan lane (#1042). */
let projectedCurtain: ((ms: number) => void) | null = null;
let planLane: HTMLElement | null = null;

void main();

/**
 * The controller never scrolls by default: while the open layer's card is taller than its room,
 * its picture (the hero) is drawn smaller, down to 60 %, then How this works steps back behind its button, before a scroll is left.
 */
function fitHeroes(box: HTMLElement): HTMLElement {
  let busy = false;
  const fit = () => {
    if (busy) return;
    busy = true;
    requestAnimationFrame(() => {
      busy = false;
      const over = () => box.scrollHeight > box.clientHeight + 1;
      // Back to full size first when there is room, then down in steps until it fits.
      box.classList.remove('is-tight');
      let next = 1;
      box.style.setProperty('--mrs-hero-scale', '1');
      if (box.querySelector('.layer-open:not([hidden]) .layer-hero:not([hidden])')) {
        while (over() && next > 0.6) {
          next = Math.round((next - 0.05) * 100) / 100;
          box.style.setProperty('--mrs-hero-scale', String(next));
        }
      }
      box.dataset.heroScale = String(next);
      // Still too tall: How this works steps back behind its button (#1089).
      if (over()) box.classList.add('is-tight');
    });
  };
  const sizes = new ResizeObserver(fit);
  sizes.observe(box);
  new MutationObserver(() => {
    for (const card of box.children) sizes.observe(card);
    fit();
  }).observe(box, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'open'] });
  return box;
}
