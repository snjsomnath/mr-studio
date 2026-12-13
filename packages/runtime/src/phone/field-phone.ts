// The phone's part of a field walk (#445): a card at the top of the phone page while the table
// has a Field walk layer. "Mark a spot" finds the phone by GPS (or the visitor taps where they
// are on a small map of the table), then takes a photo with the phone's own camera or records a
// sound, with an optional note. Every spot is kept on the phone first (IndexedDB) and sent to the
// table in small pieces whenever it can be reached, so walking out of range, the screen sleeping
// or a reload loses nothing. Wire: field.add then field.part (crates/mrs-host/src/field.rs).
import { lonLatToTable, tableToLonLat } from '@mrstudio/sdk';
import type { Connection, SiteInfo } from '@mrstudio/sdk';

import { avatarOf, nameOf } from './avatars.ts';
import { t } from '../shared/i18n.ts';
import { loadFootprints } from './phone-tools.ts';
import type { Store } from '../shared/store.ts';

const PACKAGE = 'fieldwalk';
const WALKER_KEY = 'mrstudio.walker';
/** The table session this phone's spots belong to (#627): a new session starts a new walk. */
const SESSION_KEY = 'mrstudio.field.session';
/** Raw bytes per piece: 96 kB is 128 kB of base64, well under the host's limit and the 256 kB a WebRTC message may be. */
const PIECE = 96 * 1024;
/** Photos are scaled to at most this many pixels on their long side, as JPEG. */
const PHOTO_PX = 1600;
const PHOTO_QUALITY = 0.82;
const SOUND_MAX_S = 60;
/** Sound is recorded at this rate: speech and street sound stay clear, and a minute stays small. */
const SOUND_BITS = 48_000;
/** A piece over a slow join-page channel can take a while; giving up too soon sent it twice. */
const REQUEST_TIMEOUT_MS = 45_000;
const RETRY_MS = 8_000;
/** GPS less sure than this many metres asks the visitor to tap the spot on the map. */
const ROUGH_M = 30;

/** What the host set up in the walk designer (#628): the Field walk layer's settings. */
export interface WalkDesign {
  /** Kinds to pick from; empty for none. */
  kinds: string[];
  /** Ask for a 1 to 5 feeling. */
  feeling: boolean;
  /** What a spot takes. */
  media: 'both' | 'photo' | 'sound' | 'none';
}

const FACES = ['😣', '🙁', '😐', '🙂', '😍'];

export function designOf(params: Record<string, unknown> | undefined): WalkDesign {
  const seen = new Set<string>();
  const kinds = String(params?.kinds ?? '')
    .split(',')
    .map((k) => k.trim())
    .filter((k) => k && !seen.has(k.toLowerCase()) && seen.add(k.toLowerCase()));
  const media = params?.media;
  return {
    kinds,
    feeling: params?.feeling === true,
    media: media === 'photo' || media === 'sound' || media === 'none' ? media : 'both',
  };
}

interface Kept {
  id: string;
  kind: 'photo' | 'sound' | 'mark';
  /** The kind the walker picked (#628). */
  label?: string;
  /** How they feel about it, 1 to 5 (#628). */
  feeling?: number;
  at: number;
  lon: number;
  lat: number;
  accuracy?: number;
  placed: 'gps' | 'map';
  note?: string;
  mime: string;
  bytes: number;
  duration?: number;
  /** The file, until the table has it all. */
  blob?: Blob;
  /** A small picture for the list, for a photo. */
  thumb?: string;
  sent: boolean;
  have: number;
  /** Why the table turned it down, for good. */
  refused?: string;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function newId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** This phone's walker id: the same walker across seats, reloads and sessions of this table. */
function walkerId(): string {
  try {
    const kept = localStorage.getItem(WALKER_KEY);
    if (kept && /^[a-f0-9]{8,40}$/.test(kept)) return kept;
    const made = newId();
    localStorage.setItem(WALKER_KEY, made);
    return made;
  } catch {
    return ((walkerId as { fallback?: string }).fallback ??= newId());
  }
}

// ---- The phone's own keeping: one IndexedDB store of spots ----

class Outbox {
  private db: Promise<IDBDatabase | null>;
  private memory = new Map<string, Kept>();

