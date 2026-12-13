/**
 * The controls a layer's manifest asks for, drawn the same on the controller, phones and the
 * editor (#542, from controls.ts): sliders, switches, choices, pickers for sources and media.
 */
import { WEB_MAPS, WEB_MAP_THEMES, formatClock, formatUnit, parseNumber, profileColumns, unavailableReason } from '@mrstudio/sdk';
import type { WebMapTheme } from '@mrstudio/sdk';
import type { Control, EventBars, TextControl } from '@mrstudio/sdk';
import { t } from '../shared/i18n.ts';
import { periodWidget } from './period-control.ts';
import { MEDIA_KINDS, canAddMedia, mediaItems, onMediaChanged, requestAddMedia, sizeOf, titleOf, valueOf } from '../shared/media.ts';
import { Picker } from './picker.ts';
import type { Choice, PickerAction } from './picker.ts';
import { wordsField } from '../phone/phone-tools.ts';

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  // Names, searches and data words are not prose: macOS would "correct" epc to Etc (#1079).
  if (node.tagName === 'INPUT') {
    node.spellcheck = false;
    node.setAttribute('autocorrect', 'off');
    node.setAttribute('autocapitalize', 'off');
  }
  return node;
}

/** One generated control. `sync` shows a value from the host, with the layer's other params; `row` is its element. */
export interface Widget {
  control: Control;
  row: HTMLElement;
  sync(value: unknown, params?: Record<string, unknown>, shared?: Record<string, unknown>): void;
}

/** A time of day in hours as a clock reads it: 12.5 is 12:30, 24 is 24:00. */
export function clock(hours: number): string {
  return formatClock(hours);
}

/**
 * A range without a unit that runs within 0 to 1 (opacity, volume, a share) reads as a percentage
 * (#710): 85 %, not 0.85. Its value stays a fraction; only what people see and type changes.
 */
export function isShare(control: Extract<Control, { type: 'range' }>): boolean {
  return !control.unit && control.min >= 0 && control.max <= 1;
}

/** What the typing field starts with: the value as it reads, without its unit. */
function typedValue(value: number, control: Extract<Control, { type: 'range' }>): string {
  if (control.unit === 'h') return clock(value);
  return isShare(control) ? String(Number((value * 100).toFixed(1))) : String(value);
}

function formatNumber(value: number, control: Extract<Control, { type: 'range' }>): string {
  if (isShare(control)) return formatUnit(value * 100, '%', control.step && control.step < 0.01 ? 1 : 0);
  // Hours read as a clock (#64), not as a decimal.
  const decimals = control.step && control.step < 1 ? Math.min(3, String(control.step).split('.')[1]?.length ?? 0) : 0;
  // One formatter (#397): the session's decimal mark, and 270° but 5 m/s.
  return formatUnit(value, control.unit, decimals, { clock: control.max <= 24 });
}

/**
 * A typed value for a range control: a number in its unit ("5.5", "5,5", "5.5 m/s"), or a time
 * of day for hours ("13:30", "9"). Kept inside the range and on its steps; null when it is not a number.
 */
export function parseValue(text: string, control: Extract<Control, { type: 'range' }>): number | null {
  const clean = text.trim();
  const time = /^(\d{1,2})[:.,h](\d{2})$/.exec(clean);
  // A typed number reads with a point or a comma, and its unit after it is ignored (#397).
  let value = control.unit === 'h' && time ? Number(time[1]) + Number(time[2]) / 60 : parseNumber(clean.replace(/[^\d.,\s\u00a0−-]+$/, ''));
  if (value === null || !Number.isFinite(value)) return null;
  // A share is typed as a percentage (#710): "85" or "85 %" is 0.85.
  if (isShare(control)) value /= 100;
  value = Math.min(control.max, Math.max(control.min, value));
  if (control.step) value = control.min + Math.round((value - control.min) / control.step) * control.step;
  return Number(value.toFixed(6));
}

/** A source as `/api/sources` lists it: never its key. */
interface SourceSummary {
  id: string;
  kind: string;
  name: string;
  ready: boolean;
}

type Invoke = (command: string, args?: Record<string, unknown>) => Promise<unknown>;
const shellInvoke = (): Invoke | undefined => (window as { __TAURI__?: { core?: { invoke?: Invoke } } }).__TAURI__?.core?.invoke;

