// The guide's phone (#98): a clicker with presenter notes. The guide starts a tour (a slideshow
// made of layers), reads what to say at each slide, and moves the table and the controller on
// with Next and Previous. Visitors never see the notes.

import type { Connection, GroupState } from '@mrstudio/sdk';

import { layerButton } from '../controller/controls.ts';
import { clock } from '../present/record.ts';
import type { Store } from '../shared/store.ts';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** The code from the address the guide's QR code opened. */
export function guideCode(): string | undefined {
  return new URLSearchParams(location.search).get('g')?.trim() || undefined;
}

/** The tours of the table: slideshows in the controller's list with at least one slide. */
function tours(store: Store) {
  return (store.state.top ?? [])
    .map((entry) => ({ id: entry.ref, group: store.group(entry.ref) }))
    .filter((t): t is { id: string; group: GroupState } => t.group?.kind === 'slideshow' && t.group.members.length > 0);
}

/** A slide's name and the guide's notes about it: its card in the library. */
function slide(store: Store, ref: string): { name: string; notes: string } {
  const card = store.state.library?.layers[ref]?.card ?? store.state.library?.groups[ref]?.card;
  const item = store.item(ref);
  const manifest = item && store.manifest(item.layer);
  const name = card?.name || (item && manifest ? layerButton(ref, manifest, item).name : ref);
  return { name, notes: card?.notes ?? '' };
}