  constructor() {
    this.db = new Promise((resolve) => {
      try {
        const open = indexedDB.open('mrstudio-field', 1);
        open.onupgradeneeded = () => open.result.createObjectStore('spots', { keyPath: 'id' });
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }

  private async run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
    const db = await this.db;
    if (!db) return undefined;
    return new Promise((resolve) => {
      const request = work(db.transaction('spots', mode).objectStore('spots'));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(undefined);
    });
  }

  async all(): Promise<Kept[]> {
    const stored = (await this.run('readonly', (s) => s.getAll() as IDBRequest<Kept[]>)) ?? [...this.memory.values()];
    return stored.sort((a, b) => a.at - b.at);
  }

  async put(spot: Kept): Promise<void> {
    this.memory.set(spot.id, spot);
    await this.run('readwrite', (s) => s.put(spot));
  }

  async remove(id: string): Promise<void> {
    this.memory.delete(id);
    await this.run('readwrite', (s) => s.delete(id));
  }
}

function keptSession(): string | null {
  try {
    return localStorage.getItem(SESSION_KEY);
  } catch {
    return null;
  }
}

function keepSession(session: string): void {
  try {
    localStorage.setItem(SESSION_KEY, session);
  } catch {
    // Private browsing: the walk then lasts as long as the page.
  }
}

function base64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ''));
    reader.onerror = () => reject(reader.error ?? new Error('could not read the file'));
    reader.readAsDataURL(blob);
  });
}

function withTimeout<T>(promise: Promise<T>): Promise<T> {
  return Promise.race([promise, new Promise<T>((_, reject) => setTimeout(() => reject(new Error('not connected')), REQUEST_TIMEOUT_MS))]);
}

/** A photo from the camera, turned upright, at most PHOTO_PX on its long side, as JPEG, and a thumbnail. */
async function shrinkPhoto(file: Blob): Promise<{ blob: Blob; thumb: string }> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const draw = (most: number) => {
      const scale = Math.min(1, most / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
      return canvas;
    };
    const big = draw(PHOTO_PX);
    const blob = await new Promise<Blob>((resolve, reject) => big.toBlob((b) => (b ? resolve(b) : reject(new Error('could not keep the photo'))), 'image/jpeg', PHOTO_QUALITY));
    const thumb = draw(160).toDataURL('image/jpeg', 0.7);
    return { blob, thumb };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** The best sound format this browser records in: Opus in WebM, else AAC in MP4 (Safari). */
function recordingType(): string | undefined {
  if (typeof MediaRecorder === 'undefined') return undefined;
  return ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'].find((type) => MediaRecorder.isTypeSupported?.(type));
}

function canRecord(): boolean {
  return typeof MediaRecorder !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia) && window.isSecureContext;
}

