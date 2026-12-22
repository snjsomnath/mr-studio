/**
 * The controller screen beside the table, and the phone's layer page (#542, from controls.ts):
 * the rails of layer buttons, the open layer in the centre and the welcome loop.
 */
import { feedCredits, isVisible } from '@mrstudio/sdk';
import type { Connection, Participant, LayerButton, LayerManifest, LayerState, PanelContext, PanelHandlers, Role } from '@mrstudio/sdk';
import { AttractLoop, effectOf } from '../present/attract.ts';
import { icon } from '../editor/icons.ts';
import { language, offered, t } from '../shared/i18n.ts';
import { baseContext, isAtRest, paramSender } from '../shared/layer-manager.ts';
import { mountStage } from './dashboard.ts';
import { layerModule } from '../shared/registry.ts';
import { recipeHero, hasRecipeHero } from './recipe-hero.ts';
import { PHONE_SEND_INTERVAL, toolSection } from '../phone/phone-tools.ts';
import { whatsOnSection } from './whats-on.ts';
import { hasHow, howItWorks } from './layer-how.ts';
import type { Store } from '../shared/store.ts';
import { avatarOf, nameOf } from '../phone/avatars.ts';
import { canJoin, chosenLayers, joinLayer, whyAlone } from './two-layers.ts';
import { remoteCalibrationPanel } from '../model/calibration-panel.ts';
import { calibrationCue } from '../model/calibration-cue.ts';
import type { CalibrationPanel } from '../model/calibration-panel.ts';
import { el, visibleControls, widget } from './control-widgets.ts';
import type { Widget } from './control-widgets.ts';
import { aboutPage, busyZone, canFullScreen, clockParam, entityZone, followClock, fullScreen, guestZone, languageSwitch, legendZone, soundZone, stepStrip } from './controller-zones.ts';
import type { Card } from './controller-zones.ts';
import { defaultSideOf, isAmbient, layerButton, phoneControl, phoneMaySwitch, railButtons } from './controls.ts';

/** A tablet's width (#1015): the phone page becomes two panes, the layers beside the open one. Kept in step with 09-phones.css. */
const WIDE: Pick<MediaQueryList, 'matches' | 'addEventListener' | 'removeEventListener'> =
  typeof matchMedia === 'function' ? matchMedia('(min-width: 760px)') : { matches: false, addEventListener: () => {}, removeEventListener: () => {} };

export class Controller {
  private cards = new Map<string, Card>();
  /** What each card was built from (its manifest's controls, entities, stage, tools), to tell when it must be built again (#1211). */
  private builtFrom = new Map<string, string>();
  private backListened = false;
  /** The side each button was last placed on. */
  private sides = new Map<string, string>();
  private readonly right: HTMLElement | undefined;
  /** Where the open layer's words and controls go on the controller screen. */
  private readonly centre: HTMLElement | undefined;
  /** The home screen: the site's title over the attract loop (#74). */
  private readonly welcome: HTMLElement;
  private readonly attract: AttractLoop | undefined;
  /** When someone last touched this screen, for a spell of its own from `?idle=` (#74). */
  private lastInput = performance.now();
  /** The site's About page in the centre, when `tv.about` gives it words. */
  private readonly about: HTMLElement | undefined;
  private aboutButton: HTMLButtonElement | undefined;
  /** With two layers open (#473): the one whose controls the centre shows, when the visitor swapped to it. */
  private focus: string | undefined;
  /** The newest open layer when the centre was last drawn: a layer opened since puts its controls in front. */
  private newest: string | undefined;
  /** The projector calibration's panel (#594): in the centre while the table's tool is open. */
  private calibration: CalibrationPanel | undefined;
  /** Says when the saved calibration cannot be used and the table shows the flat map (#1135). */
  private calibrationCue: HTMLElement | undefined;
  /** The chip for the other open layer: press it to swap, × to close it. */
  private pair: { element: HTMLElement; swap: HTMLButtonElement; name: HTMLElement; mark: HTMLElement; close: HTMLButtonElement } | undefined;
  private readonly root: HTMLElement;
  private readonly store: Store;
  private readonly connection: Connection;
  private readonly role: Role;

  constructor(root: HTMLElement, store: Store, connection: Connection, role: Role, right?: HTMLElement, centre?: HTMLElement) {
    this.root = root;
    this.right = right;
    this.centre = centre;
    const { site } = store.state;
    this.store = store;
    const heading = t(site.branding.title ?? site.name);
    const welcome = site.branding.welcome ? t(site.branding.welcome) : undefined;
    if (centre) {
      const credits = (site.tv?.about?.credits ?? []).map((c) => (c.role ? `${t(c.role)}: ${c.name}` : c.name)).join('  ·  ');
      this.attract = new AttractLoop(heading, () => this.attractStops(), { stepS: site.tv?.attract_s, credits: credits || undefined, welcome, logo: site.branding.logo });
      this.welcome = this.attract.element;
    } else {
      this.welcome = el('div', 'layer-welcome');
      this.welcome.append(el('h2', undefined, heading), el('p', undefined, welcome ?? t('Choose a layer to bring it to the table.')));
    }
    this.connection = connection;
    this.role = role;
    this.about = centre && site.tv?.about ? aboutPage(site.tv.about, heading, site.branding.logo) : undefined;
    if (centre) this.pair = this.pairChip();
    // The calibration's words and buttons are here, not over the map on the table (#594).
    if (centre && site.tv?.map_controls !== false) {
      this.calibration = remoteCalibrationPanel(connection, { onChange: (open) => centre.classList.toggle('is-calibrating', open) });
      // A saved calibration the table cannot use says so here (#1135).
      this.calibrationCue = calibrationCue(connection);
    }
    this.arrange();
    this.creditMaps();
    if (centre) {
      this.listenForKeys();
      this.idleReset();
      this.phoneCue(centre);
    }
    const changed = (id: string, raw: LayerState) => {
      // A reveal's drawing speaks as the reveal's button (Store.item).
      const state = store.item(id) ?? raw;
      // Opening a layer or a group closes the About page.
      const manifest = store.manifest(state.layer);
      if (state.active && !state.by && this.aboutOpen && manifest && !isAtRest(manifest, state)) this.showAbout(false);
      this.cards.get(id)?.sync(state);
      this.creditMaps();
      // The group showing a layer speaks for it: a slideshow's strip and legend, a reveal's legends (#637).
      const by = state.by && state.by !== id ? store.item(state.by) : undefined;
      if (by) this.cards.get(state.by!)?.sync(by);
      // A button moves when its author changes its side, and the buttons shared out around it may move too.
      if ((this.right || this.role === 'phone') && this.layoutKey() !== this.shown) this.arrange();
    };
    store.onLayer(changed);
    // A reveal's button is its drawing, a layer; a set's and a slideshow's are the group's.
    store.onGroup((id) => !store.state.layers[id] && changed(id, store.item(id)!));
    store.onRemoved((id) => {
      this.cards.get(id)?.dispose();
      this.cards.delete(id);
      this.builtFrom.delete(id);
    });
    // A layer's controls changed in the editor (a Dig slider ticked under Interaction): its card is
    // built again, so the new slider shows without reloading the controller (#1211).
    store.onCatalog((layer) => {
      if (!layer) return;
      let rebuilt = false;
      for (const id of [...this.cards.keys()]) {
        const state = store.item(id) ?? store.state.layers[id];
        if (!state || (state.layer !== layer && id !== layer)) continue;
        const manifest = store.manifest(state.layer);
        if (!manifest || this.builtFrom.get(id) === cardShape(manifest)) continue;
        this.cards.get(id)?.dispose();
        this.cards.delete(id);
        this.builtFrom.delete(id);
        rebuilt = true;
      }
      if (rebuilt) this.arrange();
    });
    store.onScene(() => this.arrange());
  }

  /**
   * When a visitor's phone turns a layer on or off (#335), a short line at the top of the
   * centre says so, with a dot in that phone's colour, so whoever is at the controller knows
   * where the change came from.
   */
  private cue: HTMLElement | undefined;

