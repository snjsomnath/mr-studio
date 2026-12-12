// The Format pane of a label picked on a rail of the Table tree (docs/authoring-model.md,
// "Labels"): its name, the rail its buttons sit on and its place among the labels. A label never
// changes how anything plays, so this is all it has.

import { el } from '../../controller/controls.ts';
import { icon } from '../icons.ts';
import { setting } from '../settings-list.ts';
import type { Editor } from '../editor.ts';

export function labelPane(ed: Editor, name: string): HTMLElement[] {
  const labels = ed.store.state.labels ?? [];
  const at = labels.findIndex((l) => l.name === name);
  const head = el('header', 'ed-inspector-head');
  head.append(icon('tag'), el('strong', undefined, name), el('span', undefined, 'Label'));
  if (at < 0) return [head, el('p', 'ed-empty', 'This label is no longer on the table.')];
  const label = labels[at]!;
  const send = (params: Record<string, unknown>) => void ed.send('label.update', { name, ...params });
  const section = el('section', 'ed-section fp-label');
  const row = (text: string, input: HTMLElement) => {
    const node = el('label', 'ed-field');
    node.append(el('span', undefined, text), input);
    return node;
  };

  const rename = setting('label.name', 'format:label', el('input'));
  Object.assign(rename, { type: 'text', value: name, maxLength: 40 });
  rename.dataset.synced = name;
  rename.addEventListener('change', () => {
    const next = rename.value.trim();
    if (next && next !== name) send({ rename: next });
  });

  const side = setting('label.side', 'format:label', el('select'));
  for (const [value, text] of [
    ['', 'Shared out by the controller'],
    ['left', 'Left'],
    ['right', 'Right'],
  ] as const) side.append(Object.assign(el('option', undefined, text), { value }));
  side.value = label.side ?? '';
  side.addEventListener('change', () => send({ side: side.value || null }));

  const order = setting('label.order', 'format:label', el('select'));
  labels.forEach((_, index) => order.append(Object.assign(el('option', undefined, index === 0 ? 'First' : index === labels.length - 1 ? 'Last' : `${index + 1} of ${labels.length}`), { value: String(index) })));
  order.value = String(at);
  order.addEventListener('change', () => send({ order: Number(order.value) }));

  const used = (ed.store.state.top ?? []).filter((t) => t.labels?.includes(name)).length;
  section.append(
    row('Name', rename),
    row('Rail', side),
    row('Order', order),
    el('p', 'ed-hint', `${used} item${used === 1 ? '' : 's'} carry it. A label groups buttons on the controller and phones and filters this list; what is inside what is the job of groups.`),
  );
  return [head, section];
}
