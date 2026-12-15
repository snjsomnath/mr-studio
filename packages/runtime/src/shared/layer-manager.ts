import { EngineClient, VoiceBed, resolvePalette, knownNeeds, clockControl, entityChanges, entityValues, hearsSound, layerRandom, onDataProblem, revealComplement, serviceClient, stepTransition, transitionGain } from '@mrstudio/sdk';
import type { LayerView, RevealShape } from '@mrstudio/sdk';
import type { Connection, DataProblem, EntityChange, EntitySet, GroupState, LayerHealth, LayerManifest, LayerModule, LayerPlayHead, LayerState, PanelContext, Sender, StepTransitionKind, TableContext, TableHandlers, TablePlayHead, ToolInput } from '@mrstudio/sdk';

import { Cues } from '../table/cues.ts';
import { describe, reportError } from './diagnostics.ts';
import { FaultCount, START_LIMIT_MS, noticeSlow } from './layer-faults.ts';
import { meter } from './perf.ts';
import { entitiesOnTable } from './entities.ts';
import { language, say } from './i18n.ts';
import { recipeModule } from './recipe-player.ts';
import { SoundPlayer } from './sound-player.ts';
import { layerModule, siteModuleProblem } from './registry.ts';
import { changedKeys } from './store.ts';
import type { Store } from './store.ts';
import type { TableView } from '../table/table.ts';

/**
 * Part of the map at rest: a layer in Base or At rest (docs/authoring-model.md). Tools kept
 * alongside the open layer (the phones' sketch) are not: they stay on whatever opens.
 */
export function isAtRest(manifest: LayerManifest, state: LayerState | undefined): boolean {
  return Boolean(state?.rest && !manifest.alongside);
}

interface Running {
  handlers: TableHandlers;
  /** Entity changes waiting for their set's `debounce_ms` of quiet (#279), by set. */
  entities?: Map<string, { ids: Set<string>; timer: ReturnType<typeof setTimeout> }>;
  cleanups: (() => void)[];
  frames: ((dt: number) => void)[];
  /** Set once activation finished; updates before that are folded into the first one. */
  ready: boolean;
  stopped: boolean;
}

/**
 * A slide coming in or going out (#43). `waiting` holds it until the slide coming in has
 * started, so the old slide stays on show while the new one loads; then both run the
 * transition of the new slide together.
 */
interface Fade {
  role: 'in' | 'out';
  /** The slideshow showing (or that showed) the layer. */
  sequence: string;
  waiting: boolean;
  since: number;
  kind: StepTransitionKind;
  seconds: number;
  t: number;
}

/** How long a step going out waits for the next one to start before it goes anyway. */
const WAIT_FOR_NEXT_MS = 4000;

/** Seconds before each new try of a layer in trouble (#259); the last repeats while it is on. */
export const RETRY_S = [1, 2, 5, 15, 60];

/** A layer that could not start or lost its data, and when it tries again. */
interface Trouble {
  reason: string;
  /** Tries made so far. */
  attempt: number;
  timer: ReturnType<typeof setTimeout> | undefined;
  /** The try came while the layer was hidden (the map at rest under an open layer): it starts when shown again. */
  paused?: boolean;
}

/**
 * Sends param changes for a layer, at most one request per animation frame, carrying the
 * latest values. `layer.set` changes the running session; the composer uses `scene.set`,
 * which also saves. `minInterval` (ms) spaces the requests further apart; phones use it to
 * stay inside the host's per-phone request limit while a slider is dragged.
 */
export function paramSender(
  connection: Connection,
  layer: string,
  options: { method?: 'layer.set' | 'scene.set'; minInterval?: number; store?: Store } = {},
): (patch: Record<string, unknown>) => void {
  const { method = 'layer.set', minInterval = 0, store } = options;
  let pending: Record<string, unknown> | null = null;
  let last = -Infinity;
  const flush = () => {
    // Sent already, by the other of the two timers below.
    if (!pending) return;
    const params = pending;
    pending = null;
    last = performance.now();
    connection.request(method, { layer, params }).catch((error) => console.warn(`[${layer}] ${error.message}`));
  };
  return (given) => {
    // A pause carries the time it stopped at (#403).
    const patch = store ? store.withStopTime(layer, given) : given;
    if (pending) {
      Object.assign(pending, patch);
      return;
    }
    pending = { ...patch };
    const wait = last + minInterval - performance.now();
    if (wait > 0) setTimeout(flush, wait);
    else {
      // Changes made in one frame go as one request. A window the browser thinks is hidden gets no
      // frames (a controller on a second screen of a Windows laptop, #655), so a timer sends it anyway.
      requestAnimationFrame(flush);
      setTimeout(flush, 50);
    }
  };
}

/**
 * Sends entity changes for a layer (#279), at most one request per animation frame for each set
 * and list of entities, carrying the latest values. `null` puts the entities back to their defaults.
 */
export function entitySender(connection: Connection, layer: string): (set: string, ids: string | string[], values: Record<string, unknown> | null) => void {
  const pending = new Map<string, { set: string; ids: string[]; values: Record<string, unknown> | null }>();
  return (set, ids, values) => {
    const list = Array.isArray(ids) ? ids : [ids];
    const key = JSON.stringify([set, list]);
    const waiting = pending.get(key);
    if (waiting) {
      waiting.values = values === null || waiting.values === null ? values : { ...waiting.values, ...values };
      return;
    }
    pending.set(key, { set, ids: list, values: values === null ? null : { ...values } });
    requestAnimationFrame(() => {
      const change = pending.get(key)!;
      pending.delete(key);
      const p = change.values === null ? { layer, set, ids: change.ids, reset: true } : { layer, set, ids: change.ids, values: change.values };
      connection.request('layer.entity', p).catch((error) => console.warn(`[${layer}] ${error.message}`));
    });
  };
}