  private phoneCue(centre: HTMLElement): void {
    const cue = el('div', 'phone-cue');
    this.cue = cue;
    cue.setAttribute('role', 'status');
    cue.hidden = true;
    const dot = el('span', 'phone-cue-dot');
    const words = el('span');
    cue.append(dot, words);
    centre.prepend(cue);
    let timer: ReturnType<typeof setTimeout> | undefined;
    this.connection.on('phone.switched', (p: { layer: string; active: boolean; participant?: Participant }) => {
      const state = this.store.state.layers[p.layer];
      const manifest = state && this.store.manifest(state.layer);
      if (!state || !manifest) return;
      const name = layerButton(p.layer, manifest, state).name;
      // "Sunny Fox turned on Wind", with the fox on that phone's colour (#339).
      const who = p.participant;
      if (who) words.textContent = p.active ? t('{who} turned on {name}', { who: nameOf(who), name }) : t('{who} turned off {name}', { who: nameOf(who), name });
      else words.textContent = p.active ? t('{name} turned on from a phone', { name }) : t('{name} turned off from a phone', { name });
      dot.textContent = who ? avatarOf(who) : '';
      dot.style.background = who?.colour ?? 'currentColor';
      cue.hidden = false;
      clearTimeout(timer);
      timer = setTimeout(() => (cue.hidden = true), 4000);
    });
  }

  /** A set's supporting layers as switches in its card (#1126), by `<set> <member>`. */
  private memberRows = new Map<string, { row: HTMLElement; sync(): void }>();

  /** A supporting layer of set `gid` as a switch, named as its button is; made once, then kept in step with the set. */
  private memberRow(gid: string, m: string): HTMLElement {
    const key = `${gid} ${m}`;
    const kept = this.memberRows.get(key);
    if (kept) {
      kept.sync();
      return kept.row;
    }
    const { store, connection } = this;
    const on = () => {
      const group = store.state.groups?.[gid];
      const k = group?.members.indexOf(m) ?? -1;
      if (!group || k < 0) return false;
      return group.on?.[m] ?? group.places[k]?.on !== false;
    };
    const name = () => {
      const state = store.item(m);
      const manifest = state && store.manifest(state.layer);
      return state && manifest ? layerButton(m, manifest, state).name : m;
    };
    const control = { id: 'on', type: 'toggle' as const, label: name(), default: true };
    const w = widget(control, (value) => void connection.request('group.switch', { group: gid, ref: m, on: Boolean(value) }).catch(() => {}), () => {});
    const row = el('div', 'set-member');
    row.dataset.member = m;
    row.append(w.row);
    const sync = () => {
      const label = w.row.querySelector('.control-label');
      if (label) label.textContent = name();
      w.sync(on());
    };
    sync();
    store.onGroup((id) => id === gid && sync());
    this.memberRows.set(key, { row, sync });
    return row;
  }

  /** The rails as last laid out, to tell when a change of side, group or order moves a button. */
  private shown = '';

  private layoutKey(): string {
    return JSON.stringify(railButtons(this.store));
  }

  /**
   * Lays the cards out, making cards for layers that are new. On the controller screen the
   * buttons follow `railButtons` (order, groups, sides), with a group's name above it;
   * elsewhere the top of the scene comes first.
   */
  private arrange(): void {
    const { store } = this;
    const elements: HTMLElement[] = [];
    const onRight: HTMLElement[] = [];
    const make = (id: string, manifest: LayerManifest, state: LayerState) => {
      let card = this.cards.get(id);
      if (!card) {
        card = this.right ? this.button(id, manifest) : this.card(id, manifest);
        this.cards.set(id, card);
        this.builtFrom.set(id, cardShape(manifest));
        card.sync(state);
      }
      return card;
    };
    if (this.right) {
      const last = { left: null as string | null | undefined, right: null as string | null | undefined };
      for (const { id, side, group } of railButtons(store)) {
        const state = store.item(id)!;
        const card = make(id, store.manifest(state.layer)!, state);
        this.sides.set(id, side);
        const list = side === 'right' ? onRight : elements;
        // A gap and the group's name start each group; an ungrouped button after a group gets the gap only.
        if (list.length > 0 && group !== last[side]) list.push(el('div', 'rail-gap'));
        if (group !== undefined && group !== last[side]) list.push(el('div', 'rail-group', group));
        last[side] = group;
        list.push(card.element);
      }
    } else if (this.role === 'phone') {
      // The phone's grid follows the controller (#1006): the left rail's buttons, then the right's,
      // with their group names; then the map at rest, which has no button there, in a row of its own.
      const rails = railButtons(store);
      let last: string | undefined;
      for (const side of ['left', 'right'] as const) {
        for (const { id, group } of rails.filter((button) => button.side === side)) {
          const state = store.item(id)!;
          if (group !== undefined && group !== last) elements.push(el('h3', 'phone-group', group));
          last = group;
          elements.push(make(id, store.manifest(state.layer)!, state).element);
        }
      }
      // A hidden button is off phones too (#58), and so is an item shown inside another layer
      // (a slideshow's web maps, #921): they have no button on the controller either.
      const placed = new Set(rails.map((button) => button.id));
      const rest: HTMLElement[] = [];
      for (const id of [...store.state.scene].reverse()) {
        const state = store.state.layers[id];
        const manifest = state && store.manifest(state.layer);
        if (!manifest || placed.has(id) || state.button?.hidden || !isAtRest(manifest, state)) continue;
        const card = make(id, manifest, state).element;
        card.classList.add('is-at-rest');
        rest.push(card);
      }
      if (rest.length > 0) elements.push(el('h3', 'phone-group phone-group-rest', t('Background')), ...rest);
    } else {
      for (const id of [...store.state.scene].reverse()) {
        const state = store.state.layers[id];
        const manifest = state && store.manifest(state.layer);
        // The developer page keeps everything.
        if (!manifest) continue;
        elements.push(make(id, manifest, state).element);
      }
    }
    // The layers a group shows (a set's, a reveal's) have no button, but their controls show in
    // the centre while the group shows them.
    // A slide has none: the slideshow's strip speaks for it.
    if (this.centre) {
      const placed = new Set(railButtons(store, true).map((button) => button.id));
      const groups = Object.values(store.state.groups ?? {});
      const inside = new Set(groups.filter((g) => g.kind !== 'slideshow').flatMap((g) => g.members));
      const slides = new Set(groups.filter((g) => g.kind === 'slideshow').flatMap((g) => g.members).filter((m) => !inside.has(m)));
      // A set is one card, as its main layer was on its own (#1058). The layers under it (the trees
      // under the wind, the magnifier over a drawing) get a card too, but it only ever shows inside
      // the set's, under the member's switch (#1126).
      for (const id of store.state.scene) {
        const state = store.state.layers[id];
        const manifest = state && store.manifest(state.layer);
        if (!state || !manifest || placed.has(id) || slides.has(id) || this.cards.has(id) || isAtRest(manifest, state)) continue;
        make(id, manifest, state);
      }
    }
    this.root.replaceChildren(...elements);
    // A tablet's list of layers beside the open one has a row for each (#1015).
    if (this.role === 'phone') this.root.style.setProperty('--app-rows', String(Math.max(1, elements.length)));
    this.right?.replaceChildren(...onRight);
    if (this.right || this.role === 'phone') this.shown = this.layoutKey();
    if (this.centre) {
      // The layer that was opened comes first; a tool kept alongside it follows.
      // Sets and slideshows are not in the scene: their cards come first, as the groups open over it.
      const ids = [...Object.keys(store.state.groups ?? {}).filter((id) => !store.state.layers[id]), ...[...store.state.scene].reverse()];
      const kept = (id: string) => Boolean(store.manifest(store.state.layers[id]?.layer ?? '')?.alongside);
      // A set's main layer sits inside the set's card, not after it (#1058).
      const nested = new Set<string>();
      for (const [gid, group] of Object.entries(store.state.groups ?? {})) {
        const main = group.kind === 'set' ? group.members[0] : undefined;
        const slot = main ? this.cards.get(gid)?.body?.querySelector(':scope > .set-main') : null;
        const inner = main ? this.cards.get(main)?.body : undefined;
        if (!slot || !inner || nested.has(main!)) continue;
        slot.replaceChildren(inner);
        nested.add(main!);
      }
      // Under it, each supporting layer is a switch (#1126): the visitor turns the magnifier on over
      // the artwork, the trees off under the wind. A member with a picture of its own on the
      // controller (the magnifier's glass) shows it, and its main controls, while it is on.
      for (const [gid, group] of Object.entries(store.state.groups ?? {})) {
        if (group.kind !== 'set') continue;
        const host = this.cards.get(gid)?.body;
        if (!host) continue;
        let slot = host.querySelector<HTMLElement>(':scope > .set-members');
        if (!slot) {
          slot = el('div', 'set-members');
          host.querySelector(':scope > .set-main')?.after(slot);
        }
        const rows = group.members.slice(1).flatMap((m) => {
          if (!store.state.layers[m] && !store.state.groups?.[m]) return [];
          const row = this.memberRow(gid, m);
          const body = this.cards.get(m)?.body;
          if (body) {
            nested.add(m);
            body.classList.add('in-set');
            if (body.querySelector(':scope > .layer-hero')) row.append(body);
            else body.remove();
          }
          return [row];
        });
        slot.replaceChildren(...rows);
        // A gallery (#1141): the main layer and a supporting one both have a picture of their own
        // (the artwork and its magnifier), so the controller shows one of them large, as the
        // Lindholmen artwork's controller did, with the controls in one slim row under it.
        const hero = (ref: string | undefined) => Boolean(ref && this.cards.get(ref)?.body?.querySelector(':scope > .layer-hero'));
        host.classList.toggle('is-gallery', hero(group.members[0]) && group.members.slice(1).some(hero));
      }
      // A reveal is one card too: the layers it shows sit inside its drawing's card as short rows,
      // their name and controls only. The reveal's legend speaks for them all; their own Close,
      // picture and legend stay away, so the controller does not fill with copies (#1088).
      for (const [gid, group] of Object.entries(store.state.groups ?? {})) {
        if (group.kind !== 'reveal') continue;
        const host = this.cards.get(gid)?.body;
        if (!host) continue;
        let slot = host.querySelector<HTMLElement>(':scope > .reveal-members');
        if (!slot) {
          slot = el('div', 'reveal-members');
          const legend = host.querySelector(':scope > .stage-legend');
          if (legend) legend.before(slot);
          else host.append(slot);
        }
        const inner = group.members.filter((m) => store.state.layers[m]?.by === gid && !nested.has(m)).flatMap((m) => {
          const body = this.cards.get(m)?.body;
          if (!body) return [];
          nested.add(m);
          body.classList.add('in-reveal');
          return [body];
        });
        slot.replaceChildren(...inner);
      }
      for (const [cid, card] of this.cards) if (!nested.has(cid)) card.body?.classList.remove('in-reveal');
      const bodies = [...ids.filter((id) => !kept(id)), ...ids.filter(kept)].filter((id) => !nested.has(id)).flatMap((id) => this.cards.get(id)?.body ?? []);
      this.centre.replaceChildren(
        ...(this.cue ? [this.cue] : []),
        ...(this.calibrationCue ? [this.calibrationCue] : []),
        ...(this.calibration ? [this.calibration.element] : []),
        this.welcome,
        ...(this.about ? [this.about] : []),
        ...(this.pair ? [this.pair.element] : []),
        ...bodies,
      );
      this.rest();
    }
  }

