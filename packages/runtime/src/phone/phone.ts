import type { Connection, Participant } from '@mrstudio/sdk';
import { ANIMALS, avatarOf, nameOf } from './avatars.ts';
import { icon } from '../editor/icons.ts';
import { t } from '../shared/i18n.ts';
import type { Store } from '../shared/store.ts';

const SEAT_KEY = 'mrstudio.seat';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** The join code from the address the QR code opened. */
export function phoneCode(): string | undefined {
  return new URLSearchParams(location.search).get('c')?.trim() || undefined;
}

/** The resume token kept for this session code, if this phone joined it before. */
export function rememberedSeat(code: string): string | undefined {
  try {
    const seat = JSON.parse(localStorage.getItem(SEAT_KEY) ?? 'null');
    return seat?.code === code && typeof seat.token === 'string' ? seat.token : undefined;
  } catch {
    return undefined;
  }
}

/** Set once the visitor leaves the table (#1014): the host's goodbye then reads as theirs, not the operator's. */
let left = false;
export function leftTheTable(): boolean {
  return left;
}

export function rememberSeat(code: string, token: string): void {
  try {
    localStorage.setItem(SEAT_KEY, JSON.stringify({ code, token }));
  } catch {
    // Private browsing: a reload gets a new slot, nothing worse.
  }
}

/**
 * The phone's animal on its colour and its fun name, "Sunny Fox" (#339): the same animal and
 * colour the controller shows. A tap opens a sheet to change the name or pick another animal.
 */
export function phoneBadge(store: Store, connection: Connection): HTMLElement {
  const badge = el('button', 'phone-badge');
  badge.type = 'button';
  badge.setAttribute('aria-label', t('Change your name or animal'));
  const dot = el('i');
  const label = el('span');
  // A pencil says the name can be changed (#1012).
  const pencil = el('b', 'phone-badge-edit');
  pencil.append(icon('pencil', 14));
  badge.append(dot, label, pencil);
  const show = () => {
    const me = store.me();
    badge.hidden = !me;
    if (!me) return;
    dot.style.background = me.colour;
    dot.textContent = avatarOf(me);
    label.textContent = nameOf(me);
  };
  show();
  store.onParticipants(show);
  badge.addEventListener('click', () => {
    const me = store.me();
    if (me) document.body.append(profileSheet(me, connection, () => leave(connection)));
  });
  return badge;
}

/** Where a visitor names their phone and picks its animal. Changes go to the host as they are made. */
function profileSheet(me: Participant, connection: Connection, onLeave: () => void): HTMLElement {
  const sheet = el('div', 'profile-sheet');
  sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-modal', 'true');
  const card = el('form', 'profile-card');
  const name = el('input');
  Object.assign(name, { value: me.name ?? '', maxLength: 32, placeholder: nameOf({ ...me, name: null }), autocomplete: 'off', enterKeyHint: 'done' });
  const animals = el('div', 'profile-animals');
  animals.setAttribute('role', 'radiogroup');
  animals.setAttribute('aria-label', t('Pick your animal'));
  for (const [id, animal] of Object.entries(ANIMALS)) {
    const pick = el('button', 'profile-animal', animal.emoji);
    pick.type = 'button';
    pick.setAttribute('role', 'radio');
    pick.setAttribute('aria-label', t(animal.name));
    pick.setAttribute('aria-checked', String(id === me.avatar));
    pick.style.setProperty('--colour', me.colour);
    pick.addEventListener('click', () => {
      for (const other of animals.children) other.setAttribute('aria-checked', String(other === pick));
      void connection.request('participant.profile', { avatar: id }).catch(() => {});
    });
    animals.append(pick);
  }
  const close = () => {
    void connection.request('participant.profile', { name: name.value }).catch(() => {});
    sheet.remove();
  };
  card.addEventListener('submit', (event) => {
    event.preventDefault();
    close();
  });
  sheet.addEventListener('click', (event) => event.target === sheet && close());
  const done = el('button', 'action primary', t('Done'));
  done.type = 'submit';
  name.id = 'profile-name';
  const nameLabel = el('label', undefined, t('Your name'));
  nameLabel.htmlFor = name.id;
  // Leaving frees the seat at once for someone else (#1014).
  const go = el('button', 'action profile-leave', t('Leave the table'));
  go.type = 'button';
  go.addEventListener('click', () => {
    sheet.remove();
    onLeave();
  });
  card.append(nameLabel, name, el('p', 'profile-hint', t('Leave empty for a fun name')), el('p', 'profile-label', t('Pick your animal')), animals, done, go);
  sheet.append(card);
  return sheet;
}