type Base = Pick<PanelContext, 'site' | 'params' | 'shared' | 'setParams' | 'language' | 'say' | 'service' | 'selection' | 'select' | 'entity' | 'setEntity' | 'sendTool' | 'action' | 'view' | 'clock' | 'random'>;

/** A layer's play head as this view reads it (#373): the host's clock, carried on to now. */
export function playHead(store: Store, layer: string): LayerPlayHead {
  return {
    // While it runs, the host's play head carried on to now; otherwise the time control as set.
    now: () => {
      const state = store.state.layers[layer];
      if (state?.clock && state.clock.rate !== 0) return store.clockNow(layer);
      const time = clockControl(store.manifest(state?.layer ?? ''));
      const value = time ? state?.params[time.id] : undefined;
      return typeof value === 'number' ? value : null;
    },
    get running() {
      return (store.state.layers[layer]?.clock?.rate ?? 0) !== 0;
    },
  };
}

/** How far a play head may drift from what the views work out before the table sends it again (#373): a share of the control's range, and of the pace. */
const CLOCK_DRIFT = 0.002;
const CLOCK_PACE_DRIFT = 0.04;

/** Whether a new play head says no more than the last one sent does, carried on to now. */
function agrees(told: { value: number; rate: number; at: number }, value: number, rate: number, now: number, time: { min: number; max: number } | undefined): boolean {
  if (rate === 0 || told.rate === 0 ? rate !== told.rate : Math.abs(rate - told.rate) > Math.abs(rate) * CLOCK_PACE_DRIFT) return false;
  const span = time && time.max > time.min ? time.max - time.min : 0;
  let gap = Math.abs(told.value + (told.rate * (now - told.at)) / 1000 - value);
  // A time of day that wrapped at midnight is still where the views think.
  if (span > 0) gap = Math.min(gap % span, span - (gap % span));
  return gap <= Math.max(1e-9, span * CLOCK_DRIFT);
}

/** Fewest milliseconds between two pictures a table sends, and between two looks from a controller. */
const VIEW_SEND_MS = 90;
const VIEW_WATCH_MS = 80;

/**
 * `ctx.view` (#351): the table sends a picture to the host for the layer's controller, one at a
 * time and spaced out; the controller asks for anything newer than what it has.
 */
export function layerView(layer: string): LayerView {
  const url = `/api/layers/${encodeURIComponent(layer)}/view`;
  let sending = false;
  let lastSent = 0;
  return {
    send(canvas) {
      const now = performance.now();
      if (sending || now - lastSent < VIEW_SEND_MS || canvas.width === 0 || canvas.height === 0) return;
      sending = true;
      lastSent = now;
      const blob = 'convertToBlob' in canvas
        ? canvas.convertToBlob({ type: 'image/jpeg', quality: 0.86 })
        : new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.86));
      void blob
        .then((body) => (body ? fetch(url, { method: 'PUT', body }) : undefined))
        .catch(() => {})
        .finally(() => (sending = false));
    },
    watch(callback) {
      let revision = 0;
      let stopped = false;
      let timer = 0;
      const look = async () => {
        try {
          const response = await fetch(`${url}?after=${revision}`, { cache: 'no-store' });
          if (!stopped && response.status === 200) {
            revision = Number(response.headers.get('x-revision')) || revision + 1;
            const picture = await createImageBitmap(await response.blob());
            if (stopped) picture.close();
            else callback(picture);
          }
        } catch {
          // The host is away for a moment; look again.
        }
        if (!stopped) timer = window.setTimeout(look, VIEW_WATCH_MS);
      };
      void look();
      return () => {
        stopped = true;
        clearTimeout(timer);
      };
    },
  };
}

/** Shared read-only parts of a layer context, backed by the store. */
export function baseContext(store: Store, connection: Connection, layer: string): Base {
  return {
    get selection() {
      return store.state.layers[layer]?.selection ?? null;
    },
    select: (set, id) => {
      connection.request('layer.select', { layer, set, id }).catch((error) => console.warn(`[${layer}] ${error.message}`));
    },
    entity: (set, id) => {
      const spec = store.manifest(store.state.layers[layer]?.layer ?? '')?.entities?.find((s) => s.id === set);
      return spec ? entityValues(spec, store.layer(layer).params, id) : {};
    },
    setEntity: entitySender(connection, layer),
    sendTool: (tool, geometry) => connection.request<void>('tool.input', { layer, tool, geometry }),
    action: (id) => connection.request<void>('layer.action', { layer, action: id }),
    service: (id) => serviceClient(id),
    get language() {
      return language();
    },
    say: (text, vars) => say(text, store.manifest(store.state.layers[layer]?.layer ?? ''), vars),
    get site() {
      return store.state.site;
    },
    get params() {
      return store.layer(layer).params;
    },
    get shared() {
      return store.layer(layer).shared;
    },
    setParams: paramSender(connection, layer, { store }),
    view: layerView(layer),
    clock: playHead(store, layer),
    random: layerRandom(store.state.session.seed ?? 0, layer),
  };
}

