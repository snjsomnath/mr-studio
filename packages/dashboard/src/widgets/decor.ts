import { defineWidget } from '../registry.ts';
import { PANEL_TONES } from '../rules.ts';
import { h } from './dom.ts';

const NS = 'http://www.w3.org/2000/svg';

/** The shapes a decor panel draws, each in a 100 by 100 box stretched to the panel. */
export const DECOR_SHAPES = ['circle', 'rings', 'arc', 'dots', 'waves', 'stripes', 'line'] as const;
export type DecorShape = (typeof DECOR_SHAPES)[number];

/** The SVG for a shape, as plain elements: no text, no links, nothing that runs. */
export function decorShape(shape: DecorShape): string {
  switch (shape) {
    case 'circle':
      return '<circle cx="50" cy="50" r="46"/>';
    case 'rings':
      return [44, 32, 20, 8].map((r) => `<circle cx="50" cy="50" r="${r}" fill="none" stroke-width="2.5"/>`).join('');
    case 'arc':
      return '<path d="M 4 96 A 92 92 0 0 1 96 4" fill="none" stroke-width="5" stroke-linecap="round"/>';
    case 'dots':
      return Array.from({ length: 36 }, (_, i) => `<circle cx="${8 + (i % 6) * 16.8}" cy="${8 + Math.floor(i / 6) * 16.8}" r="2.6"/>`).join('');
    case 'waves':
      return [20, 40, 60, 80].map((y) => `<path d="M 0 ${y} Q 12.5 ${y - 9} 25 ${y} T 50 ${y} T 75 ${y} T 100 ${y}" fill="none" stroke-width="2.5"/>`).join('');
    case 'stripes':
      return Array.from({ length: 9 }, (_, i) => `<path d="M ${-40 + i * 18} 100 L ${10 + i * 18} 0" fill="none" stroke-width="5"/>`).join('');
    case 'line':
      return '<path d="M 0 50 L 100 50" fill="none" stroke-width="3" stroke-linecap="round"/>';
  }
}

/**
 * A decorative shape for an artistic page (#679): a circle, rings, an arc, dots, waves, stripes or
 * a line, in a theme colour. It says nothing, so it costs no reads; it still takes a place on the
 * grid, so a page cannot be buried in decoration. Usually frameless (`"frame": "none"`).
 */
export const decor = defineWidget({
  type: 'decor',
  name: 'Decoration',
  description: 'A decorative shape in a theme colour, with no words and no data: a circle, rings, an arc, dots, waves, stripes or a line. Costs no reads. Use it frameless on an artistic page.',
  sizes: ['chip', 'tile', 'wide', 'tall', 'block', 'band', 'strip'],
  example: { shape: 'rings', tone: 'accent', strength: 0.6 },
  props: {
    shape: { kind: 'enum', options: [...DECOR_SHAPES], label: 'Shape', required: true },
    tone: { kind: 'enum', options: [...PANEL_TONES], label: 'Colour (a theme colour)' },
    strength: { kind: 'number', min: 0.1, max: 1, label: 'How strongly it shows (0.1 to 1)' },
    stretch: { kind: 'boolean', label: 'Fill the panel (default: keep its shape)' },
  },
  reads: () => 0,
  mount(el) {
    const box = h('div', 'mrs-decor');
    el.append(box);
    let drawn = '';
    return {
      update(props) {
        const shape = (DECOR_SHAPES as readonly string[]).includes(props.shape as string) ? (props.shape as DecorShape) : 'circle';
        const tone = (PANEL_TONES as readonly string[]).includes(props.tone as string) ? (props.tone as string) : 'accent';
        const strength = typeof props.strength === 'number' ? Math.min(1, Math.max(0.1, props.strength)) : 0.5;
        const key = JSON.stringify([shape, tone, strength, props.stretch === true]);
        if (key === drawn) return;
        drawn = key;
        const svg = document.createElementNS(NS, 'svg');
        svg.setAttribute('viewBox', '0 0 100 100');
        svg.setAttribute('preserveAspectRatio', props.stretch === true ? 'none' : 'xMidYMid meet');
        svg.setAttribute('aria-hidden', 'true');
        svg.style.color = `var(--mrs-${tone === 'accent' ? 'accent' : tone})`;
        svg.style.opacity = String(strength);
        // Built from fixed shapes only: the markup above has no outside input in it.
        svg.innerHTML = `<g fill="currentColor" stroke="currentColor" vector-effect="non-scaling-stroke">${decorShape(shape)}</g>`;
        box.replaceChildren(svg);
      },
    };
  },
});
