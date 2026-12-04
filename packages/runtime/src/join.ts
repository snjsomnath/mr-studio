import qrcode from 'qrcode-generator';

import type { Connection } from '@mrstudio/sdk';

import { t } from './i18n.ts';
import { avatarOf, nameOf } from './avatars.ts';
import type { Store } from './store.ts';

function el(tag: string, className: string, text?: string): HTMLElement {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** A QR code as an SVG: dark on white with the quiet zone scanners need. */
export function qrSvg(text: string): SVGSVGElement {
  const code = qrcode(0, 'M');
  code.addData(text);
  code.make();
  const count = code.getModuleCount();
  const quiet = 4;
  const size = count + quiet * 2;
  let path = '';
  for (let row = 0; row < count; row++) {
    for (let col = 0; col < count; col++) {
      if (code.isDark(row, col)) path += `M${col + quiet} ${row + quiet}h1v1h-1z`;
    }
  }
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${size} ${size}`);
  svg.setAttribute('shape-rendering', 'crispEdges');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', t('QR code to join from a phone'));
  const background = document.createElementNS(NS, 'rect');
  background.setAttribute('width', String(size));
  background.setAttribute('height', String(size));
  background.setAttribute('fill', '#ffffff');
  const modules = document.createElementNS(NS, 'path');
  modules.setAttribute('d', path);
  modules.setAttribute('fill', '#000000');
  svg.append(background, modules);
  return svg;
}

/** How long a phone that lost its connection still shows as reconnecting. */
const AWAY_MS = 2 * 60 * 1000;

/**
 * The TV's invitation: the QR code for the session's join address, the address
 * and code to type instead, and who has joined, in their slot colours. Hidden
 * while phones cannot join.
 */

export function joinPanel(store: Store): HTMLElement {
  const panel = el('section', 'join');
  const text = el('div', 'join-text');
  const people = el('div', 'join-people');
  const count = el('p', 'join-count');

  const invite = () => {
    const { join_url: url, code } = store.state.session;
    panel.querySelector('.join-qr')?.remove();
    // Visitors only see an invitation they can use. Why phones cannot join is for the operator, in the editor.
    panel.hidden = !url;
    // The stylesheet lays the panel out as flex, which would show it anyway.
    panel.style.display = url ? '' : 'none';
    if (!url) {
      text.replaceChildren();
      return;
    }
    const qr = el('div', 'join-qr');
    qr.dataset.url = url;
    qr.append(qrSvg(url));
    panel.prepend(qr);
    const address = el('p', 'join-address');
    const where = new URL(url);
    // "or open <address> and enter <code>", with the address and the code in bold, in either language.
    const [before, middle, after] = t('or open {address} and enter {code}').split(/\{address\}|\{code\}/);
    address.append(before ?? '', el('b', '', `${where.host}${where.pathname}`), middle ?? '', el('b', 'join-code', code), after ?? '');
    text.replaceChildren(el('h2', '', t('Join from your phone')), el('p', '', t('Scan with your camera,')), address);
  };

  const away = new Map<number, number>();
  const show = () => {
    const participants = store.state.participants;
    // A phone that has been gone for a while is not shown; one that is reconnecting is, faded.
    const now = Date.now();
    for (const p of participants) if (p.connected) away.delete(p.slot);
    else if (!away.has(p.slot)) away.set(p.slot, now);
    const visible = participants.filter((p) => p.connected || now - (away.get(p.slot) ?? now) < AWAY_MS);
    people.replaceChildren(
      ...visible.map((p) => {
        // Each phone's animal on its colour (#339), its name on hover.
        const dot = el('span', 'join-person', avatarOf(p));
        dot.style.background = p.colour;
        dot.classList.toggle('is-away', !p.connected);
        dot.title = p.connected ? nameOf(p) : t('{who}, reconnecting', { who: nameOf(p) });
        return dot;
      }),
    );
    const here = participants.filter((p) => p.connected).length;
    count.textContent = here === 1 ? t('1 phone') : t('{n} phones', { n: here });
  };

  panel.append(text);
  text.after(el('div', 'join-crowd'));
  panel.querySelector('.join-crowd')!.append(people, count);
  invite();
  show();
  setInterval(() => store.state.participants.some((p) => !p.connected) && show(), 30_000);
  // A reconnect can land in a new session (the host restarted), with a new code.
  let shown = store.state.session.join_url;
  store.onParticipants(() => {
    if (store.state.session.join_url !== shown) {
      shown = store.state.session.join_url;
      invite();
    }
    show();
  });
  return panel;
}

/**
 * Looking after the phones (#335): pause them, let one go, end the round (every phone goes and
 * every sketch is cleared), and download what they did. In the editor's Present › Phones… (#847).
 */
export function phonesPanel(store: Store, connection: Connection, options: { heading?: boolean } = {}): HTMLElement {
  const panel = el('section', 'phones-panel');
  if (options.heading !== false) panel.append(el('h2', '', t('Phones')));
  const pause = el('label', 'phones-pause');
  const box = document.createElement('input');
  box.type = 'checkbox';
  box.className = 'switch';
  // While the host has not answered, a participants update still carries the old state, so it must not flip the switch back.
  let asking = 0;
  box.addEventListener('change', () => {
    asking++;
    void connection
      .request('phones.pause', { paused: box.checked })
      .catch(() => (box.checked = !box.checked))
      .finally(() => asking--);
  });
  pause.append(box, el('span', '', t('Pause the phones')));
  const list = el('ul', 'phones-list');
  const tools = el('div', 'phones-tools');
  const end = el('button', 'action', t('End the round')) as HTMLButtonElement;
  end.type = 'button';
  // Ending a round is pressed twice, so a slip does not send everyone away.
  let armed = 0;
  end.addEventListener('click', () => {
    if (!armed) {
      end.textContent = t('Press again to end the round');
      armed = window.setTimeout(() => {
        armed = 0;
        end.textContent = t('End the round');
      }, 4000);
      return;
    }
    clearTimeout(armed);
    armed = 0;
    end.textContent = t('End the round');
    void connection.request('phones.release', {}).catch(() => {});
    for (const id of store.state.scene) {
      if (store.state.layers[id]?.layer === 'sketch' && store.state.layers[id]?.active) void connection.request('layer.action', { layer: id, action: 'clear' }).catch(() => {});
    }
  });
  const log = el('button', 'action', t('Download the session log')) as HTMLButtonElement;
  log.type = 'button';
  log.addEventListener('click', async () => {
    const answer = await connection.request<{ log: unknown[] }>('phones.log').catch(() => ({ log: [] }));
    const file = new Blob([JSON.stringify({ session: store.state.session.id, site: store.state.site.name, log: answer.log }, null, 2)], { type: 'application/json' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(file);
    link.download = `phones-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  });
  tools.append(end, log);
  const show = () => {
    if (asking === 0) box.checked = store.state.session.phones_paused === true;
    const here = store.state.participants;
    list.replaceChildren(
      ...here.map((p) => {
        const row = el('li', p.connected ? '' : 'is-away');
        const dot = el('span', 'join-person', avatarOf(p));
        dot.style.background = p.colour;
        const go = el('button', 'action', t('Let go')) as HTMLButtonElement;
        go.type = 'button';
        go.setAttribute('aria-label', t('Let {who} go', { who: nameOf(p) }));
        go.addEventListener('click', () => void connection.request('phones.release', { slot: p.slot }).catch(() => {}));
        row.append(dot, el('span', '', nameOf(p)), go);
        return row;
      }),
    );
    if (here.length === 0) list.append(el('li', 'phones-none', t('No phones have joined.')));
  };
  show();
  store.onParticipants(show);
  panel.append(inviteTools(store), pause, list, tools);
  return panel;
}

