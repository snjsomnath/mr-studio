import { defineWidget } from '../registry.ts';
import { TEXT } from '../rules.ts';
import { h, setText } from './dom.ts';

/**
 * Buttons that open a layer, a group or a slideshow on the table (#1087), such as one picture per
 * scenario: "Today", "2050", "2050 with trees". Each works as its controller button does: pressed,
 * it opens (and the one before closes, as the table allows); pressed again, it closes. The open one
 * is lit. Where a panel can't be touched (the table's ribbon) they only show which one is open.
 */
export const buttons = defineWidget({
  type: 'buttons',
  name: 'Layer buttons',
  description: 'Up to four buttons, each opening a layer, a group or a slideshow on the table, such as one picture per scenario. The open one is lit; pressed again, it closes.',
  sizes: ['tile', 'wide', 'band'],
  example: { items: [{ layer: '', label: 'Today' }, { layer: '', label: '2050' }] },
  props: {
    items: {
      kind: 'list',
      label: 'Buttons',
      required: true,
      max: 4,
      item: {
        layer: { kind: 'text', max: 80, label: 'Layer or group', required: true },
        label: { kind: 'text', max: TEXT.label, label: 'Words on the button (default: its name)' },
      },
    },
  },
  // A row of like buttons is one choice to read: two reads with more than two of them.
  reads: (props) => (Array.isArray(props.items) && props.items.length > 2 ? 2 : 1),
  mount(el, env) {
    const box = h('div', `mrs-layer-buttons mrs-layer-buttons-${env.size}`);
    box.setAttribute('role', 'group');
    el.append(box);
    const table = env.table;
    let built = '';
    let presses: { id: string; node: HTMLButtonElement }[] = [];
    return {
      update(props) {
        const items = (Array.isArray(props.items) ? props.items : []).slice(0, 4) as { layer?: string; label?: string }[];
        const key = JSON.stringify(items);
        if (key !== built) {
          built = key;
          box.replaceChildren();
          presses = items
            .filter((item) => typeof item.layer === 'string' && item.layer !== '')
            .map((item) => {
              const id = item.layer!;
              const node = h('button', 'mrs-layer-button');
              node.type = 'button';
              node.disabled = !table?.touch;
              setText(node, item.label || table?.name(id) || id);
              node.addEventListener('click', () => {
                if (!table?.touch) return;
                table.open(id, !table.isOpen(id));
              });
              box.append(node);
              return { id, node };
            });
          if (!presses.length) box.append(h('p', 'mrs-caption', 'Choose a layer for each button'));
        }
        for (const { id, node } of presses) {
          const open = table?.isOpen(id) === true;
          node.setAttribute('aria-pressed', String(open));
          node.classList.toggle('is-open', open);
        }
      },
    };
  },
});
