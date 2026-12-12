// The Sound tab of a layer's Format pane (docs/authoring-model.md, "Sound"): the same for every
// layer. What plays (a sound file from the library, a column of the data it draws naming a file
// per feature, or a built-in of its package), when, how loud and, for point sounds, how far it
// reaches. How loud it plays where it sits is the place's volume; the table's mix is the table's own Sound tab.

import { SOUND_VOLUME } from '@mrstudio/sdk';
import type { SiteModel } from '@mrstudio/sdk';
import { el } from '../../controller/controls.ts';
import { setting } from '../settings-list.ts';
import type { Editor } from '../editor.ts';

type Sound = SiteModel.Sound;
type Kind = 'none' | 'file' | 'column' | 'builtin';

const SOUND_FILE = /\.(mp3|wav|ogg|m4a|aac|flac)$/i;

/** The sound files kept in the table's `data/sounds/` folder, as the host lists them: Add data puts sounds there. */
let folder: string[] = [];
let asked = 0;

/** Asks the host for the sound folder again, at most once a second, and redraws when it changed. */
function refreshFolder(ed: Editor): void {
  if (Date.now() - asked < 1000) return;
  asked = Date.now();
  void fetch('/api/data/sounds')
    .then((r) => r.json() as Promise<{ sounds?: string[] }>)
    .then(({ sounds = [] }) => {
      if (sounds.join('\n') === folder.join('\n')) return;
      folder = sounds;
      ed.render();
    })
    .catch(() => {});
}

