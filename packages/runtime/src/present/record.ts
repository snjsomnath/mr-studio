// Record this session (#522, #839): the switch, the catalogue form, chapter marks and the wrap-up.
// It lives in the editor's Present tab (Present › Record) and in the app's operator window; the
// guide's phone can mark chapters. The controller shows a red dot while a recording runs
// (recordingDot); the table and the phones show nothing. Who is responsible and the notice for
// phones are this computer's host details, set once in Settings › This computer › Recording.
import type { Connection } from '@mrstudio/sdk';

import { t } from '../shared/i18n.ts';
import type { Store } from '../shared/store.ts';

type Recording = { id: string; name: string; started: number; chapters: { t: number; title?: string }[] };
type Catalogue = Recording & {
  date: string;
  facilitator: string;
  purpose: string;
  notes: string;
  tags: string[];
  length: number;
  events: number;
  finished: boolean;
  wrapped: boolean;
};

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** 1:05:09 or 5:09. */
export function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const [h, m, sec] = [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60];
  const two = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${two(m)}:${two(sec)}` : `${m}:${two(sec)}`;
}

function field(label: string, input: HTMLInputElement | HTMLTextAreaElement): HTMLLabelElement {
  const row = el('label', 'record-field');
  row.append(el('span', '', label), input);
  return row;
}

function input(value = '', placeholder = ''): HTMLInputElement {
  const node = el('input');
  node.value = value;
  node.placeholder = placeholder;
  return node;
}

function area(value = '', placeholder = ''): HTMLTextAreaElement {
  const node = el('textarea');
  node.rows = 3;
  node.value = value;
  node.placeholder = placeholder;
  return node;
}

function button(label: string, className = 'action'): HTMLButtonElement {
  const node = el('button', className, label);
  node.type = 'button';
  return node;
}

function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** This computer's host details (#839): who is responsible and how to reach them, the notice for phones. */
export type HostDetails = { contact: string; notice: string };

export type RecordOptions = {
  /** Opens the host details' home (Settings › This computer › Recording). Without one, they are edited here. */
  changeHost?: () => void;
  /** Leave out the panel's own heading, inside a dialog that has one. */
  heading?: boolean;
  /** Inside a dialog: it opens on the form, and Cancel or a saved recording closes it. */
  close?: () => void;
};

/** The Record panel (#522), for Present › Record and the operator window (#839). */
export function recordPanel(store: Store, connection: Connection, options: RecordOptions = {}): HTMLElement {
  const panel = el('section', 'record-panel');
  const body = el('div', 'record-body');
  const problem = el('p', 'record-problem');
  problem.hidden = true;
  if (options.heading !== false) panel.append(el('h2', '', 'Record this session'));
  panel.append(body, problem);
  let wrapping: Catalogue | null = null;
  let timer = 0;

  const fail = (error: unknown) => {
    problem.textContent = error instanceof Error ? error.message : String(error);
    problem.hidden = false;
  };
  const ask = async <T>(method: string, params: Record<string, unknown> = {}): Promise<T | null> => {
    problem.hidden = true;
    try {
      return await connection.request<T>(method, params);
    } catch (error) {
      fail(error);
      return null;
    }
  };

  /** Not recording: a switch that opens the catalogue form. */
  const idle = () => {
    if (options.close) {
      form();
      void offerUnfinished();
      return;
    }
    const start = button('Record this session…', 'action record-start');
    start.addEventListener('click', form);
    body.replaceChildren(el('p', 'record-hint', 'Keeps what happens at the table, to review afterwards. Only the controller shows that it is on.'), start);
    void offerUnfinished();
  };

  /** The catalogue form: only the name is needed, and it is filled in. */
  const form = () => {
    const name = input(`${store.state.site.name} ${today()}`);
    const date = input(today());
    date.type = 'date';
    const facilitator = input('', 'Who leads the session');
    const purpose = input('', 'What the session is for');
    const notes = area('', 'Anything to know when it is watched again');
    // #530: phones are known by their seat (animal, mood, colour) unless names are kept.
    const keepNames = el('input');
    keepNames.type = 'checkbox';
    const keep = el('label', 'record-check');
    keep.append(keepNames, el('span', '', 'Keep the names people type on their phones'));
    // #530, #839: who is responsible, from this computer's host details. Required.
    const go = button('Start recording', 'action is-primary');
    go.disabled = true;
    const host = hostLine(connection, options.changeHost, (ready) => (go.disabled = !ready));
    const cancel = button('Cancel');
    cancel.addEventListener('click', () => (options.close ? options.close() : idle()));
    go.addEventListener('click', async () => {
      go.disabled = true;
      const answer = await ask('recording.start', {
        name: name.value,
        date: date.value,
        facilitator: facilitator.value,
        purpose: purpose.value,
        notes: notes.value,
        keep_names: keepNames.checked,
      });
      go.disabled = false;
      if (answer) show();
    });
    const row = el('div', 'record-row');
    row.append(go, cancel);
    body.replaceChildren(
      field('Name', name),
      field('Date', date),
      field('Facilitator', facilitator),
      field('Purpose', purpose),
      field('Context notes', notes),
      keep,
      el('p', 'record-hint', 'Without names, the recording knows each phone only by its animal and colour.'),
      host.element,
      el(
        'p',
        'record-hint',
        'Every phone is asked before anything from it is kept, and sees this contact. Recordings are kept for one year. Your study may also need ethical approval: that is for you to check.',
      ),
      row,
    );
    name.focus();
  };

  /** Recording: the time, a chapter mark with an optional title, and Stop. */
  const running = (recording: Recording) => {
    const time = el('span', 'record-time');
    const tick = () => (time.textContent = clock(Date.now() - recording.started));
    tick();
    clearInterval(timer);
    timer = window.setInterval(tick, 1000);
    const line = el('p', 'record-on');
    line.append(el('span', 'record-dot'), el('span', '', 'Recording '), time);
    const title = input('', 'Chapter title (optional)');
    const chapter = button('Mark a chapter');
    chapter.addEventListener('click', async () => {
      if (await ask('recording.chapter', { title: title.value })) title.value = '';
    });
    title.addEventListener('keydown', (e) => e.key === 'Enter' && chapter.click());
    const stop = button('Stop recording', 'action is-danger');
    stop.addEventListener('click', async () => {
      const answer = await ask<{ recording: Catalogue }>('recording.stop');
      if (answer) wrapUp(answer.recording);
    });
    const chapters = el('ol', 'record-chapters');
    chapters.append(...recording.chapters.map((c) => el('li', '', `${clock(c.t)}  ${c.title ?? 'Chapter'}`)));
    const row = el('div', 'record-row');
    row.append(title, chapter);
    body.replaceChildren(line, el('p', 'record-hint', recording.name), chapters, row, stop);
  };

  /** After Stop: notes, tags and the chapters, then Save; or Discard, pressed twice. */
  const wrapUp = (catalogue: Catalogue) => {
    clearInterval(timer);
    wrapping = catalogue;
    const notes = area(catalogue.notes, 'What happened, what to look at again');
    const tags = input(catalogue.tags.join(', '), 'workshop, Lindholmen, round 2');
    const chapters = el('ol', 'record-chapters is-editing');
    const rows = catalogue.chapters.map((c) => {
      const row = el('li');
      const name = input(c.title ?? '', 'Chapter');
      const remove = button('×', 'record-remove');
      remove.setAttribute('aria-label', `Remove the chapter at ${clock(c.t)}`);
      remove.addEventListener('click', () => row.remove());
      row.append(el('span', 'record-at', clock(c.t)), name, remove);
      return { row, t: c.t, name };
    });
    chapters.append(...rows.map((r) => r.row));
    const save = button('Save the recording', 'action is-primary');
    save.addEventListener('click', async () => {
      const kept = rows.filter((r) => r.row.isConnected).map((r) => ({ t: r.t, ...(r.name.value.trim() ? { title: r.name.value.trim() } : {}) }));
      const answer = await ask('recording.wrapup', {
        id: catalogue.id,
        notes: notes.value,
        tags: tags.value.split(',').map((s) => s.trim()).filter(Boolean),
        chapters: kept,
      });
      if (answer) {
        wrapping = null;
        body.replaceChildren(el('p', 'record-saved', `Saved “${catalogue.name}”, ${clock(catalogue.length)} long.`));
        window.setTimeout(() => wrapping === null && (options.close ? options.close() : idle()), options.close ? 1500 : 4000);
      }
    });
    const discard = button('Discard');
    let armed = 0;
    discard.addEventListener('click', async () => {
      if (!armed) {
        discard.textContent = 'Press again to delete it';
        armed = window.setTimeout(() => {
          armed = 0;
          discard.textContent = 'Discard';
        }, 4000);
        return;
      }
      clearTimeout(armed);
      if (await ask('recording.wrapup', { id: catalogue.id, discard: true })) {
        wrapping = null;
        idle();
      }
    });
    const row = el('div', 'record-row');
    row.append(save, discard);
    body.replaceChildren(
      el('p', 'record-hint', `“${catalogue.name}” stopped after ${clock(catalogue.length)}. Add your notes, then save it.`),
      field('Notes', notes),
      field('Tags', tags),
      ...(rows.length ? [el('h3', '', 'Chapters'), chapters] : []),
      row,
    );
  };

  /** A recording the app closed on before its wrap-up: offer to keep it (#522). */
  const offerUnfinished = async () => {
    const answer = await connection.request<{ recordings: Catalogue[] }>('recording.list').catch(() => null);
    const left = answer?.recordings.find((r) => !r.wrapped && r.id !== store.state.session.recording?.id);
    if (!left || wrapping || store.state.session.recording) return;
    const keep = button(`Finish “${left.name}”`);
    keep.addEventListener('click', () => wrapUp(left));
    const note = el('p', 'record-hint', left.finished ? 'A recording is waiting for its notes.' : 'A recording was cut short when MR Studio closed.');
    body.append(note, keep);
  };

  const show = () => {
    const recording = store.state.session.recording;
    if (recording) running(recording);
    else if (!wrapping) {
      clearInterval(timer);
      idle();
    }
  };
  let shown = JSON.stringify(store.state.session.recording ?? null);
  store.onParticipants(() => {
    const now = JSON.stringify(store.state.session.recording ?? null);
    if (now !== shown) {
      shown = now;
      show();
    }
  });
  show();
  return panel;
}

/**
 * The host details on a Record form (#839): one read-only line with Change…, which opens their
 * home in Settings. In a browser, with no Settings window, Change… edits them in place.
 */
function hostLine(connection: Connection, changeHost: (() => void) | undefined, ready: (ok: boolean) => void): { element: HTMLElement } {
  const box = el('div', 'record-host');
  const draw = (host: HostDetails | null) => {
    const ok = Boolean(host?.contact.trim());
    ready(ok);
    const change = button(ok ? 'Change…' : 'Add them…', 'link record-host-change');
    change.addEventListener('click', () => (changeHost ? changeHost() : edit(host)));
    const words = el('div', 'record-host-words');
    if (ok) {
      words.append(el('span', 'record-host-label', 'Responsible'), el('strong', '', host!.contact));
      if (host!.notice.trim()) words.append(el('span', 'record-host-notice', `Notice for phones: ${host!.notice}`));
    } else {
      words.append(el('strong', '', 'Say who is responsible for recordings on this computer first.'));
      words.append(el('span', 'record-host-notice', 'Phones see it before they are recorded. It is set once, in Settings › This computer › Recording.'));
    }
    box.classList.toggle('is-missing', !ok);
    box.replaceChildren(words, change);
  };
  const edit = (host: HostDetails | null) => {
    const contact = input(host?.contact ?? '', 'Your name or organisation, and an email or phone number');
    const notice = area(host?.notice ?? '', 'Your own words for the phones’ notice (optional)');
    const save = button('Save', 'action is-primary');
    save.addEventListener('click', async () => {
      const answer = await connection
        .request<{ host: HostDetails | null }>('recording.host', { set: { contact: contact.value, notice: notice.value } })
        .catch(() => null);
      if (answer) draw(answer.host);
    });
    box.replaceChildren(field('Responsible and contact', contact), field('Notice for phones', notice), save);
    contact.focus();
  };
  let shown = false;
  const load = () => {
    // Back from Settings: read them again, while the form is still up.
    if (shown && !box.isConnected) return window.removeEventListener('focus', load);
    shown = true;
    void connection.request<{ host: HostDetails | null }>('recording.host').then((a) => draw(a.host), () => draw(null));
  };
  draw(null);
  load();
  window.addEventListener('focus', load);
  return { element: box };
}

/** The controller's red dot and time while a recording runs (#522). Nothing on the table or phones. */
export function recordingDot(store: Store): HTMLElement {
  // A recording played back (#526) says so instead: nothing on this controller changes the table.
  const playback = store.state.session.playback;
  if (playback) {
    const banner = el('div', 'recording-dot is-playback');
    banner.setAttribute('role', 'status');
    banner.append(el('span', 'recording-label', t('Recorded session, read only')), el('span', 'recording-time', playback.name));
    return banner;
  }
  const dot = el('div', 'recording-dot');
  dot.setAttribute('role', 'status');
  const time = el('span', 'recording-time');
  dot.append(el('span', 'record-dot'), el('span', 'recording-label', t('Recording')), time);
  let timer = 0;
  const show = () => {
    const recording = store.state.session.recording;
    dot.hidden = !recording;
    clearInterval(timer);
    if (!recording) return;
    const tick = () => (time.textContent = clock(Date.now() - recording.started));
    tick();
    timer = window.setInterval(tick, 1000);
  };
  show();
  store.onParticipants(show);
  return dot;
}
