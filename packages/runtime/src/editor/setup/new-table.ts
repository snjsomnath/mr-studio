import { okCancel } from '../platform.ts';
import { el } from '../../controller/controls.ts';
import { icon } from '../icons.ts';
import { PlaceMap } from '../place/place-map.ts';
import { type Detail, ScaleFields } from '../place/place-scale.ts';
import { tableSizes } from './table-sizes.ts';
import { parsePlace } from '../place/place.ts';
import { placeField } from '../place/place-search.ts';
import { WIZARD_STEPS, stepList } from './wizard.ts';
import '../editor.css';

type Invoke = (command: string, args?: object) => Promise<unknown>;

export { parsePlace } from '../place/place.ts';

/**
 * The first step of the setup wizard, for a table that does not exist yet: the physical table
 * first, then the place and the scale, then its name (change 1 of the editor redesign). The
 * table never changes as a side effect: picking a scale or dragging the frame changes the
 * ground. The desktop app creates the table and
 * opens it in the editor, where the wizard carries on.
 */
export function newTable(root: HTMLElement): void {
  const invoke = (window as { __TAURI__?: { core?: { invoke?: Invoke } } }).__TAURI__?.core?.invoke;
  const shell = el('div', 'ed is-setup');
  const bar = el('header', 'ed-title');
  const brand = el('div', 'ed-brand');
  brand.append(icon('layers', 18), el('span', undefined, 'MR Studio'));
  const heading = el('div', 'ed-name');
  heading.append(el('strong', undefined, 'New table'));
  bar.append(brand, heading, el('div', 'ed-actions'));

  const panel = el('aside', 'wz');
  const head = el('header', 'wz-head');
  head.append(stepList(WIZARD_STEPS, 0));
  const body = el('form', 'wz-body wz-form');
  body.noValidate = true;
  body.append(el('h2', undefined, 'Your table and its place'), el('p', 'wz-lead', 'Start from the table you have: its size is a fact, and the place is fitted to it. Then find the place and choose how much of it shows.'));

  const field = (label: string, input: HTMLElement, hint?: string) => {
    const row = el('label', 'wz-field');
    row.append(el('span', undefined, label), input);
    if (hint) row.append(el('small', undefined, hint));
    return row;
  };
  const name = el('input');
  Object.assign(name, { type: 'text', maxLength: 60, placeholder: 'Harbour district', required: true });
  const place = el('input');
  Object.assign(place, { type: 'text', placeholder: 'Järntorget, Göteborg or 57.6898, 11.9742' });
  const turned = el('input');
  Object.assign(turned, { type: 'number', min: '-180', max: '360', step: '1', value: '0' });
  // The ground the table shows: the table times the scale. Only the scale and the map change it.
  // 1 : 1 250 on a 100 cm table, the scale city models are often printed at (#1080).
  let ground = { width_m: 1250, height_m: 750 };
  let tableCm = 100;
  let tileCm: number | null = null;
  let detail: Detail = 'normal';
  let tileM: number | null = null;
  // The map is made below; until then the grid waits in tileM.
  let ready: PlaceMap | null = null;
  const scale = new ScaleFields(
    () => ({ ...ground, table_cm: tableCm, tile_cm: tileCm, detail }),
    (next) => {
      ground = { width_m: next.width_m, height_m: next.height_m };
      tableCm = next.table_cm;
      tileCm = next.tile_cm ?? null;
      detail = next.detail ?? 'normal';
      map.set(placement());
      if (invoke) say('');
    },
    (tile_m) => {
      tileM = tile_m;
      ready?.tiles(tile_m);
    },
    // The sizes of the author's own tables come first; the app knows them.
    { noTable: true, used: tableSizes },
  );
  // A name from the place found, until the author types one of their own.
  let named = false;
  name.addEventListener('input', () => (named = name.value.trim() !== ''));
  const where = placeField('Place', place, 'An address or a place, or paste coordinates or a link copied from Google Maps or OpenStreetMap.', (found) => {
    if (!named) name.value = found.short;
  });
  const section = (title: string) => el('h3', 'wz-section', title);
  const more = el('details', 'wz-more');
  more.append(el('summary', undefined, 'Turn, tiles and analysis detail'), field('Turned', turned, 'Turns the map under the table, in degrees clockwise from north. 0 puts north at the top. The table itself stays as it stands.'), scale.morePart);
  body.append(
    section('1 Your table'),
    scale.tablePart,
    section('2 The place'),
    where,
    scale.scalePart,
    field('Name', name),
    more,
  );
  const problem = el('p', 'wz-problem');
  problem.setAttribute('role', 'alert');
  problem.hidden = true;

  const foot = el('footer', 'wz-foot');
  const cancel = el('button', 'ed-button', 'Cancel');
  cancel.type = 'button';
  // Back to the table that was open, or to Home when there was none (#1082: the window stayed on New table).
  cancel.addEventListener('click', () => void invoke?.('cancel_new_table').catch(() => invoke?.('open_home').catch(() => {})));
  const create = el('button', 'ed-button is-primary', 'Create the table');
  create.type = 'button';
  // The problem line sits beside the button, always in view however far the form is scrolled (#582).
  problem.classList.add('ed-grow');
  foot.append(problem, el('span', 'ed-grow'), ...okCancel(create, cancel));
  panel.append(head, body, foot);

  // The other half of the window is a map with the table on it: click to place it, drag to scale and turn it.
  const stage = el('main', 'ed-centre');
  const canvas = el('div', 'ed-canvas wz-ground');
  stage.append(canvas);
  const rotation = () => {
    const degrees = Number(turned.value);
    return Number.isFinite(degrees) ? ((degrees % 360) + 360) % 360 : 0;
  };

  const read = () => ({ name: name.value.trim(), at: parsePlace(place.value), ...ground });
  const placement = () => {
    const { at, width_m, height_m } = read();
    return at && width_m >= 100 && height_m >= 100 ? { ...at, width_m, height_m, rotation_deg: rotation() } : null;
  };
  const map = new PlaceMap(placement(), (moved) => {
    place.value = `${moved.lat.toFixed(5)}, ${moved.lon.toFixed(5)}`;
    // The frame's corner: more or less ground at the same table, so the scale follows.
    ground = { width_m: moved.width_m, height_m: moved.height_m };
    turned.value = String(moved.rotation_deg);
    scale.refresh();
    if (invoke) say('');
  });
  ready = map;
  map.tiles(tileM);
  canvas.append(map.element, el('p', 'wz-hint pm-help', 'Click the map to put the table there, or drag its middle. Drag its corner to cover more or less ground. Turn the map with the right mouse button, Ctrl and drag, or the arrows; the table stays upright, as it stands in the room.'));
  for (const input of [place, turned]) input.addEventListener('input', () => {
    map.set(placement());
    scale.refresh();
  });
  for (const input of [name, place, turned]) input.addEventListener('input', () => invoke && say(''));

  // A problem is said beside the button, and the field it is about is marked and focused (#582):
  // below the fold, the line alone looked like Create did nothing.
  const say = (text: string, field?: HTMLInputElement): void => {
    problem.textContent = text;
    problem.hidden = !text;
    for (const input of [name, place]) input.toggleAttribute('aria-invalid', input === field);
    if (!text) return;
    field?.focus();
  };
  if (!invoke) {
    say('New tables are created from the MR Studio app. In a browser this page only shows what it asks.');
    create.disabled = true;
  }
  create.addEventListener('click', async () => {
    const { name: title, at, width_m, height_m } = read();
    if (!title) return say('Give the table a name.', name);
    if (!at) return say('Find the place by its name, click the map to put the table there, or paste the coordinates of its centre, for example 57.6898, 11.9742.', place);
    if (!(width_m >= 100 && height_m >= 100)) return say('The table must show at least 100 by 100 metres of ground. Pick a larger scale (1 : 2 000 shows twice as much as 1 : 1 000).');
    const tiles = scale.problem();
    if (tiles) return say(tiles);
    say('');
    create.disabled = true;
    // The wizard stays in view while the table is made and the editor starts (#582).
    create.textContent = 'Making the table…';
    document.body.style.cursor = 'progress';
    try {
      const path = await invoke!('create_site', { site: { name: title, lat: at.lat, lon: at.lon, width_m, height_m, rotation_deg: rotation(), table_width_cm: tableCm, tile_cm: tileCm ?? 0, detail } });
      await invoke!('open_site', { path, welcome: true });
    } catch (error) {
      const words = String(error).replace(/^(Error:\s*)?(site is not valid:\s*)?/i, '');
      // A folder of that name is already a table (#1074): say so in words, at the name.
      if (/already exists/i.test(words)) say(`A table called “${title}” already exists. Give this one another name, or open that one from Home.`, name);
      else say(words);
      create.disabled = false;
      create.textContent = 'Create the table';
      document.body.style.cursor = '';
    }
  });

  const main = el('div', 'ed-body');
  main.append(panel, stage);
  shell.append(bar, main);
  root.append(shell);
  // The table comes first, so the first thing in reach is the table's size.
  body.querySelector<HTMLButtonElement>('.wz-table-chip')?.focus();
}