/** The table's sound files: the library's, and those Add data kept in `data/sounds/`, by path. */
export function soundFiles(ed: Editor): { id: string; name: string; path: string }[] {
  refreshFolder(ed);
  const library = Object.entries(ed.store.state.library?.data ?? {})
    .filter(([, d]) => d.source === 'file' && d.path && SOUND_FILE.test(d.path))
    .map(([id, d]) => ({ id, name: d.name ?? id, path: d.path! }));
  const kept = folder.filter((path) => !library.some((f) => f.path === path)).map((path) => ({ id: path, name: path.replace(/^data\/sounds\//, ''), path }));
  return [...library, ...kept].sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Sound files that suit a package's layer, by words in their names, so its layer plays the
 * table's own wind or rain, as loud as what it shows. English and Swedish names.
 */
export const SOUND_WORDS: Record<string, RegExp> = {
  wind: /wind|vind|breeze|blåst/i,
  stormwater: /rain|regn|storm|skyfall/i,
};

/**
 * The file a layer most likely wants, out of the table's sound files (paths): one named for its
 * package (wind.mp3 for Wind, rain.mp3 for Stormwater, following its values), else one sharing a
 * word with its name or id (street.mp3 for Street life). Null when nothing fits.
 */
export function soundFor(pkg: string | undefined, names: string[], files: readonly string[]): { file: string; follows: boolean } | null {
  const base = (f: string) => (f.split('/').pop() ?? '').replace(/\.[^.]+$/, '').toLowerCase();
  const words = pkg ? SOUND_WORDS[pkg] : undefined;
  const byPackage = words && files.find((f) => words.test(base(f)));
  if (byPackage) return { file: byPackage, follows: true };
  const wanted = names.flatMap((n) => n.toLowerCase().split(/[^\p{L}\p{N}]+/u)).filter((w) => w.length >= 3);
  const byName = files.find((f) => base(f).split(/[^\p{L}\p{N}]+/u).some((w) => wanted.includes(w)));
  return byName ? { file: byName, follows: false } : null;
}

function kindOf(sound: Sound | null | undefined): Kind {
  if (!sound) return 'none';
  if ('file' in sound.play) return 'file';
  if ('column' in sound.play) return 'column';
  return 'builtin';
}

function row(label: string, input: HTMLElement, id?: string): HTMLElement {
  const node = el('label', 'ed-field');
  if (id) node.dataset.field = id;
  node.append(el('span', undefined, label), input);
  return node;
}

function select(options: [string, string][], value: string, onChange: (value: string) => void): HTMLSelectElement {
  const node = el('select');
  for (const [v, text] of options) node.append(Object.assign(el('option', undefined, text), { value: v }));
  node.value = value;
  node.addEventListener('change', () => onChange(node.value));
  return node;
}

/** The layer's own sound, as the fields after the package's sound settings. */
export function soundTab(ed: Editor, id: string, sound: Sound | null | undefined, builtins: boolean): HTMLElement {
  const section = setting('layer.sound', 'format:layer', el('section', 'ed-section fp-sound'));
  const send = (next: Sound | null) => void ed.send('layer.update', { layer: id, patch: { sound: next } });
  const merge = (patch: Partial<Sound>) => sound && send({ ...sound, ...patch });
  const kind = kindOf(sound);
  const files = soundFiles(ed);
  const kinds: [Kind, string][] = [
    ['none', 'Nothing'],
    ['file', 'A sound file'],
    ['column', 'A sound for each place, named in a column'],
  ];
  if (builtins || kind === 'builtin') kinds.push(['builtin', 'Its own built-in sound']);
  section.append(
    row(
      'Plays',
      select(kinds, kind, (next) => {
        if (next === 'none') return send(null);
        if (next === 'file' && !files.length) return;
        // A file named for the layer first (wind.mp3 for Wind), following its values where it has them.
        const layer = ed.store.state.library?.layers?.[id];
        const fit = next === 'file' ? soundFor(layer?.package?.replace(/^.*\//, '') ?? undefined, [layer?.card?.name ?? '', id], files.map((f) => f.path)) : null;
        const play = next === 'file' ? { file: fit?.file ?? files[0]!.path } : next === 'column' ? { column: 'sound' } : { builtin: 'default' };
        const when = fit?.follows ? 'value' : next === 'file' || next === 'builtin' ? 'showing' : 'tap';
        send({ play, when, volume: sound?.volume ?? null });
      }),
      'play',
    ),
  );
  if (kind === 'none') {
    section.append(el('p', 'ed-hint', files.length ? 'A city ambience, birdsong or the rain: pick a sound file and it loops while the layer shows.' : 'Add data › Sound brings a sound file into the library; then pick it here.'));
    return section;
  }
  if (sound && 'file' in sound.play) {
    const current = sound.play.file;
    const options: [string, string][] = files.map((f) => [f.path, f.name]);
    if (!files.some((f) => f.path === current)) options.unshift([current, current.split('/').pop() || 'Missing file']);
    section.append(row('File', select(options, current, (path) => merge({ play: { file: path } })), 'file'));
  } else if (sound && 'column' in sound.play) {
    const input = el('input');
    Object.assign(input, { type: 'text', value: sound.play.column, maxLength: 60, placeholder: 'sound' });
    input.addEventListener('change', () => input.value.trim() && merge({ play: { column: input.value.trim() } }));
    section.append(row('Column', input, 'column'), el('p', 'ed-hint', 'Each place names its sound file in this column of the data the layer draws.'));
  }
  const when: [string, string][] = [
    ['showing', 'Loops while it shows'],
    ['value', 'Loops, as loud as what it shows (wind speed, rain)'],
    ['motion', 'When a place moves or pulses'],
    ['tap', 'When a place is tapped'],
  ];
  section.append(row('When', select(when, sound?.when ?? 'showing', (value) => merge({ when: value as Sound['when'] })), 'when'));
  const volume = el('input');
  Object.assign(volume, { type: 'range', min: '0', max: '1', step: '0.05', value: String(sound?.volume ?? SOUND_VOLUME) });
  volume.addEventListener('change', () => merge({ volume: Number(volume.value) }));
  section.append(row('Volume', volume, 'volume'));
  if (kind === 'column' || sound?.when === 'motion' || sound?.when === 'tap') {
    const reach = el('input');
    Object.assign(reach, { type: 'number', min: '1', max: '2000', step: '1', value: sound?.reach_m === undefined || sound?.reach_m === null ? '' : String(sound.reach_m), placeholder: 'Everywhere' });
    reach.addEventListener('change', () => merge({ reach_m: reach.value === '' ? null : Number(reach.value) }));
    section.append(row('Heard within, metres', reach, 'reach_m'));
  }
  section.append(el('p', 'ed-hint', 'Where it sits sets how loud it plays there (the place’s volume); Design › Table sound sets the table’s mix.'));
  return section;
}
