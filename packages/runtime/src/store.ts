import { clockAt, clockControl, setSessionSound, setSiteFeeds, setTableTimeZone } from '@mrstudio/sdk';
import type { Connection, GroupState, LayerManifest, LayerState, Participant, SessionState, TvConfig, Welcome, DisplayQuality } from '@mrstudio/sdk';

/** How often a running play head moves a slider or a panel (#373). */
const CLOCK_TICK_MS = 100;

type LayerListener = (layer: string, state: LayerState, previous: LayerState | undefined) => void;
type GroupListener = (group: string, state: GroupState, previous: GroupState | undefined) => void;

/** What `state.scene` carries: everything that plays and how the table is arranged (the host's `played()`). */
export type Played = Pick<SessionState, 'scene' | 'layers' | 'groups' | 'top' | 'base' | 'at_rest' | 'labels' | 'library'>;
const ARRANGEMENT = ['top', 'base', 'at_rest', 'labels', 'library'] as const;

/** The package name a group goes by on the controller and phones: `group:slideshow`, `group:set`. */
export const groupPackage = (kind: GroupState['kind']): string => `group:${kind}`;

/** What a group is called and shows as on a rail when its card names nothing. */
const GROUP_MANIFESTS: Record<GroupState['kind'], LayerManifest> = {
  set: { api: 1, id: groupPackage('set'), name: 'Layer set', icon: 'layers', category: 'analysis', controls: [] },
  reveal: { api: 1, id: groupPackage('reveal'), name: 'Reveal', icon: 'swipe', category: 'analysis', controls: [] },
  slideshow: { api: 1, id: groupPackage('slideshow'), name: 'Slideshow', icon: 'images', category: 'analysis', controls: [] },
};

/**
 * A group as the controller and phones treat a button: open or closed, its button, and for a
 * slideshow where Next is. A reveal has a layer of its own (its drawing, with the group's id),
 * which the rails use instead.
 */
export function groupItem(group: GroupState): LayerState {
  const step = group.step;
  return {
    layer: groupPackage(group.kind),
    active: group.active,
    intensity: 1,
    params: {},
    shared: {},
    button: group.button,
    ...(group.top ? { top: true as const } : {}),
    ...(group.by ? { by: group.by } : {}),
    ...(step ? { step: { index: step.index, count: step.count, playing: step.playing, titles: step.titles } } : {}),
  };
}

/** The surface's copy of the session state. It only changes when the host says so. */
export class Store {
  state: SessionState;
  manifests: LayerManifest[];
  surface: number;
  /** A phone that joined a full table (#462): it looks, and joins again for a seat when one frees up. */
  watching: boolean;
  /** Puts a manifest in the visitors' language (#80). Unset: as written, in English. */
  private translate: ((manifest: LayerManifest) => LayerManifest) | null = null;
  private translated = new WeakMap<LayerManifest, LayerManifest>();
  private layerListeners = new Set<LayerListener>();
  private groupListeners = new Set<GroupListener>();
  private participantListeners = new Set<(participants: Participant[]) => void>();
  private sceneListeners = new Set<(scene: string[]) => void>();
  private removedListeners = new Set<(layer: string) => void>();
  private tvListeners = new Set<(tv: TvConfig | null) => void>();
  private displayListeners = new Set<(quality: DisplayQuality) => void>();
  private catalogListeners = new Set<(layer: string) => void>();
  private settingsListeners = new Set<() => void>();
  private clockListeners = new Set<(layer: string) => void>();
  private clockTimer = 0;
  private readonly connection: Connection;
  /** Recipes tried on hover in the Look gallery, by layer: drawn on this page only, never sent or saved. */
  private previews = new Map<string, LayerManifest>();
  /** The table style as saved, while another is tried on hover (Design › Table styles). */
  private savedPalette: { palette: SessionState['site']['palette'] } | null = null;