/** The sources set up on this computer. Asked again when the window comes back into focus, as after the Sources page. */
let sourceList: Promise<SourceSummary[]> | null = null;
function sources(): Promise<SourceSummary[]> {
  sourceList ??= fetch('/api/sources', { cache: 'no-store' })
    .then((r) => (r.ok ? r.json() : { sources: [] }))
    .then((page: { sources?: SourceSummary[] }) => page.sources ?? [])
    .catch(() => []);
  return sourceList;
}

/**
 * A text control that names a source from the Sources manager (#41): a list of the sources
 * of the kinds it takes, and a way to set one up. Pages that cannot read the list (a phone)
 * still show the chosen id.
 */
function sourcePicker(row: HTMLElement, label: HTMLLabelElement, id: string, control: TextControl, send: (value: unknown) => void): (value: unknown) => void {
  const select = el('select', 'control-source');
  select.id = id;
  const manage = shellInvoke();
  let current = '';
  let known: SourceSummary[] = [];
  const render = () => {
    const options = [new Option('None', '')];
    for (const s of known) options.push(new Option(s.ready ? s.name : `${s.name} (needs a key)`, s.id));
    if (current && !known.some((s) => s.id === current)) options.push(new Option(`${current} (not set up on this computer)`, current));
    if (manage) options.push(new Option('Set up sources…', '__manage__'));
    select.replaceChildren(...options);
    select.value = current;
  };
  const refresh = () =>
    void sources().then((list) => {
      known = list.filter((s) => control.sources!.includes(s.kind));
      render();
    });
  select.addEventListener('change', () => {
    if (select.value === '__manage__') {
      select.value = current;
      void manage?.('open_sources');
      return;
    }
    send(select.value);
  });
  window.addEventListener('focus', () => {
    sourceList = null;
    if (select.isConnected) refresh();
  });
  render();
  refresh();
  row.append(label, select);
  return (value) => {
    if (typeof value !== 'string' || value === current) return;
    current = value;
    render();
  };
}

/**
 * A text control that names something the table has (#306): a dataset or file (`media`), a
 * column of another control's dataset (`columnsOf`), layers of a map service (`serviceLayers`), or a
 * built-in web map (`webMaps`, #1097).
 * A list to pick from, with type-ahead, instead of a name to type; and Add to the library in the editor.
 */
const THEME_ORDER = Object.keys(WEB_MAP_THEMES) as WebMapTheme[];

