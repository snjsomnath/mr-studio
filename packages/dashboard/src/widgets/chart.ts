// A chart from a description (#675): a small subset of Vega-Lite's marks and encodings, drawn by
// our own renderer so it takes only the theme's type and colours. A team writes JSON, never code,
// and the spec says what it costs to read, so a chart can't overload its panel.

import { formatValue } from '../bind.ts';
import { defineWidget } from '../registry.ts';
import { PANEL_TONES, TEXT } from '../rules.ts';
import { h, setText } from './dom.ts';
import { itemEntity, linker } from './link.ts';

const SVG = 'http://www.w3.org/2000/svg';

export const CHART_MARKS = ['bar', 'line', 'area', 'point', 'rule', 'arc', 'rect'] as const;
export type ChartMark = (typeof CHART_MARKS)[number];
export const CHART_TYPES = ['quantitative', 'nominal', 'ordinal', 'temporal'] as const;
export const CHART_AGGREGATES = ['sum', 'mean', 'count', 'min', 'max'] as const;
/** The most series a colour field may split a chart into: the theme has six data colours. */
export const CHART_SERIES = 6;
/** The most marks one chart may stack. */
export const CHART_LAYERS = 3;
/** The most rows a chart reads. */
export const CHART_ROWS = 200;

export interface ChartChannel {
  field?: string;
  type?: (typeof CHART_TYPES)[number];
  aggregate?: (typeof CHART_AGGREGATES)[number];
  /** Only on `color`: one theme colour for every mark, `data-1`..`data-6` or a tone. */
  value?: string;
}

export interface ChartLayer {
  mark: ChartMark;
  encoding: { x?: ChartChannel; y?: ChartChannel; color?: ChartChannel; theta?: ChartChannel };
}

export interface ChartSpec extends Partial<ChartLayer> {
  /** Up to three marks drawn over each other on the same scales, such as bars and a target rule. */
  layer?: ChartLayer[];
}

/** The marks a spec draws, one per layer. */
export function chartLayers(spec: ChartSpec): ChartLayer[] {
  return Array.isArray(spec.layer) ? spec.layer : spec.mark ? [{ mark: spec.mark, encoding: spec.encoding ?? {} }] : [];
}

/** What a chart costs: its scale, and each mark once per series it splits into. */
export function chartReads(spec: ChartSpec): number {
  const layers = chartLayers(spec);
  const marks = layers.reduce((n, l) => n + (l.encoding?.color?.field ? Math.min(3, CHART_SERIES) : 1), 0);
  const axes = layers.some((l) => l.mark !== 'arc') ? 1 : 0;
  return axes + marks;
}