function minutes(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/**
 * The Field walk card for the phone page. It shows itself while the table has a Field walk
 * layer and keeps sending what this phone collected, whatever the table is showing.
 */
export function fieldCard(store: Store, connection: Connection): HTMLElement {
  const card = el('section', 'layer-card field-card');
  const header = el('header');
  const title = el('div', 'layer-title');
  const intro = el('p', undefined, '');
  title.append(el('h2', undefined, t('Field walk')), intro);
  header.append(title);
  const mark = el('button', 'action primary field-mark', t('Mark a spot'));
  mark.type = 'button';
  const status = el('p', 'field-status');
  const list = el('ul', 'field-list');
  const body = el('div', 'field-body');
  body.append(mark, status, list);
  card.append(header, body);

  const outbox = new Outbox();
  let kept: Kept[] = [];
  let online = true;
  let sending = false;
  let progress: { id: string; share: number } | null = null;
  let retry: number | undefined;

  const present = () => Object.values(store.state.layers).some((l) => (l as { layer?: string }).layer === PACKAGE);
  const design = () => designOf((Object.values(store.state.layers).find((l) => (l as { layer?: string }).layer === PACKAGE) as { params?: Record<string, unknown> } | undefined)?.params);
  const INTRO = {
    both: 'Walk around and mark what you notice, with a photo or a sound.',
    photo: 'Walk around and mark what you notice, with a photo.',
    sound: 'Walk around and mark what you notice, with a sound.',
    none: 'Walk around and mark what you notice on the map.',
  } as const;
  const showCard = () => {
    card.hidden = !present() && !kept.some((k) => !k.sent && !k.refused);
    intro.textContent = t(INTRO[design().media]);
  };

  async function refresh() {
    kept = await outbox.all();
    renderList();
    showCard();
  }

  function renderList() {
    const waiting = kept.filter((k) => !k.sent && !k.refused).length;
    const sent = kept.filter((k) => k.sent).length;
    status.textContent =
      kept.length === 0
        ? t('Your spots show on the table as soon as it can be reached.')
        : waiting === 0
          ? t('{n} spots on the table.', { n: sent })
          : online
            ? t('{sent} on the table, {waiting} sending…', { sent, waiting })
            : t('{sent} on the table, {waiting} waiting until the table can be reached. Keep this page open.', { sent, waiting });
    list.replaceChildren(
      ...[...kept].reverse().map((spot) => {
        const row = el('li', 'field-row');
        const pic = el('span', 'field-thumb');
        if (spot.thumb) pic.style.backgroundImage = `url("${spot.thumb}")`;
        else pic.textContent = spot.kind === 'sound' ? '♪' : spot.kind === 'mark' ? (spot.feeling ? FACES[spot.feeling - 1]! : '📍') : '📷';
        const words = el('span', 'field-words');
        // The 24-hour clock, as everywhere in MR Studio (#711).
        const time = new Date(spot.at).toLocaleTimeString(undefined, {
          hour: '2-digit',
          minute: '2-digit',
          hourCycle: 'h23',
        });
        const what = spot.label ?? (spot.kind === 'photo' ? t('Photo') : spot.kind === 'sound' ? t('Sound') : t('Spot'));
        const face = spot.feeling && spot.kind !== 'mark' ? ` ${FACES[spot.feeling - 1]}` : '';
        words.append(el('b', undefined, `${what}${face} · ${time}`));
        const state = spot.sent
          ? t('On the table')
          : spot.refused
            ? t('Not taken: {reason}', { reason: spot.refused })
            : progress?.id === spot.id
              ? t('Sending {p}%', { p: Math.round(progress.share * 100) })
              : t('Waiting to send');
        words.append(el('span', spot.sent ? 'is-sent' : spot.refused ? 'is-refused' : undefined, state + (spot.note ? ` · ${spot.note}` : '')));
        row.append(pic, words);
        // Any of one's own spots can be taken back, also once it is on the table (#627).
        const drop = el('button', 'field-drop', '×');
        drop.type = 'button';
        drop.setAttribute('aria-label', t('Delete this spot'));
        drop.onclick = async () => {
          if (spot.sent) {
            try {
              await withTimeout(connection.request('field.remove', { id: spot.id, walker: walkerId() }));
            } catch {
              status.textContent = t('The table can’t be reached. Try again when it can.');
              return;
            }
          }
          await outbox.remove(spot.id);
          await refresh();
        };
        row.append(drop);
        return row;
      }),
    );
  }

  /**
   * Brings the phone's list in line with the table (#627). A new session of the table starts a
   * new walk, so everything kept from an earlier one goes; within a session, spots the guide
   * removed or cleared go too. Spots still waiting to send, or turned down, stay.
   */
  async function reconcile() {
    const answer = await withTimeout(connection.request<{ session: string; spots: string[] }>('field.mine', { walker: walkerId() }));
    const fresh = keptSession() !== answer.session;
    const have = new Set(answer.spots);
    for (const spot of await outbox.all()) {
      if (fresh || (spot.sent && !have.has(spot.id))) {
        await outbox.remove(spot.id);
      }
    }
    keepSession(answer.session);
    await refresh();
  }

  /** Sends every spot the table does not have yet, one piece at a time, going on where it stopped. */
  async function send() {
    if (sending) return;
    sending = true;
    clearTimeout(retry);
    try {
      for (const spot of await outbox.all()) {
        if (spot.sent || spot.refused || (!spot.blob && spot.kind !== 'mark')) continue;
        const me = store.me();
        const walker = {
          id: walkerId(),
          name: me ? nameOf(me) : undefined,
          avatar: me ? avatarOf(me) : undefined,
          colour: me?.colour,
        };
        try {
          let answer = await withTimeout(
            connection.request<{ have: number; done?: boolean }>('field.add', {
              id: spot.id,
              kind: spot.kind,
              label: spot.label,
              feeling: spot.feeling,
              at: spot.at,
              lon: spot.lon,
              lat: spot.lat,
              accuracy: spot.accuracy,
              placed: spot.placed,
              note: spot.note,
              mime: spot.mime,
              bytes: spot.bytes,
              duration: spot.duration,
              walker,
            }),
          );
          while (!answer.done && spot.blob && answer.have < spot.bytes) {
            progress = { id: spot.id, share: answer.have / spot.bytes };
            renderList();
            const piece = spot.blob.slice(answer.have, answer.have + PIECE);
            answer = await withTimeout(connection.request<{ have: number; done?: boolean }>('field.part', { id: spot.id, offset: answer.have, data: await base64(piece) }));
          }
          // The table has it: the phone keeps only the list entry and its thumbnail.
          await outbox.put({
            ...spot,
            blob: undefined,
            sent: true,
            have: spot.bytes,
          });
        } catch (error) {
          const reason = (error as Error).message;
          // Out of reach or too fast: try again later. Anything else the table will never take.
          // A table that cleared its walk mid-way (its idle reset) has forgotten the pieces: start again.
          if (!online || /not connected|rate limited|disconnected|closed|send field\.add first/i.test(reason)) throw error;
          await outbox.put({ ...spot, refused: reason });
        } finally {
          progress = null;
        }
      }
    } catch {
      retry = window.setTimeout(() => void send(), RETRY_MS);
    } finally {
      sending = false;
      await refresh();
    }
  }

  connection.on('disconnected', () => {
    online = false;
    renderList();
  });
  connection.on('welcome', () => {
    online = true;
    void reconcile()
      .catch(() => undefined)
      .then(send);
  });
  window.addEventListener('online', () => void send());
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && void send());
  store.onLayer(showCard);
  store.onScene(showCard);
  mark.onclick = () =>
    document.body.append(
      spotSheet(store.state.site, design(), async (spot) => {
        await outbox.put(spot);
        await refresh();
        void send();
      }),
    );
  void refresh()
    .then(reconcile)
    .catch(() => undefined)
    .then(send);
  return card;
}

