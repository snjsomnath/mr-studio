// The Home page: the first window. Pick a table to open in the editor, or start a new one.
// Talks to the shell through the commands in src-tauri/src/main.rs.
const { invoke } = window.__TAURI__.core;
/** @type {(id: string) => any} An element by id; its kind is in the HTML. */
const $ = (id) => document.getElementById(id);
/** @type {<K extends keyof HTMLElementTagNameMap>(tag: K, props?: Record<string, unknown>, ...children: (Node | string)[]) => HTMLElementTagNameMap[K]} */
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

let busy = false;

function showError(message, where = 'error') {
  $(where).textContent = message ? String(message) : '';
  $(where).hidden = !message;
}

/** A short "done" line above the tables, gone after a while. */
let noticeTimer = 0;
function showNotice(message) {
  $('notice').textContent = message;
  $('notice').hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => ($('notice').hidden = true), 12000);
}

// ---- Home ------------------------------------------------------------------

/** "Edited 10 minutes ago", "Edited yesterday", "Edited 21 Nov". */
function edited(ms) {
  if (!ms) return 'Not edited yet';
  const minutes = Math.round((Date.now() - ms) / 60000);
  if (minutes < 1) return 'Edited just now';
  if (minutes < 60) return `Edited ${minutes} minute${minutes === 1 ? '' : 's'} ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `Edited ${hours} hour${hours === 1 ? '' : 's'} ago`;
  if (hours < 48) return 'Edited yesterday';
  const date = new Date(ms);
  const sameYear = date.getFullYear() === new Date().getFullYear();
  return `Edited ${date.toLocaleDateString([], { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) })}`;
}

/** "740 KB", "48 MB", "1.2 GB". */
function size(bytes) {
  const units = ['bytes', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1000 && unit < units.length - 1) {
    value /= 1000;
    unit++;
  }
  return `${value < 10 && unit > 0 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`;
}

/** Where deleted tables go: the Recycle Bin on Windows, the Trash elsewhere. */
const TRASH = /Win/.test(navigator.platform || navigator.userAgent) ? 'Recycle Bin' : 'Trash';

/** Asks before deleting a table, naming it and saying where its files go. Cancel is the default. */
function confirmDelete(site, bytes) {
  const dialog = $('delete-dialog');
  $('delete-title').textContent = `Delete “${site.name}”?`;
  $('delete-folder').textContent = site.path;
  $('delete-size').textContent = bytes ? ` (${bytes})` : '';
  for (const node of document.querySelectorAll('.trash-name')) node.textContent = TRASH;
  $('delete-confirm').textContent = `Move to ${TRASH}`;
  showError(undefined, 'delete-error');
  dialog.returnValue = '';
  const confirm = $('delete-confirm');
  const done = async () => {
    confirm.disabled = true;
    try {
      await invoke('delete_table', { path: site.path });
      dialog.close();
      await load();
    } catch (e) {
      showError(e, 'delete-error');
    }
    confirm.disabled = false;
  };
  confirm.onclick = done;
  $('delete-cancel').onclick = () => dialog.close();
  dialog.showModal();
  $('delete-cancel').focus();
}

/**
 * Rename… on a card (#1048). A table of this computer's own is renamed in its site.json. A table
 * that follows a repository is renamed on this computer only: its published name stays, so there
 * is nothing to publish and an Update keeps the name here.
 */
function renameTable(site) {
  const dialog = $('rename-dialog');
  const input = $('rename-name');
  const published = site.published_name ?? site.name;
  $('rename-title').textContent = `Rename “${site.name}”`;
  input.value = site.name;
  input.required = !site.repository;
  $('rename-hint').textContent = site.repository
    ? `This table follows a repository. The new name shows on this computer only: “${published}” stays its name in the repository and for everyone else, and there is nothing to publish.`
    : 'The table’s own name: the editor, the screens and a shared copy show it. Its folder keeps its name.';
  const back = $('rename-published');
  back.hidden = !site.published_name;
  back.textContent = `Use “${published}” again`;
  showError(undefined, 'rename-error');
  const send = async (name) => {
    $('rename-confirm').disabled = true;
    try {
      await invoke('rename_table', { path: site.path, name });
      dialog.close();
      await load();
      showNotice(site.repository && name.trim() && name.trim() !== published ? `“${name.trim()}” on this computer. Its name in the repository stays “${published}”.` : `Renamed “${name.trim() || published}”.`);
    } catch (e) {
      showError(e, 'rename-error');
    }
    $('rename-confirm').disabled = false;
  };
  $('rename-form').onsubmit = (event) => {
    event.preventDefault();
    if (input.value.trim() === site.name) return dialog.close();
    void send(input.value);
  };
  back.onclick = () => void send('');
  $('rename-cancel').onclick = () => dialog.close();
  dialog.showModal();
  input.focus();
  input.select();
}

/**
 * A card's menu (#709), at (x, y): its actions in a list, the dangerous one apart. Escape, a click
 * elsewhere or a choice closes it, and the focus goes back to `back`.
 * @param {[string, () => void, string?][]} actions
 * @param {number} x
 * @param {number} y
 * @param {HTMLElement} back
 */
function cardMenu(actions, x, y, back) {
  document.querySelector('.card-menu')?.remove();
  const menu = el('div', { className: 'card-menu', role: 'menu' });
  const close = () => {
    menu.remove();
    document.removeEventListener('pointerdown', outside, true);
    back.focus();
  };
  /** @param {Event} event */
  const outside = (event) => {
    if (!menu.contains(/** @type {Node} */ (event.target))) close();
  };
  for (const [label, act, kind] of actions) {
    const item = el('button', { type: 'button', role: 'menuitem', className: kind ?? '' }, label);
    item.addEventListener('click', () => {
      close();
      act();
    });
    menu.append(item);
  }
  menu.addEventListener('keydown', (event) => {
    const items = [...menu.querySelectorAll('button')];
    const at = items.indexOf(/** @type {HTMLButtonElement} */ (document.activeElement));
    if (event.key === 'Escape') close();
    else if (event.key === 'ArrowDown') items[(at + 1) % items.length]?.focus();
    else if (event.key === 'ArrowUp') items[(at - 1 + items.length) % items.length]?.focus();
    else return;
    event.preventDefault();
  });
  document.body.append(menu);
  const box = menu.getBoundingClientRect();
  menu.style.left = `${Math.max(8, Math.min(x - (x === back.getBoundingClientRect().right ? box.width : 0), innerWidth - box.width - 8))}px`;
  menu.style.top = `${Math.max(8, Math.min(y, innerHeight - box.height - 8))}px`;
  document.addEventListener('pointerdown', outside, true);
  /** @type {HTMLElement | null} */ (menu.querySelector('button'))?.focus();
}

async function load(fresh) {
  const state = await invoke('launcher_state');
  $('version').textContent = `Version ${state.version}`;
  showError(state.error);
  // A newer version of a table waits for the show to stop (#401).
  $('waiting').hidden = !state.waiting;
  $('waiting-text').textContent = state.waiting ? `“${state.waiting}”: a new version waits for the show to stop. Stop presenting and it goes in, or update now.` : '';
  gitCards = [];
  $('tables').replaceChildren(
    ...state.sites.map((site) => {
      const example = site.source === 'built in';
      const picture = el('span', { className: 'thumb' });
      const facts = el('small', { className: 'facts' }, site.problem ?? (example ? 'Comes with MR Studio, for trying things out' : edited(site.edited)));
      const open = el(
        'button',
        { type: 'button', className: 'open', disabled: !!site.problem, title: site.problem ? '' : `Open in the editor\n${site.path}` },
        picture,
        el(
          'span',
          { className: 'text' },
          el('b', {}, site.name),
          // Renamed on this computer (#1048): the name everyone else sees, small.
          ...(site.published_name ? [el('small', { className: 'published', title: 'Its name in the repository, for everyone who gets it' }, `Published as “${site.published_name}”`)] : []),
          facts,
          el('small', { className: 'path' }, site.path),
        ),
        el('span', { className: 'tag' }, example ? 'Example' : ''),
      );
      open.addEventListener('click', () => openTable(site.path));
      const row = el('li', { className: site.problem ? 'broken' : fresh && site.path === fresh ? 'fresh' : '' }, open);
      row.dataset.id = site.id;
      // The card's other actions live in its ⋯ menu and on right-click (#709); a click opens the table.
      /** @type {[string, () => void, string?][]} */
      const actions = [];
      // Rename (#1048): your own tables; an example is duplicated first.
      if (!site.problem && !example) actions.push(['Rename…', () => renameTable(site)]);
      if (!site.problem) {
        // Duplicate (#99): a copy to change, the way to start from an example or from another table.
        actions.push([
          'Duplicate',
          async () => {
            showError();
            try {
              const made = await invoke('duplicate_table', { path: site.path });
              await load(made);
            } catch (e) {
              showError(e);
            }
          },
        ]);
        // Read only: a copy is opened, so a demo or a test changes nothing in the table itself.
        actions.push(['Open read-only', () => openTable(site.path, false, true)]);
      }
      if (site.source === 'added') {
        actions.push([
          'Remove from list',
          async () => {
            await invoke('remove_site', { path: site.path });
            await load();
          },
        ]);
      }
      actions.push(['Show in folder', () => void invoke('table_reveal', { path: site.path }).catch(showError)]);
      // Your own tables can be deleted, after a confirmation; the examples come with the app (#184).
      if (!example) actions.push(['Delete…', () => confirmDelete(site, facts.dataset.size), 'danger']);
      const more = el('button', { type: 'button', className: 'card-more', title: 'More: rename, duplicate, open read-only, delete…' }, '⋯');
      more.setAttribute('aria-label', `More for ${site.name}`);
      more.setAttribute('aria-haspopup', 'menu');
      more.addEventListener('click', (event) => {
        event.stopPropagation();
        const box = more.getBoundingClientRect();
        cardMenu(actions, box.right, box.bottom + 4, more);
      });
      row.addEventListener('contextmenu', (event) => {
        event.preventDefault();
        cardMenu(actions, event.clientX, event.clientY, open);
      });
      row.append(more);
      // The picture from the last time it was closed, and the space it takes, come after (#131).
      invoke('table_details', { path: site.path })
        .then((details) => {
          // The picture from the last visit, or until then a drawing of its own streets and buildings (#709).
          const art = details.thumbnail ?? details.sketch;
          if (art) picture.style.backgroundImage = `url("${art}")`;
          picture.classList.toggle('has-picture', !!art);
          facts.dataset.size = size(details.bytes);
          if (!site.problem && !example) facts.textContent = `${edited(site.edited)} · ${size(details.bytes)}`;
          if (example) facts.textContent = `Comes with MR Studio · ${size(details.bytes)}`;
        })
        .catch(() => {});
      // A table that follows a git repository (#570) says where from, and offers new versions.
      if (!example && !site.problem) {
        gitCards.push({ site, open });
        showGit(site, open, actions);
      }
      return row;
    }),
  );
  $('tables-hint').textContent = state.sites_folder ? `New tables are kept in ${state.sites_folder}.` : '';
  tables = state.sites;
  await loadRecordings();
}

// ---- Recorded sessions (#525) ----------------------------------------------------------------

/** @type {any[]} */
let recordings = [];
/** @type {any[]} */
let tables = [];
/** A table's id when its card's "recorded sessions" link was pressed: the library shows only those. */
let onlyTable = null;

/** 1:05:09 or 5:09. */
function clock(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const two = (n) => String(n).padStart(2, '0');
  const [h, m, sec] = [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60];
  return h > 0 ? `${h}:${two(m)}:${two(sec)}` : `${m}:${two(sec)}`;
}

async function loadRecordings() {
  recordings = await invoke('recordings_list').catch(() => []);
  // A table's card counts its recordings, and the count opens the library at them.
  for (const row of document.querySelectorAll('#tables li[data-id]')) {
    const count = recordings.filter((r) => r.table?.id === row.dataset.id).length;
    row.querySelector('.recorded')?.remove();
    if (!count) continue;
    const link = el('button', { type: 'button', className: 'recorded', title: 'Show this table’s recorded sessions' }, `${count} recorded session${count === 1 ? '' : 's'}`);
    link.addEventListener('click', () => {
      onlyTable = row.dataset.id;
      showRecordings();
      $('recordings-title').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    row.querySelector('.text')?.after(link);
  }
  showRecordings();
}

function showRecordings() {
  // Open a recorded session… is always there; finding and sorting only once there are some.
  $('recordings-find').hidden = $('recordings-sort').hidden = recordings.length === 0;
  const words = $('recordings-find').value.trim().toLowerCase();
  const matches = (r) =>
    !words || [r.name, r.facilitator, ...(r.tags ?? [])].some((text) => (text ?? '').toLowerCase().includes(words));
  const shown = recordings
    .filter((r) => !onlyTable || r.table?.id === onlyTable)
    .filter(matches)
    .sort((a, b) => ($('recordings-sort').value === 'old' ? a.started - b.started : b.started - a.started));
  const filter = $('recordings-filter');
  filter.hidden = !onlyTable;
  if (onlyTable) {
    const name = tables.find((t) => t.id === onlyTable)?.name ?? recordings.find((r) => r.table?.id === onlyTable)?.table?.name ?? onlyTable;
    const all = el('button', { type: 'button', className: 'link' }, 'Show all');
    all.addEventListener('click', () => {
      onlyTable = null;
      showRecordings();
    });
    filter.replaceChildren(`Recorded on “${name}”. `, all);
  }
  $('recordings').replaceChildren(
    ...shown.map((r) => {
      const facts = [r.date, r.length ? clock(r.length) : 'not stopped', `${r.phones ?? 0} phone${r.phones === 1 ? '' : 's'}`].join(' · ');
      const who = [r.facilitator, r.table?.name].filter(Boolean).join(' · ');
      const tags = el('span', { className: 'tags' }, ...(r.tags ?? []).map((tag) => el('span', { className: 'chip' }, tag)));
      // Pressing a recording plays it back, read only (#526).
      const card = el(
        'button',
        { type: 'button', className: 'open', title: `Play back${r.purpose ? `: ${r.purpose}` : ''}${r.keep_until ? `\nKept until ${r.keep_until}` : ''}` },
        el('span', { className: 'thumb recording-thumb' }, el('span', { className: 'rec-dot' }), el('span', { className: 'play-glyph', ariaHidden: 'true' }, '▶')),
        el('span', { className: 'text' }, el('b', {}, r.name), el('small', { className: 'facts' }, facts), el('small', {}, who), tags),
        el('span', { className: 'tag' }, r.wrapped ? '' : r.finished ? 'Needs its notes' : 'Cut short'),
      );
      card.addEventListener('click', async () => {
        card.disabled = true;
        try {
          await invoke('recording_open', { id: r.id });
        } catch (e) {
          showError(e);
        } finally {
          card.disabled = false;
        }
      });
      const row = el('li', { className: 'recording' }, card);
      const tools = el('span', { className: 'card-tools' });
      const edit = el('button', { type: 'button', className: 'remove' }, 'Edit details');
      edit.addEventListener('click', () => editRecording(r));
      const reveal = el('button', { type: 'button', className: 'remove', title: 'Show the recording’s folder' }, 'Show in folder');
      reveal.addEventListener('click', () => invoke('recording_reveal', { id: r.id }).catch(showError));
      const del = el('button', { type: 'button', className: 'remove danger', title: `Delete…\nMove this recording to the ${TRASH}` });
      del.setAttribute('aria-label', 'Delete…');
      del.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" /></svg>';
      del.addEventListener('click', () => deleteRecording(r));
      const share = el('button', { type: 'button', className: 'remove', title: 'Save as one .mrsession file to take to another computer' }, 'Export…');
      share.addEventListener('click', () => exportRecording(r));
      const people = el('button', { type: 'button', className: 'remove', title: 'Remove what one participant sent, on their request' }, 'Participants…');
      people.addEventListener('click', () => recordingPeople(r));
      tools.append(edit, share, people, reveal, del);
      row.append(tools);
      return row;
    }),
  );
  if (recordings.length && !shown.length) $('recordings').append(el('li', { className: 'none' }, 'No recorded session matches.'));
  showDue();
}

/** Today as YYYY-MM-DD, in UTC like the recordings' dates. */
const today = () => new Date().toISOString().slice(0, 10);

/**
 * Recordings past their keep-until date (#530). Nothing is deleted without a person saying so:
 * Delete, Keep one more year with a reason, or Export for research, then delete.
 */
function showDue() {
  const box = $('recordings-due');
  const due = recordings.filter((r) => r.finished && r.keep_until && r.keep_until < today());
  box.hidden = due.length === 0;
  if (!due.length) return box.replaceChildren();
  box.replaceChildren(
    el('b', {}, `${due.length} recorded session${due.length === 1 ? ' is' : 's are'} past the date ${due.length === 1 ? 'it' : 'they'} would be kept until.`),
    el('span', {}, ' The people in them were told how long. Decide for each one:'),
    el(
      'ul',
      {},
      ...due.map((r) => {
        const remove = el('button', { type: 'button', className: 'danger' }, 'Delete…');
        remove.addEventListener('click', () => deleteRecording(r));
        const keep = el('button', { type: 'button' }, 'Keep one more year…');
        keep.addEventListener('click', () => keepLonger(r));
        const research = el('button', { type: 'button' }, 'Export for research, then delete…');
        research.addEventListener('click', () => researchExport(r, true));
        return el('li', {}, el('span', {}, `${r.name} (${r.date}, kept until ${r.keep_until})`), remove, keep, research);
      }),
    ),
  );
}

function keepLonger(r) {
  const dialog = $('recording-keep-dialog');
  $('recording-keep-reason').value = '';
  showError(undefined, 'recording-keep-error');
  $('recording-keep-cancel').onclick = () => dialog.close();
  $('recording-keep-save').onclick = async () => {
    try {
      await invoke('recording_keep_longer', { id: r.id, reason: $('recording-keep-reason').value });
      dialog.close();
      await loadRecordings();
    } catch (e) {
      showError(e, 'recording-keep-error');
    }
  };
  dialog.showModal();
  $('recording-keep-reason').focus();
}

/** Export for research (#530); `thenDelete` moves the recording to the Trash after it is written. */
function researchExport(r, thenDelete = false) {
  const dialog = $('recording-research-dialog');
  $('recording-research-title').textContent = thenDelete ? `Export “${r.name}” for research, then delete it` : `Export “${r.name}” for research`;
  $('recording-research-words').checked = false;
  $('recording-research-spots').checked = false;
  showError(undefined, 'recording-research-error');
  $('recording-research-cancel').onclick = () => dialog.close();
  $('recording-research-save').onclick = async () => {
    try {
      const done = await invoke('recording_research_export', { id: r.id, words: $('recording-research-words').checked, spots: $('recording-research-spots').checked });
      if (!done) return;
      if (thenDelete) await invoke('recording_delete', { id: r.id });
      dialog.close();
      showNotice(thenDelete ? `Exported “${r.name}” for research and moved the recording to the ${TRASH}.` : `Exported “${r.name}” for research.`);
      await loadRecordings();
    } catch (e) {
      showError(e, 'recording-research-error');
    }
  };
  dialog.showModal();
  $('recording-research-save').focus();
}

/** Participants (#530): remove everything one seat sent, for good, on their request. */
async function recordingPeople(r) {
  const dialog = $('recording-people-dialog');
  $('recording-people-title').textContent = `Participants in “${r.name}”`;
  showError(undefined, 'recording-people-error');
  $('recording-people-close').onclick = () => dialog.close();
  const draw = async () => {
    const seats = await invoke('recording_seats', { id: r.id }).catch((e) => (showError(e, 'recording-people-error'), []));
    const list = $('recording-people');
    if (!seats.length) return list.replaceChildren(el('li', { className: 'none' }, 'No phone left anything in this recording.'));
    list.replaceChildren(
      ...seats.map((seat) => {
        const media = seat.media ? `, ${seat.media} photo${seat.media === 1 ? '' : 's'} or sound${seat.media === 1 ? '' : 's'}` : '';
        const what = `${seatName(seat)}: ${seat.items} item${seat.items === 1 ? '' : 's'}${media}${seat.joined ? '' : ' (chose Just watch)'}`;
        const remove = el('button', { type: 'button', className: 'danger' }, 'Remove…');
        remove.addEventListener('click', async () => {
          if (remove.dataset.sure !== 'yes') {
            remove.dataset.sure = 'yes';
            remove.textContent = 'Remove for good';
            return;
          }
          try {
            const removed = await invoke('recording_remove_seat', { id: r.id, slot: seat.slot });
            showNotice(`Removed ${removed} item${removed === 1 ? '' : 's'} from “${r.name}”.`);
            await draw();
            await loadRecordings();
          } catch (e) {
            showError(e, 'recording-people-error');
          }
        });
        return el('li', {}, el('span', {}, what), remove);
      }),
    );
  };
  dialog.showModal();
  await draw();
}

/** A seat's fun name as its phone showed it, "Seat 2, Sunny Fox" (#339). */
function seatName(seat) {
  const cap = (/** @type {string} */ w) => w.charAt(0).toUpperCase() + w.slice(1);
  return `Seat ${seat.slot + 1}, ${cap(seat.mood)} ${cap(seat.avatar)}`;
}

function editRecording(r) {
  const dialog = $('recording-edit-dialog');
  $('recording-edit-name').value = r.name;
  $('recording-edit-facilitator').value = r.facilitator ?? '';
  $('recording-edit-purpose').value = r.purpose ?? '';
  $('recording-edit-tags').value = (r.tags ?? []).join(', ');
  $('recording-edit-notes').value = r.notes ?? '';
  showError(undefined, 'recording-edit-error');
  $('recording-edit-cancel').onclick = () => dialog.close();
  $('recording-edit-save').onclick = async () => {
    const details = {
      name: $('recording-edit-name').value,
      facilitator: $('recording-edit-facilitator').value,
      purpose: $('recording-edit-purpose').value,
      notes: $('recording-edit-notes').value,
      tags: $('recording-edit-tags').value.split(',').map((t) => t.trim()).filter(Boolean),
    };
    try {
      await invoke('recording_update', { id: r.id, details });
      dialog.close();
      await loadRecordings();
    } catch (e) {
      showError(e, 'recording-edit-error');
    }
  };
  dialog.showModal();
  $('recording-edit-name').focus();
}

function deleteRecording(r) {
  const dialog = $('recording-delete-dialog');
  $('recording-delete-title').textContent = `Delete “${r.name}”?`;
  for (const node of document.querySelectorAll('.trash-name')) node.textContent = TRASH;
  $('recording-delete-confirm').textContent = `Move to ${TRASH}`;
  showError(undefined, 'recording-delete-error');
  $('recording-delete-cancel').onclick = () => dialog.close();
  $('recording-delete-confirm').onclick = async () => {
    try {
      await invoke('recording_delete', { id: r.id });
      dialog.close();
      await loadRecordings();
    } catch (e) {
      showError(e, 'recording-delete-error');
    }
  };
  dialog.showModal();
  $('recording-delete-cancel').focus();
}

/** Export… (#529): with everything, or without videos and large pictures. */
function exportRecording(r) {
  const dialog = $('recording-export-dialog');
  $('recording-export-title').textContent = `Export “${r.name}”`;
  showError(undefined, 'recording-export-error');
  $('recording-export-cancel').onclick = () => dialog.close();
  $('recording-export-research').onclick = () => {
    dialog.close();
    researchExport(r);
  };
  // Checks before it leaves this computer (#530).
  $('recording-export-restricted').hidden = true;
  $('recording-export-field').hidden = true;
  $('recording-export-field-media').checked = false;
  invoke('recording_export_checks', { id: r.id })
    .then((checks) => {
      if (checks.restricted.length) {
        $('recording-export-restricted').textContent = `The table copy inside holds data that is not to be shared: ${checks.restricted.join(', ')}. Only send this file where those terms allow.`;
        $('recording-export-restricted').hidden = false;
      }
      if (checks.media) {
        $('recording-export-field-text').textContent = `Include the field walk’s ${checks.media} photo${checks.media === 1 ? '' : 's'} and sound${checks.media === 1 ? '' : 's'} (left out unless ticked, as they can show people)`;
        $('recording-export-field').hidden = false;
      }
    })
    .catch(() => {});
  $('recording-export-save').onclick = async () => {
    const chosen = /** @type {HTMLInputElement | null} */ (document.querySelector('input[name="recording-export-media"]:checked'));
    const media = chosen?.value !== 'lean';
    try {
      const done = await invoke('recording_export', { id: r.id, media, fieldMedia: $('recording-export-field-media').checked });
      if (!done) return;
      dialog.close();
      const size = done.bytes > 1048576 ? `${(done.bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(done.bytes / 1024))} KB`;
      const left = done.left_out.length ? ` Left out: ${done.left_out.join(', ')}.` : '';
      showNotice(`Exported “${r.name}” (${size}).${left}`);
    } catch (e) {
      showError(e, 'recording-export-error');
    }
  };
  dialog.showModal();
  $('recording-export-save').focus();
}

/** Open a recorded session… (#529): it joins Recorded sessions, never Your tables. */
$('recordings-open').addEventListener('click', async () => {
  showError();
  try {
    const opened = await invoke('recording_import', {});
    if (!opened) return;
    await loadRecordings();
    showNotice(`“${opened.name}” is now in Recorded sessions. Press it to play it back.`);
  } catch (e) {
    showError(e);
  }
});

// ---- Tables kept in a git repository (#570, #776) --------------------------------------------

/** The cards of tables that follow a repository, checked again when Home comes back to the front. */
/** @type {{ site: any, open: HTMLElement }[]} */
let gitCards = [];
let gitChecked = 0;

/** Asks the table's repository what is new, and shows Publish and Update on its card. */
function showGit(site, open, actions) {
  gitChecked = Date.now();
  invoke('table_git_state', { path: site.path })
    .then((git) => {
      // Drawn again on each check: the old line and buttons go first.
      open.querySelector('.git-from')?.remove();
      for (const old of open.parentElement?.querySelectorAll('.git-update') ?? []) old.remove();
      if (!git) return;
      // Check now, from the card's ⋯ menu, for when you know something was just published.
      if (actions && !actions.some(([label]) => label === 'Check the repository now')) {
        actions.splice(actions.length - 1, 0, ['Check the repository now', () => showGit(site, open)]);
      }
      const from = el('small', { className: 'path git-from', title: git.problem ?? '' }, `From ${git.remote}${git.problem ? ' · could not reach it' : ''}`);
      open.querySelector('.text')?.append(from);
      const changed = git.changed_here.length > 0 || git.ahead > 0;
      // Sign in… (#780): an access token for the repository's server, kept in the keychain.
      if (git.host) {
        const wants = !!git.problem && /sign-in|access token/.test(git.problem);
        // Signed in: a quiet pill naming the server, not a second button beside Publish (#748).
        const pill = git.signed_in && !wants;
        const signin = el(
          'button',
          {
            type: 'button',
            className: `git-update git-signin${wants ? ' wants' : ''}${pill ? ' pill' : ''}`,
            title: git.signed_in ? `Change or forget this computer's access token for ${git.host}` : `Paste an access token for ${git.host}`,
          },
          pill ? `Signed in to ${git.host}` : git.signed_in ? 'Replace the access token…' : 'Sign in…',
        );
        signin.addEventListener('click', () => signIn(git));
        // Shown when a token is kept or the repository could not be reached. Git's own sign-in
        // (a credential helper, an SSH key) needs none, so a change alone does not ask for one.
        // With no token kept, the ⋯ menu has Sign in, for a repository that may be read but not
        // published to. With one kept, only the pill leads to it, so nobody overwrites it unawares.
        if (wants || git.signed_in || git.problem) open.after(signin);
        const label = `Sign in to ${git.host}…`;
        if (actions && !git.signed_in && !actions.some(([l]) => l === label)) actions.splice(actions.length - 1, 0, [label, () => signIn(git)]);
      }
      // Go back to the repository's version (#932): when only this computer changed. When the
      // repository is newer too, Update and Publish already lead to the same choice.
      const back = "Go back to the repository's version…";
      if (actions && changed && !git.behind && !actions.some(([l]) => l === back)) actions.splice(actions.length - 1, 0, [back, () => chooseKeep(site, git, true)]);
      // Set-aside changes (#932): what "Take the repository's" kept on this computer.
      invoke('table_git_set_aside', { path: site.path })
        .then((/** @type {any[]} */ kept) => {
          const label = `Set-aside changes (${kept.length})…`;
          const at = actions ? actions.findIndex(([l]) => l.startsWith('Set-aside changes')) : -1;
          if (actions && at >= 0) actions.splice(at, 1);
          if (actions && kept.length) actions.splice(actions.length - 1, 0, [label, () => showSetAside(site)]);
        })
        .catch(() => {});
      // Update by itself (#1137): this computer takes the newest version on start and on Present.
      if (actions) {
        const at = actions.findIndex(([l]) => l.startsWith('Update by itself'));
        if (at >= 0) actions.splice(at, 1);
        const label = git.by_itself ? 'Update by itself: turn off' : 'Update by itself on this computer';
        actions.splice(actions.length - 1, 0, [label, () => setByItself(site, open, actions, !git.by_itself)]);
      }
      const buttons = [];
      if (git.by_itself) {
        const pill = el(
          'button',
          { type: 'button', className: 'git-update git-by-itself pill', title: 'Takes the repository’s newest version when MR Studio starts and when a show starts. Press to turn it off.' },
          'Updates by itself',
        );
        pill.addEventListener('click', () => setByItself(site, open, actions, false));
        buttons.push(pill);
      }
      // Updating by itself when Home checks: never over a change made here, and said once when it can't.
      if (git.by_itself && git.behind && !changed && !git.problem && !gitUpdating.has(site.path)) {
        gitUpdating.add(site.path);
        invoke('table_git_update', { path: site.path })
          .then(() => {
            showNotice(`“${site.name}” updated itself to the repository's newest version.`);
            return load();
          })
          .catch((e) => showError(e))
          .finally(() => setTimeout(() => gitUpdating.delete(site.path), 60_000));
      }
      // Publish (#776): what changed here goes back to the repository.
      if (changed) {
        const publish = el('button', { type: 'button', className: 'git-update git-publish', title: 'Send what changed on this computer to the repository' }, 'Publish to the repository');
        publish.addEventListener('click', () => (git.behind ? chooseKeep(site, git) : publishTable(site, git)));
        buttons.push(publish);
      }
      if (git.behind) {
        const update = el('button', { type: 'button', className: 'git-update', title: 'Take the newest version from the repository' }, `Update from the repository (${git.behind} new)`);
        update.addEventListener('click', async () => {
          // Changed here too: never mixed, the author chooses what to keep.
          if (changed) return chooseKeep(site, git);
          update.disabled = true;
          showError();
          try {
            await invoke('table_git_update', { path: site.path });
            showNotice(`“${site.name}” is now the repository's newest version.`);
            await load();
          } catch (e) {
            showError(e);
            update.disabled = false;
            update.textContent = 'Try again: update from the repository';
          }
        });
        buttons.push(update);
      }
      open.after(...buttons);
    })
    .catch(() => {});
}