  /** Opens a layer on the controller screen. The others close, except the ones made to run alongside. */
  private async open(id: string): Promise<void> {
    const { store, connection } = this;
    const mine = store.manifest(store.state.layers[id]?.layer ?? '');
    // A layer a slideshow shows leaves the slideshow when it is opened, so it is opened first:
    // closing the slideshow after that no longer takes it off.
    const fromShow = Boolean(store.item(id)?.by);
    const activate = store.activate(connection, id, true).catch(() => {});
    if (fromShow) await activate;
    if (!mine?.alongside) closeOthers(store, connection, id);
  }

  /**
   * A layer on the controller screen: a button on one side, and in the centre, while the
   * layer is open, its name, its line of description and its controls.
   */
  private button(id: string, manifest: LayerManifest): Card {
    const { store, connection } = this;
    const { card, press, badge, name, note } = railButton(store, connection, id, () => void this.open(id));

    const { body, heading, about, credit, words, mark, troubleLine, inlineHow, syncHow, stopHowTv } = openHead(store, connection, id, manifest);
    const send = paramSender(connection, id, { store });
    const widgets = visibleControls(manifest.controls).map((control) =>
      widget(
        control,
        (value) => send({ [control.id]: value }),
        (words) => void connection.request('layer.action', { layer: id, action: control.id, ...(words ? { words } : {}) }).catch(() => {}),
      ),
    );
    const { hero, heroCleanups, heroHandlers } = layerHero(store, connection, id, manifest);
    const { stage, stageCleanups, stageHandlers, stagePanels, layout } = layerStage(store, connection, id, manifest);
    const { primary, controls, more, moreRows } = controlTiers(widgets);
    // A layer with steps (a slideshow, or a map revealed part by part) gets ◀ ▶, play and the info strip (#43, #76).
    const strip = stepStrip(id, store, connection);
    const legend = legendZone(id, store);
    const sounds = soundZone(id, store, connection);
    const busy = busyZone(store);
    const entities = entityZone(id, manifest, store, connection);
    const guest = guestZone(id, store, connection);
    // With no table window open, no layer runs, so nothing publishes its legend or live values (#412).
    const noTable = el('p', 'stage-no-table', t('Open the table to see live values here.'));
    const showNoTable = () => (noTable.hidden = store.state.session.tables !== 0);
    showNoTable();
    store.onParticipants(showNoTable);
    body.append(words, troubleLine, busy.element, noTable, strip.element);
    if (!hero.hidden) body.append(hero);
    // The picked entity's own controls come before the layer's, as the thing in hand (#279). A
    // set that is only read (tap to read, a well's log, #602) comes after the layer's main controls,
    // so a Dig slider is not pushed down by a column of layers.
    const readOnly = (manifest.entities ?? []).every((set) => (set.controls ?? []).length === 0);
    if (!entities.element.hidden && !readOnly) body.append(entities.element);
    if (!stage.hidden) body.append(stage);
    // A layout of panels is the view: the generated control rows stay away unless it asks for them.
    const generated = !layout || layout.controls === true;
    if (generated && primary.childElementCount > 0) body.append(primary);
    if (!entities.element.hidden && readOnly) body.append(entities.element);
    if (generated && controls.childElementCount > 0) body.append(controls);
    // A slideshow step's own layer: its hero and controls, as from its own button (#552).
    // What's on at the play head (#832): for the guide, every event the table shows, coincident ones too.
    const whatsOn = whatsOnSection();
    // A set's card holds its main layer's hero and controls here, above the set's words (#1058).
    const setMain = el('div', 'set-main');
    body.append(setMain, guest.element, legend.element, sounds.element, whatsOn.element, inlineHow.element);
    // "More settings" closes the primary row when there is one, so it costs no height of its own.
    if (generated && moreRows.childElementCount > 0) (primary.childElementCount > 0 ? primary : body).append(more);

    // The time slider and the stage's panels follow the play head between the table's updates (#373).
    const stopClock = store.onClock((layer) => {
      if (layer !== id || !store.state.layers[id]?.active) return;
      followClock(store, id, widgets);
      stagePanels?.sync();
      try {
        heroHandlers?.update?.();
      } catch (error) {
        console.error(`[${id}] hero`, error);
      }
    });

    let shown: string | undefined | null = null;
    return {
      element: card,
      body,
      dispose: () => {
        stopClock();
        stopHowTv();
        guest.dispose();
        for (const cleanup of heroCleanups) cleanup();
        for (const cleanup of stageCleanups) cleanup();
        body.remove();
      },
      sync: (state) => {
        const button = layerButton(id, manifest, state, defaultSideOf(store, id));
        // Written only when they change: a playing layer updates many times a second (#919).
        setText(name, button.name);
        setText(heading, button.name);
        if (shown !== button.icon) {
          badge.replaceChildren(icon(button.icon, 20));
          mark.replaceChildren(icon(button.icon, 24));
        }
        shown = button.icon;
        setText(about, button.description);
        about.hidden = !button.description;
        // The layer's own credit, and those of the feeds it reads (#831), with no setup.
        setText(credit, [state.button?.credit ? t(state.button.credit) : '', ...feedCredits(store.manifest(id)?.recipe ?? manifest.recipe, store.state.site.feeds)].filter(Boolean).join(' · '));
        credit.hidden = !credit.textContent;
        syncHow();
        // A layer a group is showing is part of the group: its button is marked, not pressed. Its
        // controls show in the centre, except a slide's: the slideshow's strip speaks for it.
        const pressed = state.active && !state.by;
        const slide = Boolean(state.by && state.by !== id && store.group(state.by)?.kind === 'slideshow');
        const open = state.active && !slide;
        press.setAttribute('aria-pressed', String(pressed));
        press.classList.toggle('is-shown', Boolean(state.active && state.by && state.by !== id));
        card.classList.toggle('is-active', pressed);
        card.classList.toggle('is-trouble', Boolean(state.health));
        note.hidden = !state.health;
        troubleLine.hidden = !state.health;
        press.title = state.health ? t('Not available right now') : '';
        body.hidden = !open;
        body.classList.toggle('is-in-set', Boolean(setOf(store, id)));
        strip.sync(state);
        strip.element.classList.toggle('legend-follows', legend.sync(state));
        sounds.sync(state);
        whatsOn.sync(state.active ? state.shared : undefined);
        busy.sync(state);
        entities.sync(state);
        guest.sync(state);
        for (const w of widgets) {
          w.row.hidden = !isVisible(w.control, state.params) || Boolean(state.hide?.includes(w.control.id));
          w.sync(clockParam(store, id, w.control, state.params), state.params, state.shared);
        }
        more.hidden = ![...moreRows.children].some((row) => !(row as HTMLElement).hidden);
        // The stage's panels read the layer's values; one sync a frame is plenty (#357).
        if (state.active && stagePanels) requestAnimationFrame(() => stagePanels!.sync());
        if (state.active && stageHandlers) {
          try {
            stageHandlers.update?.();
          } catch (error) {
            console.error(`[${id}] stage`, error);
          }
        }
        if (state.active && heroHandlers) {
          try {
            heroHandlers.update?.();
          } catch (error) {
            console.error(`[${id}] hero`, error);
          }
        }
        this.rest();
      },
    };
  }