/**
 * The join QR code for slides (#963): the invitation as a picture to copy or save, for an
 * organiser who puts it in a presentation before the session. The code is new each time the table
 * starts, so the picture is good until MR Studio closes or the table is opened again.
 */
function inviteTools(store: Store): HTMLElement {
  const box = el('div', 'phones-invite');
  const draw = () => {
    const { join_url: url, code } = store.state.session;
    if (!url) {
      box.replaceChildren(el('p', 'phones-invite-note', t('Phones cannot join this table now, so there is no QR code to share.')));
      return;
    }
    const qr = el('div', 'phones-invite-qr');
    qr.append(qrSvg(url));
    const words = el('div', 'phones-invite-words');
    const where = new URL(url);
    words.append(el('p', 'phones-invite-address', `${where.host}${where.pathname}`), el('p', 'phones-invite-code', code));
    const said = el('p', 'phones-invite-note', t('Good until MR Studio closes or the table is opened again: then the code is new.'));
    said.setAttribute('role', 'status');
    const picture = () => invitePicture(url, code, store.state.site.name);
    const copy = el('button', 'action', t('Copy QR for slides')) as HTMLButtonElement;
    copy.type = 'button';
    copy.title = t('A picture with the QR code, the address and the code, to paste into a slide');
    copy.addEventListener('click', () => {
      // The picture is handed over as a promise, inside the click, as WebKit asks.
      const png = picture().then((canvas) => toPng(canvas));
      const done = (text: string) => (said.textContent = text);
      try {
        navigator.clipboard
          .write([new ClipboardItem({ 'image/png': png })])
          .then(() => done(t('Copied. Paste it into your slides.')))
          .catch(() => save(png).then(() => done(t('Could not copy here, so it was saved as a picture instead.'))));
      } catch {
        void save(png).then(() => done(t('Could not copy here, so it was saved as a picture instead.')));
      }
    });
    const keep = el('button', 'action', t('Save as picture')) as HTMLButtonElement;
    keep.type = 'button';
    keep.addEventListener('click', () => void save(picture().then((canvas) => toPng(canvas))));
    const buttons = el('div', 'phones-tools');
    buttons.append(copy, keep);
    words.append(buttons, said);
    box.replaceChildren(qr, words);
  };
  draw();
  let shown = store.state.session.join_url;
  store.onParticipants(() => {
    if (store.state.session.join_url === shown) return;
    shown = store.state.session.join_url;
    draw();
  });
  return box;
}