/** Tables Home is updating by themselves (#1137), so a check while one runs does not start another. */
const gitUpdating = new Set();

/** Turns Update by itself on or off for this computer (#1137), then checks the card again. */
async function setByItself(site, open, actions, on) {
  showError();
  try {
    await invoke('table_git_set_by_itself', { path: site.path, on });
    showNotice(
      on
        ? `“${site.name}” now takes the repository's newest version by itself, when MR Studio starts and when a show starts. A change made on this computer is never updated over.`
        : `“${site.name}” no longer updates by itself. Update from the repository when you want the newest version.`,
    );
    showGit(site, open, actions);
  } catch (e) {
    showError(e);
  }
}

/** A version pushed while Home is open shows without a restart: checked again when Home comes to
 * the front (at most every 20 s) and every five minutes while it is shown. The page's own focus
 * event may not fire in the Mac's web view when you switch back to the app, so the window's is used too. */
function recheckGit(force) {
  if (!gitCards.length || (!force && Date.now() - gitChecked < 20_000)) return;
  for (const { site, open } of gitCards) if (open.isConnected) showGit(site, open);
}
// Any MR Studio window coming to the front means you may have switched back from a terminal or a browser.
window.__TAURI__.event.listen('tauri://focus', () => recheckGit()).catch(() => {});
// How far Get a table from a git repository is (#812): git's own steps, in words.
window.__TAURI__.event
  .listen('git-progress', (/** @type {{ payload: { step: string, percent: number | null, detail: string } }} */ event) => {
    const { step, percent, detail } = event.payload;
    $('git-step').textContent = percent == null ? `${step}…` : `${step}, ${percent}%`;
    $('git-detail').textContent = detail;
    const bar = /** @type {HTMLProgressElement} */ ($('git-bar'));
    if (percent == null) bar.removeAttribute('value');
    else bar.value = percent;
  })
  .catch(() => {});
