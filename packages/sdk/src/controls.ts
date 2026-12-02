import type { Control, Params } from './types.ts';

/** Whether a control should be shown for the current params. A list in `visibleWhen` means any of those values. */
export function isVisible(control: Control, params: Params): boolean {
  if (!control.visibleWhen) return true;
  return Object.entries(control.visibleWhen).every(([key, value]) => (Array.isArray(value) ? value.includes(params[key]) : params[key] === value));
}

/**
 * Why a control has nothing to act on right now, or '' (#926). A layer publishes
 * `unavailable: { <control id>: "why" }`; the controller, phones and the editor grey the control out
 * and show the reason.
 */
export function unavailableReason(id: string, shared: Record<string, unknown> | undefined): string {
  const list = shared?.unavailable;
  if (!list || typeof list !== 'object') return '';
  const reason = (list as Record<string, unknown>)[id];
  return typeof reason === 'string' ? reason : '';
}