  constructor(connection: Connection, welcome: Welcome) {
    this.connection = connection;
    this.state = welcome.state;
    setTableTimeZone(welcome.state.site?.timezone); // times without a zone read in the table's (#823)
    setSiteFeeds(welcome.state.site?.feeds); // feeds are mapped as site.json says (#822)
    this.manifests = welcome.manifests;
    this.surface = welcome.surface;
    this.watching = welcome.watching === true;
    connection.on('state.layer', (p: { layer: string; state: LayerState }) => this.setLayer(p.layer, p.state));
    connection.on('state.group', (p: { group: string; state: GroupState }) => this.setGroup(p.group, p.state));
    connection.on('state.scene', (p: Played) => this.setScene(p));
    connection.on('state.participants', (p: { participants: Participant[] }) => {
      this.state.participants = p.participants;
      for (const listener of this.participantListeners) listener(p.participants);
    });
    // The controller's table settings changed (a theme picked in the setup guide).
    // Phones join somewhere else now: through the relay, or back on the local network (#89).
    setSessionSound(this.state.session?.sound !== false);
    connection.on('session.changed', (p: { session: SessionState['session'] }) => {
      this.state.session = p.session;
      setSessionSound(p.session?.sound !== false);
      for (const listener of this.participantListeners) listener(this.state.participants);
    });
    connection.on('site.tv', (p: { tv: TvConfig | null }) => {
      this.state.site.tv = p.tv;
      for (const listener of this.tvListeners) listener(p.tv);
    });
    // How the table renders changed (the quality on the editor's Display tab, #134).
    connection.on('site.display', (p: { display: SessionState['site']['display'] }) => {
      this.state.site = { ...this.state.site, display: p.display };
      for (const listener of this.displayListeners) listener(p.display?.quality ?? 'good');
    });
    // A layer drawn by blocks was saved or removed (the layer builder), or the table's palette changed.
    connection.on('catalog.changed', (p: { manifest: LayerManifest }) => {
      const at = this.manifests.findIndex((m) => m.id === p.manifest.id);
      if (at >= 0) this.manifests[at] = p.manifest;
      else this.manifests.push(p.manifest);
      this.previews.delete(p.manifest.id);
      for (const listener of this.catalogListeners) listener(p.manifest.id);
    });
    connection.on('catalog.removed', (p: { id: string }) => {
      this.manifests = this.manifests.filter((m) => m.id !== p.id);
      for (const listener of this.catalogListeners) listener(p.id);
    });
    // The table's name, time zone or branding changed (Table settings, #73).
    connection.on('site.settings', (p: Pick<SessionState['site'], 'name' | 'timezone' | 'branding'>) => {
      this.state.site = { ...this.state.site, name: p.name, timezone: p.timezone, branding: p.branding };
      setTableTimeZone(p.timezone);
      for (const listener of this.settingsListeners) listener();
    });
    connection.on('palette.changed', (p: { palette: SessionState['site']['palette'] }) => {
      // A style tried on hover stays on show until the pointer leaves; the saved one waits behind it.
      if (this.savedPalette) return void (this.savedPalette = { palette: p.palette });
      this.state.site = { ...this.state.site, palette: p.palette };
      for (const listener of this.catalogListeners) listener('');
    });
    // After a reconnect or a resync, take the host's state wholesale.
    const replace = (message: Welcome) => {
      this.surface = message.surface ?? this.surface;
      this.state = { ...message.state, scene: this.state.scene, layers: this.state.layers, groups: this.state.groups };
      setTableTimeZone(message.state.site?.timezone);
      setSiteFeeds(message.state.site?.feeds);
      this.manifests = message.manifests ?? this.manifests;
      this.setScene(message.state);
      for (const listener of this.participantListeners) listener(this.state.participants);
    };
    connection.on('welcome', (message: Welcome) => message !== welcome && replace(message));
    connection.on('resync', replace);
  }

  /** The group `id`, or undefined. */
  group(id: string): GroupState | undefined {
    return this.state.groups[id];
  }

