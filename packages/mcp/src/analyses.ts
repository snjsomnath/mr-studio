// Known data and analyses (docs/authoring-model.md): the analyses the app runs come from
// crates/mrs-site/analyses.json, the same list the host reads. A layer needs its own `needs` plus
// the needs of the analysis it draws.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { AnalysisKind, KnownKind, LayerManifest, Needs } from '../../sdk/src/types.ts';
import { knownNeeds } from '../../sdk/src/types.ts';

export interface Analysis {
  kind: AnalysisKind;
  name: string;
  question: string;
  needs: Needs;
  uses: KnownKind[];
  kernel?: string;
  /** Its own settings (Sunlight's date and hour), kept on the data it makes, never on a layer. */
  settings?: string[];
}

/** What people call each kind of known data, and how the MCP brings it in. */
export const KNOWN: Record<KnownKind, { words: string; how: string }> = {
  buildings: { words: 'building footprints', how: "fetch them for the place (start_table with a place), or bring a file in with add_files (target buildings)" },
  terrain: { words: 'terrain', how: 'add_files with source elevation, or a GeoTIFF (target terrain)' },
  trees: { words: 'trees', how: 'add_files with source osm, or a file (target trees)' },
  streets: { words: 'streets', how: 'add_files with source osm, or a file (target streets)' },
  walkways: { words: 'walkways', how: 'add_files with source osm, or a file (target walkways)' },
  water: { words: 'water', how: 'add_files with source osm, or a file (target water)' },
  table: { words: "the table's outline", how: 'every table has it' },
};

/** Reads crates/mrs-site/analyses.json from a core checkout. */
export function readAnalyses(root: string): Analysis[] {
  const path = join(root, 'crates', 'mrs-site', 'analyses.json');
  return existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as { analyses: Analysis[] }).analyses : [];
}

/** Everything a layer needs: its own `needs` and its analysis's. */
export function layerNeeds(m: Pick<LayerManifest, 'needs' | 'analysis'>, analyses: Analysis[]): Needs {
  const out: Needs = {};
  const add = (needs: Needs | undefined) => {
    for (const [kind, columns] of Object.entries(needs ?? {}) as [KnownKind, string[]][]) out[kind] = [...new Set([...(out[kind] ?? []), ...columns])];
  };
  add(m.needs);
  add(analyses.find((a) => a.kind === m.analysis)?.needs);
  return out;
}

/** The kinds of known data a site.json has: the scene's buildings, terrain, trees and water, and the library's `streets` and `walkways` (marked `known`, or by that id). */
export function knownOfSite(m: { scene?: object; data?: object } | null | undefined): Set<KnownKind> {
  const out = new Set<KnownKind>(['table']);
  const scene = (m?.scene ?? {}) as Record<string, unknown>;
  const data = (m?.data ?? {}) as Record<string, unknown>;
  for (const k of ['buildings', 'terrain', 'trees', 'water'] as const) if (scene[k]) out.add(k);
  if (scene.mesh) out.add('buildings');
  for (const k of ['streets', 'walkways'] as const) if (data[k] || Object.values(data).some((d) => (d as { known?: string } | null)?.known === k)) out.add(k);
  return out;
}

/** The known data a site lacks for these needs, in people's words. Columns are checked by the app (GET /api/analyses). */
export function missingKnown(needs: Needs, has: Set<KnownKind>): KnownKind[] {
  return knownNeeds({ needs }).filter((k) => !has.has(k));
}

type LayerLike = { package?: string | null; draws?: string[] | null; settings?: Record<string, unknown> | null };
type DataLike = { source: string; analysis?: { kind: string; settings?: Record<string, unknown> | null } | null };

/**
 * Moves the settings that belong to the analysis a layer of an analysis package draws (Sunlight's
 * date, Wind's speed) off the layer onto that computed data, as the app does on layer.create and
 * layer.update: onto the data it already draws, or onto data with the same settings, or new data
 * `<kind>` (`<kind>-2`…) that it then draws. Returns the data id, or undefined for other layers.
 */
export function settingsToData(data: Record<string, DataLike>, layer: LayerLike, analyses: Analysis[]): string | undefined {
  const analysis = analyses.find((a) => a.kind === layer.package);
  if (!analysis) return undefined;
  const own = layer.settings ?? {};
  const moved: Record<string, unknown> = {};
  for (const k of analysis.settings ?? []) {
    if (k in own) {
      moved[k] = own[k];
      delete own[k];
    }
  }
  if (layer.settings && !Object.keys(layer.settings).length) delete layer.settings;
  const drawn = (layer.draws ?? []).find((d) => data[d]?.analysis?.kind === analysis.kind);
  if (drawn) {
    const a = data[drawn]!.analysis!;
    a.settings = { ...(a.settings ?? {}), ...moved };
    return drawn;
  }
  const same = (x: Record<string, unknown> = {}) => JSON.stringify(Object.entries(x).sort()) === JSON.stringify(Object.entries(moved).sort());
  let id = Object.keys(data).find((d) => data[d]?.analysis?.kind === analysis.kind && same(data[d]?.analysis?.settings ?? {}));
  if (!id) {
    id = analysis.kind;
    for (let n = 2; data[id]; n++) id = `${analysis.kind}-${n}`;
    data[id] = { source: 'analysis', analysis: { kind: analysis.kind, ...(Object.keys(moved).length ? { settings: moved } : {}) } };
  }
  layer.draws = [...(layer.draws ?? []), id];
  return id;
}
