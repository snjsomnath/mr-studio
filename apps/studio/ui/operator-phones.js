// The phones at the table in the operator window (#847), as Present › Phones… and Guide's phone…
// do in the editor: pause them, let one go, end the round, and the guide's phone's code and QR.
// It asks through `operator_phones` and `operator_guide` in src-tauri/src/operator_mode.rs.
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
  const ask = (method, params = {}) => invoke('operator_phones', { method, params });
  let asking = false;

  function problem(message) {
    $('phones-error').textContent = message ?? '';
    $('phones-error').hidden = !message;
  }

  async function act(method, params) {
    problem();
    asking = true;
    try {
      await ask(method, params);
    } catch (e) {
      problem(String(e));
    }
    asking = false;
    await refresh();
  }

  async function refresh() {
    let state;
    try {
      state = await ask('phones.list');
    } catch {
      $('phones-panel').hidden = true;
      return;
    }
    $('phones-panel').hidden = false;
    if (!asking) $('phones-pause').checked = state.paused;
    const people = state.participants ?? [];
    $('phones-list').replaceChildren(
      ...(people.length
        ? people.map((p) => {
            const go = el('button', { type: 'button', textContent: 'Let go' });
            const who = p.name || `Phone ${p.slot + 1}`;
            go.setAttribute('aria-label', `Let ${who} go`);
            go.addEventListener('click', () => void act('phones.release', { slot: p.slot }));
            const dot = el('span', { className: 'dot' });
            dot.style.background = p.colour;
            return el('li', { className: p.connected ? '' : 'away' }, dot, el('span', { className: 'who' }, who), go);
          })
        : [el('li', { className: 'none' }, 'No phones have joined.')]),
    );
  }

  $('phones-pause').addEventListener('change', () => void act('phones.pause', { paused: $('phones-pause').checked }));
  // Ending a round is pressed twice, so a slip does not send everyone away.
  let armed = 0;
  $('phones-end').addEventListener('click', () => {
    const end = $('phones-end');
    if (!armed) {
      end.textContent = 'Press again to end the round';
      armed = setTimeout(() => {
        armed = 0;
        end.textContent = 'End the round';
      }, 4000);
      return;
    }
    clearTimeout(armed);
    armed = 0;
    end.textContent = 'End the round';
    void act('phones.release', {});
  });

  $('guide').addEventListener('toggle', async () => {
    if (!$('guide').open) return;
    try {
      const guide = await invoke('operator_guide');
      const qr = el('div', { className: 'qr' });
      // The SVG is made by the app itself from the guide's address.
      if (guide.svg) qr.innerHTML = guide.svg;
      $('guide-body').replaceChildren(
        ...(guide.svg ? [qr] : []),
        el(
          'div',
          { className: 'guide-text' },
          el('p', {}, guide.url ? 'Scan with the guide’s phone: tours with notes, chapter marks while recording, and pausing the phones.' : 'Phones cannot join this table now (Settings, Phones and startup), so the guide’s phone cannot either.'),
          guide.url ? el('p', { className: 'hint' }, new URL(guide.url).host + '/guide') : '',
          el('p', { className: 'code' }, guide.code),
          el('p', { className: 'hint' }, 'Not the visitors’ code. It is never shown on the TV or the table.'),
        ),
      );
    } catch (e) {
      $('guide-body').replaceChildren(el('p', { className: 'hint' }, String(e)));
    }
  });

  setInterval(() => !asking && void refresh(), 2000);
  void refresh();
})();