  /** Runs when a group opens, closes, moves to another slide or switches a member. */
  onGroup(listener: GroupListener): () => void {
    this.groupListeners.add(listener);
    return () => this.groupListeners.delete(listener);
  }

  layer(id: string): LayerState {
    const state = this.state.layers[id];
    if (!state) throw new Error(`unknown layer '${id}'`);
    return state;
  }

  /** This surface's own seat, when it is a phone. */
  me(): Participant | undefined {
    return this.state.participants.find((p) => p.surface === this.surface);
  }

  /** Where a layer's play head is now (#373), in its time control's units, or null without one. */
  clockNow(layer: string): number | null {
    const state = this.state.layers[layer];
    return clockAt(state?.clock, this.connection.hostNow(), clockControl(this.manifest(state?.layer ?? '')));
  }

  /**
   * A layer's params with its time control at the play head while that runs (#373), so a slider
   * or a panel shows the time the table is at, not where play started.
   */
  paramsNow(layer: string): Record<string, unknown> {
    const state = this.state.layers[layer];
    const params = (state?.params ?? {}) as Record<string, unknown>;
    if (!state?.clock || state.clock.rate === 0) return params;
    const time = clockControl(this.manifest(state.layer));
    const now = this.clockNow(layer);
    return time && now !== null ? { ...params, [time.id]: Math.round(now / (time.step ?? 1e-6)) * (time.step ?? 1e-6) } : params;
  }

  /**
   * Runs about ten times a second for each layer whose play head is running (#373), so a slider
   * or a panel follows the time between the table's updates. Returns a function that stops it.
   */
  onClock(listener: (layer: string) => void): () => void {
    this.clockListeners.add(listener);
    if (!this.clockTimer) {
      this.clockTimer = window.setInterval(() => {
        for (const [layer, state] of Object.entries(this.state.layers)) {
          if (!state.active || !state.clock || state.clock.rate === 0) continue;
          for (const each of this.clockListeners) each(layer);
        }
      }, CLOCK_TICK_MS);
    }
    return () => {
      this.clockListeners.delete(listener);
      if (this.clockListeners.size === 0) {
        clearInterval(this.clockTimer);
        this.clockTimer = 0;
      }
    };
  }

  onLayer(listener: LayerListener): () => void {
    this.layerListeners.add(listener);
    return () => this.layerListeners.delete(listener);
  }

  /** Hands out manifests through `translate` from now on (#80); null for as written. */
  useTranslation(translate: ((manifest: LayerManifest) => LayerManifest) | null): void {
    this.translate = translate;
    this.translated = new WeakMap();
  }

  /** The catalogue entry for a layer package, in the visitors' language on their screens. */
  /** What plays as `id` on a rail or a phone: the layer, or the group as a button (see `groupItem`). */
  item(id: string): LayerState | undefined {
    const layer = this.state.layers[id];
    const group = this.state.groups?.[id];
    if (layer) {
      // A reveal's own drawing has the reveal's id and says the reveal shows it: as a button it is
      // the reveal, shown only by what shows the reveal (a slideshow), so pressing it again closes it.
      if (layer.by !== id || !group) return layer;
      const { by: _self, ...own } = layer;
      return group.by ? { ...own, by: group.by } : own;
    }
    return group ? this.withIcon(groupItem(group), group) : undefined;
  }

  /** A set without an icon of its own wears its main layer's, as that layer did on its own (#1060). */
  private withIcon(item: LayerState, group: GroupState): LayerState {
    if (group.kind !== 'set' || item.button?.icon) return item;
    const main = this.state.layers[group.members[0] ?? ''];
    const icon = main?.button?.icon ?? (main ? this.manifest(main.layer)?.icon : undefined);
    return icon ? { ...item, button: { ...item.button, icon } as LayerState['button'] } : item;
  }

