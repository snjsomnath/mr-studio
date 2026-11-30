// Record this session in the operator window (#839), as Present › Record does in the editor:
// the catalogue form, the time, Mark chapter, Stop and the wrap-up. Who is responsible and the
// notice for phones are this computer's host details, set once in Settings › This computer ›
// Recording; here they are only shown. It asks the open table's session through
// `operator_recording` in src-tauri/src/operator_mode.rs.
(() => {
  const { invoke } = window.__TAURI__.core;
  /** @type {(id: string) => any} */
  const $ = (id) => document.getElementById(id);
  /** @type {<K extends keyof HTMLElementTagNameMap>(tag: K, props?: Record<string, unknown>, ...children: (Node | string)[]) => HTMLElementTagNameMap[K]} */
  const el = (tag, props = {}, ...children) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  };
  /** @type {(method: string, params?: Record<string, unknown>) => Promise<any>} */
  const ask = (method, params = {}) => invoke('operator_recording', { method, params });

  /** 1:05:09 or 5:09, as on the controller. */
  const clock = (ms) => {
    const s = Math.max(0, Math.floor(ms / 1000));
    const two = (n) => String(n).padStart(2, '0');
    const h = Math.floor(s / 3600);
    return h > 0 ? `${h}:${two(Math.floor((s % 3600) / 60))}:${two(s % 60)}` : `${Math.floor(s / 60)}:${two(s % 60)}`;
  };
  const today = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const field = (label, input) => el('label', { className: 'field' }, el('span', {}, label), input);
  const button = (text, className = '') => el('button', { type: 'button', className, textContent: text });

  /** What is drawn now: 'off' (no table), 'idle', 'form', a recording's id, or 'wrap'. */
  let drawn = '';
  let recording = null;

  function problem(message) {
    $('record-error').textContent = message ?? '';
    $('record-error').hidden = !message;
  }

  async function act(method, params) {
    problem();
    try {
      return await ask(method, params);
    } catch (e) {
      problem(String(e));
      return null;
    }
  }

  function idle() {
    drawn = 'idle';
    const start = button('Record this session…', 'primary');
    start.addEventListener('click', form);
    $('record-body').replaceChildren(el('p', { className: 'hint' }, 'Keeps what happens at the table, to review afterwards. Only the controller shows that it is on.'), el('div', { className: 'row' }, start));
  }

  async function form() {
    drawn = 'form';
    const name = el('input', { value: `${$('table').textContent.replace(/^Ready to present /, '')} ${today()}` });
    const date = el('input', { type: 'date', value: today() });
    const facilitator = el('input', { placeholder: 'Who leads the session' });
    const purpose = el('input', { placeholder: 'What the session is for' });
    const notes = el('textarea', { rows: 2, placeholder: 'Anything to know when it is watched again' });
    const keepNames = el('input', { type: 'checkbox' });
    const go = button('Start recording', 'primary');
    const cancel = button('Cancel');
    cancel.addEventListener('click', idle);
    const answer = await act('recording.host');
    const host = answer?.host;
    const hostLine = host?.contact
      ? el('div', { className: 'host' }, el('span', {}, 'Responsible'), el('b', {}, host.contact), host.notice ? el('span', {}, `Notice for phones: ${host.notice}`) : '')
      : el(
          'div',
          { className: 'host missing' },
          el('b', {}, 'Nobody is named as responsible for recordings on this computer yet.'),
          el('span', {}, 'Phones see it before they are recorded. Set it in Settings › This computer › Recording, after leaving operator mode.'),
        );
    go.disabled = !host?.contact;
    go.addEventListener('click', async () => {
      go.disabled = true;
      const started = await act('recording.start', {
        name: name.value,
        date: date.value,
        facilitator: facilitator.value,
        purpose: purpose.value,
        notes: notes.value,
        keep_names: keepNames.checked,
      });
      go.disabled = false;
      if (started) void refresh();
    });
    $('record-body').replaceChildren(
      el('div', { className: 'record-form' }, field('Name', name), field('Date', date), field('Facilitator', facilitator), field('Purpose', purpose), field('Context notes', notes)),
      el('label', { className: 'check' }, keepNames, ' Keep the names people type on their phones'),
      hostLine,
      el('p', { className: 'hint' }, 'Every phone is asked before anything from it is kept, and sees who is responsible. Recordings are kept for one year.'),
      el('div', { className: 'row' }, go, cancel),
    );
    name.focus();
  }

  function running() {
    drawn = recording.id;
    const mark = button('Mark chapter');
    mark.addEventListener('click', () => void act('recording.chapter', {}).then(refresh));
    const stop = button('Stop recording', 'stop');
    stop.addEventListener('click', async () => {
      const answer = await act('recording.stop');
      if (answer) wrapUp(answer.recording);
    });
    $('record-body').replaceChildren(
      el('p', { className: 'recording-name' }, el('span', { className: 'dot' }), recording.name),
      el('p', { className: 'hint', id: 'record-chapters' }),
      el('div', { className: 'row' }, mark, stop),
    );
    chapters();
  }

  function chapters() {
    const count = recording?.chapters.length ?? 0;
    const line = $('record-chapters');
    if (line) line.textContent = count === 0 ? 'No chapters yet.' : count === 1 ? 'One chapter.' : `${count} chapters.`;
  }

  /** After Stop: notes and tags, then Save; or Discard, pressed twice. Chapters keep their names. */
  function wrapUp(catalogue) {
    drawn = 'wrap';
    const notes = el('textarea', { rows: 3, value: catalogue.notes ?? '', placeholder: 'What happened, what to look at again' });
    const tags = el('input', { value: (catalogue.tags ?? []).join(', '), placeholder: 'workshop, round 2' });
    const save = button('Save the recording', 'primary');
    save.addEventListener('click', async () => {
      const done = await act('recording.wrapup', { id: catalogue.id, notes: notes.value, tags: tags.value.split(',').map((t) => t.trim()).filter(Boolean) });
      if (done) {
        $('record-body').replaceChildren(el('p', { className: 'hint' }, `Saved “${catalogue.name}”, ${clock(catalogue.length)} long. It is under Recorded sessions on Home.`));
        setTimeout(() => drawn === 'wrap' && idle(), 4000);
      }
    });
    const discard = button('Discard');
    let armed = 0;
    discard.addEventListener('click', async () => {
      if (!armed) {
        discard.textContent = 'Press again to delete it';
        armed = setTimeout(() => {
          armed = 0;
          discard.textContent = 'Discard';
        }, 4000);
        return;
      }
      clearTimeout(armed);
      if (await act('recording.wrapup', { id: catalogue.id, discard: true })) idle();
    });
    $('record-body').replaceChildren(
      el('p', { className: 'hint' }, `“${catalogue.name}” stopped after ${clock(catalogue.length)}. Add your notes, then save it.`),
      field('Notes', notes),
      field('Tags', tags),
      el('div', { className: 'row' }, save, discard),
    );
  }

  async function refresh() {
    let answer = null;
    try {
      answer = await ask('recording.status');
    } catch {
      // No table open: nothing to record.
      $('record').hidden = true;
      drawn = 'off';
      return;
    }
    $('record').hidden = false;
    recording = answer.recording;
    $('record-time').hidden = !recording;
    if (recording) {
      if (drawn !== recording.id) running();
      chapters();
    } else if (drawn === 'off' || drawn === '' || (drawn !== 'idle' && drawn !== 'form' && drawn !== 'wrap')) {
      // Stopped elsewhere (the editor, a time limit): back to the switch.
      idle();
    }
  }

  setInterval(() => {
    if (recording) $('record-time').textContent = clock(Date.now() - recording.started);
  }, 1000);
  setInterval(() => void refresh(), 2000);
  void refresh();
})();