function namePicker(row: HTMLElement, label: HTMLLabelElement, id: string, control: TextControl, send: (value: unknown) => void): (value: unknown, params?: Record<string, unknown>) => void {
  let params: Record<string, unknown> = {};
  const text = (key: string | undefined) => (key && typeof params[key] === 'string' ? (params[key] as string) : '');
  const kinds = control.media ?? [];
  const by = control.mediaBy ?? 'name';
  const actions: PickerAction[] = [];
  if (kinds.length && canAddMedia()) {
    actions.push({
      label: 'Add to the library…',
      icon: 'plus',
      run: async () => {
        const item = await requestAddMedia(kinds);
        return item && kinds.includes(item.kind) ? valueOf(item, by) : null;
      },
    });
  }
  let load: () => Promise<Choice[]>;
  let empty = 'Nothing to choose yet.';
  if (control.serviceLayers) {
    const keys = control.serviceLayers;
    empty = 'The service lists no layers.';
    load = async () => {
      const query = new URLSearchParams({ url: text(keys.url), service: text(keys.service) || 'wms', source: text(keys.source) });
      if (!query.get('url') && !query.get('source')) throw new Error('give the service address first');
      const answer = await fetch(`/api/wms/layers?${query}`);
      const page = (await answer.json().catch(() => ({}))) as { layers?: { name: string; title: string }[]; error?: string };
      if (!answer.ok) throw new Error(page.error ?? `the service answered ${answer.status}`);
      return (page.layers ?? []).map((l) => ({ value: l.name, label: l.title, detail: l.title === l.name ? undefined : l.name }));
    };
  } else if (control.webMaps) {
    const kinds = control.webMaps;
    empty = 'No built-in maps.';
    load = async () =>
      WEB_MAPS.filter((m) => kinds.includes(m.kind)).sort((a, b) => THEME_ORDER.indexOf(a.theme) - THEME_ORDER.indexOf(b.theme)).map((m) => ({
        value: m.id,
        label: m.title,
        detail: m.provider,
        group: WEB_MAP_THEMES[m.theme].title,
      }));
  } else if (control.columnsOf) {
    const of = control.columnsOf;
    empty = 'Choose the data first: its columns are listed here.';
    load = async () => {
      const name = text(of);
      if (!name) return [];
      const item = (await mediaItems()).find((i) => i.name === name || i.path === name);
      if (!item) return [];
      return columnsOfFile(item.path);
    };
  } else {
    const kindsLabel = kinds.map((k) => MEDIA_KINDS[k].plural.toLowerCase()).join(' or ');
    empty = `This table has no ${kindsLabel} yet.${actions.length ? ' Add some with Add to the library.' : ''}`;
    load = async () =>
      (await mediaItems())
        .filter((item) => kinds.includes(item.kind))
        .map((item) => ({
          value: valueOf(item, by),
          label: titleOf(item),
          detail: item.missing ? 'Missing from the table folder' : [item.name ? item.path.split('/').pop() : '', sizeOf(item.bytes)].filter(Boolean).join(' · '),
          group: kinds.length > 1 ? MEDIA_KINDS[item.kind].plural : undefined,
          icon: MEDIA_KINDS[item.kind].icon,
        }));
  }
  const picker = new Picker({
    id,
    label: control.label,
    none: control.none ?? (control.serviceLayers ? undefined : 'None'),
    multiple: Boolean(control.serviceLayers),
    eager: !control.serviceLayers,
    load,
    actions,
    empty,
    loading: control.serviceLayers ? 'Asking the service for its layers…' : undefined,
    pick: (value) => send(value),
  });
  const stop = onMediaChanged(() => {
    if (!row.isConnected) stop();
    else if (!control.serviceLayers) picker.forget();
  });
  row.append(label, picker.element);
  // The list depends on the other settings it names: asked again when one of them changes.
  const depends = control.serviceLayers ? [control.serviceLayers.url, control.serviceLayers.service, control.serviceLayers.source] : control.columnsOf ? [control.columnsOf] : [];
  return (value, next) => {
    if (next) {
      const changed = depends.some((key) => key && next[key] !== params[key]);
      params = next;
      if (changed) picker.forget();
    }
    if (typeof value === 'string') picker.set(value);
  };
}

/** The columns of a GeoJSON or CSV file of the table, for a "Colour by" list. */
async function columnsOfFile(path: string): Promise<Choice[]> {
  const response = await fetch(`/site/${path}`, { cache: 'no-store' });
  if (!response.ok) throw new Error('the file could not be read');
  let rows: Record<string, unknown>[];
  if (/\.csv$/i.test(path)) {
    const lines = (await response.text()).split(/\r?\n/).filter(Boolean);
    const separator = (lines[0]?.match(/;/g)?.length ?? 0) > (lines[0]?.match(/,/g)?.length ?? 0) ? ';' : ',';
    const head = (lines[0] ?? '').split(separator).map((h) => h.trim().replace(/^"|"$/g, ''));
    rows = lines.slice(1, 501).map((line) => Object.fromEntries(line.split(separator).map((v, i) => [head[i] ?? String(i), v.trim().replace(/^"|"$/g, '')])));
  } else {
    const json = (await response.json()) as { features?: { properties?: Record<string, unknown> | null }[] };
    rows = (json.features ?? []).map((f) => f.properties ?? {});
  }
  return profileColumns(rows).map((c) => ({ value: c.name, label: c.name, detail: c.kind === 'number' ? 'Numbers' : `${c.distinct} ${c.distinct === 1 ? 'value' : 'values'}` }));
}

/** Four or more choices are laid out in rows where space is tight (the editor's inspector): 2 × 2 for four, three across for more. */
function columns(group: HTMLElement, count: number) {
  if (count >= 4) group.dataset.columns = count === 4 ? '2' : '3';
}