  /** The layers and groups open on the controller: on, in the controller's list, not shown by a group. */
  private openLayers(): string[] {
    const { store } = this;
    return (store.state.top ?? []).map((entry) => entry.ref).filter((id) => {
      const state = store.item(id);
      const manifest = state && store.manifest(state.layer);
      // A reveal's drawing is shown by its own reveal: it is open as the reveal.
      return Boolean(state?.active && (!state.by || state.by === id) && manifest && !isAtRest(manifest, state));
    });
  }

  /** What Next and Previous move: an open slideshow, or an open layer with steps of its own, not a tool kept alongside. */
  private stepping(): string | undefined {
    const { store } = this;
    return this.openLayers().find((id) => store.item(id)?.step && !store.manifest(store.item(id)!.layer)?.alongside);
  }

  /**
   * Arrow keys and a presentation clicker (Page Up and Page Down) move the open layer's steps;
   * Shift with → skips the rest of a step's sub-steps, as on the Chalmers demo.
   */
  private listenForKeys(): void {
    window.addEventListener('keydown', (event) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('input, select, textarea, [contenteditable="true"]') || event.altKey || event.ctrlKey || event.metaKey) return;
      const forward = event.key === 'ArrowRight' || event.key === 'PageDown';
      const back = event.key === 'ArrowLeft' || event.key === 'PageUp';
      if (!forward && !back) return;
      const id = this.stepping();
      if (!id) return;
      event.preventDefault();
      const to = back ? 'previous' : event.shiftKey ? 'skip' : 'next';
      void this.store.step(this.connection, id, to).catch(() => {});
    });
  }

  /** The centre says what to do while no layer is open. */
  private rest(): void {
    if (!this.centre) return;
    // A tool kept alongside (the phones' sketch) is not a layer the visitor chose.
    const chosen = this.openLayers().filter((id) => !this.store.manifest(this.store.item(id)?.layer ?? '')?.alongside);
    // One with a viewer of its own (the field walk's photos) leads while nothing else is open, as a layer would.
    let leads = false;
    const open = new Set(this.openLayers());
    for (const [id, card] of this.cards) {
      const body = card.body;
      if (!body?.classList.contains('is-alongside')) continue;
      // Cleared when it closes too, or its full-width look would keep a closed one on screen.
      const lead = open.has(id) && chosen.length === 0 && Boolean(body.querySelector(':scope > .layer-hero:not([hidden])'));
      body.classList.toggle('is-lead', lead);
      leads ||= lead;
    }
    this.welcome.hidden = this.aboutOpen || chosen.length > 0 || leads;
    if (this.attract) this.attract.active = !this.welcome.hidden;
    this.showPair();
  }

  /** The two open layers (#473), as [the one in front, the other]: the newest, unless the visitor swapped. */
  private pairOf(): [string | undefined, string | undefined] {
    const open = chosenLayers(this.store);
    if (open.at(-1) !== this.newest) this.focus = undefined;
    this.newest = open.at(-1);
    if (this.focus && !open.includes(this.focus)) this.focus = undefined;
    const front = this.focus ?? open.at(-1);
    return [front, open.filter((id) => id !== front).at(-1)];
  }

  /** With two layers open, the centre shows the front one's controls and a chip for the other. */
  private showPair(): void {
    const [front, other] = this.pairOf();
    for (const id of chosenLayers(this.store)) {
      const card = this.cards.get(id);
      if (!card) continue;
      if (card.body && id !== front) card.body.hidden = true;
      card.element.classList.toggle('is-second', id === other);
    }
    if (front) {
      const body = this.cards.get(front)?.body;
      const state = this.store.item(front);
      if (body && state?.active && !state.by) body.hidden = false;
    }
    if (!this.pair) return;
    const { element, swap, name, mark, close } = this.pair;
    element.hidden = !other || this.aboutOpen;
    if (!other) return;
    const state = this.store.item(other)!;
    const manifest = this.store.manifest(state.layer)!;
    const button = layerButton(other, manifest, state, defaultSideOf(this.store, other));
    name.textContent = button.name;
    mark.replaceChildren(icon(button.icon, 18));
    swap.setAttribute('aria-label', t('Show the controls of {name}', { name: button.name }));
    close.setAttribute('aria-label', t('Close {name}', { name: button.name }));
    swap.dataset.layer = other;
    // The front one goes after the other in the centre, so the chip sits right above it.
    if (front) {
      const body = this.cards.get(front)?.body;
      if (body && element.nextElementSibling !== body) body.before(element);
    }
  }

  private pairChip(): NonNullable<Controller['pair']> {
    const element = el('div', 'layer-pair');
    element.hidden = true;
    const swap = el('button', 'layer-pair-swap') as HTMLButtonElement;
    swap.type = 'button';
    const plus = el('span', 'layer-pair-plus', '+');
    const mark = el('span', 'layer-pair-icon');
    const name = el('span', 'layer-pair-name');
    swap.append(plus, mark, name);
    const close = el('button', 'layer-pair-close') as HTMLButtonElement;
    close.type = 'button';
    close.append(icon('close', 16));
    swap.addEventListener('click', () => {
      this.focus = swap.dataset.layer;
      this.rest();
    });
    close.addEventListener('click', () => {
      const other = swap.dataset.layer;
      if (other) void this.store.activate(this.connection, other, false).catch(() => {});
    });
    element.append(swap, close);
    return { element, swap, name, mark, close };
  }

  /** The layers the attract loop shows, in the order of the rails. */
  private attractStops() {
    return railButtons(this.store).flatMap(({ id }) => {
      const state = this.store.state.layers[id];
      const manifest = state && this.store.manifest(state.layer);
      if (!manifest) return [];
      const { name, description } = layerButton(id, manifest, state);
      return [{ id, name, description, effect: effectOf(manifest) }];
    });
  }

  /**
   * After a quiet spell the table goes home, as if Reset were pressed (#74), so the next visitor
   * finds the welcome, not the last visitor's layer. The host keeps the one timer for the whole
   * table (#604), counting a touch on any screen, so this page only closes its About page then.
   * `?idle=` in the address still gives this screen a spell of its own (Rehearse's quick try).
   */
  private idleReset(): void {
    this.connection.on('table.intro', () => this.showAbout(false));
    const fromAddress = Number(new URLSearchParams(location.search).get('idle'));
    if (!Number.isFinite(fromAddress) || fromAddress <= 0) return;
    const touched = () => (this.lastInput = performance.now());
    for (const kind of ['pointerdown', 'keydown', 'wheel'] as const) window.addEventListener(kind, touched, { capture: true, passive: true });
    setInterval(() => {
      if (performance.now() - this.lastInput < fromAddress * 1000) return;
      if (this.welcome.hidden) this.reset();
      touched();
    }, 1000);
  }

  /** The Credits page names the base map's service, and any other credit a layer on the table published as `source`. */
  private creditMaps(): void {
    const line = this.about?.querySelector<HTMLElement>('.about-map');
    if (!line) return;
    const { state } = this.store;
    const credits = new Set<string>();
    // The credits the table's own data asks for (#731): OpenStreetMap, Lantmäteriet…
    for (const line of state.site.attributions ?? []) if (line.trim()) credits.add(line.trim());
    for (const id of state.scene) {
      const layer = state.layers[id];
      const source = layer?.active ? layer.shared?.source : undefined;
      if (typeof source === 'string' && source.trim()) credits.add(source.trim());
    }
    line.textContent = credits.size > 0 ? t('Maps and data: {credits}', { credits: [...credits].join(' · ') }) : '';
    line.hidden = credits.size === 0;
  }

  /**
   * Ribbon (#231): when more than one open layer has ribbon panels, the operator picks which
   * one the table's ribbon shows. Each press moves on: Auto (the layer turned on last), then
   * each of those layers in rail order. The choice holds until that layer closes.
   */
  private ribbonChoice(action: (label: string, iconName: string, run: () => void) => HTMLButtonElement): void {
    const { store } = this;
    const candidates = (): string[] =>
      railButtons(store)
        .map((b) => b.id)
        .filter((id) => {
          const state = store.state.layers[id];
          const manifest = state && store.manifest(state.layer);
          return Boolean(state?.active && manifest && !isAmbient(manifest) && manifest.panels?.some((p) => p.ribbon));
        });
    const chosen = () => store.state.session?.ribbon ?? null;
    const choose = (layer: string | null) => void this.connection.request('session.ribbon', { layer }).catch(() => {});
    const button = action(t('Ribbon'), 'ribbon', () => {
      const list = candidates();
      const at = chosen() ? list.indexOf(chosen()!) : -1;
      choose(at + 1 < list.length ? list[at + 1]! : null);
    });
    const show = () => {
      const list = candidates();
      const current = chosen();
      // The chosen layer closed: back to Auto for everyone.
      if (current && !list.includes(current) && !store.state.layers[current]?.active) choose(null);
      button.style.display = list.length < 2 ? 'none' : '';
      const state = current && list.includes(current) ? store.state.layers[current] : undefined;
      const manifest = state && store.manifest(state.layer);
      const name = state && manifest ? layerButton(current!, manifest, state).name : t('Auto');
      button.setAttribute('aria-pressed', String(Boolean(state)));
      button.title = t('Ribbon: {name}', { name });
      button.querySelector('.layer-button-name')!.textContent = t('Ribbon: {name}', { name });
    };
    show();
    store.onLayer(() => show());
    store.onScene(() => show());
    store.onParticipants(() => show());
  }

  private soundOn(): boolean {
    return this.store.state.session?.sound !== false;
  }

  private get aboutOpen(): boolean {
    return this.about !== undefined && !this.about.hidden;
  }

  private showAbout(show: boolean): void {
    if (!this.about) return;
    this.about.hidden = !show;
    this.aboutButton?.setAttribute('aria-pressed', String(show));
    this.rest();
  }

  /**
   * Reset view: closes the About page and puts the table back the way it starts, so the
   * controller goes back to its welcome.
   * Tools made to run alongside (the phones' sketch) stay on, as they do when a layer opens.
   */
  reset(): void {
    this.showAbout(false);
    // The host puts every layer back the way the table starts: what was opened goes off, the
    // map at rest comes back, and changed settings return to the saved ones (#198).
    void this.connection.request('layers.reset', {}).catch(() => this.closeLayers());
  }

  /** Closes the open layers, leaving tools kept alongside (the phones' sketch) on. */
  private closeLayers(): void {
    for (const id of this.openLayers()) {
      if (this.store.manifest(this.store.item(id)!.layer)?.alongside) continue;
      void this.store.activate(this.connection, id, false).catch(() => {});
    }
  }

  /**
   * The core's own buttons at the foot of the controller screen's rail, drawn dashed so they
   * read as actions, not layers (#75), in the Chalmers demo's groups (#198):
   * - Map controls: Reset view, Full screen and Calibrate. `tv.map_controls: false` leaves Reset alone.
   * - About: Credits, when the site has `tv.about`.
   */
  actions(): HTMLElement {
    const box = el('div', 'rail-actions');
    const operator = this.store.state.site.tv?.map_controls !== false;
    const action = (label: string, iconName: string, run: () => void) => {
      const press = el('button', 'layer-button action-button');
      press.type = 'button';
      press.title = label;
      const badge = el('span', 'layer-button-icon');
      badge.append(icon(iconName, 20));
      press.append(badge, el('span', 'layer-button-name', label));
      press.addEventListener('click', run);
      box.append(press);
      return press;
    };
    if (operator) box.append(el('div', 'rail-group', t('Map controls')));
    action(operator ? t('Reset view') : t('Reset'), 'reset', () => this.reset());
    if (operator) {
      // A page that cannot fill the screen (an embedded preview) shows no button that does nothing.
      if (canFullScreen()) action(t('Full screen'), 'fullscreen', () => fullScreen());
      // Calibrate opens the projector calibration on the table, and closes it again.
      let calibrating = false;
      const calibrate = action(t('Calibrate'), 'overscan', () => {
        void this.connection.request('calibration.mode', { active: !calibrating }).catch(() => {});
      });
      calibrate.setAttribute('aria-pressed', 'false');
      this.connection.on('calibration.mode', (p: { active: boolean }) => {
        calibrating = Boolean(p.active);
        calibrate.setAttribute('aria-pressed', String(calibrating));
      });
      // Sound (#282): mutes the table's speakers for the session, every sound and voice bed.
      // The rings and colours that follow the sound carry on.
      const sound = action(t('Sound'), 'sound', () => {
        void this.connection.request('session.sound', { on: !this.soundOn() }).catch(() => {});
      });
      const showSound = () => {
        const on = this.soundOn();
        sound.setAttribute('aria-pressed', String(on));
        sound.title = on ? t('Sound') : t('Muted');
        sound.querySelector('.layer-button-name')!.textContent = on ? t('Sound') : t('Muted');
        sound.querySelector('.layer-button-icon')!.replaceChildren(icon(on ? 'sound' : 'muted', 20));
      };
      showSound();
      this.store.onParticipants(() => showSound());
      this.ribbonChoice(action);
    }
    if (this.about) {
      if (operator) box.append(el('div', 'rail-group', t('About')));
      this.aboutButton = action(t('Credits'), 'people', () => {
        const show = !this.aboutOpen;
        if (show) this.closeLayers();
        this.showAbout(show);
      });
      this.aboutButton.setAttribute('aria-pressed', 'false');
    }
    // SV / EN (#80): the table, the controller and the phones that have not chosen for themselves.
    const languages = offered(this.store.state);
    if (languages.length > 1) box.append(languageSwitch(languages, language(), (next) => void this.connection.request('session.language', { language: next }).catch(() => {})));
    return box;
  }

  /**
   * On a phone (#335) the layers are an Apps list: each row opens the layer's own page, with a
   * back button, its switch, and Controls and Map tabs. Opening a page changes nothing on the
   * table; the switch does. The phone's Back button closes the page too.
   */
  private phoneOpen: string | null = null;
  private openApp(id: string | null, fromHistory = false): void {
    if (this.phoneOpen === id) return;
    const was = this.phoneOpen;
    this.phoneOpen = id;
    this.root.classList.toggle('has-open', id !== null);
    document.body.classList.toggle('has-open-app', id !== null);
    if (was) this.cards.get(was)?.sync(this.store.state.layers[was]!);
    if (id) this.cards.get(id)?.sync(this.store.state.layers[id]!);
    this.root.closest('.cards:not(.cards-inner)')?.scrollTo({ top: 0 });
    if (fromHistory) return;
    try {
      if (id && !was) history.pushState({ app: id }, '');
      else if (!id && was && history.state?.app) history.back();
      else if (id) history.replaceState({ app: id }, '');
    } catch {
      // History is a convenience for the phone's own Back button.
    }
  }

  private listenForBack(): void {
    addEventListener('popstate', () => this.openApp(null, true));
  }

  private card(id: string, manifest: LayerManifest): Card {
    const { store, connection, role } = this;
    const phone = role === 'phone';
    if (phone && !this.backListened) {
      this.backListened = true;
      this.listenForBack();
    }
    // The phone list and pages use the table's own words for the layer, as the controller does (#586).
    const words = layerButton(id, manifest, store.state.layers[id]);
    const name = words.name;
    const card = el('section', 'layer-card');
    card.dataset.layer = id;
    const header = el('header');
    const title = el('div', 'layer-title');
    const heading = el('h2', undefined, name);
    const about = el('p', undefined, words.description);
    about.hidden = !words.description;
    // On a phone the page's header is the back arrow, icon, name and switch (#1010); the description sits under it.
    title.append(heading);
    if (!phone) title.append(about);
    // A long description takes two lines on a phone's page, and the rest one tap away (#1013).
    const more = el('button', 'app-about-more', t('More'));
    more.type = 'button';
    more.hidden = true;
    more.addEventListener('click', () => {
      about.classList.add('is-whole');
      more.hidden = true;
    });
    const back = el('button', 'app-back');
    // On a phone the layers are an app grid (#1006): an icon, the controller's own, with the name under it.
    const badge = el('span', 'app-icon');
    let shownIcon = words.icon;
    badge.append(icon(shownIcon, 28));
    const open = el('button', 'app-open');
    if (phone) {
      // The icon opens the layer's page; on the page, the arrow goes back to the grid.
      open.type = 'button';
      open.setAttribute('aria-label', t('Open {name}', { name }));
      open.addEventListener('click', () => this.openApp(this.phoneOpen === id ? null : id));
      back.type = 'button';
      back.setAttribute('aria-label', t('Back to all layers'));
      back.append(icon('back', 22));
      back.addEventListener('click', () => this.openApp(null));
      open.append(badge, title);
      header.append(back, open);
    } else header.append(title);

    const power = el('input');
    Object.assign(power, { type: 'checkbox', className: 'switch', ariaLabel: t('Turn {name} on or off', { name }) });
    power.addEventListener('change', () => {
      const on = power.checked;
      // A phone opens a layer the way the controller does (#335): it joins the open one when the two
      // can share the table, else the open one makes way (#473).
      const turned = phone && on && !manifest.alongside ? joinLayer(store, connection, id) : store.activate(connection, id, on);
      turned.catch(() => (power.checked = !on));
    });
    // Phones turn layers on and off too (#335), unless the table, the layer or a tour holds them back.
    header.append(power);
    card.append(header);
    // A layer that is off says so with one big button at the top of its page (#1011), or that the
    // controller turns it on when phones may not; the header's switch shows once it is on.
    const showSpot = el('div', 'phone-show');
    const show = el('button', 'action primary phone-show-button');
    show.type = 'button';
    show.append(icon('play', 18), el('span', undefined, t('Show on the table')));
    show.addEventListener('click', () => {
      power.checked = true;
      power.dispatchEvent(new Event('change'));
    });
    const held = el('p', 'phone-show-held', t('Turned on from the controller'));
    showSpot.append(show, held);
    // A tap on the controls of a layer that is off points at the button rather than doing nothing.
    const nudge = () => {
      if (store.state.layers[id]?.active) return;
      showSpot.classList.remove('is-nudged');
      void showSpot.offsetWidth;
      showSpot.classList.add('is-nudged');
    };

    const body = el('div', 'layer-body');
    const send = paramSender(connection, id, { minInterval: phone ? PHONE_SEND_INTERVAL : 0, store });
    // On a phone, the layer's tools: a map of the table to tap and draw on, with the buttons that act on it.
    const tools = phone && manifest.tools?.length ? toolSection(id, manifest, store, connection) : null;
    const widgets = visibleControls(manifest.controls)
      .filter((control) => !phone || phoneControl(control))
      .filter((control) => !tools?.presses.includes(control.id))
      .map((control) =>
        widget(
          control,
          (value) => send({ [control.id]: value }),
          (words) => void connection.request('layer.action', { layer: id, action: control.id, ...(words ? { words } : {}) }).catch(() => {}),
        ),
      );
    const controls = el('div', 'controls');
    controls.append(...widgets.map((w) => w.row));

    // A phone's page has Controls and Map tabs when the layer has both; the map comes first for a
    // layer that is mostly drawing, such as the sketch.
    let tab: 'controls' | 'map' = tools && (widgets.length === 0 || manifest.alongside) ? 'map' : 'controls';
    const tabs = el('div', 'segmented phone-tabs');
    tabs.setAttribute('role', 'tablist');
    const tabButtons = (['controls', 'map'] as const).map((which) => {
      const button = el('button', undefined, which === 'map' ? t('Map') : t('Controls'));
      button.type = 'button';
      button.setAttribute('role', 'tab');
      button.addEventListener('click', () => {
        tab = which;
        showTab();
      });
      tabs.append(button);
      return [which, button] as const;
    });
    const showTab = () => {
      // A tablet has room for the map and the controls side by side (#1015): no tabs there.
      const both = phone && WIDE.matches;
      for (const [which, button] of tabButtons) button.setAttribute('aria-selected', String(which === tab));
      if (tools) tools.element.hidden = !both && tab !== 'map' && widgets.length > 0;
      controls.hidden = !both && tab !== 'controls' && Boolean(tools);
      tabs.hidden = both;
      body.classList.toggle('has-panes', both && Boolean(tools) && widgets.length > 0);
    };
    const onWide = () => showTab();
    if (phone) WIDE.addEventListener('change', onWide);
    if (phone) {
      const aboutBox = el('div', 'app-about');
      aboutBox.append(about, more);
      body.append(aboutBox, showSpot);
      controls.addEventListener('click', nudge);
      tools?.element.addEventListener('click', nudge);
    }
    if (phone && tools && widgets.length > 0) body.append(tabs);
    if (tools) body.append(tools.element);
    if (widgets.length > 0) body.append(controls);
    // What's on at the play head (#832), for a layer that publishes it.
    const whatsOn = whatsOnSection({ own: phone });
    body.append(whatsOn.element);
    // How this works (#1021) under the layer's controls: open when the table shows it on opening (#1023).
    const phoneHow = phone ? howZone(store, id, manifest, 'details', true) : null;
    const syncPhoneHow = () => phoneHow?.sync(hasHow(store.manifest(manifest.id) ?? manifest, store.state.layers[id]?.button), store.state.site.tv?.show_how !== false);
    if (phoneHow) body.append(phoneHow.element);
    showTab();
    card.append(body);
    // A layer with nothing a phone can use, not even its switch, is left off the phone.
    const nothingElse = phone && !tools && widgets.length === 0;
    const allowSwitch = () => {
      const may = !phone || phoneMaySwitch(store, manifest);
      power.hidden = !may;
      if (nothingElse) card.hidden = !may;
    };
    allowSwitch();
    syncPhoneHow();
    const stopTv = phone
      ? store.onTv(() => {
          allowSwitch();
          syncPhoneHow();
        })
      : () => {};
    const stopLayers = phone ? store.onLayer(allowSwitch) : () => {};
    const stopClock = store.onClock((layer) => layer === id && followClock(store, id, widgets));

    return {
      element: card,
      dispose: () => {
        if (phone) WIDE.removeEventListener('change', onWide);
        tools?.sync(false);
        stopTv();
        stopLayers();
        stopClock();
        if (this.phoneOpen === id) this.openApp(null);
      },
      sync: (state) => {
        // The site's author may have renamed the layer's button.
        const button = layerButton(id, manifest, state);
        setText(heading, button.name);
        setText(about, button.description);
        syncPhoneHow();
        about.hidden = !button.description;
        power.checked = state.active;
        card.classList.toggle('is-active', state.active);
        if (phone) {
          const isOpen = this.phoneOpen === id;
          card.classList.toggle('is-open', isOpen);
          back.hidden = !isOpen;
          body.hidden = !isOpen;
          if (shownIcon !== button.icon) badge.replaceChildren(icon(button.icon, 28));
          shownIcon = button.icon;
          // The grid shows the switch's state as a lit icon; screen readers hear it (#1006).
          const label = state.active ? t('Open {name}, on the table', { name: button.name }) : t('Open {name}', { name: button.name });
          if (open.getAttribute('aria-label') !== label) open.setAttribute('aria-label', label);
          // Off: the big button, or the note when phones may not switch; on: the header's switch.
          const may = !power.hidden;
          showSpot.hidden = state.active;
          show.hidden = !may;
          held.hidden = may;
          card.classList.toggle('is-off', !state.active);
          for (const part of [controls, ...(tools ? [tools.element] : [])]) part.classList.toggle('is-off', !state.active);
          if (isOpen && !about.classList.contains('is-whole')) requestAnimationFrame(() => (more.hidden = about.hidden || about.scrollHeight <= about.clientHeight + 1));
        } else body.hidden = !state.active;
        for (const w of widgets) {
          w.row.hidden = !isVisible(w.control, state.params) || (phone && Boolean(state.hide?.includes(w.control.id)));
          w.sync(clockParam(store, id, w.control, state.params), state.params, state.shared);
        }
        whatsOn.sync(state.active ? state.shared : undefined);
        tools?.sync(state.active && (!phone || this.phoneOpen === id));
      },
    };
  }
}

