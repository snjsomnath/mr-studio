// A recipe (the builder's working copy) as a format 4 layer, for the editor and the MCP server.
import type { Recipe, RecipeBlock } from '../types.ts';
import type * as SiteModel from '../site-types.ts';

/**
 * The blocks of a layer drawn by blocks, from a recipe (the builder's working copy, or a
 * ready-made layer such as Events): its sources become the data ids it draws, and its blocks name
 * those ids. The card is left out: its words live in the Card tab. Every block list is present,
 * empty when it has none, so a patch with it replaces the layer's lists whole.
 */
export function blocksOf(recipe: Recipe): Required<Pick<SiteModel.Layer, 'draws' | 'look' | 'motion' | 'interaction' | 'controls' | 'legend'>> & Pick<SiteModel.Layer, 'enter' | 'attract'> {
  const ids = new Map((recipe.data ?? []).map((d) => [d.id, d.dataset ?? d.id]));
  const rename = (blocks: RecipeBlock[] | undefined) => (blocks ?? []).map((b) => ({ ...b, ...(b.data ? { data: ids.get(b.data) ?? b.data } : {}) }));
  return {
    draws: [...new Set(ids.values())],
    look: rename(recipe.look),
    motion: rename(recipe.motion),
    interaction: rename(recipe.interaction),
    controls: recipe.controls ?? [],
    legend: recipe.legend ?? [],
    ...(recipe.enter ? { enter: recipe.enter } : {}),
    ...(recipe.attract ? { attract: recipe.attract } : {}),
  };
}

/** A new layer drawn by blocks, from a recipe: its blocks and its card (name, words, icon). */
export function layerOf(recipe: Recipe): SiteModel.Layer {
  const card: SiteModel.Card = { name: recipe.name };
  if (recipe.description) card.description = recipe.description;
  if (recipe.icon) card.icon = recipe.icon;
  const layer: SiteModel.Layer = { card };
  for (const [key, value] of Object.entries(blocksOf(recipe))) if (!Array.isArray(value) || value.length) (layer as Record<string, unknown>)[key] = value;
  return layer;
}