/** The visitor leaves: the host frees the seat, this phone forgets it and says goodbye. */
function leave(connection: Connection): void {
  left = true;
  try {
    localStorage.removeItem(SEAT_KEY);
  } catch {
    // Private browsing kept nothing to forget.
  }
  const goodbye = () => {
    document.querySelector('.connection')?.remove();
    document.querySelector('#app')?.replaceChildren(refusedScreen('left'));
  };
  void connection.request('participant.leave', {}).then(goodbye, goodbye);
}

/** What a phone shows instead of the controller when the host turned it away. */
export function refusedScreen(reason: string): HTMLElement {
  const door = el('div', 'door');
  const retry = (label: string) => {
    const button = el('button', 'action primary', label);
    button.type = 'button';
    button.addEventListener('click', () => location.reload());
    return button;
  };
  if (reason === 'session full') {
    door.append(el('h1', undefined, t('The table is full')), el('p', undefined, t('Every phone slot is taken. Try again when someone leaves.')), retry(t('Try again')));
  } else if (reason === 'wrong session code' || reason === 'no code') {
    const form = el('form');
    const input = el('input');
    Object.assign(input, { name: 'c', inputMode: 'numeric', autocomplete: 'off', maxLength: 8, required: true, ariaLabel: t('Session code') });
    const join = el('button', 'action primary', t('Join'));
    form.append(input, join);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      location.assign(`${location.pathname}?c=${encodeURIComponent(input.value.trim())}`);
    });
    const wrong = reason === 'wrong session code' && phoneCode() !== undefined;
    // The table's name, when the host says it, so the visitor knows they are at the right door (#1012).
    const place = el('p', 'door-place');
    place.hidden = true;
    void fetch('/api/info', { cache: 'no-store' })
      .then((response) => (response.ok ? response.json() : null))
      .then((info: { site?: { name?: string } } | null) => {
        if (!info?.site?.name) return;
        place.textContent = t(info.site.name);
        place.hidden = false;
      })
      .catch(() => {});
    const where = el('div', 'door-where');
    where.append(icon('tv', 22), el('span', undefined, t('The code is the number under the QR code on the screen beside the table.')));
    door.classList.add('door-code');
    door.append(
      place,
      el('h1', undefined, wrong ? t('That code did not work') : t('Enter the code to join')),
      el('p', undefined, wrong ? t('The session may have restarted. Scan the QR code on the TV again, or type the code it shows.') : t('Then you can try the layers and see them on the table.')),
      form,
      where,
    );
  } else if (reason === 'left') {
    door.append(el('h1', undefined, t('Thanks for joining')), el('p', undefined, t('You left the table. Your seat is free for someone else.')), retry(t('Join again')));
  } else if (reason.includes('ended this phone')) {
    // The operator let this phone go, or ended the round (#335).
    door.append(el('h1', undefined, t('Thanks for joining')), el('p', undefined, t('Your turn at the table has ended.')), retry(t('Join again')));
  } else if (reason.includes('joined again')) {
    door.append(el('h1', undefined, t('Open in another tab')), el('p', undefined, t('This phone is now controlling the table from another tab or window.')), retry(t('Use this one instead')));
  } else {
    door.append(el('h1', undefined, t('Could not join')), el('p', undefined, `${reason}.`), retry(t('Try again')));
  }
  return door;
}
