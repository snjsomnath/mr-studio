import { el } from '../../controller/controls.ts';
import { parsePlace } from './place.ts';

/** A place found by its name or address. */
export interface FoundPlace {
  /** The whole address, as the search service gives it. */
  name: string;
  /** Its first part, such as "Haga": a name for a new table. */
  short: string;
  lat: number;
  lon: number;
}

/** Asks the table's host for places by name (`GET /api/places`, OpenStreetMap's search). */
export async function findPlaces(query: string): Promise<FoundPlace[]> {
  const answer = await fetch(`/api/places?q=${encodeURIComponent(query)}`);
  const page = (await answer.json().catch(() => ({}))) as { places?: FoundPlace[]; error?: string };
  if (!answer.ok) throw new Error(page.error ?? `The search did not answer (${answer.status}).`);
  return page.places ?? [];
}

/**
 * Lets a "where" field take an address or a place name as well as coordinates or a map link
 * (change 1 of the editor redesign). Coordinates are read as they are typed; a name is looked up
 * on Enter or with Find, and the place picked writes its coordinates into the field, as if they
 * had been pasted. `picked` hears the place, for a name the table can take.
 */
export function placeSearch(input: HTMLInputElement, picked: (place: FoundPlace) => void = () => {}): HTMLElement {
  const box = el('div', 'wz-search');
  const row = el('div', 'wz-search-row');
  const find = el('button', 'ed-button', 'Find');
  find.type = 'button';
  find.title = 'Look the place up by its name or address. Needs the internet.';
  const list = el('ul', 'wz-found');
  list.setAttribute('role', 'listbox');
  list.ariaLabel = 'Search results';
  const status = el('p', 'wz-hint wz-found-status');
  status.setAttribute('role', 'status');
  list.hidden = true;
  status.hidden = true;
  const say = (text: string) => {
    status.textContent = text;
    status.hidden = !text;
  };
  let picking = false;
  const choose = (place: FoundPlace) => {
    input.value = `${place.lat.toFixed(5)}, ${place.lon.toFixed(5)}`;
    picking = true;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    picking = false;
    list.hidden = true;
    say(`Found ${place.name}.`);
    picked(place);
  };
  const search = async () => {
    const text = input.value.trim();
    if (!text || parsePlace(text)) return;
    find.disabled = true;
    say('Looking it up…');
    try {
      const places = await findPlaces(text);
      if (places.length === 0) {
        say('Nothing found by that name. Try a street and a town, or paste coordinates.');
        list.hidden = true;
      } else if (places.length === 1) choose(places[0]!);
      else {
        say(`${places.length} places by that name. Pick one:`);
        list.replaceChildren(
          ...places.map((place) => {
            const item = el('li');
            const pick = el('button', 'wz-found-place', place.name);
            pick.type = 'button';
            pick.setAttribute('role', 'option');
            pick.addEventListener('click', () => choose(place));
            item.append(pick);
            return item;
          }),
        );
        list.hidden = false;
      }
    } catch (error) {
      say(`The place could not be looked up: ${(error as Error).message} Paste coordinates instead, or a link from a map site.`);
    } finally {
      find.disabled = false;
    }
  };
  find.addEventListener('click', () => void search());
  input.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    void search();
  });
  input.addEventListener('input', () => {
    // A place typed or pasted afresh: what was found before no longer applies.
    if (!picking) {
      say('');
      list.hidden = true;
    }
  });
  row.append(input, find);
  box.append(row, status, list);
  return box;
}

let fields = 0;
/**
 * The place field: its label, the search box and a hint. Not a <label> around it all, so the
 * field's name stays its label and not the buttons and results beside it.
 */
export function placeField(label: string, input: HTMLInputElement, hint: string, picked?: (place: FoundPlace) => void): HTMLElement {
  input.id ||= `wz-place-${++fields}`;
  const field = el('div', 'wz-field');
  const name = el('label', undefined, label);
  name.htmlFor = input.id;
  field.append(name, placeSearch(input, picked), el('small', undefined, hint));
  return field;
}