window.addEventListener('focus', () => recheckGit());
document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && recheckGit());
setInterval(() => document.visibilityState === 'visible' && recheckGit(true), 5 * 60_000);

/** Publish to the repository (#776): a short note, then git's own commit and push. */
function publishTable(site, git) {
  const dialog = $('publish-dialog');
  const files = git.changed_here;
  $('publish-what').textContent = files.length
    ? `${files.length === 1 ? 'This file' : `These ${files.length} files`} changed on this computer and go to “${git.remote}”:`
    : `A version made on this computer has not reached “${git.remote}” yet. Publish sends it.`;
  $('publish-files').replaceChildren(...files.slice(0, 12).map((f) => el('li', {}, f)), ...(files.length > 12 ? [el('li', {}, `and ${files.length - 12} more`)] : []));
  const note = /** @type {HTMLInputElement} */ ($('publish-note'));
  note.value = '';
  const noteLabel = note.closest('label');
  if (noteLabel) noteLabel.hidden = !files.length;
  showError(undefined, 'publish-error');
  $('publish-progress').hidden = true;
  $('publish-confirm').textContent = 'Publish';
  $('publish-cancel').onclick = () => dialog.close();
  $('publish-confirm').onclick = async () => {
    if (files.length && !note.value.trim()) return showError('Write a few words on what changed, so others know.', 'publish-error');
    $('publish-confirm').toggleAttribute('disabled', true);
    $('publish-progress').hidden = false;
    showError(undefined, 'publish-error');
    try {
      await invoke('table_git_publish', { path: site.path, note: note.value });
      dialog.close();
      showNotice(`“${site.name}” is published. Other computers see it when they press Update.`);
      await load();
    } catch (e) {
      const said = String(e);
      if (said.startsWith('newer:')) {
        dialog.close();
        return chooseKeep(site, { ...git, behind: Number(said.slice(6)) || 1 });
      }
      if (said === 'unsaved') {
        // AutoSave off (#931): only saved work goes to the repository.
        showError(`“${site.name}” has changes that are not saved. Open it and press Save, or File › Discard unsaved changes, then publish.`, 'publish-error');
        return;
      }
      showError(said === 'nothing' ? 'Nothing changed here since the last version, so there is nothing to publish.' : e, 'publish-error');
      if (said !== 'nothing') $('publish-confirm').textContent = 'Try again';
    } finally {
      $('publish-progress').hidden = true;
      $('publish-confirm').toggleAttribute('disabled', false);
    }
  };
  dialog.showModal();
  if (files.length) note.focus();
}