/** Runs the `table` side of layers on the table surface, following the host's state. */
export class LayerManager {
  private running = new Map<string, Running>();
  private engine: EngineClient;
  private readonly cues: Cues;
  private last = performance.now();
  /** Slides of a slideshow fading in or out, by layer id. */
  private fades = new Map<string, Fade>();
  /** How strongly each instance shows while it fades: multiplied with its intensity. */
  private gains = new Map<string, number>();
  private readonly store: Store;
  private readonly connection: Connection;
  private readonly view: TableView;
  /** The shape each reveal's drawing shows its members through (#287); absent until it sets one. */
  private reveals = new Map<string, RevealShape | null>();
  /** Members a reveal's drawing gave a shape of their own (#349), by layer id. */
  private memberReveals = new Map<string, RevealShape | null>();
  /** Layers in trouble (#259), by instance: started again with a growing wait until they run. */
  private trouble = new Map<string, Trouble>();
  /** Layers starting now, with the first data problem heard while they did. */
  private starting = new Map<string, string | null>();
  /** Every layer's looping sound (docs/authoring-model.md, Sound). */
  private readonly sound = new SoundPlayer();
  /** Nobody has opened anything since the table went home (at start, or the idle reset). */
  private idle = true;

  constructor(store: Store, connection: Connection, view: TableView) {
    this.store = store;
    this.connection = connection;
    this.view = view;
    this.engine = new EngineClient(connection);
    this.cues = new Cues(view);
    view.setOrder(store.state.scene);
    store.onLayer((id, state, previous) => this.sync(id, state, previous));
    store.onGroup((id, state, previous) => this.groupChanged(id, state, previous));
    store.onRemoved((id) => {
      this.forget(id, false);
      this.stop(id);
      view.dropSlot(id);
    });
    store.onScene((scene) => view.setOrder(scene));
    // The table style changed (palette.changed): Base dims by its new backdrop.
    store.onCatalog((changed) => changed === '' && store.state.scene.forEach((id) => this.applyIntensity(id)));
    for (const id of store.state.scene) this.sync(id, store.layer(id), undefined);
    connection.on('layer.action', (p: { layer: string; action: string; participant?: Sender; words?: string }) =>
      this.running.get(p.layer)?.handlers.action?.(p.action, p.participant, p.words),
    );
    // Retry from the editor or the controller: a layer in trouble starts again now.
    connection.on('layer.retry', (p: { layer: string }) => this.retryNow(p.layer));
    onDataProblem((problem) => this.dataTrouble(problem));
    connection.on('tool.input', (p: ToolInput) => {
      const running = this.running.get(p.layer);
      if (!running) return;
      // Something placed from a phone or the controller: pull eyes back to where it landed (#105).
      // A pick made on this table's own view needs no cue: people are already looking at it.
      if (p.from !== store.surface && this.cueFor(p)) this.cues.play(p.geometry, p.participant?.colour, p.participant?.avatar);
      running.handlers.tool?.(p);
    });
    connection.on('table.intro', () => (this.idle = true));
    requestAnimationFrame(this.frame);
    meter.start();
  }

  /** Plays every layer's sound: open layers at their place's volume, At rest under them, ducked. */
  private playSound(dt: number): void {
    const { scene, layers, site, session } = this.store.state;
    const open = scene.some((id) => this.opensOver(id));
    if (open) this.idle = false;
    const entries = [];
    for (const id of scene) {
      const state = layers[id];
      if (!state?.sound) continue;
      const module = layerModule(state.layer) as LayerModule | undefined;
      entries.push({
        id,
        sound: state.sound,
        on: state.active,
        atRest: this.atRest(id),
        place: state.place?.volume ?? undefined,
        loudness: module?.loudness?.(state.params),
      });
    }
    const mix = (site.table as { sound?: import('@mrstudio/sdk').TableSound } | null | undefined)?.sound;
    this.sound.update(entries, { mix, open, idle: this.idle, muted: session.sound === false }, dt);
  }

  /** A layer in Base or At rest: part of the map at rest. */
  private atRest(id: string): boolean {
    const state = this.store.state.layers[id];
    const manifest = state ? this.store.manifest(state.layer) : undefined;
    return Boolean(state && manifest && isAtRest(manifest, state));
  }

  /** A layer opened over the map: on, from the controller or by a group, not part of the map at rest and not a tool kept alongside. */
  private opensOver(id: string): boolean {
    const state = this.store.state.layers[id];
    const manifest = state ? this.store.manifest(state.layer) : undefined;
    return Boolean(state?.active && manifest && !manifest.alongside && !isAtRest(manifest, state));
  }

  /**
   * Whether the map at rest's layer `id` steps aside for an open layer (#300). Any open layer turns
   * the map's life off (traffic, street life, lights, trees), as the Chalmers demo did; the base map
   * stays under it for context. A layer that covers the map turns Base off too.
   */
  private hiddenAtRest(id: string): boolean {
    if (!this.atRest(id)) return false;
    const open = this.store.state.scene.filter((other) => other !== id && this.opensOver(other));
    if (open.length === 0) return false;
    if (open.some((other) => this.hidesMap(other))) return true;
    return this.store.state.layers[id]?.rest !== 'base';
  }