function toPng(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((done, fail) => canvas.toBlob((blob) => (blob ? done(blob) : fail(new Error('no picture'))), 'image/png'));
}

async function save(png: Promise<Blob>): Promise<void> {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(await png);
  link.download = `join-qr-${new Date().toISOString().slice(0, 10)}.png`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

/**
 * The invitation as a picture for a slide (#963): the QR code large and sharp, "Join from your
 * phone", the table's name, and the address and code to type instead. 1200 x 1500 px on white.
 */
export async function invitePicture(url: string, code: string, table: string): Promise<HTMLCanvasElement> {
  const width = 1200;
  const height = 1500;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, width, height);
  const qr = qrcode(0, 'M');
  qr.addData(url);
  qr.make();
  const count = qr.getModuleCount();
  const cell = Math.floor(900 / count);
  const side = cell * count;
  const left = Math.round((width - side) / 2);
  const top = 150;
  g.fillStyle = '#000000';
  for (let row = 0; row < count; row++) for (let col = 0; col < count; col++) if (qr.isDark(row, col)) g.fillRect(left + col * cell, top + row * cell, cell, cell);
  await document.fonts?.ready;
  const font = 'system-ui, -apple-system, "Segoe UI", sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  g.fillStyle = '#111827';
  g.font = `700 64px ${font}`;
  g.fillText(t('Join from your phone'), width / 2, 100, width - 80);
  let y = top + side + 100;
  g.fillStyle = '#4b5563';
  g.font = `500 40px ${font}`;
  if (table) {
    g.fillText(table, width / 2, y, width - 80);
    y += 80;
  }
  const where = new URL(url);
  const [before, middle, after] = t('or open {address} and enter {code}').split(/\{address\}|\{code\}/);
  g.font = `400 34px ${font}`;
  g.fillText(`${(before ?? '').trim()} ${where.host}${where.pathname}`.trim(), width / 2, y, width - 80);
  y += 90;
  g.font = `500 34px ${font}`;
  g.fillText(`${(middle ?? '').trim()}`.trim(), width / 2, y - 40, width - 80);
  g.fillStyle = '#111827';
  g.font = `800 96px ${font}`;
  g.fillText(`${code}${(after ?? '').trim()}`, width / 2, y + 60, width - 80);
  return canvas;
}

/**
 * A line across the top of a phone that joined a full table (#462). It looks around, and when a
 * seat frees up (fewer phones in the session) it joins again to take it.
 */
export function watchingBanner(store: Store): HTMLElement {
  const banner = el('p', 'phones-watching', t('Every seat at the table is taken. You can look around, and you get a seat when one frees up.'));
  banner.setAttribute('role', 'status');
  banner.hidden = !store.watching;
  let seated = store.state.participants.length;
  store.onParticipants((participants) => {
    if (store.watching && participants.length < seated) location.reload();
    seated = participants.length;
  });
  return banner;
}

/** A line across the top of a phone while the operator has paused the phones (#335). */
export function pausedBanner(store: Store): HTMLElement {
  const banner = el('p', 'phones-paused', t('The table is paused for a moment. You can look around; changes wait until it goes on.'));
  banner.setAttribute('role', 'status');
  const show = () => (banner.hidden = store.state.session.phones_paused !== true);
  show();
  store.onParticipants(show);
  return banner;
}

/**
 * The notice a phone sees while the session is recorded (#530), before anything else: what is
 * kept, and Join or Just watch. Just watch gives up the seat; nothing from the phone is kept.
 * The answer is remembered for this recording, so a reload does not ask again.
 */