export function guideScreen(store: Store, connection: Connection): HTMLElement {
  const root = el('main', 'guide');
  const send = (method: string, params: object) => connection.request(method, params).catch((error: Error) => (problem.textContent = error.message));
  const problem = el('p', 'guide-problem');

  /**
   * The controller's pages (#677): the guide pins the one to keep up while they talk, or lets the
   * pages follow the table. Only with two pages or more, since one page is always up.
   */
  const pagePin = (): HTMLElement[] => {
    const pages = store.state.site.tv?.pages ?? [];
    if (pages.length < 2) return [];
    const pinned = store.state.session?.page ?? null;
    const row = el('div', 'guide-pages');
    const choice = (label: string, page: string | null) => {
      const b = el('button', `guide-page${pinned === page ? ' is-on' : ''}`, label);
      b.type = 'button';
      b.setAttribute('aria-pressed', String(pinned === page));
      b.addEventListener('click', () => void send('session.page', { page }));
      return b;
    };
    row.append(choice('Follow the table', null), ...pages.map((page, index) => choice(page.title || `Page ${index + 1}`, page.id)));
    return [el('p', 'guide-where', 'Controller page'), row];
  };

  /**
   * While a session is recorded (#839): its time and Mark chapter, so the guide can mark a moment
   * without walking to the computer. Starting and stopping stay on the computer, with the consent details.
   */
  let ticking = 0;
  const recordingRow = (): HTMLElement[] => {
    clearInterval(ticking);
    const recording = store.state.session?.recording;
    if (!recording) return [];
    const row = el('div', 'guide-recording');
    const time = el('span', 'guide-recording-time');
    const tick = () => (time.textContent = clock(Date.now() - recording.started));
    tick();
    ticking = window.setInterval(tick, 1000);
    const mark = el('button', 'guide-chapter', 'Mark chapter');
    mark.type = 'button';
    mark.addEventListener('click', async () => {
      mark.disabled = true;
      await send('recording.chapter', {});
      mark.textContent = `Marked (${recording.chapters.length + 1})`;
      window.setTimeout(() => {
        mark.disabled = false;
        mark.textContent = 'Mark chapter';
      }, 1500);
    });
    const label = el('span', 'guide-recording-label');
    label.append(el('span', 'record-dot'), document.createTextNode('Recording '), time);
    row.append(label, mark);
    return [row];
  };

  /** Pause the phones (#847): the visitors' phones look but change nothing, while the guide talks. */
  const pauseRow = (): HTMLElement => {
    const paused = store.state.session?.phones_paused === true;
    const b = el('button', `guide-page guide-pause${paused ? ' is-on' : ''}`, paused ? 'Phones paused. Tap to resume' : 'Pause the visitors’ phones');
    b.type = 'button';
    b.setAttribute('aria-pressed', String(paused));
    b.addEventListener('click', () => void send('phones.pause', { paused: !paused }));
    return b;
  };

  const draw = () => {
    problem.textContent = '';
    const all = tours(store);
    const running = all.find(({ group }) => group.active);
    const head = el('header', 'guide-head');
    head.append(el('span', 'guide-badge', 'Guide'), el('h1', undefined, store.state.site.name));
    if (!running) {
      const list = el('div', 'guide-tours');
      for (const { id, group } of all) {
        const start = el('button', 'guide-tour');
        start.type = 'button';
        start.append(el('strong', undefined, slide(store, id).name), el('span', undefined, `${group.members.length} slides`));
        start.addEventListener('click', () => void send('group.activate', { group: id, active: true }));
        list.append(start);
      }
      root.replaceChildren(
        head,
        el('h2', undefined, all.length ? 'Start a tour' : 'No tours yet'),
        all.length
          ? list
          : el('p', 'guide-empty', 'Make one in the editor: a slideshow made of layers, with notes on each slide for you.'),
        ...pagePin(),
        ...recordingRow(),
        pauseRow(),
        problem,
      );
      return;
    }
    const { id, group } = running;
    const slides = group.members;
    const index = Math.min(group.step?.index ?? 0, slides.length - 1);
    const now = slide(store, slides[index]!);
    const title = now.name;
    const sub = group.step?.own;

    const where = el('p', 'guide-where', `${slide(store, id).name} · slide ${index + 1} of ${slides.length}`);
    const notes = el('div', 'guide-notes');
    if (now.notes.trim()) for (const line of now.notes.split(/\n+/)) notes.append(el('p', undefined, line));
    else notes.append(el('p', 'guide-empty', 'No notes for this slide.'));
    const next = slides[index + 1];
    const upcoming = el('p', 'guide-next', next ? `Next: ${slide(store, next).name}` : 'This is the last slide.');

    const previous = el('button', 'guide-button', 'Previous');
    previous.type = 'button';
    previous.disabled = index === 0 && !(sub && sub.index > 0);
    previous.addEventListener('click', () => void send('group.step', { group: id, to: 'previous' }));
    const forward = el('button', 'guide-button primary', next || (sub && sub.index < sub.count) ? 'Next' : 'Finish');
    forward.type = 'button';
    const more = Boolean(next || (sub && sub.index < sub.count));
    forward.addEventListener('click', () => void send(more ? 'group.step' : 'group.activate', more ? { group: id, to: 'next' } : { group: id, active: false }));
    const end = el('button', 'guide-end', 'End the tour and go back to rest');
    end.type = 'button';
    end.addEventListener('click', () => void send('layers.reset', {}));
    const buttons = el('div', 'guide-buttons');
    buttons.append(previous, forward);
    root.replaceChildren(head, ...recordingRow(), where, el('h2', 'guide-title', title), notes, upcoming, ...pagePin(), pauseRow(), problem, buttons, end);
  };
  draw();
  store.onLayer(() => draw());
  store.onGroup(() => draw());
  store.onScene(() => draw());
  connection.on('welcome', () => draw());
  connection.on('session.changed', () => draw());
  return root;
}

/** The guide's door: the code did not work, or there was none. */
export function guideDoor(problem?: string): HTMLElement {
  const door = el('div', 'door');
  const form = el('form');
  const input = el('input');
  Object.assign(input, { name: 'g', inputMode: 'numeric', autocomplete: 'off', maxLength: 8, required: true, ariaLabel: 'Guide code' });
  const join = el('button', 'action primary', 'Join as the guide');
  form.append(input, join);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    location.assign(`${location.pathname}?g=${encodeURIComponent(input.value.trim())}`);
  });
  door.append(
    el('h1', undefined, problem ? 'That guide code did not work' : 'Enter the guide code'),
    el('p', undefined, 'The editor shows it under a slideshow’s slides, in “Run it from the guide’s phone”. It is not the code on the TV.'),
    form,
  );
  return door;
}
