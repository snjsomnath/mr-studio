import { compileExpression, svgProblems, SVG_ELEMENTS } from '@mrstudio/sdk';
import type { CompiledExpression } from '@mrstudio/sdk';

import { formatValue } from '../bind.ts';
import { defineWidget } from '../registry.ts';
import { PANEL_TONES, TEXT } from '../rules.ts';
import { h, setText } from './dom.ts';
import { mediaUrl } from './media.ts';

/** The attributes `data-bind-<name>` may set: numbers that move a shape, never a link or a script. */
export const SVG_BOUND_ATTRIBUTES: ReadonlySet<string> = new Set([
  'x', 'y', 'cx', 'cy', 'r', 'rx', 'ry', 'width', 'height', 'x1', 'y1', 'x2', 'y2', 'dx', 'dy',
  'opacity', 'fill-opacity', 'stroke-opacity', 'stroke-width', 'stroke-dashoffset', 'offset', 'pathLength',
]);

/** A theme colour for a tone name (#672), or undefined for anything that is not one. */
export function toneColour(tone: unknown): string | undefined {
  if (typeof tone !== 'string' || !(PANEL_TONES as readonly string[]).includes(tone)) return undefined;
  return `var(--mrs-${tone === 'accent' ? 'accent' : tone})`;
}

/** Reads `data-param="scenario=b"`: the control and the value it is set to. */
export function parseParam(text: string): { id: string; value: string | number | boolean } | null {
  const at = text.indexOf('=');
  if (at <= 0) return null;
  const id = text.slice(0, at).trim();
  const raw = text.slice(at + 1).trim();
  const value = raw === 'true' ? true : raw === 'false' ? false : raw !== '' && Number.isFinite(Number(raw)) ? Number(raw) : raw;
  return /^[a-z0-9_-]+$/i.test(id) ? { id, value } : null;
}

/** An attribute's rule: `good` as it is, or JSON such as `["step", ["bind", "shared.x"], "good", 5, "bad"]`. */
function rule(text: string): CompiledExpression {
  const trimmed = text.trim();
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      return compileExpression(typeof parsed === 'object' && parsed !== null && 'expr' in parsed ? (parsed as { expr: unknown }).expr : parsed);
    } catch {
      return compileExpression(['literal', null]);
    }
  }
  return compileExpression(trimmed);
}

/** The second check, on what the browser actually parsed: every element on the list, no handlers, no links out. */
function parsedProblem(root: Element): string | undefined {
  for (const node of [root, ...root.querySelectorAll('*')]) {
    if (!SVG_ELEMENTS.has(node.localName.toLowerCase())) return `it uses <${node.localName}>, which is not on the safe list`;
    for (const attr of node.attributes) {
      if (attr.name.toLowerCase().startsWith('on')) return `<${node.localName}> has an event handler`;
      if (/(^|:)href$/i.test(attr.name) && !attr.value.trim().startsWith('#')) return `<${node.localName}> links outside the drawing`;
    }
  }
  return undefined;
}

type Vars = { params: Record<string, unknown>; shared: Record<string, unknown>; site: Record<string, unknown> };

interface Bound {
  el: SVGElement;
  apply(vars: Vars): void;
}

/** Reads `shared.x` from the layer's state. */
function read(vars: Vars, path: string): unknown {
  let value: unknown = vars;
  for (const key of path.split('.')) {
    if (typeof value !== 'object' || value === null) return undefined;
    value = (value as Record<string, unknown>)[key];
  }
  return value;
}

/** What a drawing's `data-*` attributes ask for, wired once when it is drawn. */
function wire(svg: SVGSVGElement): Bound[] {
  const bound: Bound[] = [];
  for (const el of svg.querySelectorAll<SVGElement>('*')) {
    for (const attr of [...el.attributes]) {
      const name = attr.name;
      const value = attr.value;
      if (name === 'data-bind') bound.push({ el, apply: (vars) => setText(el as unknown as HTMLElement, formatValue(read(vars, value))) });
      else if (name.startsWith('data-bind-')) {
        const target = name.slice('data-bind-'.length);
        if (!SVG_BOUND_ATTRIBUTES.has(target)) continue;
        bound.push({
          el,
          apply: (vars) => {
            const n = Number(read(vars, value));
            if (Number.isFinite(n)) el.setAttribute(target, String(n));
          },
        });
      } else if (name === 'data-fill' || name === 'data-stroke') {
        const expr = rule(value);
        const property = name === 'data-fill' ? 'fill' : 'stroke';
        bound.push({ el, apply: (vars) => el.style.setProperty(property, toneColour(expr.evaluate({ vars })) ?? '') });
      } else if (name === 'data-rotate') {
        const expr = rule(value);
        el.style.transformBox = 'fill-box';
        el.style.transformOrigin = 'center';
        bound.push({
          el,
          apply: (vars) => {
            const n = Number(expr.evaluate({ vars }));
            el.style.transform = Number.isFinite(n) ? `rotate(${n}deg)` : '';
          },
        });
      } else if (name === 'data-opacity') {
        const expr = rule(value);
        bound.push({
          el,
          apply: (vars) => {
            const n = Number(expr.evaluate({ vars }));
            el.style.opacity = Number.isFinite(n) ? String(Math.max(0, Math.min(1, n))) : '';
          },
        });
      } else if (name === 'data-show') {
        const expr = rule(value);
        bound.push({
          el,
          apply: (vars) => {
            const v = expr.evaluate({ vars });
            el.style.display = v === null || v === undefined || v === false || v === 0 || v === '' ? 'none' : '';
          },
        });
      }
    }
  }
  return bound;
}

