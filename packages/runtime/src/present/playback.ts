// The playback room (#526, #527): a recorded session played back on the table and controller
// pages that run live, side by side, with a timeline, an event list and the organiser's notes.
// It is not the editor: nothing here changes the table or the recording, except the notes.
import type { Connection } from '@mrstudio/sdk';

import { clock } from './record.ts';
import type { Store } from '../shared/store.ts';

type Event = { t: number; kind: string; who: string | null; slot: number | null; text: string };
type Note = { id: string; t: number; text: string };
type Info = {
  recording: { id: string; name: string; date: string; facilitator?: string; chapters: { t: number; title?: string }[]; app_version?: string };
  length: number;
  at: number;
  events: Event[];
  notes: Note[];
  pictures?: Picture[];
};
type Picture = { t: number; view: string; file: string };

const SPEEDS = [0.5, 1, 2, 4, 8];
const KINDS: [string, string][] = [
  ['layers', 'Layers'],
  ['sketches', 'Sketches'],
  ['people', 'Phones joining'],
  ['settings', 'Settings'],
  ['chapters', 'Chapters'],
];

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(label: string, className = 'pb-button'): HTMLButtonElement {
  const node = el('button', className, label);
  node.type = 'button';
  return node;
}

function whoOf(e: Event): string {
  if (e.who === 'phone' && e.slot !== null) return `phone-${e.slot}`;
  return e.who ?? 'someone';
}

function whoName(key: string): string {
  if (key.startsWith('phone-')) return `Phone ${Number(key.slice(6)) + 1}`;
  return { tv: 'Controller', guide: 'Guide', dev: 'Operator', table: 'Table' }[key] ?? 'Someone';
}

