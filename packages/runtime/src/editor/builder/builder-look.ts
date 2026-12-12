/** The Look tab of the layer builder (#542, from builder.ts): a card per look, with its colour, size, shape and legend. */
import { CATEGORY_SCHEMES, STYLED_PROPS, guessDataKind, looksFor, profileColumns, ICONS, isIconFile, POINT_SHAPES, columnCategories, columnNumbers, paintBreaks, schemeFor, paintScale, rasterSample, rankColumns, namesRows } from '@mrstudio/sdk';
import type { DataClues, GeometryKind, LookPreset, Paint, Recipe, RecipeBlock, Size } from '@mrstudio/sdk';
import { el } from '../../controller/controls.ts';
import { mediaItems } from '../../shared/media.ts';
import { addDrawingButton } from './drawing-add.ts';
import { icon } from '../icons.ts';
import { middleInput, stopsInput } from '../number-inputs.ts';
import { KIND_ICON, KIND_LABEL, SHAPE_LABEL, SHAPE_SVG, button, colourPicker, field, formatValue, lookBlock, niceStep, round3, segmented, slider, swatches, toggle } from './builder.ts';
import { lookGallery, styleLine } from './look-gallery.ts';
import type { BuilderContext } from './builder.ts';

/** Draws the tab for the builder in `b`. */
export function buildLookTab(b: BuilderContext): HTMLElement[] {
  const { recipe, palette, save, shapes, rasterField, legendBox, drawLegend, show, host, id } = b;
  /** The look block with `preset` in place of its look, and the motion that look brings in place of its own. */
  const withLook = (target: Recipe, block: RecipeBlock, preset: LookPreset, columns: { name: string; kind: 'number' | 'category' }[]): void => {
    const made = lookBlock(preset, block.id, block.data ?? '', columns);
    const own = target.look!.find((l) => l.id === block.id)!;
    own.block = preset.block;
    own.props = made.look.props;
    target.motion = (target.motion ?? []).filter((m) => m.on !== block.id);
    if (made.motion) target.motion.push(made.motion);
  };
  /** What the data says about itself, for the looks that fit it. */
  const cluesOf = (block: RecipeBlock, columns: { name: string; kind: 'number' | 'category' }[], range?: [number, number]): DataClues => {
    const data = recipe.data!.find((d) => d.id === block.data);
    const name = [data?.dataset ?? '', data?.path ?? '', recipe.name ?? ''].join(' ');
    return { name, block: block.block as GeometryKind, columns, ...(range ? { range } : {}), ...(block.props?.unit ? { unit: String(block.props.unit) } : {}) };
  };
  // -- Look
  const lookTab = (): HTMLElement[] => {
    const nodes: HTMLElement[] = [];
    if (recipe.look!.length === 0) nodes.push(el('p', 'ed-empty', 'No data yet. Choose a dataset under Data.'));
    for (const block of recipe.look!) nodes.push(lookCard(block));
    nodes.push(el('h4', undefined, 'Legend on the controller'), legendBox);
    drawLegend();
    return nodes;
  };

  const lookCard = (block: RecipeBlock): HTMLElement => {
    const card = el('div', 'lb-card');
    const props = (block.props ??= {});
    const data = recipe.data!.find((d) => d.id === block.data);
    const head = el('header', 'lb-card-head');
    head.append(icon(KIND_ICON[block.block as GeometryKind] ?? 'layers', 16), el('strong', undefined, data?.dataset ?? data?.path ?? block.id));
    const kindRow = el('div', 'lb-kinds');
    const content = el('div', 'lb-card-body');
    card.append(head, kindRow, content);
    if (block.block === 'raster') {
      // A raster's one column is its value; a sample of the cells gives classes and the histogram.
      void rasterField(block).then((f) => {
        const rows = f ? rasterSample(f, 3000).map((value) => ({ value })) : [];
        content.replaceChildren(...lookFields(block, props, [{ name: 'value', kind: 'number' }], rows, f ? [f.min, f.max] : undefined));
      });
      return card;
    }
    void shapes(block).then((s) => {
      // L1: only the looks the data has geometry for.
      const kinds: GeometryKind[] = s ? (['points', 'lines', 'fill'] as const).filter((k) => (k === 'points' ? s.spots : k === 'lines' ? s.paths : s.areas).length > 0) : [block.block as GeometryKind];
      if (kinds.length > 1) {
        kindRow.append(
          segmented(kinds.map((k) => [k, KIND_LABEL[k]] as const), block.block as GeometryKind, (k) => {
            // Drawn as another geometry: the first look for that geometry and this kind of data.
            const rowsOf = s ? (k === 'points' ? s.spots : k === 'lines' ? s.paths : s.areas).map((x) => x.properties) : [];
            const columns = profileColumns(rowsOf);
            const clues = { ...cluesOf(block, columns), block: k };
            withLook(recipe, block, looksFor(k, guessDataKind(clues)).fits[0] ?? looksFor(k).fits[0]!, columns);
            save();
            show('look');
          }, 'Draw as'),
        );
      }
      const rows = s ? (block.block === 'points' ? s.spots : block.block === 'lines' ? s.paths : s.areas).map((x) => x.properties) : [];
      content.replaceChildren(...lookFields(block, props, profileColumns(rows), rows));
    });
    return card;
  };

  const lookFields = (block: RecipeBlock, props: Record<string, any>, columns: { name: string; kind: 'number' | 'category' }[], rows: readonly Record<string, unknown>[] = [], range?: [number, number]): HTMLElement[] => {
    const kind = block.block as GeometryKind;
    // A style prop changed by hand: the look is drawn exactly as set from now on (Design › Table styles).
    const set = (key: string, value: unknown) => {
      props[key] = value;
      if (STYLED_PROPS.includes(key) && props.own_style !== true) {
        props.own_style = true;
        status.replaceWith((status = drawStatus()));
      }
      save();
    };
    const drawStatus = () =>
      styleLine(block, palette(), rows, () => {
        delete props.own_style;
        save();
        show('look');
      });
    let status = drawStatus();
    // Another table style picked: the line names the new one (and stops listening once the pane is gone).
    const stop = host.store.onCatalog((layer) => {
      if (!status.isConnected) return stop();
      if (layer === '' && !host.store.previewing) status.replaceWith((status = drawStatus()));
    });
    const nodes: HTMLElement[] = [];
    const typed = columns.map((c) => ({ name: c.name, kind: c.kind }));
    // The Look gallery: hover shows a look on the map at once (this page only), a click keeps it.
    nodes.push(
      lookGallery({
        block,
        clues: cluesOf(block, typed, range),
        columns: typed,
        palette: palette(),
        preview: (preset) => {
          if (!preset) return host.store.previewRecipe(id, null);
          const tried = structuredClone(recipe);
          withLook(tried, block, preset, typed);
          host.store.previewRecipe(id, tried);
        },
        pick: (preset) => {
          withLook(recipe, block, preset, typed);
          host.store.previewRecipe(id, structuredClone(recipe));
          save();
          show('look');
        },
      }),
      status,
    );
    nodes.push(paintField('Colour', props.color as Paint, (paint) => set('color', paint), columns, rows));
    if (kind === 'points') {
      // The mark (#95): a plain shape, or a pictogram on a dark disc.
      const iconRow = el('div', 'lb-sub');
      const drawIcons = () => {
        iconRow.hidden = props.shape !== 'icon';
        const builtIn = Object.entries(ICONS).map(([name, i]) => ({ value: name, title: i.label, svg: `<path d="${i.path}" fill-rule="evenodd"/>` }));
        const pick = (own: { value: string; title: string; img: string }[]) =>
          iconRow.replaceChildren(field('Pictogram', swatches([...builtIn, ...own], props.icon ?? 'star', (v) => set('icon', v), 'Pictogram')));
        pick([]);
        // The table's own pictograms (#674): SVG files in an icons folder, beside the built-in ones.
        void mediaItems().then((items) => {
          const own = items
            .filter((item) => item.kind === 'drawing' && !item.missing && /(^|\/)icons\/[^/]+\.svg$/i.test(item.path) && isIconFile(item.path))
            .map((item) => ({ value: item.path, title: item.path.split('/').pop()!.replace(/\.svg$/i, ''), img: `/site/${item.path.split('/').map(encodeURIComponent).join('/')}` }));
          if (own.length && !iconRow.hidden) pick(own);
        });
      };
      drawIcons();
      const marks = swatches(POINT_SHAPES.map((name) => ({ value: name, title: SHAPE_LABEL[name]!, svg: SHAPE_SVG[name]! })), props.shape ?? 'circle', (v) => {
        set('shape', v);
        drawIcons();
      }, 'Mark');
      // A pictogram of the table's own (#763): checked, kept in data/media/icons/ and picked.
      const refused = el('p', 'lb-hint lb-refused');
      refused.hidden = true;
      const plus = addDrawingButton(true, 'Add a pictogram from an SVG file', refused, (path) => {
        props.shape = 'icon';
        props.icon = path;
        save();
        for (const b of marks.querySelectorAll('.lb-swatch')) b.setAttribute('aria-pressed', String(b.getAttribute('aria-label') === SHAPE_LABEL.icon));
        drawIcons();
      });
      plus.classList.add('lb-swatch');
      marks.append(plus);
      nodes.push(field('Mark', marks), refused, iconRow);
      nodes.push(sizeField('Radius', props.radius_mm as Size, 1, 12, 0.5, (v) => set('radius_mm', v), columns));
      nodes.push(field('Glow', slider(props.glow ?? 0, 0, 1, 0.05, '', (v) => set('glow', v))));
      nodes.push(field('White centre', toggle(Boolean(props.core), (v) => set('core', v), 'White centre')));
      // Points on at one time at one spot move apart, with an arrow back to the spot (#827).
      nodes.push(field('Space out at one spot', toggle(Boolean(props.spread), (v) => set('spread', v), 'Space out points at one spot')));
      // A direction (#982): a soft wedge along a bearing column, as wide and long as fixed or by columns.
      const dirRows = el('div', 'lb-sub');
      const bearing = el('select');
      bearing.setAttribute('aria-label', 'Direction from');
      bearing.append(Object.assign(el('option'), { value: '', textContent: 'None' }));
      const allColumns = [...new Set(rows.flatMap((r) => Object.keys(r ?? {})))];
      for (const c of allColumns) bearing.append(Object.assign(el('option'), { value: c, textContent: c, selected: c === props.direction }));
      const byOrFixed = (label: string, key: 'direction_width' | 'direction_reach_m', min: number, max: number, step: number, unit: string, fallback: number) => {
        const box = el('div', 'lb-inline');
        const from = el('select');
        from.setAttribute('aria-label', `${label} from`);
        from.append(Object.assign(el('option'), { value: '', textContent: 'Fixed' }));
        for (const c of columns.filter((c) => c.kind === 'number')) from.append(Object.assign(el('option'), { value: c.name, textContent: `Column: ${c.name}`, selected: c.name === props[key] }));
        const fixed = slider(typeof props[key] === 'number' ? props[key] : fallback, min, max, step, unit, (v) => set(key, v));
        const showFixed = () => (fixed.style.display = typeof props[key] === 'string' ? 'none' : '');
        from.addEventListener('change', () => {
          set(key, from.value || fallback);
          showFixed();
        });
        showFixed();
        box.append(from, fixed);
        return field(label, box);
      };
      const drawDirection = () => {
        dirRows.hidden = !props.direction;
        dirRows.replaceChildren(
          ...(props.direction ? [byOrFixed('Width', 'direction_width', 2, 180, 1, '°', 30), byOrFixed('Reach', 'direction_reach_m', 5, 1000, 5, ' m', 80), el('p', 'lb-hint', 'A bearing is degrees clockwise from north. A list such as 30,150,270 gives a wedge for each: a mast with three sectors.')] : []),
        );
      };
      bearing.addEventListener('change', () => {
        set('direction', bearing.value || null);
        drawDirection();
      });
      drawDirection();
      nodes.push(field('Direction', bearing), el('p', 'lb-hint', 'A soft wedge from each point along a bearing: an antenna beam, a loudspeaker, a camera, a view.'), dirRows);
      // Points just off the table show at its edge, pointing their way (#834).
      nodes.push(field('Nearby, off the table', slider(props.edge_m ?? 0, 0, 2000, 50, ' m', (v) => set('edge_m', v))), el('p', 'lb-hint', 'Points this close to the table show at its edge with a chevron pointing their way. 0 leaves them off.'));
      nodes.push(field('Outline', colourPicker(props.stroke ?? null, palette, (v) => set('stroke', v), { allowNone: true, label: 'Outline colour' })));
      const label = el('select');
      label.append(Object.assign(el('option'), { value: '', textContent: 'None' }));
      for (const c of columns) label.append(Object.assign(el('option'), { value: c.name, textContent: c.name, selected: c.name === props.label }));
      label.addEventListener('change', () => set('label', label.value || null));
      nodes.push(field('Place name', label), el('p', 'lb-hint', 'Only for place names, a few words each: the map stays almost free of text.'));
    } else if (kind === 'lines') {
      nodes.push(sizeField('Width', props.width_mm as Size, 0.5, 8, 0.25, (v) => set('width_mm', v), columns));
      nodes.push(field('Glow', slider(props.glow ?? 0, 0, 1, 0.05, '', (v) => set('glow', v))));
      nodes.push(field('Dark casing', toggle(Boolean(props.casing), (v) => set('casing', v), 'Dark casing')));
      const dashDetail = el('div', 'lb-sub');
      const drawDash = () => {
        dashDetail.hidden = props.dash !== 'dashed';
        dashDetail.replaceChildren(field('Dash', slider(props.dash_mm ?? 6, 1, 20, 0.5, ' mm', (v) => set('dash_mm', v))), field('Gap', slider(props.gap_mm ?? 4, 1, 20, 0.5, ' mm', (v) => set('gap_mm', v))));
      };
      drawDash();
      nodes.push(field('Line', segmented([['solid', 'Solid'], ['dashed', 'Dashed'], ['dotted', 'Dotted']] as const, props.dash ?? 'solid', (v) => {
        set('dash', v);
        drawDash();
      }, 'Line')), dashDetail);
      // Arrows (#95): which way a route or a flow goes, without a word on the map.
      const arrowDetail = el('div', 'lb-sub');
      const drawArrows = () => {
        arrowDetail.hidden = (props.arrows ?? 'none') === 'none';
        const rows = [field('Arrow size', slider(props.arrow_mm ?? 4, 2, 12, 0.5, ' mm', (v) => set('arrow_mm', v)))];
        if (props.arrows === 'along') rows.push(field('Every', slider(props.arrow_gap_mm ?? 40, 10, 200, 5, ' mm', (v) => set('arrow_gap_mm', v))));
        arrowDetail.replaceChildren(...rows);
      };
      drawArrows();
      nodes.push(field('Arrows', segmented([['none', 'None'], ['end', 'At the end'], ['along', 'Along']] as const, props.arrows ?? 'none', (v) => {
        set('arrows', v);
        drawArrows();
      }, 'Arrows')), arrowDetail);
    } else if (kind === 'raster') {
      // Cut-offs (#601): cells past them are cleared and what lies below shows through.
      const [lo, hi] = range ?? [0, 100];
      const step = niceStep(hi - lo);
      const cut = (key: 'hide_below' | 'hide_above', label: string, start: number) => {
        const on = props[key] !== null && props[key] !== undefined;
        const detail = el('div', 'lb-sub');
        const draw = () => {
          const has = props[key] !== null && props[key] !== undefined;
          detail.hidden = !has;
          if (has) detail.replaceChildren(field('At', slider(Number(props[key]), lo, hi, step, props.unit ? ` ${props.unit}` : '', (v) => set(key, v))));
        };
        draw();
        return [
          field(label, toggle(on, (v) => {
            props[key] = v ? start : null;
            save();
            draw();
          }, label)),
          detail,
        ];
      };
      const unit = el('input');
      Object.assign(unit, { type: 'text', maxLength: 8, value: props.unit ?? '', placeholder: 'm, dB, °C' });
      unit.addEventListener('change', () => set('unit', unit.value.trim()));
      nodes.push(field('Unit', unit));
      nodes.push(...cut('hide_below', 'Hide what is below', lo), ...cut('hide_above', 'Hide what is above', hi));
      nodes.push(field('Glow along the cut', slider(props.edge_glow ?? 0, 0, 1, 0.05, '', (v) => set('edge_glow', v))));
      nodes.push(field('Glow colour', colourPicker(props.edge_color ?? '@focus', palette, (v) => set('edge_color', v ?? '@focus'), { label: 'Glow colour' })));
      nodes.push(el('p', 'lb-hint', `Values on this table run from ${formatValue(lo)} to ${formatValue(hi)}${props.unit ? ` ${props.unit}` : ''}. Let visitors move a cut under Interaction, such as Dig on soil depth: the ground clears where it is shallower and the layers below show through.`));
    } else {
      nodes.push(field('Fill', segmented([['flat', 'Flat'], ['hatch', 'Hatched']] as const, props.hatch ? 'hatch' : 'flat', (v) => set('hatch', v === 'hatch'), 'Fill')));
      nodes.push(field('Outline', colourPicker(props.stroke ?? null, palette, (v) => set('stroke', v), { allowNone: true, label: 'Outline colour' })));
      nodes.push(field('Outline width', slider(props.stroke_mm ?? 0.6, 0, 3, 0.1, ' mm', (v) => set('stroke_mm', v))));
      nodes.push(field('Edge glow', slider(props.edge_glow ?? 0, 0, 1, 0.05, '', (v) => set('edge_glow', v))));
      nodes.push(field('Shadow', slider(props.shadow_mm ?? 0, 0, 8, 0.5, ' mm', (v) => set('shadow_mm', v))));
      nodes.push(el('p', 'lb-hint', 'The table is seen from above, so areas are never raised: a shadow or a brighter colour lifts them instead.'));
    }
    nodes.push(field('Opacity', slider(props.opacity ?? 1, 0.05, 1, 0.05, '', (v) => set('opacity', v))));
    const legend = el('input');
    Object.assign(legend, { type: 'text', maxLength: 40, value: typeof props.legend === 'string' ? props.legend : '', placeholder: 'For example: Cool routes' });
    legend.addEventListener('change', () => set('legend', legend.value.trim() || undefined));
    nodes.push(field('Legend name', legend));
    return nodes;
  };

  /** Colour: fixed, or by a column (#94: a category per value, or a ramp in classes). */
  const paintField = (label: string, paint: Paint, onChange: (paint: Paint) => void, given: { name: string; kind: 'number' | 'category' }[], data: readonly Record<string, unknown>[] = []): HTMLElement => {
    // The column that tells the most comes first, and one that names each row (an id) last (P9).
    const columns = rankColumns(given, data);
    const wrap = el('div', 'lb-group');
    const detail = el('div', 'lb-sub');
    let current: Paint = paint ?? '@accent';
    const draw = () => {
      if (typeof current === 'string') {
        detail.replaceChildren(field(label, colourPicker(current, palette, (v) => {
          current = v ?? '@accent';
          onChange(current);
        })));
        return;
      }
      const by = current;
      const column = el('select');
      for (const c of columns) column.append(Object.assign(el('option'), { value: c.name, textContent: `${c.name} (${namesRows(data, c.name) ? 'names each row' : c.kind === 'number' ? 'number' : 'category'})`, selected: c.name === by.by }));
      column.addEventListener('change', () => {
        const c = columns.find((x) => x.name === column.value)!;
        current = c.kind === 'number' ? { by: c.name, kind: 'number', ramp: 'sun', classes: 'continuous' } : { by: c.name, kind: 'category' };
        onChange(current);
        draw();
      });
      const fields: HTMLElement[] = [field('Based on', column)];
      if (by.kind === 'number') {
        const ramps = el('div', 'lb-ramps');
        for (const [name, colours] of Object.entries(palette().ramps)) {
          const b = el('button', 'lb-ramp');
          b.type = 'button';
          b.title = name;
          b.ariaLabel = `Ramp ${name}`;
          b.style.background = `linear-gradient(to right, ${colours.join(', ')})`;
          b.setAttribute('aria-pressed', String((by.ramp ?? 'sun') === name));
          b.addEventListener('click', () => {
            by.ramp = name;
            onChange(by);
            draw();
          });
          ramps.append(b);
        }
        fields.push(field('Ramp', ramps));
        fields.push(field('Classes', segmented([['continuous', 'Smooth'], ['equal', 'Equal'], ['quantile', 'Quantile'], ['natural', 'Natural'], ['custom', 'My own']] as const, by.classes ?? 'continuous', (v) => {
          // "My own" starts from the edges on show, so the author nudges them rather than typing all.
          if (v === 'custom' && !by.stops?.length) by.stops = paintBreaks({ ...by, classes: by.classes === 'continuous' || !by.classes ? 'equal' : by.classes }, columnNumbers(data, by.by)).map(round3);
          by.classes = v;
          onChange(by);
          draw();
        }, 'Classes')));
        if (by.classes && by.classes !== 'continuous' && by.classes !== 'custom') fields.push(field('How many', slider(by.count ?? 5, 2, 7, 1, '', (v) => {
          by.count = v;
          onChange(by);
        })));
        if (by.classes === 'custom') fields.push(field('Edges', stopsInput(by.stops ?? [], (stops) => {
          by.stops = stops;
          onChange(by);
        })));
        // The middle (#94): the value the ramp's middle colour stands for. Most use with a diverging ramp.
        fields.push(field('Middle', middleInput(by.mid, (mid) => {
          if (mid === undefined) delete by.mid;
          else by.mid = mid;
          onChange(by);
        })));
      } else {
        // Category colours (#207): a scheme of the data's own (energy classes A to G), the table
        // palette, or a colour picked per value. Picked colours beat both.
        const found = columnCategories(data, by.by);
        const own = schemeFor(found);
        const scheme = el('select');
        scheme.ariaLabel = 'Category colours';
        const options: [string, string][] = [['auto', own ? `Their own: ${own.label.replace(/ \(.*\)$/, '').toLowerCase()}` : 'Their own, when they have them'], ['palette', 'The table palette'], ...CATEGORY_SCHEMES.map((c) => [c.id, c.label] as [string, string])];
        for (const [value, text] of options) scheme.append(Object.assign(el('option'), { value, textContent: text, selected: (by.scheme ?? 'auto') === value }));
        scheme.addEventListener('change', () => {
          by.scheme = scheme.value === 'auto' ? undefined : scheme.value;
          if (by.scheme === undefined) delete by.scheme;
          onChange(by);
          draw();
        });
        fields.push(field('Colours', scheme));
        const legend = paintScale(by, data, palette()).legend;
        const list = el('div', 'lb-cats');
        for (const entry of legend) {
          const row = el('div', 'lb-cat');
          row.append(el('span', 'lb-cat-name', entry.label), colourPicker(by.colors?.[entry.label] ?? entry.color, palette, (v) => {
            by.colors = { ...(by.colors ?? {}) };
            if (v) by.colors[entry.label] = v;
            else delete by.colors[entry.label];
            if (Object.keys(by.colors).length === 0) delete by.colors;
            onChange(by);
            draw();
          }, { label: `Colour for ${entry.label}` }));
          list.append(row);
        }
        if (legend.length) fields.push(list);
        if (by.colors && Object.keys(by.colors).length) {
          const reset = button('lb-link', 'Use the scheme colours again');
          reset.addEventListener('click', () => {
            delete by.colors;
            onChange(by);
            draw();
          });
          fields.push(reset);
        }
        fields.push(el('p', 'lb-hint', own ? `These values are ${own.label.replace(/ \(.*\)$/, '').toLowerCase()}, so they keep their standard colours and order. Click a colour to change it.` : 'Each value takes the next category colour of the palette. More than six are grouped as Others. Click a colour to change it.'));
      }
      detail.replaceChildren(...fields);
    };
    const mode = segmented([['fixed', 'One colour'], ['data', 'By data']] as const, typeof current === 'string' ? 'fixed' : 'data', (v) => {
      if (v === 'fixed') current = '@accent';
      else {
        const c = columns[0];
        if (!c) return;
        current = c.kind === 'number' ? { by: c.name, kind: 'number', ramp: 'sun', classes: 'continuous' } : { by: c.name, kind: 'category' };
      }
      onChange(current);
      draw();
    }, `${label} from`);
    if (columns.length === 0) mode.querySelectorAll('button')[1]?.setAttribute('disabled', '');
    draw();
    wrap.append(field(`${label} from`, mode), detail);
    return wrap;
  };

  /** A size in table mm: fixed, or spread by a numeric column. */
  const sizeField = (label: string, size: Size, min: number, max: number, step: number, onChange: (size: Size) => void, columns: { name: string; kind: string }[]): HTMLElement => {
    const numbers = columns.filter((c) => c.kind === 'number');
    const wrap = el('div', 'lb-group');
    const detail = el('div', 'lb-sub');
    let current: Size = size ?? min * 4;
    const draw = () => {
      if (typeof current === 'number') {
        detail.replaceChildren(field(label, slider(current, min, max, step, ' mm', (v) => {
          current = v;
          onChange(v);
        })));
        return;
      }
      const by = current;
      const column = el('select');
      for (const c of numbers) column.append(Object.assign(el('option'), { value: c.name, textContent: c.name, selected: c.name === by.by }));
      column.addEventListener('change', () => {
        by.by = column.value;
        onChange(by);
      });
      detail.replaceChildren(
        field('Based on', column),
        field('Smallest', slider(by.range[0], min, max, step, ' mm', (v) => {
          by.range = [v, by.range[1]];
          onChange(by);
        })),
        field('Largest', slider(by.range[1], min, max, step, ' mm', (v) => {
          by.range = [by.range[0], v];
          onChange(by);
        })),
      );
    };
    const mode = segmented([['fixed', 'Fixed'], ['data', 'By data']] as const, typeof current === 'number' ? 'fixed' : 'data', (v) => {
      current = v === 'fixed' ? min * 4 : { by: numbers[0]!.name, range: [min * 2, Math.min(max, min * 8)] };
      onChange(current);
      draw();
    }, `${label} from`);
    if (numbers.length === 0) mode.querySelectorAll('button')[1]?.setAttribute('disabled', '');
    draw();
    wrap.append(field(`${label} from`, mode), detail);
    return wrap;
  };

  return lookTab();
}