/** The controls people see: all but `tier: 'state'`, which a layer keeps for itself (#194). */
export function visibleControls(controls: readonly Control[] | undefined): Control[] {
  return (controls ?? []).filter((control) => control.tier !== 'state');
}

/** A slider with its readout; with `exact`, the number can be typed (the editor). */
function rangeWidget(row: HTMLElement, label: HTMLLabelElement, id: string, control: Extract<Control, { type: 'range' }>, send: (value: unknown) => void, options: { exact?: boolean }): Widget['sync'] {
  const input = el('input');
  const readout = el('output', 'control-value');
  Object.assign(input, { id, type: 'range', min: String(control.min), max: String(control.max), step: String(control.step ?? 'any') });
  // While a finger is on the slider the host's echoes must not move it.
  let held = false;
  // Let go anywhere: the pointer may leave the slider mid-drag (#1139).
  const release = () => (held = false);
  input.addEventListener('pointerdown', () => {
    held = true;
    for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, release, { once: true });
  });
  input.addEventListener('blur', release);
  // `shows`: what the layer publishes for this value reads better than the number (#338).
  let shown = '';
  input.addEventListener('input', () => {
    if (!shown) readout.textContent = formatNumber(input.valueAsNumber, control);
    send(input.valueAsNumber);
  });
  let saved: number | null = null;
  let sync: Widget['sync'] = (value, _params, shared) => {
    const published = control.shows ? shared?.[control.shows] : undefined;
    shown = typeof published === 'string' || typeof published === 'number' ? String(published) : '';
    if (shown) readout.textContent = shown;
    if (held || typeof value !== 'number') return;
    saved = value;
    input.value = String(value);
    if (!shown) readout.textContent = formatNumber(value, control);
  };
  const head = el('div', 'control-head');
  head.append(label, readout);
  row.append(head, input);
  // A time strip behind the slider (#829): items per hour by group, night, and Next start.
  if (control.bars) {
    const strip = timeStrip(control, input, send);
    row.classList.add('has-strip');
    head.after(strip.element);
    readout.before(strip.next);
    const plain = sync;
    sync = (value, params, shared) => {
      plain(value, params, shared);
      // Playing, the marker follows the play head the table publishes; held, the slider.
      const playing = params?.time_play !== false && typeof shared?.time_share === 'number';
      strip.sync(shared?.[control.bars!] as EventBars | null | undefined, held ? input.valueAsNumber : playing ? (shared!.time_share as number) : typeof value === 'number' ? value : input.valueAsNumber);
    };
    input.addEventListener('input', () => strip.sync(undefined, input.valueAsNumber));
  }
  if (options.exact) {
    // The number is a field in disguise: click it, type a value, Enter keeps it, Escape does not.
    readout.tabIndex = 0;
    readout.classList.add('is-exact');
    readout.setAttribute('role', 'button');
    readout.title = control.unit === 'h' ? 'Click to type a time, such as 13:30' : isShare(control) ? `Click to type a percentage from ${typedValue(control.min, control)} to ${typedValue(control.max, control)}` : `Click to type a value from ${control.min} to ${control.max}${control.unit ? ` ${control.unit}` : ''}`;
    const edit = (): void => {
      if (head.querySelector('.control-exact')) return;
      const field = el('input', 'control-exact');
      Object.assign(field, { type: 'text', inputMode: control.unit === 'h' ? 'text' : 'decimal', value: saved === null ? '' : typedValue(saved, control) });
      field.setAttribute('aria-label', `${control.label}${control.unit ? `, ${control.unit === 'h' ? 'time' : control.unit}` : ''}`);
      readout.hidden = true;
      readout.after(field);
      let done = false;
      const finish = (keep: boolean): void => {
        if (done) return;
        done = true;
        const value = keep ? parseValue(field.value, control) : null;
        field.remove();
        readout.hidden = false;
        if (value !== null && value !== saved) {
          saved = value;
          input.value = String(value);
          readout.textContent = formatNumber(value, control);
          send(value);
        }
      };
      field.addEventListener('keydown', (event) => {
        event.stopPropagation();
        if (event.key === 'Enter') finish(true);
        else if (event.key === 'Escape') finish(false);
        else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
          // The arrows step the typed value, as on the slider.
          event.preventDefault();
          const now = parseValue(field.value, control) ?? saved ?? control.min;
          const step = (control.step ?? (control.max - control.min) / 100) * (event.shiftKey ? 10 : 1);
          const next = parseValue(typedValue(now + (event.key === 'ArrowUp' ? step : -step), control), control) ?? now;
          field.value = typedValue(next, control);
        }
      });
      field.addEventListener('blur', () => finish(true));
      field.focus();
      field.select();
    };
    readout.addEventListener('click', edit);
    readout.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        edit();
      }
    });
  }
  return sync;
}