/** A layer's button on the rail: press to open or close, hold or Shift-click to add it to the open one. */
function railButton(store: Store, connection: Connection, id: string, open: () => void) {
  const card = el('div', 'layer-button-card');
  const press = el('button', 'layer-button');
  press.type = 'button';
  const badge = el('span', 'layer-button-icon');
  const name = el('span', 'layer-button-name');
  // A layer that is on but not running (#259) says so under its name, never a dead button.
  const note = el('span', 'layer-button-note', t('Not available right now'));
  note.hidden = true;
  press.append(badge, name, note);
  // Hold the button (or Shift-click it) to add the layer to the open one (#473). A ring grows
  // round the icon; letting go or leaving the button before it closes adds nothing.
  // `ring`: the ring shows, so letting go after it showed is a hold given up, not a press.
  let hold: { timer: number; started: number; ring: boolean } | undefined;
  let swallow = false;
  const HOLD_SHOWS_MS = 180;
  const HOLD_MS = 750;
  const ALONE_SHOWN_MS = 3000;
  const stopHold = (cancelled: boolean) => {
    if (!hold) return;
    clearTimeout(hold.timer);
    if (cancelled && hold.ring && performance.now() - hold.started >= HOLD_SHOWS_MS) swallow = true;
    hold = undefined;
    press.classList.remove('is-holding');
  };
  // A layer that cannot join says why when held, and stays shut: the other layer stays open.
  const alone = el('span', 'layer-button-note layer-button-alone');
  alone.hidden = true;
  alone.setAttribute('role', 'status');
  press.append(alone);
  let aloneTimer = 0;
  press.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    swallow = false;
    const started = performance.now();
    if (!canJoin(store, id)) {
      if (!whyAlone(store, id)) return;
      hold = {
        started,
        ring: false,
        timer: window.setTimeout(() => {
          hold = undefined;
          swallow = true;
          alone.textContent = whyAlone(store, id) ?? '';
          alone.hidden = !alone.textContent;
          clearTimeout(aloneTimer);
          aloneTimer = window.setTimeout(() => (alone.hidden = true), ALONE_SHOWN_MS);
        }, HOLD_MS),
      };
      return;
    }
    const show = window.setTimeout(() => {
      if (hold?.started === started) press.classList.add('is-holding');
    }, HOLD_SHOWS_MS);
    hold = {
      started,
      ring: true,
      timer: window.setTimeout(() => {
        clearTimeout(show);
        hold = undefined;
        press.classList.remove('is-holding');
        swallow = true;
        void joinLayer(store, connection, id).catch(() => {});
      }, HOLD_MS),
    };
  });
  for (const type of ['pointerup', 'pointerleave', 'pointercancel'] as const) press.addEventListener(type, () => stopHold(true));
  // A long press on a touch screen would open the browser's menu.
  press.addEventListener('contextmenu', (event) => event.preventDefault());
  press.addEventListener('click', (event) => {
    if (swallow) {
      swallow = false;
      return;
    }
    if (event.shiftKey && canJoin(store, id)) {
      void joinLayer(store, connection, id).catch(() => {});
      return;
    }
    const state = store.item(id);
    // A layer a group is showing is opened from its own button: it leaves the group and stays.
    if (state?.active && !state.by) void store.activate(connection, id, false).catch(() => {});
    else open();
  });
  card.append(press);
  return { card, press, badge, name, note };
}