/**
 * A drawing from the table folder (#673): shapes and text that follow live values, its own CSS or
 * SMIL animation, and shapes that act as buttons. Checked against the safe list before it is
 * drawn; a refused drawing says why.
 */
export const svg = defineWidget({
  type: 'svg',
  name: 'Drawing',
  description:
    'An SVG from the table folder. Its shapes can follow live values (data-bind, data-fill, data-rotate, data-opacity, data-show), its own animation plays, and shapes with data-action or data-param act as buttons.',
  sizes: ['tile', 'wide', 'tall', 'block', 'hero'],
  example: { path: 'data/media/dial.svg' },
  props: {
    path: { kind: 'text', max: 200, label: 'Drawing in the table folder (data/media/….svg)', required: true, bindable: true },
    play: { kind: 'boolean', label: 'Animation plays', bindable: true, default: true },
    caption: { kind: 'text', max: TEXT.caption, label: 'Caption', bindable: true },
  },
  // A drawing is one thing to look at and the values it shows another; a caption is one more.
  reads: (props) => 2 + (props.caption !== undefined ? 1 : 0),
  mount(el, env) {
    const frame = h('div', 'mrs-svg');
    const note = h('p', 'mrs-caption mrs-svg-note');
    const caption = h('p', 'mrs-caption mrs-media-caption');
    note.hidden = true;
    el.append(frame, note, caption);
    const controls = env.controls;
    const touch = controls?.touch === true;
    let shown = '';
    let drawing: SVGSVGElement | undefined;
    let bound: Bound[] = [];
    let buttons: { el: SVGElement; param?: { id: string; value: unknown } }[] = [];
    let last: Record<string, unknown> = {};
    const vars = (): Vars => env.source?.() ?? { params: {}, shared: {}, site: {} };
    const refuse = (why: string) => {
      frame.replaceChildren();
      drawing = undefined;
      bound = [];
      buttons = [];
      note.textContent = `This drawing is not shown: ${why}.`;
      note.hidden = false;
      console.warn(`[svg] ${shown}: ${why}`);
    };
    const draw = (text: string) => {
      const problems = svgProblems(text);
      if (problems.length) return refuse(problems[0]!);
      const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
      const root = doc.documentElement;
      if (root.localName !== 'svg' || doc.querySelector('parsererror')) return refuse('it is not a well-formed SVG');
      const problem = parsedProblem(root);
      if (problem) return refuse(problem);
      const node = document.importNode(root, true) as unknown as SVGSVGElement;
      node.setAttribute('class', 'mrs-svg-drawing');
      node.removeAttribute('width');
      node.removeAttribute('height');
      note.hidden = true;
      frame.replaceChildren(node);
      drawing = node;
      bound = wire(node);
      buttons = [];
      if (touch) {
        for (const target of node.querySelectorAll<SVGElement>('[data-action], [data-param]')) {
          const action = target.getAttribute('data-action');
          const param = parseParam(target.getAttribute('data-param') ?? '');
          if (!action && !param) continue;
          target.classList.add('mrs-svg-button');
          target.setAttribute('role', 'button');
          target.setAttribute('tabindex', '0');
          const press = () => {
            if (action) controls!.press(action);
            else if (param) controls!.set(param.id, param.value);
          };
          target.addEventListener('click', press);
          target.addEventListener('keydown', (event) => {
            if (event.key === 'Enter' || event.key === ' ') press();
          });
          buttons.push({ el: target, ...(param ? { param } : {}) });
        }
      }
      apply(last);
    };
    const apply = (props: Record<string, unknown>) => {
      if (!drawing) return;
      const now = vars();
      for (const b of bound) b.apply(now);
      // A param button shows which choice is on now.
      for (const b of buttons) if (b.param) b.el.classList.toggle('mrs-svg-on', controls?.value(b.param.id) === b.param.value);
      const play = props.play !== false;
      drawing.classList.toggle('mrs-svg-paused', !play);
      try {
        if (play) drawing.unpauseAnimations();
        else drawing.pauseAnimations();
      } catch {
        // A browser without SMIL timing still pauses the CSS animation by the class.
      }
    };
    return {
      update(props) {
        last = props;
        const url = mediaUrl(props.path);
        if ((url ?? '') !== shown) {
          shown = url ?? '';
          frame.replaceChildren();
          drawing = undefined;
          if (!url) refuse('it is not a file in the table folder');
          else if (!/\.svg$/i.test(url)) refuse('it is not an .svg file');
          else
            void fetch(url, { cache: 'no-store' })
              .then((response) => (response.ok ? response.text() : Promise.reject(new Error(`${response.status}`))))
              .then((text) => url === shown && draw(text))
              .catch(() => url === shown && refuse('the file could not be read'));
        }
        apply(props);
        setText(caption, (props.caption as string | undefined) ?? '');
        caption.hidden = !props.caption;
      },
    };
  },
});