/** Why a chart description can't be drawn, or an empty list. Only the subset is allowed. */
export function chartProblems(spec: unknown): string[] {
  const problems: string[] = [];
  if (typeof spec !== 'object' || spec === null || Array.isArray(spec)) return ['a chart is an object: { mark, encoding } or { layer: [...] }'];
  const s = spec as Record<string, unknown>;
  for (const key of Object.keys(s)) if (!['mark', 'encoding', 'layer'].includes(key)) problems.push(`'${key}' is not part of a chart (it has mark, encoding and layer)`);
  if (s.layer !== undefined && (s.mark !== undefined || s.encoding !== undefined)) problems.push('a chart has either mark and encoding, or layer');
  const layers = chartLayers(s as ChartSpec);
  if (!layers.length) problems.push('a chart needs a mark');
  if (layers.length > CHART_LAYERS) problems.push(`a chart stacks at most ${CHART_LAYERS} marks`);
  layers.forEach((layer, i) => {
    const at = Array.isArray(s.layer) ? `layer ${i + 1}: ` : '';
    if (typeof layer !== 'object' || layer === null) return problems.push(`${at}must be { mark, encoding }`);
    for (const key of Object.keys(layer)) if (!['mark', 'encoding'].includes(key)) problems.push(`${at}'${key}' is not part of a mark`);
    if (!(CHART_MARKS as readonly string[]).includes(layer.mark)) problems.push(`${at}mark '${String(layer.mark)}' is not one of ${CHART_MARKS.join(', ')}`);
    const enc = (layer.encoding ?? {}) as Record<string, unknown>;
    for (const [name, raw] of Object.entries(enc)) {
      if (!['x', 'y', 'color', 'theta'].includes(name)) {
        problems.push(`${at}'${name}' is not a channel (x, y, color, theta)`);
        continue;
      }
      const c = raw as Record<string, unknown> | null;
      if (typeof c !== 'object' || c === null) {
        problems.push(`${at}${name} must be { field, type }`);
        continue;
      }
      for (const key of Object.keys(c)) if (!['field', 'type', 'aggregate', 'value'].includes(key)) problems.push(`${at}${name}.${key} is not allowed: a chart takes its type and colours from the theme`);
      if (c.value !== undefined) {
        if (name !== 'color') problems.push(`${at}${name} takes a field, not a value`);
        else if (typeof c.value !== 'string' || !(PANEL_TONES as readonly string[]).includes(c.value)) problems.push(`${at}color.value is a theme colour (${PANEL_TONES.join(', ')}), never a raw colour`);
      } else if (typeof c.field !== 'string' || !c.field) problems.push(`${at}${name} needs a field`);
      if (c.type !== undefined && !(CHART_TYPES as readonly string[]).includes(c.type as string)) problems.push(`${at}${name}.type is one of ${CHART_TYPES.join(', ')}`);
      if (c.aggregate !== undefined && !(CHART_AGGREGATES as readonly string[]).includes(c.aggregate as string)) problems.push(`${at}${name}.aggregate is one of ${CHART_AGGREGATES.join(', ')}`);
    }
    if (layer.mark === 'arc') {
      if (!enc.theta) problems.push(`${at}an arc needs theta, the size of each slice`);
    } else if (layer.mark === 'rule') {
      if (!enc.x && !enc.y) problems.push(`${at}a rule needs x or y`);
    } else if (!enc.x || !enc.y) problems.push(`${at}a ${layer.mark} needs x and y`);
  });
  return problems;
}

type Row = Record<string, unknown>;

/** A value on a continuous scale: a number, or a date as its time. */
function continuous(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && v.trim()) {
    const n = Number(v);
    if (Number.isFinite(n)) return n;
    const t = Date.parse(v);
    return Number.isFinite(t) ? t : null;
  }
  return null;
}

const discrete = (c: ChartChannel | undefined, mark: ChartMark) => !!c && (c.type === 'nominal' || c.type === 'ordinal' || (c.type === undefined && (mark === 'bar' || mark === 'rect')));

/** The rows a layer draws: grouped and reduced when a channel aggregates. */
export function chartRows(rows: readonly Row[], layer: ChartLayer): Row[] {
  const enc = layer.encoding ?? {};
  const measure = (['x', 'y', 'theta', 'color'] as const).find((k) => enc[k]?.aggregate);
  if (!measure) return rows.slice(0, CHART_ROWS);
  const by = (['x', 'y', 'color', 'theta'] as const).filter((k) => k !== measure && enc[k]?.field).map((k) => enc[k]!.field!);
  const field = enc[measure]!.field!;
  const how = enc[measure]!.aggregate!;
  const groups = new Map<string, { key: Row; values: number[] }>();
  for (const row of rows) {
    const id = JSON.stringify(by.map((f) => row[f]));
    let g = groups.get(id);
    if (!g) groups.set(id, (g = { key: Object.fromEntries(by.map((f) => [f, row[f]])), values: [] }));
    const n = continuous(row[field]);
    if (n !== null || how === 'count') g.values.push(n ?? 0);
  }
  return [...groups.values()].slice(0, CHART_ROWS).map(({ key, values }) => {
    const v = values;
    const out = how === 'count' ? v.length : !v.length ? null : how === 'sum' ? v.reduce((a, b) => a + b, 0) : how === 'mean' ? v.reduce((a, b) => a + b, 0) / v.length : how === 'min' ? Math.min(...v) : Math.max(...v);
    return { ...key, [field]: out };
  });
}