export function recordingNotice(store: Store, connection: Connection): HTMLElement {
  const overlay = el('div', 'recording-notice');
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  const watchBanner = el('p', 'phones-watching', t('You are watching. Nothing from this phone is recorded.'));
  watchBanner.setAttribute('role', 'status');
  const key = (id: string) => `mrs-recording-answer-${id}`;
  const answerOf = (id: string): string | null => {
    try {
      return sessionStorage.getItem(key(id));
    } catch {
      return null;
    }
  };
  const remember = (id: string, answer: string) => {
    try {
      sessionStorage.setItem(key(id), answer);
    } catch {
      // A private window keeps nothing; the phone is asked again after a reload.
    }
  };
  let giving = false;
  const show = () => {
    const recording = store.state.session.recording;
    if (!recording?.consent) {
      overlay.hidden = true;
      watchBanner.hidden = true;
      return;
    }
    const earlier = answerOf(recording.id);
    if (earlier === 'watch') {
      // Reloaded after Just watch: the new connection was given a seat, so give it up again.
      overlay.hidden = true;
      watchBanner.hidden = false;
      if (!giving) {
        giving = true;
        void connection.request('recording.consent', { join: false }).catch(() => {});
      }
      return;
    }
    if (store.watching || earlier === 'join') {
      overlay.hidden = true;
      return;
    }
    if (!overlay.hidden && overlay.dataset.id === recording.id) return;
    overlay.dataset.id = recording.id;
    const card = el('div', 'recording-notice-card');
    const join = el('button', 'action is-primary', t('I agree, join')) as HTMLButtonElement;
    const watch = el('button', 'action', t('Just watch')) as HTMLButtonElement;
    const problem = el('p', 'recording-notice-problem');
    problem.hidden = true;
    const answer = async (yes: boolean) => {
      join.disabled = watch.disabled = true;
      try {
        await connection.request('recording.consent', { join: yes });
        remember(recording.id, yes ? 'join' : 'watch');
        giving = !yes;
        overlay.hidden = true;
        watchBanner.hidden = yes;
      } catch (error) {
        problem.textContent = error instanceof Error ? error.message : String(error);
        problem.hidden = false;
        join.disabled = watch.disabled = false;
      }
    };
    join.addEventListener('click', () => void answer(true));
    watch.addEventListener('click', () => void answer(false));
    const row = el('div', 'recording-notice-row');
    row.append(join, watch);
    // The standard words, version CONSENT_VERSION in the host (#530). Change them only with a
    // new version there, so each recording says which words its participants agreed to.
    const rights = el('details', 'recording-notice-rights');
    rights.append(
      el('summary', '', t('Your rights')),
      el('p', '', t('We record only with your consent (GDPR article 6.1 a). You may withdraw it at any time, see what was kept and have it removed. You can also complain to the Swedish Authority for Privacy Protection (IMY), imy.se.')),
    );
    card.append(
      el('h2', '', t('This session is being recorded')),
      el('p', '', t('The organisers record this session to look at it again afterwards and for research. Results may be published in research articles, never in a way that shows who you are.')),
      el(
        'p',
        '',
        recording.keep_names
          ? t('If you join, we keep what you draw, vote and write, and any photos and sounds you add, with the time. The name you type is kept too. We keep nothing about your phone, and no place except a spot you put on a field walk yourself.')
          : t('If you join, we keep what you draw, vote and write, and any photos and sounds you add, with the time. You appear only as your animal name. We keep nothing about your phone, and no place except a spot you put on a field walk yourself.'),
      ),
      el('p', '', t('Only the organisers can see the recording. It is kept for one year and then deleted, unless the organisers need it longer for the research.')),
      el('p', '', t('Taking part is voluntary. You can change your mind at any time, also afterwards: ask the organisers to show you or remove what you sent.')),
      el('p', '', t('Please do not photograph other people’s faces. If you are under 13, ask a parent or guardian before you join.')),
      ...(recording.contact ? [el('p', 'recording-notice-contact', t('Responsible and contact: {contact}', { contact: recording.contact }))] : []),
      ...(recording.notice ? [el('p', 'recording-notice-own', recording.notice)] : []),
      rights,
      el('p', 'recording-notice-hint', t('Just watch: look around without a seat. Nothing from this phone is kept.')),
      row,
      problem,
    );
    overlay.replaceChildren(card);
    overlay.hidden = false;
  };
  overlay.hidden = true;
  watchBanner.hidden = true;
  show();
  store.onParticipants(show);
  const wrap = el('div', 'recording-notice-wrap');
  wrap.append(overlay, watchBanner);
  return wrap;
}