/** One button per option, one pressed. */
function selectWidget(row: HTMLElement, control: Extract<Control, { type: 'select' }>, send: (value: unknown) => void): Widget['sync'] {
  const group = el('div', 'segmented');
  group.setAttribute('role', 'radiogroup');
  group.setAttribute('aria-label', control.label);
  const buttons = control.options.map((option) => {
    const button = el('button', undefined, option.label);
    button.type = 'button';
    button.setAttribute('role', 'radio');
    button.addEventListener('click', () => send(option.value));
    group.append(button);
    return [option.value, button] as const;
  });
  columns(group, buttons.length);
  let checked: unknown = Symbol('none');
  const sync: Widget['sync'] = (value) => {
    if (value === checked) return;
    checked = value;
    for (const [option, button] of buttons) button.setAttribute('aria-checked', String(option === value));
  };
  row.append(el('div', 'control-label', control.label), group);
  return sync;
}

/** A switch. */
function toggleWidget(row: HTMLElement, label: HTMLLabelElement, id: string, control: Extract<Control, { type: 'toggle' }>, send: (value: unknown) => void): Widget['sync'] {
  const input = el('input');
  Object.assign(input, { id, type: 'checkbox', className: 'switch' });
  // Updates sent before the host took the change still carry the old value: they must not flip the switch back.
  let wanted: boolean | null = null;
  let until = 0;
  input.addEventListener('change', () => {
    wanted = input.checked;
    until = performance.now() + 2000;
    send(input.checked);
  });
  const sync: Widget['sync'] = (value) => {
    if (wanted !== null && (value === true) !== wanted && performance.now() < until) return;
    wanted = null;
    input.checked = value === true;
  };
  row.append(label, input);
  return sync;
}

function datePresets(row: HTMLElement, id: string, control: Extract<Control, { type: 'date' }>, send: (value: unknown) => void): Widget['sync'] {
  // Days as one tap each, and the full date beside them for any other day.
  const group = el('div', 'segmented');
  group.setAttribute('role', 'radiogroup');
  group.setAttribute('aria-label', control.label);
  const input = el('input');
  Object.assign(input, { id, type: 'date', className: 'control-date-more' });
  input.setAttribute('aria-label', t('Another {thing}', { thing: control.label.toLowerCase() }));
  input.addEventListener('input', () => input.value && send(input.value));
  let shown = '';
  const dateOf = (preset: string) => {
    if (preset === 'today') return new Date().toISOString().slice(0, 10);
    const year = /^\d{4}/.exec(shown)?.[0] ?? String(new Date().getFullYear());
    return `${year}-${preset}`;
  };
  const buttons = (control.presets ?? []).map((preset) => {
    const button = el('button', undefined, preset.label);
    button.type = 'button';
    button.setAttribute('role', 'radio');
    button.addEventListener('click', () => send(dateOf(preset.value)));
    group.append(button);
    return [preset.value, button] as const;
  });
  columns(group, buttons.length);
  const sync: Widget['sync'] = (value) => {
    if (typeof value !== 'string') return;
    shown = value;
    if (document.activeElement !== input) input.value = value;
    // Today wins only when no named day is the same date.
    const named = buttons.find(([preset]) => preset !== 'today' && dateOf(preset) === value);
    for (const [preset, button] of buttons) button.setAttribute('aria-checked', String(named ? preset === named[0] : dateOf(preset) === value));
  };
  const line = el('div', 'control-presets');
  line.append(group, input);
  row.append(el('div', 'control-label', control.label), line);
  return sync;
}

