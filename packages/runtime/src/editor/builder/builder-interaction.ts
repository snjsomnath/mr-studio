/** The Interaction tab of the layer builder (#38, #542, from builder.ts): what a visitor can do with the layer. */
import { LOOK_DEFAULTS, profileColumns, columnCategories, columnNumbers } from '@mrstudio/sdk';
import type { Recipe, GeometryKind, RecipeBlock, RecipeData } from '@mrstudio/sdk';
import { el } from '../../controller/controls.ts';
import { dataUrl, loadData } from '../../shared/recipe-player.ts';
import { icon } from '../icons.ts';
import { KIND_ICON, field, niceStep, tidy, toggle, vectorDatasets } from './builder.ts';
import type { BuilderContext } from './builder.ts';

/** Draws the tab for the builder in `b`. */
export function buildInteractionTab(b: BuilderContext): HTMLElement[] {
  const { host, recipe, save, shapes, rasterField, show, rasterRanges } = b;
  // -- Interaction (#38): what a visitor can do with this layer. Everything here is plain recipe:
  // a `tap-info` interaction block, and controls with a `bind` the player reads.
  const interactionTab = (): HTMLElement[] => {
    const nodes: HTMLElement[] = [el('p', 'lb-lead', 'What a visitor can do with this layer. It all shows on the controller, beside the table; the map itself stays free of words.')];
    if (recipe.look!.length === 0) nodes.push(el('p', 'ed-empty', 'Give the layer a look first.'));
    for (const block of recipe.look!) nodes.push(interactionCard(block));
    recipe.interaction ??= [];
    return nodes;
  };

  /** Controls of this layer that this look owns, by what they do. */
  const controlsOf = (block: RecipeBlock, stage: 'filter' | 'look') => (recipe.controls ??= []).filter((c) => (c.bind ?? '').startsWith(`${stage}.${block.id}.`));
  const dropControls = (keep: (c: NonNullable<Recipe['controls']>[number]) => boolean) => {
    recipe.controls = (recipe.controls ?? []).filter(keep);
    if (recipe.controls.length === 0) delete recipe.controls;
  };

  const interactionCard = (block: RecipeBlock): HTMLElement => {
    const card = el('div', 'lb-card lb-interaction');
    const data = recipe.data!.find((d) => d.id === block.data);
    const head = el('header', 'lb-card-head');
    head.append(icon(KIND_ICON[block.block as GeometryKind] ?? 'layers', 16), el('strong', undefined, data?.dataset ?? data?.path ?? block.id));
    const content = el('div', 'lb-card-body');
    content.append(el('p', 'lb-hint', 'Reading the data…'));
    card.append(head, content);
    if (block.block === 'raster') {
      // A raster has no features to tap or filter; visitors move its cuts (#601).
      content.replaceChildren(...changePart(block));
      return card;
    }
    void shapes(block).then((s) => {
      const kind = block.block as GeometryKind;
      const rows = s ? (kind === 'points' ? s.spots : kind === 'lines' ? s.paths : s.areas).map((x) => x.properties as Record<string, unknown>) : [];
      const columns = profileColumns(rows);
      content.replaceChildren(...tapPart(block, data, columns), ...onlyPart(block, columns, rows), ...changePart(block));
    });
    return card;
  };

  // Tap to read: a tap on a feature picks it, and the controller shows its name and facts.
  const tapPart = (block: RecipeBlock, data: RecipeData | undefined, columns: { name: string; kind: 'number' | 'category' }[]): HTMLElement[] => {
    const nodes: HTMLElement[] = [el('h4', undefined, 'Tap to read')];
    if (!data?.dataset) {
      nodes.push(el('p', 'lb-hint', 'Only a dataset of the table can be tapped. Bring this file in with Add data to use it.'));
      return nodes;
    }
    const tapId = `${block.id}-tap`;
    let tap = recipe.interaction!.find((b) => b.block === 'tap-info' && b.data === block.data);
    const body = el('div', 'lb-tap');
    const draw = () => {
      body.replaceChildren();
      if (!tap) return;
      const props = (tap.props ??= {});
      const label = el('select');
      label.append(Object.assign(el('option'), { value: '', textContent: 'Its number in the file' }));
      for (const c of columns) label.append(Object.assign(el('option'), { value: c.name, textContent: c.name, selected: c.name === props.label }));
      label.addEventListener('change', () => {
        if (label.value) props.label = label.value;
        else delete props.label;
        save();
      });
      const called = el('input');
      called.type = 'text';
      called.placeholder = 'Item';
      called.value = String(props.name ?? '');
      called.addEventListener('change', () => {
        if (called.value.trim()) props.name = called.value.trim();
        else delete props.name;
        save();
      });
      const facts = el('div', 'lb-facts');
      // A fact is a column, or a column with its own words (#410): { column, label, unit, scale }.
      type Fact = { column: string; label?: string; unit?: string; scale?: number; compare?: boolean };
      const given = new Map<string, Fact>(
        (Array.isArray(props.facts) ? (props.facts as (string | Fact)[]) : []).map((f) => (typeof f === 'string' ? [f, { column: f }] : [f.column, f])),
      );
      const tidy = (name: string) => name.replace(/[-_]+/g, ' ').replace(/^./, (c) => c.toUpperCase());
      const words = el('div', 'lb-fact-words');
      const store = () => {
        // Kept in the data's column order, at most eight: the controller is read from across the room.
        props.facts = columns
          .map((x) => given.get(x.name))
          .filter((f): f is Fact => Boolean(f))
          .slice(0, 8)
          .map((f) => (f.label || f.unit || f.scale || f.compare ? Object.fromEntries(Object.entries(f).filter(([, v]) => v !== undefined && v !== '' && v !== false)) : f.column));
        save();
      };
      const drawWords = () => {
        const rows = columns.filter((c) => given.has(c.name)).slice(0, 8);
        words.hidden = rows.length === 0;
        words.replaceChildren(
          ...(rows.length ? [el('span', 'lb-field-label', 'How each fact reads')] : []),
          ...rows.map((c) => {
            const fact = given.get(c.name)!;
            const row = el('div', 'lb-fact-word');
            row.title = c.name;
            const name = el('input');
            Object.assign(name, { type: 'text', value: fact.label ?? '', placeholder: tidy(c.name), maxLength: 24 });
            name.setAttribute('aria-label', `Name for ${c.name}`);
            name.addEventListener('change', () => {
              fact.label = name.value.trim() || undefined;
              store();
            });
            const unit = el('input');
            Object.assign(unit, { type: 'text', value: fact.unit ?? '', placeholder: 'unit', maxLength: 8 });
            unit.setAttribute('aria-label', `Unit for ${c.name}`);
            unit.addEventListener('change', () => {
              fact.unit = unit.value.trim() || undefined;
              store();
            });
            // A share stored as 0 to 1 reads as a percentage.
            const percent = el('label', 'lb-fact');
            const box = el('input');
            Object.assign(box, { type: 'checkbox', checked: fact.scale === 100 });
            box.addEventListener('change', () => {
              fact.scale = box.checked ? 100 : undefined;
              if (box.checked && !fact.unit) fact.unit = unit.value = '%';
              store();
            });
            percent.append(box, el('span', undefined, '×100'));
            row.append(el('span', 'lb-fact-column', c.name), name, unit, percent);
            // A number can be set against the rest (#1045): a strip on the card, lowest to highest.
            if (c.kind === 'number') {
              const against = el('label', 'lb-fact');
              against.title = 'Shows where this one sits among all of them, on a strip';
              const tick = el('input');
              Object.assign(tick, { type: 'checkbox', checked: Boolean(fact.compare) });
              tick.addEventListener('change', () => {
                fact.compare = tick.checked || undefined;
                store();
              });
              against.append(tick, el('span', undefined, 'Compare'));
              row.append(against);
            }
            return row;
          }),
        );
      };
      for (const c of columns) {
        const row = el('label', 'lb-fact');
        const box = el('input');
        box.type = 'checkbox';
        box.checked = given.has(c.name);
        box.addEventListener('change', () => {
          if (box.checked) given.set(c.name, { column: c.name });
          else given.delete(c.name);
          store();
          drawWords();
        });
        row.append(box, el('span', undefined, c.name));
        facts.append(row);
      }
      drawWords();
      // The headline (#1045): one column read big on the card, in the colour it has on the table.
      const headline = el('select');
      headline.append(Object.assign(el('option'), { value: '', textContent: 'None' }));
      const shownBig = (props.headline as { column?: string } | undefined)?.column;
      for (const c of columns) headline.append(Object.assign(el('option'), { value: c.name, textContent: c.name, selected: c.name === shownBig }));
      headline.addEventListener('change', () => {
        if (headline.value) props.headline = { ...(props.headline as object | undefined), column: headline.value };
        else delete props.headline;
        save();
      });
      body.append(
        field('Its name', label),
        field('One is called', called),
        field('Read big, in its colour', headline),
        el('span', 'lb-field-label', 'Facts on the controller'),
        columns.length ? facts : el('p', 'lb-hint', 'This data has no columns to show.'),
        words,
        ...logPart(props, data, columns),
      );
    };
    const switchRow = el('label', 'lb-fact lb-switch-row');
    nodes.push(switchRow, body);
    switchRow.append(
      toggle(Boolean(tap), (on) => {
        recipe.interaction = recipe.interaction!.filter((b) => b !== tap);
        tap = undefined;
        if (on) {
          const name = columns.find((c) => /^(name|namn|title|label)$/i.test(c.name))?.name;
          // What the table colours it by reads big; the facts skip ids and bookkeeping (#1074:
          // the certificates file showed fid, objektidentitet… instead of its energy class).
          const coloured = colouredBy(block, columns);
          const facts = [...(coloured ? [coloured] : []), ...columns.map((c) => c.name).filter((c) => c !== name && c !== coloured && !BOOKKEEPING.test(c))].slice(0, 4);
          tap = { id: tapId, block: 'tap-info', data: block.data, on: block.id, props: { ...(name ? { label: name } : {}), ...(coloured ? { headline: { column: coloured } } : {}), facts } };
          recipe.interaction!.push(tap);
        }
        if (recipe.interaction!.length === 0) delete recipe.interaction;
        draw();
        save();
      }, 'A tap on one shows it on the controller'),
      el('span', undefined, 'A tap on one shows it on the controller'),
    );
    draw();
    return nodes;
  };

  // A log under each one (#602): a well's or a borehole's layers from another dataset, drawn as a
  // column on the controller. The rows are matched to the tapped one by a shared column.
  type LogProps = { data: string; key: string; from: string; to: string; material: string; note?: string; title?: string };
  const logPart = (props: Record<string, unknown>, tapped: RecipeData, columns: { name: string; kind: 'number' | 'category' }[]): HTMLElement[] => {
    const box = el('div', 'lb-log');
    const vectors = vectorDatasets(host.store)
      .map((d) => d.name)
      .filter((name) => name !== tapped.dataset);
    const source = el('select');
    source.append(Object.assign(el('option'), { value: '', textContent: 'No log' }));
    const current = props.log as LogProps | undefined;
    const currentSet = current ? recipe.data!.find((d) => d.id === current.data)?.dataset : undefined;
    for (const name of vectors) source.append(Object.assign(el('option'), { value: name, textContent: name, selected: name === currentSet }));
    const columnsBox = el('div', 'lb-log-columns');
    const pick = (label: string, options: string[], value: string | undefined, change: (v: string) => void, none?: string) => {
      const select = el('select');
      if (none !== undefined) select.append(Object.assign(el('option'), { value: '', textContent: none }));
      for (const o of options) select.append(Object.assign(el('option'), { value: o, textContent: o, selected: o === value }));
      select.addEventListener('change', () => change(select.value));
      return field(label, select);
    };
    const drawColumns = async () => {
      columnsBox.replaceChildren();
      const log = props.log as LogProps | undefined;
      const entry = log && recipe.data!.find((d) => d.id === log.data);
      const url = entry && dataUrl(entry, host.store.state.site);
      if (!log || !url) return;
      columnsBox.append(el('p', 'lb-hint', 'Reading the log…'));
      const rows = await loadData(url)
        .then((c) => c.features.map((f) => (f.properties ?? {}) as Record<string, unknown>))
        .catch(() => []);
      const theirs = profileColumns(rows);
      const numbers = theirs.filter((c) => c.kind === 'number').map((c) => c.name);
      const all = theirs.map((c) => c.name);
      const set = (key: keyof LogProps) => (v: string) => {
        if (v) (log as Record<string, string>)[key] = v;
        else delete (log as Record<string, string>)[key];
        save();
      };
      const matched = new Set(rows.map((r) => String(r[log.key] ?? ''))).size;
      columnsBox.replaceChildren(
        pick('Matched by its', columns.map((c) => c.name), typeof props.key === 'string' ? props.key : undefined, (v) => {
          if (v) props.key = v;
          else delete props.key;
          save();
        }, 'Its number in the file'),
        pick('… and the log’s', all, log.key, set('key')),
        pick('Layer top (depth)', numbers, log.from, set('from')),
        pick('Layer bottom (depth)', numbers, log.to, set('to')),
        pick('What the layer is', all, log.material, set('material')),
        pick('Remarks', all, log.note, set('note'), 'None'),
        el('p', 'lb-hint', `${rows.length} layers for ${matched} places. Each picked one shows its layers from the top down, coloured by what they are: clay, sand, rock.`),
      );
    };
    source.addEventListener('change', () => {
      const name = source.value;
      const old = props.log as LogProps | undefined;
      // The log's data entry is the layer's own, so it goes with the log.
      if (old) recipe.data = recipe.data!.filter((d) => d.id !== old.data || recipe.look!.some((b) => b.data === d.id));
      delete props.log;
      if (name) {
        let entry = recipe.data!.find((d) => d.dataset === name);
        if (!entry) {
          entry = { id: `log-${name}`.replace(/[^a-z0-9-]+/gi, '-').toLowerCase(), dataset: name };
          recipe.data!.push(entry);
        }
        const entryId = entry.id;
        void loadData(dataUrl(entry, host.store.state.site) ?? '')
          .then((c) => profileColumns(c.features.map((f) => (f.properties ?? {}) as Record<string, unknown>)))
          .catch(() => [] as { name: string; kind: 'number' | 'category' }[])
          .then((theirs) => {
            const names = theirs.map((c) => c.name);
            const numbers = theirs.filter((c) => c.kind === 'number').map((c) => c.name);
            const words = theirs.filter((c) => c.kind === 'category').map((c) => c.name);
            // A first guess: the column both share, then top/bottom and material by their names.
            const shared = columns.find((c) => names.includes(c.name))?.name ?? names[0] ?? '';
            const find = (list: string[], pattern: RegExp, fallback = 0) => list.find((n) => pattern.test(n)) ?? list[fallback] ?? '';
            props.log = {
              data: entryId,
              key: shared,
              from: find(numbers, /fr[åa]n|from|top|start|upper/i),
              to: find(numbers, /till|^to|bottom|bot|end|lower/i, 1),
              material: find(words, /jord|berg|material|soil|rock|lith|type/i),
            } satisfies LogProps;
            if (shared && columns.some((c) => c.name === shared)) props.key = shared;
            save();
            void drawColumns();
          });
        return;
      }
      save();
      void drawColumns();
    });
    void drawColumns();
    box.append(field('A log of layers under each one', source), columnsBox);
    return [el('span', 'lb-field-label', 'Layers underneath'), box];
  };

  // Show only: one control on the controller that keeps the features of a category, or at least a value.
  const onlyPart = (block: RecipeBlock, columns: { name: string; kind: 'number' | 'category'; distinct: number }[], rows: readonly Record<string, unknown>[]): HTMLElement[] => {
    const nodes: HTMLElement[] = [el('h4', undefined, 'Show only…')];
    const current = controlsOf(block, 'filter')[0];
    const column = current?.bind?.split('.').slice(2).join('.') ?? '';
    const select = el('select');
    select.append(Object.assign(el('option'), { value: '', textContent: 'Everything, always' }));
    for (const c of columns) {
      if (c.kind === 'category' && c.distinct > 12) continue;
      select.append(Object.assign(el('option'), { value: c.name, textContent: c.kind === 'number' ? `${c.name}: at least…` : `${c.name}: one at a time`, selected: c.name === column }));
    }
    const words = el('input');
    words.type = 'text';
    words.value = current?.label ?? '';
    words.placeholder = 'Show';
    const hint = el('p', 'lb-hint');
    const make = () => {
      dropControls((c) => !(c.bind ?? '').startsWith(`filter.${block.id}.`));
      const name = select.value;
      const c = columns.find((x) => x.name === name);
      if (!c) {
        hint.textContent = 'Visitors see every feature.';
        save();
        return;
      }
      const id = `${block.id}-only`;
      const bind = `filter.${block.id}.${name}`;
      if (c.kind === 'number') {
        const values = columnNumbers(rows, name);
        const min = Math.min(...values);
        const max = Math.max(...values);
        const span = max - min || 1;
        const step = Number((10 ** Math.floor(Math.log10(span / 20))).toPrecision(1));
        (recipe.controls ??= []).push({ id, type: 'range', label: words.value.trim() || `${tidy(name)} at least`, min, max: max > min ? max : min + 1, step, default: min, bind } as never);
        hint.textContent = `A slider on the controller. Only features with ${name} at or above it stay on the table.`;
      } else {
        const values = columnCategories(rows, name).slice(0, 12);
        (recipe.controls ??= []).push({
          id,
          type: 'select',
          label: words.value.trim() || 'Show',
          options: [{ value: '', label: 'All' }, ...values.map((v) => ({ value: v, label: v }))],
          default: '',
          tier: 'primary',
          bind,
        } as never);
        hint.textContent = `Buttons on the controller: All, then each ${name}. A press shows only that one; a presentation can step through them.`;
      }
      save();
    };
    select.addEventListener('change', make);
    words.addEventListener('change', () => {
      const control = controlsOf(block, 'filter')[0];
      if (!control) return;
      control.label = words.value.trim() || (control.type === 'range' ? `${tidy(column)} at least` : 'Show');
      save();
    });
    hint.textContent = current ? (current.type === 'range' ? `A slider on the controller. Only features with ${column} at or above it stay on the table.` : `Buttons on the controller: All, then each ${column}.`) : 'Visitors see every feature.';
    nodes.push(field('By', select), field('Its words', words), hint);
    return nodes;
  };

  // Sliders for the look: size, glow and how solid, each a control bound to the look's prop.
  const LIVE: Record<GeometryKind, [string, string, number, number, number, string][]> = {
    points: [
      ['radius_mm', 'Size', 1, 12, 0.5, 'mm'],
      ['glow', 'Glow', 0, 1, 0.05, ''],
      ['opacity', 'Strength', 0.1, 1, 0.05, ''],
    ],
    lines: [
      ['width_mm', 'Width', 0.3, 6, 0.1, 'mm'],
      ['glow', 'Glow', 0, 1, 0.05, ''],
      ['opacity', 'Strength', 0.1, 1, 0.05, ''],
    ],
    fill: [
      ['opacity', 'Strength', 0.05, 1, 0.05, ''],
      ['edge_glow', 'Edge glow', 0, 1, 0.05, ''],
    ],
    // Rasters (#601): the cut's range is the data's own, filled in from the raster below.
    raster: [
      ['hide_below', 'Dig', 0, 0, 0, ''],
      ['hide_above', 'Cut from above', 0, 0, 0, ''],
      ['opacity', 'Strength', 0.05, 1, 0.05, ''],
    ],
  };
  const changePart = (block: RecipeBlock): HTMLElement[] => {
    const kind = block.block as GeometryKind;
    const nodes: HTMLElement[] = [el('h4', undefined, 'Visitors can change')];
    const list = el('div', 'lb-facts');
    let rows = LIVE[kind] ?? [];
    if (kind === 'raster') {
      // A cut moves over the raster's own values: wait for them, then draw the rows.
      const range = rasterRanges.get(block.id);
      if (!range) {
        void rasterField(block).then((f) => {
          rasterRanges.set(block.id, f ? [f.min, f.max] : [0, 100]);
          show('interaction');
        });
        return nodes;
      }
      const [lo, hi] = range;
      const unit = String(block.props?.unit ?? '');
      rows = rows.map(([prop, label, min, max, step, u]) => (prop.startsWith('hide_') ? [prop, label, lo, hi, niceStep(hi - lo), unit] : [prop, label, min, max, step, u]));
    }
    for (const [prop, label, min, max, step, unit] of rows) {
      const bind = `look.${block.id}.${prop}`;
      const row = el('label', 'lb-fact');
      const box = el('input');
      box.type = 'checkbox';
      box.checked = (recipe.controls ?? []).some((c) => c.bind === bind);
      box.addEventListener('change', () => {
        dropControls((c) => c.bind !== bind);
        if (box.checked) {
          const raw = block.props?.[prop] ?? (LOOK_DEFAULTS[kind] as Record<string, unknown>)[prop];
          const now = raw === null || raw === undefined ? (prop === 'hide_above' ? max : min) : Number(raw);
          const value = Math.min(max, Math.max(min, Number.isFinite(now) ? now : min));
          (recipe.controls ??= []).push({ id: `${block.id}-${prop.replace(/_/g, '-')}`, type: 'range', label, min, max, step, default: value, ...(unit ? { unit } : {}), bind } as never);
        }
        save();
      });
      row.append(box, el('span', undefined, label));
      list.append(row);
    }
    nodes.push(list, el('p', 'lb-hint', 'Each becomes a slider in the centre of the controller while this layer is open. It starts where the look is now.'));
    return nodes;
  };

  return interactionTab();
}

/** Columns that only keep the data's books: ids, versions, dates of record, survey quality. */
const BOOKKEEPING = /(^|[_\s-])(f?id|gid|uuid|guid|key|ref|nr|no|objectid)($|[_\s-])|identitet|version|giltig|sakerhet|säkerhet|insamling|formular|^objekttyp(nr)?$|^ursprunglig/i;

/** The column a look colours its features by ("By data"), if it is one of these. */
function colouredBy(block: RecipeBlock, columns: { name: string }[]): string | undefined {
  for (const value of Object.values(block.props ?? {})) {
    const by = value && typeof value === 'object' && 'by' in value ? (value as { by?: unknown }).by : undefined;
    if (typeof by === 'string' && columns.some((c) => c.name === by)) return by;
  }
  return undefined;
}