  /**
   * Whether the open layer `id` turns Base off: it covers the map (its own flag), or it is a
   * picture, a video or a web map with something in it, which shows on its own (#551, #1061).
   */
  private hidesMap(id: string): boolean {
    const state = this.store.state.layers[id];
    if (!state) return false;
    if (state.covers_map) return true;
    const manifest = this.store.manifest(state.layer);
    // Only a picture, a video or a web map that shows something covers the table (#1061): the
    // field walk's dots and a drawing laid on the map keep it, and an empty picture never blacks it out.
    if (state.layer === 'media') return Boolean(state.params?.file);
    if (state.layer === 'wms') return Boolean(state.params?.map);
    return Boolean(manifest?.hidesAtRest);
  }

  private applyIntensity(id: string): void {
    const state = this.store.state.layers[id];
    const opacity = state?.place?.opacity ?? 1;
    this.view.setIntensity(id, (state?.intensity ?? 1) * opacity * (this.gains.get(id) ?? 1) * this.backdrop(id));
  }

  /**
   * The table style's backdrop (Design › Table styles): Base, which stays under an open layer,
   * dims by the style's `backdrop` while one is open, so what is open stands out.
   */
  private backdrop(id: string): number {
    if (!this.atRest(id) || this.store.state.layers[id]?.rest !== 'base') return 1;
    const dim = resolvePalette(this.store.state.site.palette).style.backdrop;
    if (dim <= 0) return 1;
    return this.store.state.scene.some((other) => other !== id && this.opensOver(other)) ? 1 - dim : 1;
  }

  /** The transition into the slide slideshow `id` shows now (or the default, once it closed). */
  private transitionOf(id: string): { kind: StepTransitionKind; seconds: number } {
    const show = this.store.group(id);
    return stepTransition(show, show?.active ? show.step?.index : undefined);
  }

  /** The slideshow showing layer `state`, if a slideshow shows it. */
  private slideshowOf(state: LayerState | undefined): string | undefined {
    const by = state?.by;
    return by && this.store.group(by)?.kind === 'slideshow' ? by : undefined;
  }

  /** The slide coming in to `sequence` has started (or failed to): it and the slide going out run their transition. */
  private entered(id: string): void {
    const fade = this.fades.get(id);
    if (!fade || fade.role !== 'in' || !fade.waiting) return;
    this.run(fade.sequence, this.transitionOf(fade.sequence));
  }

  /** A group opened, moved on or changed: a slideshow's slides fetch ahead, a reveal clips its members again. */
  private groupChanged(id: string, state: GroupState, previous: GroupState | undefined): void {
    if (state.kind === 'slideshow' && state.active && !previous?.active) this.prefetch(state);
    if (state.kind === 'reveal' && JSON.stringify(state.members) !== JSON.stringify(previous?.members)) this.view.setRevealed(id, this.membersOf(id));
    if (state.kind === 'reveal' && JSON.stringify(state.settings?.top) !== JSON.stringify(previous?.settings?.top)) {
      for (const member of this.membersOf(id)) {
        const clip = this.clipOf(member, id);
        if (clip !== undefined) this.view.setClip(member, clip);
      }
    }
  }

  /** Starts the transition for every step of `sequence` that waits for one. */
  private run(sequence: string, transition: { kind: StepTransitionKind; seconds: number }): void {
    for (const [id, fade] of this.fades) {
      if (fade.sequence !== sequence || !fade.waiting) continue;
      Object.assign(fade, transition, { waiting: false, t: 0 });
      if (transition.kind === 'cut') this.finish(id, fade);
      else if (fade.role === 'in' && transition.kind === 'dip') {
        this.gains.set(id, 0);
        this.applyIntensity(id);
      }
    }
  }

  private finish(id: string, fade: Fade): void {
    this.fades.delete(id);
    this.gains.delete(id);
    if (fade.role === 'out') this.stop(id);
    else this.applyIntensity(id);
  }

  private sync(id: string, state: LayerState, previous: LayerState | undefined): void {
    this.applyIntensity(id);
    // Off: any trouble it had is over (the host forgets it too).
    if (!state.active) this.forget(id, false);
    // A slide changing between a picture and a layer of the table changes Base too (#551).
    if (!this.atRest(id) && (Boolean(state.active) !== Boolean(previous?.active) || state.by !== previous?.by)) {
      // The map at rest steps aside while a layer is open and comes back when it closes.
      for (const other of this.store.state.scene) if (other !== id && this.atRest(other)) this.sync(other, this.store.layer(other), this.store.layer(other));
    }
    const running = this.running.get(id);
    const active = state.active && !this.hiddenAtRest(id);
    const fade = this.fades.get(id);
    if (active && fade?.role === 'out') {
      // Shown again before it had gone, such as the same layer in the next step.
      this.fades.delete(id);
      this.gains.delete(id);
      this.applyIntensity(id);
    }
    // A layer in trouble starts again on its own timer, not with every change to its state.
    const trouble = this.trouble.get(id);
    if (active && !running && (!trouble || trouble.paused)) {
      if (trouble) trouble.paused = false;
      const show = this.slideshowOf(state);
      if (show) {
        // A slide comes in from nothing, then fades up once it has started.
        this.fades.set(id, { role: 'in', sequence: show, waiting: true, since: performance.now(), kind: 'cut', seconds: 0, t: 0 });
        this.gains.set(id, 0);
        this.applyIntensity(id);
      }
      void this.start(id);
    } else if (!active && running) {
      if (fade?.role === 'out') return;
      const show = this.slideshowOf(previous);
      if (show) {
        // A slide going out stays on show until the next one has started, then fades with it.
        const out: Fade = { role: 'out', sequence: show, waiting: true, since: performance.now(), kind: 'cut', seconds: 0, t: 0 };
        this.fades.set(id, out);
        const coming = [...this.fades.values()].find((f) => f.role === 'in' && f.sequence === out.sequence && !f.waiting);
        if (coming) this.run(out.sequence, { kind: coming.kind, seconds: coming.seconds });
        return;
      }
      this.stop(id);
    } else if (running?.ready) {
      const changed = changedKeys(previous?.params, state.params);
      if (changed.length > 0) this.guard(id, () => running.handlers.update?.(changed));
      if (changed.includes('entities')) this.entitiesChanged(id, running, entityChanges(previous?.params, state.params));
      if (JSON.stringify(state.selection ?? null) !== JSON.stringify(previous?.selection ?? null)) {
        this.guard(id, () => running.handlers.select?.(state.selection ?? null));
      }
      const revealed = state.step?.index ?? 0;
      if (revealed !== (previous?.step?.index ?? 0)) this.guard(id, () => running.handlers.step?.(revealed));
    }
  }