/**
 * The repository is newer and this table changed here too: keep both, or take theirs. Never merged.
 * `back` (#932): only this computer changed, and the author wants the repository's version again.
 */
function chooseKeep(site, git, back = false) {
  const dialog = $('keep-dialog');
  const newer = git.behind === 1 ? 'a newer version' : `${git.behind} newer versions`;
  $('keep-title').textContent = back ? "Go back to the repository's version" : 'Both changed';
  $('keep-text').textContent = back
    ? `“${site.name}” was changed on this computer. Going back makes it the version in “${git.remote}” again. Choose what happens to the changes made here.`
    : `“${git.remote}” has ${newer} than this computer, and “${site.name}” was also changed here. MR Studio does not mix the two. Choose what to keep.`;
  showError(undefined, 'keep-error');
  $('keep-cancel').onclick = () => dialog.close();
  $('keep-confirm').onclick = async () => {
    const both = /** @type {HTMLInputElement} */ (document.querySelector('input[name="keep-choice"]:checked'))?.value !== 'theirs';
    $('keep-confirm').toggleAttribute('disabled', true);
    showError(undefined, 'keep-error');
    try {
      const copy = both ? await invoke('duplicate_table', { path: site.path }) : undefined;
      await invoke('table_git_take_theirs', { path: site.path });
      dialog.close();
      showNotice(
        both
          ? `“${site.name}” is now the repository's version. Yours is kept as a separate table beside it.`
          : `“${site.name}” is now the repository's version. Your changes here were set aside: the card's ⋯ › Set-aside changes brings them back as a separate table.`,
      );
      await load(copy);
    } catch (e) {
      showError(e, 'keep-error');
    } finally {
      $('keep-confirm').toggleAttribute('disabled', false);
    }
  };
  dialog.showModal();
}