/** The colours of a layer's series, by value of its colour field, in the order they first appear. */
function seriesOf(rows: readonly Row[], color: ChartChannel | undefined): string[] {
  if (!color?.field) return [''];
  const seen: string[] = [];
  for (const row of rows) {
    const v = String(row[color.field] ?? '');
    if (!seen.includes(v)) seen.push(v);
    if (seen.length === CHART_SERIES) break;
  }
  return seen.length ? seen : [''];
}

function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  return node;
}

const colourOf = (index: number, value?: string) => (value ? `var(--mrs-${value})` : `var(--mrs-data-${(index % CHART_SERIES) + 1})`);

/** The scales every layer of a chart shares: x is bands when any layer's x is discrete, else a line. */
function chartScales(cartesian: { layer: ReturnType<typeof chartLayers>[number]; rows: ReturnType<typeof chartRows> }[]) {
  const xBands = cartesian.some((l) => discrete(l.layer.encoding.x, l.layer.mark));
  const yBands = cartesian.some((l) => l.layer.mark === 'rect' && discrete(l.layer.encoding.y, 'rect'));
  const bandsOf = (k: 'x' | 'y') => {
    const out: string[] = [];
    for (const l of cartesian) for (const r of l.rows) {
      const f = l.layer.encoding[k]?.field;
      if (f && !out.includes(String(r[f] ?? ''))) out.push(String(r[f] ?? ''));
    }
    return out;
  };
  const xs = xBands ? bandsOf('x') : [];
  const ys = yBands ? bandsOf('y') : [];
  const numbers = (k: 'x' | 'y') => cartesian.flatMap((l) => {
    const f = l.layer.encoding[k]?.field;
    if (!f) return [];
    // Stacked bars reach the sum of their series.
    if (k === 'y' && l.layer.mark === 'bar' && l.layer.encoding.color?.field) {
      const sums = new Map<string, number>();
      for (const r of l.rows) {
        const key = String(r[l.layer.encoding.x?.field ?? ''] ?? '');
        sums.set(key, (sums.get(key) ?? 0) + (continuous(r[f]) ?? 0));
      }
      return [...sums.values()];
    }
    return l.rows.map((r) => continuous(r[f])).filter((n): n is number => n !== null);
  });
  const yv = numbers('y');
  const yLow = Math.min(0, ...yv);
  const yHigh = Math.max(...yv, yLow + 1e-9);
  const xv = xBands ? [] : numbers('x');
  const xLow = xv.length ? Math.min(...xv) : 0;
  const xHigh = xv.length ? Math.max(...xv, xLow + 1e-9) : 1;
  // Points sit inside the plot, never half over its edge.
  const inset = cartesian.some((l) => l.layer.mark === 'point') ? 4 : 0;
  const X = (v: unknown) => (xBands ? ((xs.indexOf(String(v ?? '')) + 0.5) / Math.max(1, xs.length)) * 100 : inset + (((continuous(v) ?? xLow) - xLow) / (xHigh - xLow)) * (100 - 2 * inset));
  const Y = (v: unknown) => (yBands ? ((ys.indexOf(String(v ?? '')) + 0.5) / Math.max(1, ys.length)) * 100 : 100 - (((continuous(v) ?? yLow) - yLow) / (yHigh - yLow)) * 100);
  const band = 100 / Math.max(1, xs.length);
  return { xBands, yBands, xs, ys, yLow, yHigh, xv, xLow, xHigh, X, Y, band };
}