  /**
   * Hands entity changes to the layer (#279): at once for a set without `debounce_ms`, otherwise
   * once the set has been quiet that long, with every entity changed in between.
   */
  private entitiesChanged(id: string, running: Running, changes: EntityChange[]): void {
    const manifest = this.store.manifest(this.store.state.layers[id]?.layer ?? '');
    const now: EntityChange[] = [];
    for (const change of changes) {
      const wait = manifest?.entities?.find((s) => s.id === change.set)?.debounce_ms ?? 0;
      if (!(wait > 0)) {
        now.push(change);
        continue;
      }
      running.entities ??= new Map();
      const waiting = running.entities.get(change.set);
      if (waiting) clearTimeout(waiting.timer);
      const ids = waiting?.ids ?? new Set<string>();
      for (const one of change.ids) ids.add(one);
      const timer = setTimeout(() => {
        running.entities?.delete(change.set);
        if (!running.stopped) this.guard(id, () => running.handlers.entities?.([{ set: change.set, ids: [...ids] }]));
      }, wait);
      running.entities.set(change.set, { ids, timer });
    }
    if (now.length > 0) this.guard(id, () => running.handlers.entities?.(now));
  }

  /** Whether a tool input plays the attention cue: unless its tool says `cue: false`. */
  private cueFor(input: ToolInput): boolean {
    const layer = this.store.state.layers[input.layer]?.layer;
    const tool = layer ? this.store.manifest(layer)?.tools?.find((t) => t.id === input.tool) : undefined;
    return tool?.cue !== false;
  }

  /** A slideshow opened: its slides' layers fetch what they will show, one after another (#42). */
  private prefetch(show: GroupState): void {
    void (async () => {
      for (const member of show.members) {
        const target = this.store.state.layers[member];
        const module = target ? (layerModule(target.layer) as LayerModule | undefined) : undefined;
        if (!target || !module?.prefetch) continue;
        try {
          await module.prefetch(this.store.state.site, target.params);
        } catch {
          // The layer reports its own problem when it is shown.
        }
      }
    })();
  }

  /**
   * The drawing (lens or line) of the reveal showing layer `id`, so the runtime clips what it
   * draws; null for a layer no reveal shows. The drawing has the reveal's id.
   */
  private revealedBy(id: string): string | null {
    const by = this.store.state.layers[id]?.by;
    if (!by || by === id || this.store.group(by)?.kind !== 'reveal') return null;
    return this.store.state.layers[by]?.shape_of === by ? by : null;
  }

  /**
   * Where a member of a reveal shows: its own shape if the drawing gave it one, else inside the
   * shape, or outside it for the member the reveal puts on top (#606). `undefined` while the
   * drawing has set no shape yet.
   */
  private clipOf(id: string, drawing: string): RevealShape | null | undefined {
    if (this.memberReveals.has(id)) return this.memberReveals.get(id) ?? null;
    if (!this.reveals.has(drawing)) return undefined;
    const shape = this.reveals.get(drawing) ?? null;
    return this.store.group(drawing)?.settings?.top === id ? revealComplement(shape) : shape;
  }

  /** A reveal's drawing set its shape: its members show only inside it, the one on top outside. */
  private reveal(drawing: string, shape: RevealShape | null): void {
    this.reveals.set(drawing, shape);
    for (const id of this.membersOf(drawing)) {
      if (!this.memberReveals.has(id) && this.store.state.scene.includes(id)) this.view.setClip(id, this.clipOf(id, drawing) ?? null);
    }
  }

  /** The layers a reveal's drawing shows, in the order of the reveal's members. */
  private membersOf(drawing: string): string[] {
    const group = this.store.group(drawing);
    if (group?.kind !== 'reveal') return [];
    return group.members.filter((m) => m in this.store.state.layers);
  }

  /** A reveal's drawing gave one of its members a shape of its own, or handed it back (`undefined`). */
  private revealMember(parent: string, index: number, shape: RevealShape | null | undefined): void {
    const id = this.membersOf(parent)[index];
    if (!id) return;
    if (shape === undefined) this.memberReveals.delete(id);
    else this.memberReveals.set(id, shape);
    if (!this.store.state.scene.includes(id)) return;
    const own = this.clipOf(id, parent);
    if (own !== undefined) this.view.setClip(id, own);
  }