/** What the spot sheet's parts share: the sheet's pieces on screen, and the place, kind and media picked so far. */
interface SpotSheet {
  site: SiteInfo;
  design: WalkDesign;
  save: (spot: Kept) => Promise<void>;
  options: { preview?: boolean };
  sheet: HTMLDivElement;
  card: HTMLDivElement;
  width: number;
  height: number;
  map: SVGSVGElement;
  buildings: SVGPathElement;
  halo: SVGCircleElement;
  dot: SVGCircleElement;
  where: HTMLParagraphElement;
  place: { lon: number; lat: number; accuracy?: number; placed: 'gps' | 'map'; } | null;
  watch: number | undefined;
  choose: HTMLDivElement;
  photoButton: HTMLButtonElement;
  soundButton: HTMLButtonElement;
  label: string | undefined;
  feeling: number | undefined;
  kinds: HTMLDivElement;
  feelings: HTMLDivElement;
  preview: HTMLDivElement;
  photoInput: HTMLInputElement;
  soundInput: HTMLInputElement;
  media: { kind: 'photo' | 'sound'; blob: Blob; mime: string; thumb?: string; duration?: number; } | null;
  working: HTMLParagraphElement;
  recorder: MediaRecorder | null;
  note: HTMLInputElement;
  actions: HTMLDivElement;
  keep: HTMLButtonElement;
}

/** The sheet that makes one spot: where, a photo or a sound, a note, Save. */
function spotSheet(site: SiteInfo, design: WalkDesign, save: (spot: Kept) => Promise<void>, options: { preview?: boolean } = {}): HTMLElement {
  const my = { site, design, save, options } as SpotSheet;
  my.sheet = el('div', 'profile-sheet field-sheet');
  my.sheet.setAttribute('role', 'dialog');
  my.sheet.setAttribute('aria-modal', 'true');
  my.card = el('div', 'profile-card field-sheet-card');
  my.sheet.append(my.card);

  spotWhere(my);
  spotKinds(my);
  spotMedia(my);
  spotSave(my);
  my.card.append(el('h2', 'field-sheet-title', t('Mark a spot')), my.map, my.where, my.kinds, my.feelings, my.choose, my.photoInput, my.soundInput, my.preview, my.working, my.note, my.actions);
  if (my.options.preview) {
    const [lon, lat] = tableToLonLat(my.site, 0.42, 0.45);
    my.place = { lon, lat, placed: 'map' };
  }
  drawPlace(my);
  return my.sheet;
}