/** Set-aside changes… (#932): what "Take the repository's" kept here, to restore as a separate table or delete. */
async function showSetAside(site) {
  const dialog = $('aside-dialog');
  showError(undefined, 'aside-error');
  const draw = async () => {
    /** @type {{ id: string, at: number, files: string[], removed: string[] }[]} */
    let kept = [];
    try {
      kept = await invoke('table_git_set_aside', { path: site.path });
    } catch (e) {
      showError(e, 'aside-error');
    }
    $('aside-text').textContent = kept.length
      ? `Changes to “${site.name}” set aside on this computer when it took the repository's version. Restore one as a separate table beside it; the table itself stays as it is.`
      : `Nothing of “${site.name}” is set aside any more.`;
    $('aside-list').replaceChildren(
      ...kept.map((k) => {
        const when = new Date(k.at * 1000).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
        const files = [...k.files, ...k.removed.map((f) => `${f} (removed)`)];
        const what = files.length === 1 ? files[0] : `${files.length} files: ${files.slice(0, 4).join(', ')}${files.length > 4 ? '…' : ''}`;
        const restore = el('button', { type: 'button', className: 'primary' }, 'Restore as a separate table');
        const forget = el('button', { type: 'button' }, 'Delete');
        restore.addEventListener('click', async () => {
          restore.toggleAttribute('disabled', true);
          showError(undefined, 'aside-error');
          try {
            const copy = await invoke('table_git_restore_aside', { path: site.path, id: k.id });
            dialog.close();
            showNotice(`The changes set aside ${when} are now a separate table beside “${site.name}”.`);
            await load(copy);
          } catch (e) {
            showError(e, 'aside-error');
            restore.toggleAttribute('disabled', false);
          }
        });
        forget.addEventListener('click', async () => {
          if (forget.dataset.sure !== 'yes') {
            forget.dataset.sure = 'yes';
            forget.textContent = 'Delete for good';
            return;
          }
          try {
            await invoke('table_git_forget_aside', { path: site.path, id: k.id });
            await draw();
            await load();
          } catch (e) {
            showError(e, 'aside-error');
          }
        });
        return el('li', {}, el('div', { className: 'aside-what' }, el('strong', {}, when), el('small', {}, what)), el('div', { className: 'aside-actions' }, forget, restore));
      }),
    );
  };
  $('aside-close').onclick = () => dialog.close();
  await draw();
  dialog.showModal();
}