  private async start(id: string): Promise<void> {
    // `id` names the instance; the code comes from the layer package it runs.
    const layer = this.store.layer(id).layer;
    // A member of a Magnifier's or a Reveal line's reveal is clipped to its shape, and shows nowhere until there is one.
    const revealer = this.revealedBy(id);
    this.view.setClippable(id, revealer !== null);
    const clip = revealer !== null ? this.clipOf(id, revealer) : undefined;
    if (clip !== undefined) this.view.setClip(id, clip);
    // A reveal's drawing keeps its cover under the layers it reveals (#1196).
    if (this.store.state.layers[id]?.shape_of === id) this.view.setRevealed(id, this.membersOf(id));
    // A layer drawn by blocks has no code: the recipe player draws it from its manifest, and restyles as it is saved again.
    const manifest = this.store.manifest(layer);
    const module = (layerModule(layer) as LayerModule | undefined) ??
      (manifest?.recipe
        ? recipeModule(
            () => this.store.manifest(layer),
            (callback) => this.store.onCatalog((changed) => (changed === layer || changed === '') && callback()),
          )
        : undefined);
    if (!module?.table) {
      // A layer made only of a controller stage (a map or panels in layer.json, #357, #374), or of
      // panels and entities (#676), has nothing of its own to draw here.
      const stageOnly = (typeof manifest?.stage === 'object' && manifest.stage !== null) || Boolean(manifest?.panels?.length || manifest?.entities?.length);
      if (manifest?.held) {
        // The table was opened without its own programs (#506): the layer's code is one of them.
        console.warn(`layer '${layer}' is held: this table's own programs are not run on this computer`);
        this.failed(id, 'this table was opened without its own programs, and this layer is one of them', false);
      } else if (manifest?.needs_app) {
        // The table's own layer, built for a newer MR Studio than this one (#509).
        this.failed(id, `it needs MR Studio ${manifest.needs_app} or newer, and this computer has ${manifest.this_app ?? 'an older one'}. Update MR Studio on this computer`, false);
      } else if (!module && siteModuleProblem(layer)) {
        // The table's own layer, whose code did not load (#510).
        this.failed(id, `its code could not be loaded: ${siteModuleProblem(layer)}`, false);
      } else if (!module && !stageOnly) {
        console.warn(`layer '${layer}' is not part of this build`);
        this.failed(id, `the code for '${layer}' is not in this version of MR Studio`, false);
      } else if (!module && manifest?.entities?.length) {
        // Its entities are still picked and marked on the table (#676): a tap here, or a bar on a
        // linked panel, outlines the same building for everyone.
        const running: Running = { handlers: {}, cleanups: [], frames: [], ready: true, stopped: false };
        this.running.set(id, running);
        const track = (cleanup: () => void) => {
          if (running.stopped) cleanup();
          else running.cleanups.push(cleanup);
        };
        this.markEntities(id, manifest.entities, running, track);
      }
      this.entered(id);
      return;
    }
    const running: Running = { handlers: {}, cleanups: [], frames: [], ready: false, stopped: false };
    this.running.set(id, running);
    const track = (cleanup: () => void) => {
      if (running.stopped) cleanup();
      else running.cleanups.push(cleanup);
    };
    const published: Record<string, unknown> = {};
    const { store, engine } = this;
    const membersOf = (parent: string) => this.membersOf(parent);
    let edited = false;
    const extras: Omit<TableContext, keyof Base> = {
      engine: {
        open: async (kernel, params, fields, options) => {
          const stream = await engine.open(kernel, params, fields, options);
          track(() => stream.close());
          return stream;
        },
        probe: (kernel, params, at) => engine.probe(kernel, params, at),
        // What-if changes (#500) go with the layer: the baked scene comes back when it stops.
        edit: (edits) => {
          if (!edited && edits.length) {
            edited = true;
            track(() => void engine.edit([]).catch(() => {}));
          }
          return engine.edit(edits);
        },
        info: () => engine.info(),
      } as EngineClient,
      map: this.view.handle(id, track),
      model: this.view.modelHandle(id, track),
      pointer: this.view.pointer(track, id),
      cue: (at, options) => {
        if (!running.stopped) this.cues.play(at, options?.colour);
      },
      publish: (values) => {
        const patch: Record<string, unknown> = {};
        for (const [key, value] of Object.entries(values)) {
          if (JSON.stringify(published[key]) !== JSON.stringify(value)) patch[key] = published[key] = value;
        }
        if (Object.keys(patch).length > 0) this.connection.request('layer.publish', { layer: id, values: patch }).catch(() => {});
      },
      steps: {
        define: (count, titles) => {
          this.connection.request('layer.steps', { layer: id, count, titles }).catch((error) => console.warn(`[${id}] sub-steps`, error));
        },
        get revealed() {
          return store.state.layers[id]?.step?.index ?? 0;
        },
        get state() {
          return store.state.layers[id]?.step;
        },
      },
      // The legend travels with the published values, so every controller reads it from `shared`.
      legend: {
        set: (items) => extras.publish({ legend: items }),
        highlight: (item) => extras.publish({ legend_highlight: item }),
        show: (ids) => extras.publish({ legend_shown: ids === 'all' ? null : ids }),
      },
      reveal: {
        set: (shape) => {
          if (running.stopped || !manifest?.reveals) return;
          this.reveal(id, shape);
        },
        member: (index, shape) => {
          if (running.stopped || !manifest?.reveals) return;
          this.revealMember(id, index, shape);
        },
      },
      get sound() {
        return store.state.layers[id]?.sound ?? undefined;
      },
      get members() {
        // A reveal's drawing has its members; a set's main layer has the layers shown under it.
        const set = store.group(store.state.layers[id]?.by ?? '');
        const under = set?.kind === 'set' && set.members[0] === id ? set.members.slice(1).filter((m) => m in store.state.layers) : [];
        return [...membersOf(id), ...under].map((item) => {
          const state = store.state.layers[item];
          return { id: item, use: state?.layer ?? '', active: Boolean(state?.active) };
        });
      },
      onFrame: (callback) => running.frames.push(callback),
      onCleanup: track,
    };
    if (manifest?.reveals) {
      track(() => {
        this.reveals.delete(id);
        for (const item of this.membersOf(id)) this.memberReveals.delete(item);
      });
    }
    // The base context has live getters, so it is the prototype rather than a copy.
    // The play head (#373): the table may set it every frame; the host hears only what the other
    // views could not work out for themselves (a start, a stop, a jump, a change of pace).
    const read = playHead(store, id);
    let told: { value: number; rate: number; at: number } | null = null;
    const clock: TablePlayHead = {
      now: () => read.now(),
      get running() {
        return read.running;
      },
      set: (value, rate = 0) => {
        if (!Number.isFinite(value) || !Number.isFinite(rate) || running.stopped) return;
        const now = performance.now();
        if (told && agrees(told, value, rate, now, clockControl(store.manifest(store.state.layers[id]?.layer ?? '')))) return;
        told = { value, rate, at: now };
        this.connection.request('layer.clock', { layer: id, value, rate }).catch(() => {});
      },
    };
    // Descriptors, not Object.assign, so getters such as `items` stay live.
    const ctx = Object.create(baseContext(store, this.connection, id)) as TableContext;
    Object.defineProperties(ctx, { ...Object.getOwnPropertyDescriptors(extras), ...Object.getOwnPropertyDescriptors({ clock }) });
    const before = { ...store.layer(id).params };
    this.starting.set(id, null);
    try {
      // A start that never finishes (a fetch or a service that does not answer) shows as trouble (#510).
      // It is not cut short: when it does finish, the trouble is over.
      const slow = () => {
        if (this.starting.has(id) && !running.stopped) this.failed(id, `it has not finished starting after ${START_LIMIT_MS / 1000} s`, false);
      };
      running.handlers = (await noticeSlow(module.table(ctx), START_LIMIT_MS, slow)) ?? {};
    } catch (error) {
      const heard = this.starting.get(id);
      this.starting.delete(id);
      if (!running.stopped) {
        console.error(`[${id}] failed to start`, error);
        reportError(error, id);
        // A data problem says more than the error it led to.
        this.failed(id, heard ?? `it could not start: ${describe(error)}`);
      }
      if (this.running.get(id) === running) this.stop(id);
      this.entered(id);
      return;
    }
    const heard = this.starting.get(id);
    this.starting.delete(id);
    if (running.stopped) return;
    running.ready = true;
    // It runs, but without data it needed: it shows what it has and starts again later.
    if (heard) this.failed(id, heard);
    else this.recovered(id);
    // Entities (#279) are picked and marked by the runtime, above what the layer draws.
    if (manifest?.entities?.length) this.markEntities(id, manifest.entities, running, track);
    // A sound bed (#282): the layer's voices follow its params and published values, with no
    // audio code in the layer. It fades with the controller's sound switch and stops with the layer.
    if (manifest?.sound?.length) {
      const bed = new VoiceBed(manifest.sound, { audible: hearsSound() });
      track(() => bed.stop());
      running.frames.push(() => {
        const state = store.state.layers[id];
        bed.audible = hearsSound();
        bed.update({ params: state?.params ?? {}, shared: state?.shared ?? {} });
      });
    }
    this.entered(id);
    // Params may have changed while the layer was starting.
    const changed = changedKeys(before, store.state.layers[id]?.params ?? before);
    if (changed.length > 0) this.guard(id, () => running.handlers.update?.(changed));
  }