function onMap(my: SpotSheet, lon: number, lat: number) {
  const [u, v] = lonLatToTable(my.site, lon, lat);
  return u >= 0 && u <= 1 && v >= 0 && v <= 1;
}

function drawPlace(my: SpotSheet) {
  const unit = my.width / 340;
  if (!my.place || !onMap(my, my.place.lon, my.place.lat)) {
    my.dot.setAttribute('r', '0');
    my.halo.setAttribute('r', '0');
  } else {
    const [u, v] = lonLatToTable(my.site, my.place.lon, my.place.lat);
    for (const c of [my.dot, my.halo]) {
      c.setAttribute('cx', String(u * my.width));
      c.setAttribute('cy', String(v * my.height));
    }
    my.dot.setAttribute('r', String(7 * unit));
    my.halo.setAttribute('r', String(Math.max(7 * unit, my.place.accuracy ?? 0)));
  }
  if (!my.place) my.where.textContent = navigator.geolocation && window.isSecureContext ? t('Finding you… or tap where you are on the map.') : t('Tap where you are on the map.');
  else if (!onMap(my, my.place.lon, my.place.lat)) my.where.textContent = t('You are outside the table’s map. Walk closer, or tap where the spot is.');
  else if (my.place.placed === 'map') my.where.textContent = t('Placed by hand. Tap again to move it.');
  else if ((my.place.accuracy ?? 0) > ROUGH_M)
    my.where.textContent = t('GPS is rough here (within {m} m). Tap the map to place the spot exactly.', { m: Math.round(my.place.accuracy ?? 0) });
  else my.where.textContent = t('Found by GPS, within {m} m. Tap the map if it is wrong.', { m: Math.round(my.place.accuracy ?? 0) });
  check(my);
}

function showSound(my: SpotSheet, blob: Blob, mime: string, duration?: number) {
  my.media = { kind: 'sound', blob, mime, duration };
  const audio = el('audio', 'field-audio');
  audio.controls = true;
  audio.src = URL.createObjectURL(blob);
  my.preview.replaceChildren(audio);
  check(my);
}

// A spot needs its place, and a photo or sound unless the walk takes neither. With kinds, a kind;
// with feelings, a feeling: what the walk is for.
function check(my: SpotSheet) {
  const taken = my.design.media === 'none' || my.media !== null;
  const said = (my.design.kinds.length === 0 || my.label !== undefined) && (!my.design.feeling || my.feeling !== undefined);
  my.keep.disabled = !taken || !said || !my.place || !onMap(my, my.place.lon, my.place.lat) || my.recorder !== null;
}

function close(my: SpotSheet) {
  if (my.watch !== undefined) navigator.geolocation.clearWatch(my.watch);
  my.recorder?.stop();
  my.sheet.remove();
}

/**
 * The Mark a spot sheet as a visitor's phone shows it for a walk designed with these Field walk
 * settings (#644): for the editor's walk designer to show beside the settings. It does nothing.
 */
export function spotPreview(site: SiteInfo, params: Record<string, unknown> | undefined): HTMLElement {
  const sheet = spotSheet(site, designOf(params), async () => {}, { preview: true });
  sheet.inert = true;
  return sheet;
}