/** A chart drawn from a JSON description of marks and encodings (#675). */
export const chart = defineWidget({
  type: 'chart',
  name: 'Chart',
  description: 'A chart from a description: bars, lines, areas, points, rules, arcs or heat cells, from rows that are bound or listed. Only the theme’s type and colours.',
  sizes: ['wide', 'tall', 'block', 'hero', 'strip'],
  example: {
    spec: {
      layer: [
        { mark: 'bar', encoding: { x: { field: 'hour', type: 'ordinal' }, y: { field: 'kwh', type: 'quantitative' }, color: { field: 'source' } } },
        { mark: 'rule', encoding: { y: { field: 'target' }, color: { value: 'warn' } } },
      ],
    },
    rows: [
      { hour: '06', kwh: 12, source: 'Solar', target: 60 },
      { hour: '09', kwh: 48, source: 'Solar', target: 60 },
      { hour: '12', kwh: 85, source: 'Solar', target: 60 },
      { hour: '15', kwh: 70, source: 'Solar', target: 60 },
      { hour: '18', kwh: 22, source: 'Solar', target: 60 },
      { hour: '06', kwh: 30, source: 'Grid', target: 60 },
      { hour: '09', kwh: 20, source: 'Grid', target: 60 },
      { hour: '12', kwh: 5, source: 'Grid', target: 60 },
      { hour: '15', kwh: 10, source: 'Grid', target: 60 },
      { hour: '18', kwh: 52, source: 'Grid', target: 60 },
    ],
    unit: 'kWh',
  },
  props: {
    spec: { kind: 'chart', label: 'Chart description', required: true },
    rows: { kind: 'rows', max: CHART_ROWS, label: 'Rows', required: true, bindable: true },
    unit: { kind: 'text', max: TEXT.unit, label: 'Unit of the values' },
    decimals: { kind: 'number', min: 0, max: 2, label: 'Decimals' },
  },
  links: true,
  reads: (props) => chartReads((props.spec ?? {}) as ChartSpec),
  mount(el, env) {
    const wrap = h('div', 'mrs-series mrs-chart');
    // Bars and points stand for table entities by their row's `id`, else their x value (#676).
    const link = linker(env);
    const linked: HTMLElement[] = [];
    const entityOf = (r: Record<string, unknown>, field: string | undefined) => itemEntity({ id: r.id ?? (field ? r[field] : undefined) });
    const tie = (node: Element, id: string | undefined) => {
      const el = node as unknown as HTMLElement;
      link.mark(el, id);
      link.wire(el);
      linked.push(el);
    };
    const legend = h('div', 'mrs-chart-legend');
    const plot = h('div', 'mrs-plot');
    const top = h('span', 'mrs-plot-max');
    const bottom = h('span', 'mrs-plot-min');
    const area = svg('svg', { viewBox: '0 0 100 100', preserveAspectRatio: 'none' });
    const dots = h('div', 'mrs-chart-dots');
    plot.append(area, dots, top, bottom);
    const axis = h('div', 'mrs-chart-axis');
    wrap.append(plot, axis);
    const pie = svg('svg', { viewBox: '-1.05 -1.05 2.1 2.1', class: 'mrs-chart-pie' });
    el.append(legend, wrap, pie);
    let last: Record<string, unknown> = {};

    const fit = () => {
      if (!wrap.isConnected || wrap.clientWidth === 0) return;
      wrap.style.removeProperty('--mrs-plot-gutter');
      const gutter = Math.max(top.offsetWidth, bottom.offsetWidth);
      const room = plot.getBoundingClientRect().left - wrap.getBoundingClientRect().left;
      const gap = parseFloat(getComputedStyle(top).marginRight) || 0;
      if (gutter + gap > room) wrap.style.setProperty('--mrs-plot-gutter', `${Math.ceil(gutter + gap)}px`);
      // Labels along x thin out until they fit side by side.
      const labels = [...axis.children] as HTMLElement[];
      for (const l of labels) l.style.visibility = '';
      for (let step = 1; step < labels.length && axis.scrollWidth > axis.clientWidth + 1; step++) labels.forEach((l, i) => (l.style.visibility = i % (step + 1) === 0 ? '' : 'hidden'));
    };

    const draw = (props: Record<string, unknown>) => {
      const spec = (props.spec ?? {}) as ChartSpec;
      const rows = (Array.isArray(props.rows) ? props.rows : []) as Row[];
      const layers = chartLayers(spec).map((layer) => ({ layer, rows: chartRows(rows, layer) }));
      const fmt = (v: number) => formatValue(v, { decimals: props.decimals as number | undefined });
      area.replaceChildren();
      pie.replaceChildren();
      dots.replaceChildren();
      legend.replaceChildren();
      axis.replaceChildren();
      const arc = layers.find((l) => l.layer.mark === 'arc');
      wrap.hidden = !!arc && layers.length === 1;
      pie.style.display = arc ? '' : 'none';
      const names = new Map<string, number>();
      const swatch = (label: string, colour: string) => {
        if (!label || legend.childElementCount >= CHART_SERIES) return;
        const entry = h('span', 'mrs-legend-entry');
        const sw = h('i', 'mrs-swatch');
        sw.style.background = colour;
        entry.append(sw, h('span', '', label));
        legend.append(entry);
      };
      const series = (value: string) => {
        if (!names.has(value)) names.set(value, names.size);
        return names.get(value)!;
      };

      if (arc) {
        const enc = arc.layer.encoding;
        const parts = arc.rows.map((r) => ({ label: String(enc.color?.field ? r[enc.color.field] ?? '' : ''), value: Math.max(0, continuous(r[enc.theta!.field!]) ?? 0) })).slice(0, CHART_SERIES);
        const total = parts.reduce((a, p) => a + p.value, 0) || 1;
        let at = -Math.PI / 2;
        for (const p of parts) {
          const sweep = (p.value / total) * Math.PI * 2;
          const end = at + sweep;
          const colour = colourOf(series(p.label), enc.color?.value);
          const large = sweep > Math.PI ? 1 : 0;
          const [x0, y0, x1, y1] = [Math.cos(at), Math.sin(at), Math.cos(end), Math.sin(end)];
          const inner = 0.62;
          const d = sweep >= Math.PI * 2 - 1e-6
            ? 'M1 0A1 1 0 1 1 -1 0A1 1 0 1 1 1 0ZM0.62 0A0.62 0.62 0 1 0 -0.62 0A0.62 0.62 0 1 0 0.62 0Z'
            : `M${x0} ${y0}A1 1 0 ${large} 1 ${x1} ${y1}L${x1 * inner} ${y1 * inner}A${inner} ${inner} 0 ${large} 0 ${x0 * inner} ${y0 * inner}Z`;
          const slice = svg('path', { d, 'fill-rule': 'evenodd' });
          slice.style.fill = colour;
          pie.append(slice);
          swatch(p.label, colour);
          at = end;
        }
        if (layers.length === 1) {
          legend.hidden = legend.childElementCount < 2;
          el.classList.add('mrs-chart-arc');
          return;
        }
      }
      el.classList.remove('mrs-chart-arc');

      // Scales shared by every layer: x is bands when any layer's x is discrete, else a line.
      const cartesian = layers.filter((l) => l.layer.mark !== 'arc');
      const { xBands, yBands, xs, ys, yLow, yHigh, xv, xLow, xHigh, X, Y, band } = chartScales(cartesian);

      for (const { layer, rows: lrows } of cartesian) {
        const enc = layer.encoding;
        // A heat cell's colour is its strength, not a series.
        const split = layer.mark === 'rect' ? [''] : seriesOf(lrows, enc.color);
        const stack = new Map<string, number>();
        split.forEach((name) => {
          const colour = colourOf(series(name), enc.color?.value);
          const mine = enc.color?.field && layer.mark !== 'rect' ? lrows.filter((r) => String(r[enc.color!.field!] ?? '') === name) : lrows;
          swatch(name, colour);
          if (layer.mark === 'bar' && enc.x && enc.y) {
            for (const r of mine) {
              const key = String(r[enc.x.field!] ?? '');
              const base = stack.get(key) ?? 0;
              const v = continuous(r[enc.y.field!]) ?? 0;
              stack.set(key, base + v);
              const y0 = Y(base);
              const y1 = Y(base + v);
              const bar = svg('rect', { x: X(r[enc.x.field!]) - band * 0.36, width: band * 0.72, y: Math.min(y0, y1), height: Math.abs(y0 - y1) });
              bar.style.fill = colour;
              tie(bar, entityOf(r, enc.x.field));
              area.append(bar);
            }
          } else if ((layer.mark === 'line' || layer.mark === 'area') && enc.x && enc.y) {
            const pts = mine.map((r) => [X(r[enc.x!.field!]), Y(r[enc.y!.field!])] as const).sort((a, b) => a[0] - b[0]);
            if (pts.length < 2) return;
            const line = pts.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(' ');
            if (layer.mark === 'area') {
              const fill = svg('polygon', { points: `${pts[0]![0]},${Y(Math.max(yLow, 0))} ${line} ${pts.at(-1)![0]},${Y(Math.max(yLow, 0))}`, class: 'mrs-chart-area' });
              fill.style.fill = colour;
              area.append(fill);
            }
            const path = svg('polyline', { points: line, 'vector-effect': 'non-scaling-stroke' });
            path.style.stroke = colour;
            area.append(path);
          } else if (layer.mark === 'point' && enc.x && enc.y) {
            for (const r of mine) {
              const dot = h('i', 'mrs-chart-dot');
              dot.style.left = `${X(r[enc.x.field!])}%`;
              dot.style.top = `${Y(r[enc.y.field!])}%`;
              dot.style.background = colour;
              tie(dot, entityOf(r, enc.x.field));
              dots.append(dot);
            }
          } else if (layer.mark === 'rect' && enc.x && enc.y) {
            // A heat cell: its colour's strength is the value.
            const f = enc.color?.field;
            const vals = mine.map((r) => continuous(f ? r[f] : 1) ?? 0);
            const hi = Math.max(...vals, 1e-9);
            mine.forEach((r, i) => {
              const cell = svg('rect', { x: X(r[enc.x!.field!]) - band / 2, width: band, y: Y(r[enc.y!.field!]) - 50 / Math.max(1, ys.length), height: 100 / Math.max(1, ys.length), class: 'mrs-chart-cell' });
              cell.style.fill = 'var(--mrs-data-1)';
              cell.style.fillOpacity = String(0.12 + 0.88 * (vals[i]! / hi));
              area.append(cell);
            });
          } else if (layer.mark === 'rule') {
            const first = mine[0];
            if (enc.y?.field && first) {
              const y = Y(first[enc.y.field]);
              const rule = svg('line', { x1: 0, x2: 100, y1: y, y2: y, 'vector-effect': 'non-scaling-stroke', class: 'mrs-chart-rule' });
              rule.style.stroke = colour;
              area.append(rule);
            } else if (enc.x?.field && first) {
              const x = X(first[enc.x.field]);
              const rule = svg('line', { x1: x, x2: x, y1: 0, y2: 100, 'vector-effect': 'non-scaling-stroke', class: 'mrs-chart-rule' });
              rule.style.stroke = colour;
              area.append(rule);
            }
          }
        });
      }
      const unit = props.unit ? ` ${props.unit as string}` : '';
      setText(top, yBands ? (ys[0] ?? '') : `${fmt(yHigh)}${unit}`);
      setText(bottom, yBands ? (ys.at(-1) ?? '') : fmt(yLow));
      if (xBands) for (const name of xs) axis.append(h('span', '', name));
      else if (xv.length) axis.append(h('span', '', fmt(xLow)), h('span', '', fmt(xHigh)));
      axis.classList.toggle('mrs-chart-axis-bands', xBands);
      // One series is named by the panel's title; a legend would only repeat it.
      legend.hidden = legend.childElementCount < 2;
    };

    return {
      fit,
      update(props) {
        last = props;
        linked.length = 0;
        draw(last);
        link.show(linked, wrap);
        fit();
      },
    };
  },
});