  /** Picks and marks a running layer's entities on the table (#279), with the cue for picks made elsewhere (#676). */
  private markEntities(id: string, sets: EntitySet[], running: Running, track: (cleanup: () => void) => void): void {
    entitiesOnTable({
      layer: id,
      sets,
      store: this.store,
      connection: this.connection,
      map: this.view.handle(id, track),
      pointer: this.view.pointer(track, id),
      onFrame: (callback) => running.frames.push(callback),
      cue: (geometry) => !running.stopped && this.cues.play(geometry),
    });
  }

  private stop(id: string): void {
    const fade = this.fades.get(id);
    if (fade) {
      this.fades.delete(id);
      this.gains.delete(id);
      // A step that never came in lets the step going out go anyway.
      if (fade.role === 'in' && fade.waiting) {
        this.run(fade.sequence, this.transitionOf(fade.sequence));
      }
    }
    const running = this.running.get(id);
    if (!running) return;
    running.stopped = true;
    this.running.delete(id);
    this.faults.clear(id);
    meter.drop(id);
    for (const waiting of running.entities?.values() ?? []) clearTimeout(waiting.timer);
    for (const cleanup of running.cleanups.reverse()) this.guard(id, cleanup);
  }

  /**
   * A layer that throws must not take the table down with it. Its error reaches the app's log (#260).
   * The time it takes counts towards the layer's cost per frame (#262).
   */
  private guard(id: string, run: () => void): void {
    try {
      meter.time(id, run);
    } catch (error) {
      console.error(`[${id}]`, error);
      reportError(error, id);
      // A layer that throws every time (#510) is stopped and handed to the retry schedule,
      // instead of drawing half of itself sixty times a second.
      if (this.running.has(id) && this.faults.thrown(id, performance.now())) {
        this.stop(id);
        this.failed(id, `it kept failing while it ran: ${describe(error)}`);
      }
    }
  }