/** Where: the small map, the dot, and the phone's own position when it may be used. */
function spotWhere(my: SpotSheet): void {
  // ---- Where ----
  const SVG = 'http://www.w3.org/2000/svg';
  my.width = my.site.extent.width_m;
  my.height = my.site.extent.height_m;
  my.map = document.createElementNS(SVG, 'svg');
  my.map.setAttribute('viewBox', `0 0 ${my.width} ${my.height}`);
  my.map.setAttribute('class', 'tool-map field-map');
  my.map.setAttribute('aria-label', t('Map of the table'));
  my.map.style.aspectRatio = `${my.width} / ${my.height}`;
  my.buildings = document.createElementNS(SVG, 'path');
  my.buildings.setAttribute('class', 'tool-buildings');
  my.halo = document.createElementNS(SVG, 'circle');
  my.halo.setAttribute('class', 'field-halo');
  my.dot = document.createElementNS(SVG, 'circle');
  my.dot.setAttribute('class', 'field-dot');
  my.map.append(my.buildings, my.halo, my.dot);
  void loadFootprints(my.site).then((rings) => {
    my.buildings.setAttribute('d', rings.map((ring) => `M${ring.map(([u, v]) => `${(u * my.width).toFixed(1)} ${(v * my.height).toFixed(1)}`).join('L')}Z`).join(''));
  });
  my.where = el('p', 'tool-hint field-where');

  my.place = null;
  
  if (!my.options.preview && navigator.geolocation && window.isSecureContext) {
    my.watch = navigator.geolocation.watchPosition(
      (p) => {
        if (my.place?.placed === 'map') return;
        my.place = {
          lon: p.coords.longitude,
          lat: p.coords.latitude,
          accuracy: p.coords.accuracy,
          placed: 'gps',
        };
        drawPlace(my);
      },
      () => {
        if (!my.place) my.where.textContent = t('GPS is not allowed. Tap where you are on the map.');
      },
      { enableHighAccuracy: true, maximumAge: 10_000, timeout: 30_000 },
    );
  }
  my.map.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    const box = my.map.getBoundingClientRect();
    const u = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width));
    const v = Math.min(1, Math.max(0, (event.clientY - box.top) / box.height));
    const [lon, lat] = tableToLonLat(my.site, u, v);
    my.place = {
      lon: Math.round(lon * 1e7) / 1e7,
      lat: Math.round(lat * 1e7) / 1e7,
      placed: 'map',
    };
    drawPlace(my);
  });
}

/** What: a photo or a sound, what it is, and how it feels (#628). */
function spotKinds(my: SpotSheet): void {
  // ---- What: a photo or a sound ----
  my.choose = el('div', 'field-choose');
  my.photoButton = el('button', 'action field-kind', `📷  ${t('Photo')}`);
  my.soundButton = el('button', 'action field-kind', `🎙  ${t('Sound')}`);
  for (const b of [my.photoButton, my.soundButton]) b.type = 'button';
  if (my.design.media !== 'sound') my.choose.append(my.photoButton);
  if (my.design.media !== 'photo') my.choose.append(my.soundButton);
  my.choose.hidden = my.design.media === 'none';

  // ---- What it is, and how it feels (#628) ----
  
  
  my.kinds = el('div', 'field-kinds');
  my.kinds.hidden = my.design.kinds.length === 0;
  my.kinds.setAttribute('role', 'radiogroup');
  my.kinds.setAttribute('aria-label', t('What is it?'));
  for (const name of my.design.kinds) {
    const chip = el('button', 'field-chip', name);
    chip.type = 'button';
    chip.setAttribute('role', 'radio');
    chip.setAttribute('aria-checked', 'false');
    chip.onclick = () => {
      my.label = my.label === name ? undefined : name;
      for (const c of my.kinds.children) c.setAttribute('aria-checked', String(c === chip && my.label !== undefined));
      check(my);
    };
    my.kinds.append(chip);
  }
  my.feelings = el('div', 'field-feelings');
  my.feelings.hidden = !my.design.feeling;
  my.feelings.setAttribute('role', 'radiogroup');
  my.feelings.setAttribute('aria-label', t('How do you like this spot?'));
  FACES.forEach((face, i) => {
    const button = el('button', 'field-face', face);
    button.type = 'button';
    button.setAttribute('role', 'radio');
    button.setAttribute('aria-checked', 'false');
    button.setAttribute('aria-label', t(['Don’t like it', 'Not much', 'It’s OK', 'Like it', 'Love it'][i]!));
    button.onclick = () => {
      my.feeling = my.feeling === i + 1 ? undefined : i + 1;
      for (const b of my.feelings.children) b.setAttribute('aria-checked', String(b === button && my.feeling !== undefined));
      check(my);
    };
    my.feelings.append(button);
  });
}