/** The guide to keeping a table on GitHub or GitLab without coding (#780). */
const GIT_GUIDE = 'https://github.com/snjsomnath/mr-studio/blob/main/docs/guide/12-git.md';
document.querySelectorAll('.git-guide').forEach((b) => b.addEventListener('click', () => void invoke('open_link', { url: GIT_GUIDE })));

/** Sign in… on a git table's card (#780): paste an access token for its server, or forget it. */
function signIn(git) {
  const dialog = $('signin-dialog');
  const token = /** @type {HTMLInputElement} */ ($('signin-token'));
  token.value = '';
  showError(undefined, 'signin-error');
  // Signed in already: say so first, so a working token is not replaced by mistake (#748).
  $('signin-title').textContent = git.signed_in ? `Signed in to ${git.host}` : `Sign in to ${git.host}`;
  $('signin-text').textContent = git.signed_in
    ? `This computer keeps an access token for ${git.host}, and every table from there uses it. Nothing needs doing while Publish and Update work. Paste a new one only when it has expired or may read but not publish: it replaces the old one for all of them.`
    : `“${git.remote}” is private. Paste an access token from ${git.host} and MR Studio uses it for every table from there.`;
  $('signin-confirm').textContent = git.signed_in ? 'Replace the token' : 'Sign in';
  $('signin-forget').hidden = !git.signed_in;
  $('signin-cancel').onclick = () => dialog.close();
  $('signin-forget').onclick = async () => {
    try {
      await invoke('git_signin_forget', { host: git.host });
      dialog.close();
      showNotice(`This computer no longer keeps a sign-in for ${git.host}.`);
      await load();
    } catch (e) {
      showError(e, 'signin-error');
    }
  };
  $('signin-confirm').onclick = async () => {
    $('signin-confirm').toggleAttribute('disabled', true);
    try {
      await invoke('git_signin_save', { host: git.host, token: token.value });
      dialog.close();
      showNotice(`Signed in to ${git.host}. Asking the repository again…`);
      await load();
    } catch (e) {
      showError(e, 'signin-error');
    } finally {
      $('signin-confirm').toggleAttribute('disabled', false);
    }
  };
  dialog.showModal();
  (git.signed_in ? $('signin-cancel') : token).focus();
}