/** The open layer's card in the centre: its name, words, credit, Close and "How this works". */
function openHead(store: Store, connection: Connection, id: string, manifest: LayerManifest) {
  const body = el('section', 'layer-card layer-open');
  body.dataset.layer = id;
  // A tool kept alongside the open layer (the phones' sketch) takes one line under it.
  body.classList.toggle('is-alongside', Boolean(manifest.alongside));
  const heading = el('h2', 'layer-open-name');
  const about = el('p', 'layer-about');
  // Who made what the layer shows (#659), small under its words.
  const credit = el('p', 'layer-credit');
  credit.hidden = true;
  const words = el('header', 'layer-open-head');
  const mark = el('span', 'layer-button-icon');
  const text = el('div');
  text.append(heading, about, credit);
  // Close (#918): the open layer said nowhere how to leave it but its rail button.
  const close = el('button', 'layer-close');
  close.type = 'button';
  close.append(icon('close', 20), el('span', undefined, t('Close')));
  close.addEventListener('click', () => void store.activate(connection, id, false).catch(() => {}));
  // How this works (#1021): the method, what the table shows and the work it is built on.
  const how = el('button', 'layer-close layer-how-button');
  how.type = 'button';
  how.append(icon('info', 20), el('span', undefined, t('How this works')));
  how.hidden = true;
  how.addEventListener('click', () => {
    const now = store.manifest(manifest.id) ?? manifest;
    document.body.append(howSheet(heading.textContent ?? now.name, now, credit.textContent || undefined, store.item(id)?.button));
  });
  // With the table's "Show how it works" (#1023, on unless switched off) it sits under the
  // controls as soon as the layer opens, and the button steps aside.
  const inlineHow = howZone(store, id, manifest, 'section', false, () => how.click());
  const syncHow = () => {
    const state = store.item(id);
    // A set's main layer shows inside the set's card, under the set's own "How this works" (#1058).
    const set = setOf(store, id);
    const can = hasHow(store.manifest(manifest.id) ?? manifest, state?.button) && !(set && hasHow(store.manifest(store.item(set)!.layer)!, store.item(set)?.button));
    const inline = can && store.state.site.tv?.show_how !== false;
    how.hidden = !can || inline;
    inlineHow.sync(inline);
  };
  const stopHowTv = store.onTv(syncHow);
  words.append(mark, text, how, close);
  // While the layer is in trouble (#259) the centre says so above its controls.
  const troubleLine = el('p', 'layer-trouble', t('Not available right now. It is starting again by itself.'));
  troubleLine.hidden = true;
  return { body, heading, about, credit, words, mark, troubleLine, inlineHow, syncHow, stopHowTv };
}