/** The photo or the sound itself: picked, recorded, and shown before it is saved. */
function spotMedia(my: SpotSheet): void {
  my.preview = el('div', 'field-preview');
  my.photoInput = el('input');
  Object.assign(my.photoInput, { type: 'file', accept: 'image/*', hidden: true });
  my.photoInput.setAttribute('capture', 'environment');
  my.soundInput = el('input');
  Object.assign(my.soundInput, { type: 'file', accept: 'audio/*', hidden: true });
  my.soundInput.setAttribute('capture', 'user');

  my.media = null;
  my.working = el('p', 'tool-hint');

  my.photoButton.onclick = () => my.photoInput.click();
  my.photoInput.onchange = async () => {
    const file = my.photoInput.files?.[0];
    my.photoInput.value = '';
    if (!file) return;
    my.working.textContent = t('Getting the photo ready…');
    try {
      const { blob, thumb } = await shrinkPhoto(file);
      my.media = { kind: 'photo', blob, mime: 'image/jpeg', thumb };
      const img = el('img', 'field-photo');
      img.src = URL.createObjectURL(blob);
      my.preview.replaceChildren(img);
      my.working.textContent = '';
    } catch {
      my.working.textContent = t('That photo could not be read. Try again.');
    }
    check(my);
  };

  my.soundInput.onchange = () => {
    const file = my.soundInput.files?.[0];
    my.soundInput.value = '';
    if (!file) return;
    showSound(my, file, file.type || 'audio/mp4');
  };

  my.recorder = null;
  my.soundButton.onclick = async () => {
    if (!canRecord()) {
      my.soundInput.click();
      return;
    }
    if (my.recorder) {
      my.recorder.stop();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const type = recordingType();
      // 48 kbit/s keeps a minute near 360 kB: phones reached through the join page send it over
      // a data channel that may be slow, and a browser's own default (often 128 kbit/s or more)
      // made a sound take minutes to reach the table.
      my.recorder = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), audioBitsPerSecond: SOUND_BITS });
      const parts: Blob[] = [];
      const started = performance.now();
      const meter = el('div', 'field-recording');
      const time = el('b', undefined, '0:00');
      meter.append(el('i'), time, el('span', undefined, t('Recording. Tap Stop when done.')));
      my.preview.replaceChildren(meter);
      my.soundButton.textContent = `■  ${t('Stop')}`;
      my.photoButton.disabled = true;
      const tick = window.setInterval(() => {
        const s = (performance.now() - started) / 1000;
        time.textContent = `${minutes(s)} / ${minutes(SOUND_MAX_S)}`;
        if (s >= SOUND_MAX_S) my.recorder?.stop();
      }, 250);
      my.recorder.ondataavailable = (e) => e.data.size && parts.push(e.data);
      my.recorder.onstop = () => {
        clearInterval(tick);
        for (const track of stream.getTracks()) track.stop();
        const mime = my.recorder?.mimeType || type || 'audio/webm';
        my.recorder = null;
        my.soundButton.textContent = `🎙  ${t('Record again')}`;
        my.photoButton.disabled = false;
        showSound(my, new Blob(parts, { type: mime }), mime, Math.round((performance.now() - started) / 100) / 10);
      };
      my.recorder.start(1000);
    } catch {
      my.recorder = null;
      my.working.textContent = t('The microphone is not allowed. Pick a recording instead.');
      my.soundInput.click();
    }
  };
}

/** A note, Cancel and Save. */
function spotSave(my: SpotSheet): void {
  // ---- A note, and Save ----
  my.note = el('input', 'field-note');
  Object.assign(my.note, {
    maxLength: 140,
    placeholder: t('A few words (optional)'),
    autocomplete: 'off',
    enterKeyHint: 'done',
  });
  my.actions = el('div', 'field-actions');
  const cancel = el('button', 'action', t('Cancel'));
  my.keep = el('button', 'action primary', t('Save spot'));
  for (const b of [cancel, my.keep]) b.type = 'button';
  my.actions.append(cancel, my.keep);
  cancel.onclick = close.bind(null, my);
  my.keep.onclick = async () => {
    if ((!my.media && my.design.media !== 'none') || !my.place) return;
    my.keep.disabled = true;
    await my.save({
      id: newId(),
      kind: my.media?.kind ?? 'mark',
      label: my.label,
      feeling: my.feeling,
      at: Date.now(),
      lon: my.place.lon,
      lat: my.place.lat,
      accuracy: my.place.accuracy,
      placed: my.place.placed,
      note: my.note.value.trim() || undefined,
      mime: my.media?.mime ?? '',
      bytes: my.media?.blob.size ?? 0,
      duration: my.media?.duration,
      blob: my.media?.blob,
      thumb: my.media?.thumb,
      sent: false,
      have: 0,
    });
    close(my);
  };
}
