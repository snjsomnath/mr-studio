/** Creates an element with a class and optional text. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** Sets text only when it changed, so an unchanged value costs nothing. */
export function setText(node: HTMLElement, text: string): void {
  if (node.textContent !== text) node.textContent = text;
}

/** The CSS colour of a data slot, 1 to 6. */
export function slotColor(slot: unknown, fallback = 1): string {
  // A colour of the layer's own (a feed group's, #832) is used as it is.
  if (typeof slot === 'string' && /^(#[0-9a-f]{3,8}|rgba?\([0-9., ]+\))$/i.test(slot)) return slot;
  const n = Number.isInteger(slot) && (slot as number) >= 1 && (slot as number) <= 6 ? slot : fallback;
  return `var(--mrs-data-${n})`;
}

/**
 * Fits `box` to its width (#681): sets `data-fit` to each of `steps` in turn, roomiest first,
 * until what it holds is no wider than it is. The CSS draws each step smaller, down to the
 * smallest type allowed. Nothing happens to a box that is not on screen.
 */
export function fitSteps(box: HTMLElement, steps: readonly string[]): void {
  if (!box.isConnected || box.clientWidth === 0) return;
  const fits = () => box.scrollWidth <= box.clientWidth + 1;
  delete box.dataset.fit;
  for (const step of steps) {
    if (fits()) return;
    box.dataset.fit = step;
  }
}