  /** Every layer and group by id, groups as buttons; a slideshow always says how many slides it has. */
  states(): Record<string, LayerState> {
    const out: Record<string, LayerState> = { ...this.state.layers };
    for (const [id, group] of Object.entries(this.state.groups ?? {})) {
      if (id in out) continue;
      const item = this.withIcon(groupItem(group), group);
      if (group.kind === 'slideshow' && !item.step) item.step = { index: 0, count: group.members.length, playing: false };
      out[id] = item;
    }
    return out;
  }

  /** Whether `id` is a group: opened with `group.activate`, not `layer.activate`. */
  isGroup(id: string): boolean {
    return Boolean(this.state.groups?.[id]);
  }

  /** Moves a slideshow or a layer's own steps on (`group.step` or `layer.step`). */
  step(connection: Connection, id: string, to: string | number): Promise<unknown> {
    return this.isGroup(id) ? connection.request('group.step', { group: id, to }) : connection.request('layer.step', { layer: id, to });
  }

  /** Plays or holds a slideshow, or a layer's own steps. */
  play(connection: Connection, id: string, playing: boolean): Promise<unknown> {
    return this.isGroup(id) ? connection.request('group.play', { group: id, playing }) : connection.request('layer.play', { layer: id, playing });
  }

  /** Opens or closes a layer or a group. */
  activate(connection: Connection, id: string, active: boolean): Promise<unknown> {
    return this.isGroup(id) ? connection.request('group.activate', { group: id, active }) : connection.request('layer.activate', { layer: id, active });
  }

  manifest(layer: string): LayerManifest | undefined {
    const kind = layer.startsWith('group:') ? (layer.slice(6) as GroupState['kind']) : undefined;
    const manifest = (kind && GROUP_MANIFESTS[kind]) || this.previews.get(layer) || this.manifests.find((manifest) => manifest.id === layer);
    if (!manifest || !this.translate) return manifest;
    let done = this.translated.get(manifest);
    if (!done) this.translated.set(manifest, (done = this.translate(manifest)));
    return done;
  }

  /**
   * Runs when a layer of the catalogue was saved, added or removed (by its id), or with
   * an empty id when the table's palette changed. Returns a function that stops it.
   */
  /** The table's name, time zone or branding changed. Returns a function that stops listening. */
  onSettings(listener: () => void): () => void {
    this.settingsListeners.add(listener);
    return () => this.settingsListeners.delete(listener);
  }

  /**
   * Shows layer `layer` drawn by `recipe` on this page only (a look tried on hover in the Look
   * gallery), or as saved again with null. Nothing is sent: moving off leaves nothing changed.
   */
  previewRecipe(layer: string, recipe: LayerManifest['recipe'] | null): void {
    const saved = this.manifests.find((m) => m.id === layer);
    if (!saved) return;
    if (recipe) this.previews.set(layer, { ...saved, recipe });
    else if (!this.previews.delete(layer)) return;
    for (const listener of this.catalogListeners) listener(layer);
  }

  /** Whether a look or a style is being tried on hover: the editor's chrome waits until it is over. */
  get previewing(): boolean {
    return this.savedPalette !== null || this.previews.size > 0;
  }

  /** Shows the table in another style on this page only (hovering Design › Table styles), or the saved one again with undefined. */
  previewPalette(palette: SessionState['site']['palette'] | undefined): void {
    if (palette === undefined) {
      if (!this.savedPalette) return;
      this.state.site = { ...this.state.site, palette: this.savedPalette.palette };
      this.savedPalette = null;
    } else {
      this.savedPalette ??= { palette: this.state.site.palette };
      this.state.site = { ...this.state.site, palette };
    }
    for (const listener of this.catalogListeners) listener('');
  }

  onCatalog(listener: (layer: string) => void): () => void {
    this.catalogListeners.add(listener);
    return () => this.catalogListeners.delete(listener);
  }

  /** Runs after the table's arrangement changed: layers or groups added, removed or reordered, the controller's list, Base, At rest, labels or the library. */
  onScene(listener: (scene: string[]) => void): () => void {
    this.sceneListeners.add(listener);
    return () => this.sceneListeners.delete(listener);
  }