/** A plain field: a date, a colour or a line of text. */
function plainField(row: HTMLElement, label: HTMLLabelElement, id: string, control: Extract<Control, { type: 'date' | 'color' | 'text' }>, send: (value: unknown) => void): Widget['sync'] {
  const input = el('input');
  Object.assign(input, { id, type: control.type });
  input.addEventListener(control.type === 'text' ? 'change' : 'input', () => input.value && send(input.value));
  const sync: Widget['sync'] = (value) => {
    if (document.activeElement !== input && typeof value === 'string') input.value = value;
  };
  row.append(label, input);
  return sync;
}

/** A button that does something, alone or with a few words. */
function actionWidget(row: HTMLElement, control: Extract<Control, { type: 'action' }>, act: (words?: string) => void): void {
  const button = el('button', 'action', control.label);
  button.type = 'button';
  if (control.words) {
    // Pressed with a few words (#462): the field, then the button that sends them.
    const words = wordsField(control.words);
    const form = el('form', 'action-words');
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (!words.value.trim()) return;
      act(words.value);
      words.value = '';
    });
    button.type = 'submit';
    form.append(words, button);
    row.append(form);
  } else {
    button.addEventListener('click', () => act());
    row.append(button);
  }
}

/**
 * One control. `exact` (the editor, #64) lets a range's value be typed: click the number,
 * type, press Enter.
 */
export function widget(control: Control, send: (value: unknown) => void, act: (words?: string) => void, options: { exact?: boolean } = {}): Widget {
  const row = el('div', `control control-${control.type}`);
  const id = `c-${Math.random().toString(36).slice(2)}`;
  const label = el('label', 'control-label', control.label);
  label.htmlFor = id;
  // The full words when a narrow panel cuts the label short (#710).
  label.title = control.label;
  if (control.help) row.title = control.help;
  let sync: (value: unknown, params?: Record<string, unknown>, shared?: Record<string, unknown>) => void = () => {};

  switch (control.type) {
    case 'range':
      sync = rangeWidget(row, label, id, control, send, options);
      break;
    case 'select':
      sync = selectWidget(row, control, send);
      break;
    case 'period':
      sync = periodWidget(row, id, control, send);
      break;
    case 'toggle':
      sync = toggleWidget(row, label, id, control, send);
      break;
    case 'date':
      if (control.presets?.length) {
        sync = datePresets(row, id, control, send);
        break;
      }
    // falls through
    case 'color':
    case 'text': {
      if (control.type === 'text' && control.sources?.length) {
        sync = sourcePicker(row, label, id, control, send);
        break;
      }
      if (control.type === 'text' && (control.media?.length || control.columnsOf || control.serviceLayers || control.webMaps)) {
        row.classList.add('control-pick');
        sync = namePicker(row, label, id, control, send);
        break;
      }
      sync = plainField(row, label, id, control, send);
      break;
    }
    case 'action':
      actionWidget(row, control, act);
      break;
  }
  return { control, row, sync: withAvailability(control, row, sync) };
}

/**
 * Greys a control out while its layer says it has nothing to act on (#926): the layer publishes
 * `unavailable: { <control id>: "why" }`, and every surface shows the reason under the control
 * instead of a switch or slider that does nothing.
 */
function withAvailability(control: Control, row: HTMLElement, sync: Widget['sync']): Widget['sync'] {
  const why = el('p', 'control-why');
  why.hidden = true;
  row.append(why);
  return (value, params, shared) => {
    sync(value, params, shared);
    const reason = unavailableReason(control.id, shared);
    row.classList.toggle('is-unavailable', reason !== '');
    row.setAttribute('aria-disabled', String(reason !== ''));
    for (const part of row.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLButtonElement | HTMLTextAreaElement>('input, select, button, textarea')) part.disabled = reason !== '';
    why.hidden = reason === '';
    if (why.textContent !== reason) why.textContent = reason;
  };
}

/**
 * The controller's time strip (#829): a small chart of items on per hour, stacked by group, with
 * night shaded and the play head marked. A tap jumps there; Next start goes to the next item's
 * start after the play head.
 */