/** Saves text as a file in the browser's downloads. */
function download(name: string, type: string, text: string) {
  const link = el('a');
  link.href = URL.createObjectURL(new Blob([text], { type }));
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

/** The app's own commands, when the room runs in the app. */
type Invoke = (command: string, args?: Record<string, unknown>) => Promise<unknown>;

/** What the playback room's parts share: the recording, the room's pieces on screen, and where the play head is. */
interface PlaybackRoom {
  app: HTMLElement;
  store: Store;
  connection: Connection;
  info: Info;
  recording: Info['recording'];
  length: number;
  events: Event[];
  notes: Note[];
  site: Store['state']['site'];
  banner: HTMLElement;
  views: HTMLDivElement;
  tableBox: HTMLElement;
  table: HTMLIFrameElement;
  kept: Picture[];
  keptBox: HTMLElement;
  keptImg: HTMLImageElement;
  keptCaption: HTMLElement;
  keptNotice: HTMLParagraphElement;
  side: HTMLDivElement;
  tvBox: HTMLElement;
  tv: HTMLIFrameElement;
  list: HTMLElement;
  filters: HTMLDivElement;
  whoSelect: HTMLSelectElement;
  kinds: Set<string>;
  items: HTMLOListElement;
  noteText: HTMLTextAreaElement;
  addNote: HTMLButtonElement;
  noteList: HTMLOListElement;
  asText: HTMLButtonElement;
  asCsv: HTMLButtonElement;
  bar: HTMLElement;
  play: HTMLButtonElement;
  speed: HTMLSelectElement;
  prev: HTMLButtonElement;
  next: HTMLButtonElement;
  time: HTMLSpanElement;
  track: HTMLDivElement;
  ticks: HTMLDivElement;
  marks: HTMLDivElement;
  head: HTMLDivElement;
  range: HTMLInputElement;
  invoke: Invoke | undefined;
  at: number;
  playing: boolean;
  last: number;
  sending: boolean;
  wanted: number | null;
}

export async function playbackRoom(app: HTMLElement, store: Store, connection: Connection): Promise<void> {
  const my = { app, store, connection } as PlaybackRoom;
  document.body.dataset.role = 'playback';
  document.querySelector('meta[name="color-scheme"]')?.setAttribute('content', 'light');
  my.info = await my.connection.request<Info>('playback.info');
  ({ recording: my.recording, length: my.length, events: my.events } = my.info);
  my.notes = my.info.notes ?? [];
  document.title = `${my.recording.name} · Recorded session`;
  my.site = my.store.state.site;

  roomBanner(my);
  roomViews(my);
  eventList(my);
  noteBox(my);
  timelineBar(my);
  playOnTable(my);
  my.app.replaceChildren(my.banner, my.views, my.bar);
  wireRoom(my);
  drawEvents(my);
  drawTicks(my);
  drawNotes(my);
  go(my, my.info.at ?? 0, false);
  my.connection.on('playback.at', (p: { at: number }) => {
    if (!my.playing && Math.abs(p.at - my.at) > 500) go(my, p.at, false);
  });
}

async function send(my: PlaybackRoom) {
  if (my.sending) return;
  my.sending = true;
  while (my.wanted !== null) {
    const t = my.wanted;
    my.wanted = null;
    await my.connection.request('playback.seek', { t: Math.round(t) }).catch(() => {});
  }
  my.sending = false;
}

function go(my: PlaybackRoom, t: number, push = true) {
  my.at = Math.max(0, Math.min(my.length, t));
  my.range.value = String(my.at);
  my.head.style.left = `${(my.at / Math.max(1, my.length)) * 100}%`;
  my.time.textContent = `${clock(my.at)} / ${clock(my.length)}`;
  for (const item of my.items.children) item.classList.toggle('is-past', Number((item as HTMLElement).dataset.t) <= my.at);
  drawKept(my);
  if (push) {
    my.wanted = my.at;
    void send(my);
  }
}

function frame(my: PlaybackRoom, now: number) {
  if (!my.playing) return;
  const step = (now - my.last) * Number(my.speed.value);
  my.last = now;
  go(my, my.at + step);
  if (my.at >= my.length) setPlaying(my, false);
  else requestAnimationFrame(frame.bind(null, my));
}

function setPlaying(my: PlaybackRoom, on: boolean) {
  my.playing = on && my.at < my.length;
  my.play.textContent = my.playing ? 'Pause' : 'Play';
  if (my.playing) {
    my.last = performance.now();
    requestAnimationFrame(frame.bind(null, my));
  }
}

// ---- Kept pictures (#523) ----------------------------------------------------------------
// A layer whose manifest says `replay: false` (live video, a camera, a sim that runs on its
// own) cannot be played the same again: while one is on, its picture stands in for it.
function notReplayed(my: PlaybackRoom) {
  return Object.entries(my.store.state.layers)
    .filter(([, state]) => state.active)
    .map(([id]) => my.store.manifest(id))
    .filter((m) => m?.replay === false)
    .map((m) => m!.name ?? m!.id);
}

function drawKept(my: PlaybackRoom) {
  const picture = [...my.kept].reverse().find((p) => p.t <= my.at) ?? my.kept[0];
  my.keptBox.hidden = !picture;
  if (!picture) return;
  const src = `/api/playback/picture/${encodeURIComponent(picture.file)}`;
  if (my.keptImg.getAttribute('src') !== src) my.keptImg.src = src;
  my.keptCaption.textContent = `Kept picture, ${clock(picture.t)}`;
  const names = notReplayed(my);
  my.keptBox.classList.toggle('is-standing-in', names.length > 0);
  my.keptNotice.hidden = names.length === 0;
  my.keptNotice.textContent = names.length ? `${names.join(', ')} cannot be replayed the same. This picture shows what the table looked like.` : '';
}

// ---- Events, ticks, chapters and notes ---------------------------------------------------
function visible(my: PlaybackRoom) {
  return my.events.filter((e) => e.who !== 'table' && my.kinds.has(e.kind) && (!my.whoSelect.value || whoOf(e) === my.whoSelect.value || e.kind === 'chapters'));
}

function pct(my: PlaybackRoom, t: number) {
  return `${(t / Math.max(1, my.length)) * 100}%`;
}

function drawTicks(my: PlaybackRoom) {
  const one = my.whoSelect.value;
  my.ticks.replaceChildren(
    ...visible(my).map((e) => {
      const tick = el('span', `pb-tick is-${e.kind}${one && whoOf(e) === one ? ' is-chosen' : ''}`);
      tick.style.left = pct(my, e.t);
      tick.title = `${clock(e.t)}  ${e.text}`;
      return tick;
    }),
  );
}

function drawEvents(my: PlaybackRoom) {
  my.items.replaceChildren(
    ...visible(my).map((e) => {
      const item = el('li', `pb-item is-${e.kind}`);
      item.dataset.t = String(e.t);
      const jump = button('', 'pb-jump');
      jump.append(el('span', 'pb-at', clock(e.t)), el('span', '', e.text));
      jump.addEventListener('click', () => go(my, e.t));
      item.append(jump);
      item.classList.toggle('is-past', e.t <= my.at);
      return item;
    }),
  );
}

function drawMarks(my: PlaybackRoom) {
  my.marks.replaceChildren(
    ...my.recording.chapters.map((c) => {
      const mark = button(c.title ?? 'Chapter', 'pb-chapter');
      mark.style.left = pct(my, c.t);
      mark.title = `${clock(c.t)}  ${c.title ?? 'Chapter'}`;
      mark.addEventListener('click', () => go(my, c.t));
      return mark;
    }),
    ...my.notes.map((n) => {
      const mark = button('', 'pb-note-mark');
      mark.style.left = pct(my, n.t);
      mark.title = `${clock(n.t)}  ${n.text}`;
      mark.setAttribute('aria-label', `Note at ${clock(n.t)}: ${n.text}`);
      mark.addEventListener('click', () => go(my, n.t));
      return mark;
    }),
  );
}

function drawNotes(my: PlaybackRoom) {
  my.noteList.replaceChildren(
    ...[...my.notes]
      .sort((a, b) => a.t - b.t)
      .map((n) => {
        const item = el('li', 'pb-item is-note');
        const jump = button('', 'pb-jump');
        jump.append(el('span', 'pb-at', clock(n.t)), el('span', '', n.text));
        jump.addEventListener('click', () => go(my, n.t));
        const edit = button('Edit', 'pb-small');
        edit.addEventListener('click', () => {
          // Edited in place: the app's windows do not all show the browser's own prompts.
          const box = el('textarea', 'pb-note-edit');
          box.value = n.text;
          box.rows = 2;
          const save = button('Save', 'pb-small');
          save.addEventListener('click', async () => {
            const text = box.value.trim();
            if (!text) return box.focus();
            my.notes = (await my.connection.request<{ notes: Note[] }>('playback.note', { id: n.id, text })).notes;
            drawNotes(my);
          });
          item.replaceChildren(box, save);
          box.focus();
        });
        const remove = button('Delete', 'pb-small');
        remove.addEventListener('click', async () => {
          my.notes = (await my.connection.request<{ notes: Note[] }>('playback.note', { id: n.id, remove: true })).notes;
          drawNotes(my);
        });
        item.append(jump, edit, remove);
        return item;
      }),
  );
  drawMarks(my);
}

// Take the review away (#527): notes, chapters and events, with their times.
function rows(my: PlaybackRoom) {
  return [
    ...my.notes.map((n) => ({ t: n.t, kind: 'note', who: 'Organiser', text: n.text })),
    ...my.recording.chapters.map((c) => ({ t: c.t, kind: 'chapter', who: '', text: c.title ?? 'Chapter' })),
    ...visible(my)
      .filter((e) => e.kind !== 'chapters')
      .map((e) => ({ t: e.t, kind: e.kind, who: whoName(whoOf(e)), text: e.text })),
  ].sort((a, b) => a.t - b.t);
}

/** The banner: what this is, plainly. */
function roomBanner(my: PlaybackRoom): void {
  // The banner: what this is, plainly.
  my.banner = el('header', 'pb-banner');
  my.banner.append(
    el('span', 'pb-badge', 'Recorded session, read only'),
    el('b', '', my.recording.name),
    el('span', 'pb-muted', [my.recording.date, my.recording.facilitator].filter(Boolean).join(' · ')),
  );
  if (my.recording.app_version) my.banner.append(el('span', 'pb-muted', `Made with MR Studio ${my.recording.app_version}`));
}

/** The three views: the table with its kept pictures, the controller, and the side for what happened. */
function roomViews(my: PlaybackRoom): void {
  // The three views: the table, the controller, and what the phones did.
  my.views = el('div', 'pb-views');
  my.tableBox = el('figure', 'pb-table');
  my.table = el('iframe');
  my.table.src = '/table?intro=0';
  my.table.title = 'The table';
  my.tableBox.style.aspectRatio = `${my.site.extent.width_m} / ${my.site.extent.height_m}`;
  my.tableBox.append(my.table, el('figcaption', '', 'Table'));
  // The pictures kept while it was recorded (#523): the nearest one before this moment, in a
  // corner, and over the whole table while a layer that cannot be replayed is on.
  my.kept = (my.info.pictures ?? []).filter((p) => p.view === 'table').sort((a, b) => a.t - b.t);
  my.keptBox = el('figure', 'pb-kept');
  my.keptImg = el('img');
  my.keptImg.alt = 'The table as it was, kept while it was recorded';
  my.keptCaption = el('figcaption');
  my.keptNotice = el('p', 'pb-kept-notice');
  my.keptBox.append(my.keptImg, my.keptCaption, my.keptNotice);
  my.keptBox.hidden = true;
  my.keptBox.title = 'Click to make it bigger or smaller';
  my.keptBox.addEventListener('click', () => my.keptBox.classList.toggle('is-big'));
  my.tableBox.append(my.keptBox);
  my.side = el('div', 'pb-side');
  my.tvBox = el('figure', 'pb-tv');
  my.tv = el('iframe');
  my.tv.src = '/tv';
  my.tv.title = 'The controller';
  my.tvBox.append(my.tv, el('figcaption', '', 'Controller'));
  // The controller is laid out for a 1920 × 1080 screen: drawn at that size, then shrunk to fit.
  new ResizeObserver(() => (my.tv.style.transform = `scale(${my.tvBox.clientWidth / 1920})`)).observe(my.tvBox);
}

/** The event list (#527): every event in words, filtered by who and by kind. */
function eventList(my: PlaybackRoom): void {
  // The event list (#527): every event in words, filtered by who and by kind; a click jumps there.
  my.list = el('section', 'pb-events');
  my.filters = el('div', 'pb-filters');
  my.whoSelect = el('select');
  my.whoSelect.setAttribute('aria-label', 'Show events from');
  const whos = [...new Set(my.events.map(whoOf))].filter((w) => w !== 'table');
  my.whoSelect.append(new Option('Everyone', ''), ...whos.map((w) => new Option(whoName(w), w)));
  my.kinds = new Set(KINDS.map(([k]) => k));
  const kindBoxes = KINDS.map(([kind, label]) => {
    const box = el('input');
    box.type = 'checkbox';
    box.checked = true;
    box.addEventListener('change', () => {
      if (box.checked) my.kinds.add(kind);
      else my.kinds.delete(kind);
      drawEvents(my);
      drawTicks(my);
    });
    const row = el('label', 'pb-kind');
    row.append(box, el('span', '', label));
    return row;
  });
  my.whoSelect.addEventListener('change', () => {
    drawEvents(my);
    drawTicks(my);
  });
  my.filters.append(my.whoSelect, ...kindBoxes);
  my.items = el('ol', 'pb-list');
  my.list.append(el('h2', '', 'What happened'), my.filters, my.items);
}

/** Organiser notes (#527): pinned to a time, kept with the recording. */
function noteBox(my: PlaybackRoom): void {
  // Organiser notes (#527): pinned to a time, kept with the recording.
  const notesBox = el('section', 'pb-notes');
  my.noteText = el('textarea');
  my.noteText.rows = 2;
  my.noteText.placeholder = 'A note at this moment';
  my.addNote = button('Add a note here', 'pb-button is-primary');
  my.noteList = el('ol', 'pb-list');
  const exportRow = el('div', 'pb-export');
  my.asText = button('Save notes and events as text');
  my.asCsv = button('Save as CSV');
  exportRow.append(my.asText, my.asCsv);
  notesBox.append(el('h2', '', 'Notes'), my.noteText, my.addNote, my.noteList, exportRow);

  my.side.append(my.tvBox, my.list, notesBox);
  my.views.append(my.tableBox, my.side);
}

/** The timeline: play, speed, time, the track with chapters, event ticks and notes. */
function timelineBar(my: PlaybackRoom): void {
  // The timeline: play, speed, time, the track with chapters, event ticks and notes.
  my.bar = el('footer', 'pb-timeline');
  my.play = button('Play', 'pb-button is-primary pb-play');
  my.speed = el('select');
  my.speed.setAttribute('aria-label', 'Speed');
  my.speed.append(...SPEEDS.map((s) => new Option(`${s}×`, String(s))));
  my.speed.value = '1';
  my.prev = button('◀ Chapter');
  my.prev.title = 'The chapter before';
  my.next = button('Chapter ▶');
  my.next.title = 'The next chapter';
  my.time = el('span', 'pb-time');
  my.track = el('div', 'pb-track');
  my.ticks = el('div', 'pb-ticks');
  my.marks = el('div', 'pb-marks');
  my.head = el('div', 'pb-head');
  my.range = el('input', 'pb-range');
  my.range.type = 'range';
  my.range.min = '0';
  my.range.max = String(my.length);
  my.range.step = '100';
  my.range.setAttribute('aria-label', 'Where in the recording');
  my.track.append(my.ticks, my.marks, my.head, my.range);
  my.bar.append(my.play, my.speed, my.prev, my.next, my.time, my.track);
}

/** Play on the table (#528): in the app, the recording goes on the projector and the TV. */
function playOnTable(my: PlaybackRoom): void {
  // Play on the table (#528): in the app, the recording goes on the projector and the TV chosen
  // in the Display tab, with this computer's calibration, while the timeline stays here.
  my.invoke = (window as { __TAURI__?: { core?: { invoke?: Invoke } } }).__TAURI__?.core?.invoke;
  if (my.invoke) {
    let showing = false;
    const onTable = button('Play on the table', 'pb-button pb-on-table');
    onTable.title = 'Show this recording on the projector and the TV. Phones cannot join a replay.';
    onTable.addEventListener('click', async () => {
      onTable.disabled = true;
      try {
        await my.invoke!(showing ? 'stop_presenting' : 'present');
        showing = !showing;
        onTable.textContent = showing ? 'Stop playing on the table' : 'Play on the table';
      } catch (error) {
        onTable.title = String(error);
        onTable.textContent = 'Could not reach the screens';
      } finally {
        onTable.disabled = false;
      }
    });
    my.bar.append(onTable);
  }
}

/** What the room's buttons and keys do: play, jump, add a note, take the review away. */
function wireRoom(my: PlaybackRoom): void {
  // ---- Time --------------------------------------------------------------------------------
  my.at = 0;
  my.playing = false;
  my.last = 0;
  my.sending = false;
  my.wanted = null;
  my.play.addEventListener('click', () => setPlaying(my, !my.playing));
  my.range.addEventListener('input', () => go(my, Number(my.range.value)));
  const chapters = my.recording.chapters.map((c) => c.t).sort((a, b) => a - b);
  my.prev.addEventListener('click', () => go(my, [...chapters].reverse().find((t) => t < my.at - 1000) ?? 0));
  my.next.addEventListener('click', () => go(my, chapters.find((t) => t > my.at + 1) ?? my.length));
  window.addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
    if (e.key === ' ') setPlaying(my, !my.playing);
    else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      const forward = e.key === 'ArrowRight';
      if (e.shiftKey) {
        const shown = visible(my).map((ev) => ev.t);
        go(my, forward ? (shown.find((t) => t > my.at + 1) ?? my.length) : ([...shown].reverse().find((t) => t < my.at - 1) ?? 0));
      } else go(my, my.at + (forward ? 5000 : -5000));
    } else return;
    e.preventDefault();
  });
  my.store.onLayer(() => drawKept(my));
  my.addNote.addEventListener('click', async () => {
    const text = my.noteText.value.trim();
    if (!text) return my.noteText.focus();
    my.notes = (await my.connection.request<{ notes: Note[] }>('playback.note', { t: Math.round(my.at), text })).notes;
    my.noteText.value = '';
    drawNotes(my);
  });
  const fileName = my.recording.name.replace(/[^\p{L}\p{N} _-]+/gu, '').trim() || 'recording';
  my.asText.addEventListener('click', () =>
    download(`${fileName}.txt`, 'text/plain', [`${my.recording.name} (${my.recording.date})`, '', ...rows(my).map((r) => `${clock(r.t)}\t${r.kind}\t${r.text}`)].join('\n')),
  );
  my.asCsv.addEventListener('click', () => {
    const quote = (v: string) => `"${v.replace(/"/g, '""')}"`;
    download(`${fileName}.csv`, 'text/csv', ['time,seconds,kind,who,text', ...rows(my).map((r) => [clock(r.t), (r.t / 1000).toFixed(1), r.kind, quote(r.who), quote(r.text)].join(','))].join('\n'));
  });
}