function layerHero(store: Store, connection: Connection, id: string, manifest: LayerManifest) {
  // The layer's hero, its one large way in, sits under its name (#137).
  const hero = el('div', 'layer-hero');
  hero.hidden = true;
  const heroCleanups: (() => void)[] = [];
  let heroHandlers: PanelHandlers | void = undefined;
  const module = layerModule(manifest.id);
  // A layer drawn by blocks has no code; its hero is a small map of its data and its places (#342).
  const heroOf =
    module?.hero ??
    (!module && hasRecipeHero(manifest.recipe) ? (ctx: PanelContext, place: HTMLElement) => recipeHero(ctx, place, () => store.manifest(manifest.id)?.recipe, () => store.state.layers[manifest.id]?.step?.index ?? 0) : undefined);
  if (heroOf) {
    const ctx: PanelContext = Object.assign(Object.create(baseContext(store, connection, id)), {
      panel: 'hero',
      onCleanup: (cleanup: () => void) => heroCleanups.push(cleanup),
    });
    try {
      heroHandlers = heroOf(ctx, hero);
      hero.hidden = false;
    } catch (error) {
      console.error(`[${id}] hero`, error);
    }
  }
  return { hero, heroCleanups, heroHandlers };
}

function layerStage(store: Store, connection: Connection, id: string, manifest: LayerManifest) {
  const module = layerModule(manifest.id);
  // The layer's own stage (#283): the centre under its name, for a map app of its own.
  const stage = el('div', 'layer-stage');
  stage.hidden = true;
  const stageCleanups: (() => void)[] = [];
  let stageHandlers: PanelHandlers | void = undefined;
  // A layout of panels (#357): the centre built from widgets, with no code.
  let stagePanels: { sync(): void; dispose(): void } | undefined;
  const layout = typeof manifest.stage === 'object' && manifest.stage !== null ? manifest.stage : undefined;
  if (layout) {
    stage.classList.add('layer-stage-panels');
    try {
      stagePanels = mountStage(stage, store, connection, id, layout);
      stageCleanups.push(() => stagePanels!.dispose());
      stage.hidden = false;
    } catch (error) {
      console.error(`[${id}] stage`, error);
    }
  }
  if (manifest.stage === 'custom' && module?.stage) {
    const ctx: PanelContext = Object.assign(Object.create(baseContext(store, connection, id)), {
      panel: 'stage',
      onCleanup: (cleanup: () => void) => stageCleanups.push(cleanup),
    });
    try {
      stageHandlers = module.stage(ctx, stage);
      stage.hidden = false;
    } catch (error) {
      console.error(`[${id}] stage`, error);
    }
  }
  return { stage, stageCleanups, stageHandlers, stagePanels, layout };
}

