// Panels linked with the table (#676): a bar, row or part whose item has an `id` stands for one
// of the layer's entities. A tap picks it for every surface (the table outlines it and plays the
// attention cue); a pick made anywhere else lights it up here and dims the rest. All of it is the
// one selection the host keeps for the layer, so the TV, the controller and the table agree.

import type { WidgetEnv } from '@mrstudio/sdk';

/** An item's link to an entity: its `id`, else nothing. */
export function itemEntity(item: { id?: unknown } | undefined): string | undefined {
  const id = item?.id;
  return typeof id === 'string' && id !== '' ? id : typeof id === 'number' && Number.isFinite(id) ? String(id) : undefined;
}

/** Wires a widget's rows to the panel's link. Without a link it does nothing. */
export function linker(env: WidgetEnv) {
  const link = env.link;
  return {
    /** Makes a new row a button that picks its entity, where the panel can be touched. */
    wire(row: HTMLElement): void {
      if (!link?.touch) return;
      const press = () => {
        const id = row.dataset.entity;
        if (!id) return;
        link.pick(link.picked() === id ? null : id);
      };
      row.addEventListener('click', press);
      row.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        press();
      });
    },
    /** Names the entity a row stands for now, or none. */
    mark(row: HTMLElement, id: string | undefined): void {
      if (!link) return;
      if (id === undefined) delete row.dataset.entity;
      else row.dataset.entity = id;
      const button = link.touch && id !== undefined;
      row.classList.toggle('mrs-linked', button);
      if (button) {
        row.setAttribute('role', 'button');
        row.tabIndex = 0;
      } else {
        row.removeAttribute('role');
        row.removeAttribute('tabindex');
      }
    },
    /** Lights up the picked row and dims the others, once the rows are marked. */
    show(rows: Iterable<HTMLElement>, box: HTMLElement): void {
      if (!link) return;
      const picked = link.picked();
      let any = false;
      for (const row of rows) {
        const on = picked !== null && row.dataset.entity === picked;
        row.classList.toggle('mrs-picked', on);
        if (link.touch && row.dataset.entity !== undefined) row.setAttribute('aria-pressed', String(on));
        any ||= on;
      }
      box.classList.toggle('mrs-has-pick', any);
    },
  };
}