function timeStrip(control: Extract<Control, { type: 'range' }>, input: HTMLInputElement, send: (value: unknown) => void): { element: HTMLElement; next: HTMLElement; sync(bars: EventBars | null | undefined, value: number): void } {
  const element = el('div', 'control-strip');
  const canvas = el('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  element.append(canvas);
  const next = el('button', 'control-strip-next', t('Next start'));
  next.type = 'button';
  let bars: EventBars | null = null;
  let drawnBars: EventBars | null | undefined;
  let value = Number(input.value);
  const span = control.max - control.min;
  const share = () => (value - control.min) / span;
  // Its size comes from the ResizeObserver, and it redraws only when the bars or the marker's
  // pixel change: the play head moves many times a second and a layout read each time was dear (#919).
  let size = { width: 0, height: 0 };
  let drawn = '';
  const draw = () => {
    const scale = window.devicePixelRatio || 1;
    const w = Math.max(1, Math.round(size.width * scale));
    const h = Math.max(1, Math.round(size.height * scale));
    const key = `${w}x${h}|${Math.round(share() * w)}`;
    if (key === drawn && bars === drawnBars) return;
    drawn = key;
    drawnBars = bars;
    if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, { width: w, height: h });
    const pen = canvas.getContext('2d');
    if (!pen) return;
    pen.clearRect(0, 0, w, h);
    element.hidden = !bars || !bars.bins.length;
    next.hidden = !bars || !bars.starts.length;
    if (!bars || !bars.bins.length) return;
    pen.fillStyle = 'rgba(120, 140, 190, 0.14)';
    for (const [a, b] of bars.nights) pen.fillRect(a * w, 0, (b - a) * w, h);
    const most = Math.max(1, ...bars.bins.map((bin) => Object.values(bin.counts).reduce((x, y) => x + y, 0)));
    const width = w / bars.bins.length;
    for (const bin of bars.bins) {
      let y = h;
      for (const group of bars.groups) {
        const n = bin.counts[group.name] ?? 0;
        if (!n) continue;
        const bh = (n / most) * (h - 4 * scale);
        pen.fillStyle = group.colour;
        pen.fillRect(bin.at * w + width * 0.12, y - bh, Math.max(1, width * 0.76), bh);
        y -= bh;
      }
    }
    // The play head: a line through the strip with a round handle on top, big enough to grab.
    const x = share() * w;
    pen.fillStyle = 'rgba(255, 255, 255, 0.95)';
    pen.fillRect(x - 1.5 * scale, 0, 3 * scale, h);
    pen.beginPath();
    pen.arc(Math.min(w - 7 * scale, Math.max(7 * scale, x)), 7 * scale, 7 * scale, 0, Math.PI * 2);
    pen.fill();
  };
  // The strip is the scrubber (#917): press and drag along it; the play head follows the finger.
  let dragging = false;
  let lastSent = 0;
  const seek = (clientX: number, final: boolean) => {
    const rect = element.getBoundingClientRect();
    const at = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    value = control.min + at * span;
    input.value = String(value);
    const now = performance.now();
    if (final || now - lastSent > 80) {
      lastSent = now;
      send(Number(value.toFixed(2)));
    }
    draw();
  };
  element.addEventListener('pointerdown', (event) => {
    dragging = true;
    element.setPointerCapture(event.pointerId);
    element.classList.add('is-dragging');
    seek(event.clientX, false);
  });
  element.addEventListener('pointermove', (event) => {
    if (dragging) seek(event.clientX, false);
  });
  const release = (event: PointerEvent) => {
    if (!dragging) return;
    dragging = false;
    element.classList.remove('is-dragging');
    seek(event.clientX, true);
  };
  element.addEventListener('pointerup', release);
  element.addEventListener('pointercancel', release);
  next.addEventListener('click', () => {
    const after = bars?.starts.find((s) => s > share() + 0.0025);
    if (after === undefined) return;
    // A moment before the start, so the start itself plays.
    value = control.min + Math.max(0, after - 0.002) * span;
    input.value = String(value);
    send(Number(value.toFixed(2)));
    draw();
  });
  new ResizeObserver(([entry]) => {
    if (!entry) return;
    size = { width: entry.contentRect.width, height: entry.contentRect.height };
    draw();
  }).observe(element);
  return {
    element,
    next,
    sync(next, now) {
      if (next !== undefined) bars = next ?? null;
      if (Number.isFinite(now) && !dragging) value = now;
      draw();
    },
  };
}