  private faults = new FaultCount();

  // ---- Trouble (#259) ---------------------------------------------------------

  /** Whether instance `id` uses the site dataset `name`: it needs it, or a setting names it. */
  private needs(id: string, name: string): boolean {
    const state = this.store.state.layers[id];
    if (!state) return false;
    if ((knownNeeds(this.store.manifest(state.layer) ?? {}) as string[]).includes(name)) return true;
    return Object.values(state.params).some((value) => value === name);
  }

  /** A site dataset could not be read: the layers that use it are in trouble. */
  private dataTrouble(problem: DataProblem): void {
    let claimed = false;
    // The layers that name the dataset; failing that, the one layer starting now, which must have asked.
    let users = [...new Set([...this.starting.keys(), ...this.running.keys()])].filter((id) => this.needs(id, problem.name));
    if (users.length === 0 && this.starting.size === 1) users = [...this.starting.keys()];
    for (const id of users) {
      claimed = true;
      if (this.starting.has(id)) {
        if (!this.starting.get(id)) this.starting.set(id, problem.reason);
      } else this.failed(id, problem.reason);
    }
    if (!claimed) reportError(`site data '${problem.name}': ${problem.reason}`);
  }

  /** Whether instance `id` should be on the table now. */
  private shouldRun(id: string): boolean {
    return Boolean(this.store.state.layers[id]?.active) && !this.hiddenAtRest(id);
  }

  /**
   * Instance `id` could not start or lost its data: the host hears why, and it starts again after
   * a wait that grows with each try (1 s, 2 s, 5 s, 15 s, then every minute). Without `retry` it
   * waits for Retry.
   */
  private failed(id: string, reason: string, retry = true): void {
    if (!this.shouldRun(id)) return;
    const before = this.trouble.get(id);
    // The same trouble heard twice in one try (its data, then the error it led to) counts once.
    if (before?.timer && before.reason === reason) return;
    if (before?.timer) clearTimeout(before.timer);
    const attempt = before?.attempt ?? 0;
    const wait = RETRY_S[Math.min(attempt, RETRY_S.length - 1)]!;
    const timer = retry ? setTimeout(() => this.retry(id), wait * 1000) : undefined;
    this.trouble.set(id, { reason, attempt: attempt + 1, timer });
    this.report(id, retry ? { status: 'retrying', reason, retry_in: wait } : { status: 'failed', reason });
  }

  /** Instance `id` started with everything it needed: any trouble is over. */
  private recovered(id: string): void {
    if (this.trouble.has(id)) this.forget(id, true);
  }

  /** Forgets the trouble of instance `id`; with `tell`, tells the host it runs again. */
  private forget(id: string, tell: boolean): void {
    const trouble = this.trouble.get(id);
    if (!trouble) return;
    if (trouble.timer) clearTimeout(trouble.timer);
    this.trouble.delete(id);
    if (tell) this.report(id, null);
  }

  /** Starts a layer in trouble again. */
  private retry(id: string): void {
    const trouble = this.trouble.get(id);
    if (!trouble) return;
    trouble.timer = undefined;
    if (!this.shouldRun(id)) {
      // Hidden for now: it tries again as soon as it is shown.
      trouble.paused = true;
      this.report(id, { status: 'retrying', reason: trouble.reason });
      return;
    }
    this.stop(id);
    void this.start(id);
  }

  /** Retry, from the editor or the controller: the next try is now. */
  private retryNow(id: string): void {
    const trouble = this.trouble.get(id);
    if (!trouble) return;
    if (trouble.timer) clearTimeout(trouble.timer);
    this.retry(id);
  }

  /** Tells the host how instance `id` is doing: in trouble, or (null) running. */
  private report(id: string, health: LayerHealth | null): void {
    const p = health ? { layer: id, ...health } : { layer: id, status: 'running' };
    this.connection.request('layer.health', p).catch(() => {});
  }

  /** Moves every transition on by `dt` seconds. */
  private stepFades(dt: number, now: number): void {
    for (const [id, fade] of this.fades) {
      if (fade.waiting) {
        // Going out with nothing coming in: the slideshow closed, or the next slide is slow to start.
        if (fade.role === 'out' && (!this.store.group(fade.sequence)?.active || now - fade.since > WAIT_FOR_NEXT_MS)) {
          this.run(fade.sequence, this.transitionOf(fade.sequence));
        }
        continue;
      }
      fade.t += dt / Math.max(0.001, fade.seconds);
      if (fade.t >= 1) {
        this.finish(id, fade);
        continue;
      }
      this.gains.set(id, transitionGain(fade.kind, fade.role, fade.t));
      this.applyIntensity(id);
    }
  }

  private frame = (now: number): void => {
    // Asked first, so next time the layers run before the map draws what they changed (#915).
    requestAnimationFrame(this.frame);
    const dt = Math.min(0.25, (now - this.last) / 1000);
    this.last = now;
    this.stepFades(dt, now);
    this.playSound(dt);
    for (const [id, running] of this.running) {
      if (running.ready) for (const callback of running.frames) this.guard(id, () => callback(dt));
    }
    this.view.endFrame();
  };
}