function controlTiers(widgets: Widget[]) {
  // Controls by tier: primary ones large and first, then the rest in a row, then "More settings", closed.
  const tierOf = (w: Widget) => w.control.tier ?? 'secondary';
  const primary = el('div', 'controls controls-primary');
  const controls = el('div', 'controls');
  const more = el('details', 'controls-more');
  const moreRows = el('div', 'controls');
  more.append(el('summary', undefined, t('More settings')), moreRows);
  primary.append(...widgets.filter((w) => tierOf(w) === 'primary').map((w) => w.row));
  controls.append(...widgets.filter((w) => tierOf(w) === 'secondary').map((w) => w.row));
  moreRows.append(...widgets.filter((w) => tierOf(w) === 'more').map((w) => w.row));
  return { primary, controls, more, moreRows };
}

/** Closes the open layers and groups other than `id`, as opening one from its button does. Tools kept alongside, the map at rest and what a group shows (the host takes those off with it) stay. */
function closeOthers(store: Store, connection: Connection, id: string): void {
  for (const other of (store.state.top ?? []).map((entry) => entry.ref)) {
    const state = store.item(other);
    const manifest = state && store.manifest(state.layer);
    if (other === id || !state?.active || state.by || !manifest || isAtRest(manifest, state) || manifest.alongside) continue;
    void store.activate(connection, other, false).catch(() => {});
  }
}

/** The credit the table wrote for a layer, in the visitors' language. */
function state0Credit(store: Store, id: string): string | undefined {
  const credit = store.state.layers[id]?.button?.credit;
  return credit ? t(credit) : undefined;
}

/**
 * A layer's "How this works" in place (#1023): under the controller's controls, or a phone's
 * section to open. Drawn again only when its words change: the table's boxes, the layer's own,
 * the credit or the visitors' language.
 */
/** The set `id` is the main layer of, while the set shows it (#1058): its card sits inside the set's. */
function setOf(store: Store, id: string): string | undefined {
  const by = store.state.layers[id]?.by;
  const group = by && by !== id ? store.group(by) : undefined;
  return group?.kind === 'set' && group.members[0] === id ? by : undefined;
}

function howZone(store: Store, id: string, manifest: LayerManifest, kind: 'section' | 'details', withCredit: boolean, more?: () => void) {
  const element = el(kind, kind === 'details' ? 'phone-how' : 'layer-how-inline');
  element.hidden = true;
  let drawn = '';
  let opened: boolean | undefined;
  return {
    element,
    sync(show: boolean, open = false): void {
      element.hidden = !show;
      if (!show) return;
      const now = store.manifest(manifest.id) ?? manifest;
      const button = store.item(id)?.button;
      const credit = withCredit ? state0Credit(store, id) : undefined;
      const key = JSON.stringify([button?.info ?? null, now.about ?? null, credit ?? '', language()]);
      if (key !== drawn) {
        drawn = key;
        const content = howItWorks(now, credit, button);
        if (kind === 'details') element.replaceChildren(el('summary', undefined, t('How this works')), content);
        else {
          // Under the controls only the first box shows, so the card fits the screen without a
          // scroll; the rest is one tap away in the sheet.
          const parts = [...content.children];
          if (more && parts.length > 1) {
            for (const part of parts.slice(1)) part.remove();
            const rest = el('button', 'layer-how-more', t('More about how it works'));
            rest.type = 'button';
            rest.addEventListener('click', more);
            content.append(rest);
          }
          element.replaceChildren(el('h3', 'layer-how-title', t('How this works')), content);
        }
      }
      // Opened or closed when the table's switch changes; a visitor's own tap stays until then.
      if (element instanceof HTMLDetailsElement && opened !== open) element.open = opened = open;
    },
  };
}

/** "How this works" over the controller's centre (#1021): read, then closed with the button or a tap outside. */
function howSheet(name: string, manifest: LayerManifest, credit: string | undefined, button?: LayerButton): HTMLElement {
  const sheet = el('div', 'how-sheet');
  sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-modal', 'true');
  sheet.setAttribute('aria-label', t('How {name} works', { name }));
  const card = el('div', 'how-card');
  const head = el('header', 'how-head');
  const close = el('button', 'layer-close');
  close.type = 'button';
  close.append(icon('close', 20), el('span', undefined, t('Close')));
  const shut = () => {
    sheet.remove();
    removeEventListener('keydown', onKey);
  };
  const onKey = (event: KeyboardEvent) => event.key === 'Escape' && shut();
  addEventListener('keydown', onKey);
  close.addEventListener('click', shut);
  sheet.addEventListener('click', (event) => event.target === sheet && shut());
  const mark = el('span', 'layer-button-icon');
  mark.append(icon(manifest.icon, 24));
  head.append(mark, el('h2', undefined, t('How {name} works', { name })), close);
  card.append(head, howItWorks(manifest, credit, button));
  sheet.append(card);
  queueMicrotask(() => close.focus());
  return sheet;
}

/** Sets an element's words only when they differ, so a steady value costs the page nothing. */
function setText(element: HTMLElement, text: string): void {
  if (element.textContent !== text) element.textContent = text;
}

/** The parts of a manifest a card is built from once: when they change, the card is built again (#1211). */
function cardShape(manifest: LayerManifest): string {
  return JSON.stringify([manifest.controls ?? [], manifest.entities ?? [], manifest.stage ?? null, manifest.tools ?? []]);
}