/** Get a table from a git repository… (#570). */
$('git-get').addEventListener('click', () => {
  const dialog = $('git-dialog');
  showError(undefined, 'git-error');
  $('git-progress').hidden = true;
  $('git-confirm').textContent = 'Get the table';
  $('git-cancel').onclick = () => dialog.close();
  $('git-confirm').onclick = async () => {
    const remote = /** @type {HTMLInputElement} */ ($('git-remote')).value;
    $('git-confirm').toggleAttribute('disabled', true);
    $('git-progress').hidden = false;
    $('git-step').textContent = 'Asking the repository…';
    $('git-detail').textContent = '';
    /** @type {HTMLProgressElement} */ ($('git-bar')).removeAttribute('value');
    showError(undefined, 'git-error');
    try {
      const token = /** @type {HTMLInputElement} */ ($('git-token')).value.trim();
      const got = await invoke('table_from_git', { remote, token: token || null });
      /** @type {HTMLInputElement} */ ($('git-token')).value = '';
      dialog.close();
      await load(got.path);
      showNotice(`Got “${got.name}” from its repository.`);
    } catch (e) {
      showError(e, 'git-error');
      $('git-confirm').textContent = 'Try again';
    } finally {
      $('git-progress').hidden = true;
      $('git-confirm').toggleAttribute('disabled', false);
    }
  };
  dialog.showModal();
  $('git-remote').focus();
});

$('recordings-find').addEventListener('input', showRecordings);
$('recordings-sort').addEventListener('change', showRecordings);

// On success the shell closes this window.
async function openTable(path, welcome = false, readOnly = false) {
  if (busy) return;
  busy = true;
  document.body.style.cursor = 'progress';
  showError();
  try {
    if (readOnly) await invoke('open_site_read_only', { path });
    else await invoke('open_site', { path, welcome });
  } catch (e) {
    showError(e);
    show('home');
  }
  document.body.style.cursor = '';
  busy = false;
}

async function openFolder() {
  try {
    const added = await invoke('add_site');
    if (added) await openTable(added.path);
  } catch (e) {
    showError(e);
  }
}

// ---- Open a table file (#85) -------------------------------------------------

/** Opens a .mrstable file: asks for one without `file`, unpacks it as a new table here and
 *  says what this computer still needs for it. With nothing missing it opens at once. */
async function openTableFile(file) {
  if (busy) return;
  showError();
  let imported;
  try {
    document.body.style.cursor = 'progress';
    imported = await invoke('import_table', { file: file ?? null, mode: null });
    // This computer already has this table (#372): update it, or keep both. When it is on the
    // screens, the update can wait for the show to stop (#401).
    if (imported?.kind === 'same_table') {
      document.body.style.cursor = '';
      const mode = await askSameTable(imported);
      if (!mode) return;
      document.body.style.cursor = 'progress';
      imported = await invoke('import_table', { file: imported.file, mode });
    }
    if (imported?.kind === 'waiting') {
      await load();
      return;
    }
  } catch (e) {
    showError(e);
    return;
  } finally {
    document.body.style.cursor = '';
  }
  if (!imported) return;
  if (imported.missing.length === 0 && imported.problems.length === 0) {
    await openTable(imported.path);
    return;
  }
  const dialog = $('import-dialog');
  $('import-title').textContent = imported.updated ? `“${imported.name}” is updated` : `“${imported.name}” is here`;
  $('import-where').textContent = imported.updated
    ? `The new version is in ${imported.path}. This computer's calibration is kept, and the earlier version is in the ${TRASH}.`
    : `It is a new table in ${imported.path}.`;
  $('import-missing').hidden = imported.missing.length === 0;
  $('import-sources').replaceChildren(
    ...imported.missing.map((s) => el('li', {}, el('b', { textContent: s.name || s.id }), el('span', { textContent: `Used by ${s.layers.join(', ') || 'a layer'}` }))),
  );
  $('import-problems').hidden = imported.problems.length === 0;
  $('import-problem-list').replaceChildren(...imported.problems.map((p) => el('li', { textContent: p })));
  $('import-sources-button').hidden = imported.missing.length === 0;
  $('import-sources-button').onclick = () => invoke('open_sources').catch(showError);
  $('import-open').onclick = async () => {
    dialog.close();
    await openTable(imported.path);
  };
  await load().catch(() => {});
  dialog.showModal();
  $('import-open').focus();
}

/** Asks what to do with a table file of a table this computer already has (#372).
 *  Resolves 'update', 'copy', or null when cancelled. */
function askSameTable(same) {
  const dialog = $('same-dialog');
  $('same-title').textContent = `“${same.existing_name}” is already on this computer`;
  $('same-when').textContent = same.edited ? `The one here was last changed ${new Date(same.edited).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short', hourCycle: 'h23' })}.` : '';
  // Open here (#401): on the screens it can wait for the show to stop; in the editor it opens again updated.
  $('same-what').textContent = same.presenting
    ? 'The file is another version of it, and it is on the screens now. It can go in when the show stops, or the show stops now and starts again with it. This computer\'s calibration stays as it is.'
    : same.open
      ? `The file is another version of it, and it is open now. Updating opens it again with what the file has; this computer's calibration stays as it is, and the version here goes to the ${TRASH}.`
      : `The file is another version of it. Update it to show what the file has; this computer's calibration stays as it is, and the version here goes to the ${TRASH}.`;
  $('same-wait').hidden = !same.presenting;
  dialog.classList.toggle('is-showing', !!same.presenting);
  $('same-update').textContent = same.presenting ? 'Stop and update now' : 'Update it';
  $('same-update').classList.toggle('primary', !same.presenting);
    return new Promise((resolve) => {
    const done = (mode) => {
      dialog.close();
      resolve(mode);
    };
    $('same-update').onclick = () => done('update');
    $('same-wait').onclick = () => done('wait');
    $('same-copy').onclick = () => done('copy');
    $('same-cancel').onclick = () => done(null);
    dialog.oncancel = () => resolve(null);
    dialog.showModal();
    $(same.presenting ? 'same-wait' : 'same-update').focus();
  });
}