  /** Runs when a layer left the scene, before `onScene`. */
  onRemoved(listener: (layer: string) => void): void {
    this.removedListeners.add(listener);
  }

  /** Runs when the site's `tv` settings change. */
  /** Called with the table's quality whenever it changes. */
  onDisplay(listener: (quality: DisplayQuality) => void): () => void {
    this.displayListeners.add(listener);
    return () => this.displayListeners.delete(listener);
  }

  onTv(listener: (tv: TvConfig | null) => void): () => void {
    this.tvListeners.add(listener);
    return () => this.tvListeners.delete(listener);
  }

  onParticipants(listener: (participants: Participant[]) => void): void {
    this.participantListeners.add(listener);
  }

  private setScene(played: Played): void {
    const { scene, layers } = played;
    for (const layer of Object.keys(this.state.layers)) {
      if (layer in layers) continue;
      delete this.state.layers[layer];
      for (const listener of this.removedListeners) listener(layer);
    }
    const arranged = (state: Partial<Played>) =>
      JSON.stringify([state.scene, ...ARRANGEMENT.map((k) => state[k]), Object.entries(state.groups ?? {}).map(([id, g]) => [id, g.kind, g.members, g.places, g.settings, g.button])]);
    const changed = arranged(played) !== arranged(this.state);
    this.state.scene = scene;
    for (const key of ARRANGEMENT) (this.state as unknown as Record<string, unknown>)[key] = played[key];
    const groups = played.groups ?? {};
    for (const id of Object.keys(this.state.groups ?? {})) if (!(id in groups)) delete this.state.groups[id];
    this.state.groups ??= {};
    for (const [id, group] of Object.entries(groups)) this.setGroup(id, group);
    for (const layer of scene) this.setLayer(layer, layers[layer]!);
    if (changed) for (const listener of this.sceneListeners) listener(scene);
  }

  private setGroup(id: string, state: GroupState): void {
    const previous = this.state.groups[id];
    this.state.groups[id] = state;
    for (const listener of this.groupListeners) listener(id, state, previous);
  }

  /**
   * A patch that stops a layer's play, with the time where its play head is now (#403). Whoever
   * pressed pause says where the time stopped, so the table follows that time rather than sending
   * its own a slow frame later, and a time set right after the stop is not overwritten.
   */
  withStopTime(layer: string, patch: Record<string, unknown>): Record<string, unknown> {
    const state = this.state.layers[layer];
    const manifest = this.manifest(state?.layer ?? '');
    const play = manifest?.controls?.find((c) => c.clock === 'play');
    const time = clockControl(manifest);
    if (!state?.clock || state.clock.rate === 0 || !play || !time || patch[play.id] !== false || time.id in patch) return patch;
    const now = this.clockNow(layer);
    if (now === null) return patch;
    const step = time.step ?? 1e-6;
    return { ...patch, [time.id]: Math.round(now / step) * step };
  }

  private setLayer(layer: string, state: LayerState): void {
    const previous = this.state.layers[layer];
    // Paused, the time stands still here at once (#403): the table's own word that its play head
    // stopped can come a slow frame later, and until then the time would run on on every view.
    const play = this.manifest(state.layer)?.controls?.find((c) => c.clock === 'play');
    if (play && state.params?.[play.id] === false && state.clock && state.clock.rate !== 0) {
      const at = this.connection.hostNow();
      const value = clockAt(state.clock, at, clockControl(this.manifest(state.layer)));
      if (value !== null) state = { ...state, clock: { value, rate: 0, at } };
    }
    this.state.layers[layer] = state;
    for (const listener of this.layerListeners) listener(layer, state, previous);
  }
}

/** The keys whose values differ between two flat records. */
export function changedKeys(a: Record<string, unknown> | undefined, b: Record<string, unknown>): string[] {
  const keys = new Set([...Object.keys(a ?? {}), ...Object.keys(b)]);
  return [...keys].filter((key) => JSON.stringify(a?.[key]) !== JSON.stringify(b[key]));
}
