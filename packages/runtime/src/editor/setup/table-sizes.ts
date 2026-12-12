import type { TableSize } from '../place/place-scale.ts';

type Invoke = (command: string, args?: object) => Promise<unknown>;

/**
 * The physical sizes of the author's own tables, newest first, for "Your table" (change 1 of the
 * editor redesign). The desktop app reads them from the tables it lists on Home; a browser has none.
 */
export async function tableSizes(): Promise<TableSize[]> {
  const invoke = (window as { __TAURI__?: { core?: { invoke?: Invoke } } }).__TAURI__?.core?.invoke;
  if (!invoke) return [];
  const sizes = await invoke('table_sizes').catch(() => null);
  return Array.isArray(sizes) ? (sizes as TableSize[]).filter((s) => s && s.width_cm > 0 && s.height_cm > 0) : [];
}