/** A table file the app was asked to open (a double click on one) while Home was coming up. */
async function openWaitingFile() {
  const file = await invoke('take_opened_file').catch(() => null);
  if (file) await openTableFile(file);
}

async function newTable() {
  showError();
  try {
    // With the editor's wizard in this copy of the app, it takes over from here.
    if (await invoke('new_table')) return;
  } catch (e) {
    showError(e);
    return;
  }
  step = 0;
  $('new-form').reset();
  readPlace();
  readSize();
  show('new');
}

function show(view) {
  $('view-home').hidden = view !== 'home';
  $('view-new').hidden = view !== 'new';
  if (view === 'new') drawStep();
}

// The logo and version open the About window (#699).
$('brand').addEventListener('click', () => void invoke('open_about'));
$('brand').addEventListener('keydown', (/** @type {KeyboardEvent} */ event) => {
  if (event.key === 'Enter' || event.key === ' ') void invoke('open_about');
});
// The three start cards are the one place to begin (#709); the sidebar no longer repeats them.
$('card-new').addEventListener('click', newTable);
$('card-open').addEventListener('click', openFolder);
$('card-file').addEventListener('click', () => openTableFile());
window.addEventListener('mrs-opened-file', () => void openWaitingFile());
$('nav-settings').addEventListener('click', () => invoke('open_settings').catch(showError));
// Operator mode (#394): the exhibition computer's own window; leaving it takes the PIN.
$('nav-operator').addEventListener('click', () => invoke('open_operator').catch(showError));
$('nav-quit').addEventListener('click', () => invoke('quit'));
$('waiting-now').addEventListener('click', async () => {
  showError();
  try {
    await invoke('update_waiting_now');
  } catch (e) {
    showError(e);
  }
  await load().catch(() => {});
});
$('new-back').addEventListener('click', () => show('home'));
window.addEventListener('focus', () => !busy && $('view-new').hidden && load().catch(showError));

// ---- New table: name, place, size --------------------------------------------

let step = 0;

/** Latitude and longitude from "57.7, 11.9", a Google Maps link or an OpenStreetMap link. */
function parsePlace(text) {
  const number = '(-?\\d{1,3}(?:\\.\\d+)?)';
  const patterns = [
    new RegExp(`@${number},${number}`), // google.com/maps/@57.7,11.9,15z
    new RegExp(`[?&](?:q|ll|query)=${number}(?:,|%2C)${number}`), // ...?q=57.7,11.9
    new RegExp(`#map=\\d+(?:\\.\\d+)?/${number}/${number}`), // openstreetmap.org/#map=15/57.7/11.9
    new RegExp(`mlat=${number}&mlon=${number}`),
    new RegExp(`^\\s*${number}\\s*[,;\\s]\\s*${number}\\s*$`), // 57.7, 11.9
  ];
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (!match) continue;
    const lat = Number(match[1]);
    const lon = Number(match[2]);
    if (Math.abs(lat) <= 90 && Math.abs(lon) <= 180) return { lat, lon };
  }
  return null;
}

function readPlace() {
  const text = $('new-place').value.trim();
  const place = parsePlace(text);
  const read = $('place-read');
  read.className = place ? 'read ok' : 'read';
  if (place) {
    const ns = place.lat >= 0 ? 'N' : 'S';
    const ew = place.lon >= 0 ? 'E' : 'W';
    read.textContent = `Found: ${Math.abs(place.lat).toFixed(5)}° ${ns}, ${Math.abs(place.lon).toFixed(5)}° ${ew}`;
  } else {
    read.textContent = text ? 'No coordinates found in that yet.' : '';
  }
  return place;
}

function readSize() {
  const choice = /** @type {HTMLInputElement} */ (document.querySelector('input[name="width"]:checked')).value;
  const width = choice === 'custom' ? Number($('new-width-custom').value) : Number(choice);
  const shape = Number(/** @type {HTMLInputElement} */ (document.querySelector('input[name="shape"]:checked')).value);
  const ok = Number.isFinite(width) && width >= 50 && width <= 20000;
  const height = ok ? Math.round(width / shape) : 0;
  $('size-read').textContent = ok ? `The table shows ${width} × ${height} metres.` : 'Give a width between 50 and 20 000 metres.';
  return ok ? { width_m: width, height_m: height } : null;
}

function drawStep() {
  showError(null, 'new-error');
  document.querySelectorAll('#new-form section').forEach((section) => (section.hidden = Number(section.dataset.step) !== step));
  [...$('stepper').children].forEach((item, i) => (item.className = i === step ? 'now' : i < step ? 'done' : ''));
  $('new-prev').hidden = step === 0;
  $('new-next').textContent = step === 2 ? 'Create the table' : 'Continue';
  const first = document.querySelector(`#new-form section[data-step="${step}"] input`);
  (step < 2 ? first : $('new-next')).focus();
}

$('new-place').addEventListener('input', readPlace);
$('new-form').addEventListener('change', readSize);
$('new-width-custom').addEventListener('input', () => {
  /** @type {HTMLInputElement} */ (document.querySelector('input[name="width"][value="custom"]')).checked = true;
  readSize();
});
$('new-prev').addEventListener('click', () => {
  step -= 1;
  drawStep();
});

$('new-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const name = $('new-name').value.trim();
  if (step === 0 && !/[a-z0-9]/i.test(name)) return showError('Give the table a name with at least one letter or digit.', 'new-error');
  const place = readPlace();
  if (step === 1 && !place) return showError('Paste a map link or type the coordinates, for example 57.7066, 11.9384.', 'new-error');
  if (step < 2) {
    step += 1;
    return drawStep();
  }
  // The place box can be emptied after its step was passed.
  if (!place) return showError('Paste a map link or type the coordinates, for example 57.7066, 11.9384.', 'new-error');
  const size = readSize();
  if (!size) return showError('Give a width between 50 and 20 000 metres.', 'new-error');
  $('new-next').disabled = true;
  try {
    const path = await invoke('create_site', { site: { name, lat: place.lat, lon: place.lon, ...size } });
    await openTable(path, true);
  } catch (e) {
    showError(e, 'new-error');
  }
  $('new-next').disabled = false;
});

load().then(openWaitingFile).catch(showError);
