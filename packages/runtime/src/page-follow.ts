// Controller pages that follow the table (#677). A site page with `follows` comes up by itself while
// its layer is on, or while its slideshow is at its slide; the rule that matched last wins, and pages
// without a rule take turns while none matches. A guide's pin (`session.page`) beats every rule.

import type { LayerState, PageFollow, TvPage } from '@mrstudio/sdk';

/** A slideshow, as `Store.states` gives it. */
const isSlideshow = (state: LayerState) => state.layer === 'group:slideshow';

/**
 * Whether the table is where a rule says now. A step is the number the controller shows: a
 * slideshow's slide counted from 1, or how many of a layer's own steps are out. `states` are
 * the layers and groups by id (`Store.states`).
 */
export function followMatches(rule: PageFollow, states: Readonly<Record<string, LayerState>>): boolean {
  const state = states[rule.layer];
  if (!state?.active) return false;
  if (rule.step === undefined) return true;
  const at = state.step;
  if (!at) return false;
  return (isSlideshow(state) ? at.index + 1 : at.index) === rule.step;
}

/** Picks the pages that may show, by their place in `tv.pages`, remembering when each rule began to match. */
export class PageChooser {
  private readonly since = new Map<number, number>();
  private tick = 0;

  /** One page to keep up, the pages to take turns, or null for all of them. */
  choose(pages: readonly TvPage[], layers: Readonly<Record<string, LayerState>>, pinned?: string | null): number[] | null {
    const matched: number[] = [];
    let fresh = false;
    pages.forEach((page, index) => {
      if (page.follows && followMatches(page.follows, layers)) {
        if (!this.since.has(index)) {
          if (!fresh) this.tick++;
          fresh = true;
          this.since.set(index, this.tick);
        }
        matched.push(index);
      } else {
        this.since.delete(index);
      }
    });
    if (pinned) {
      const index = pages.findIndex((page) => page.id === pinned);
      if (index >= 0) return [index];
    }
    if (matched.length) {
      // The latest to match; at the same moment a step beats its layer, then the first page.
      const rank = (index: number) => this.since.get(index)! * 2 + (pages[index]!.follows!.step !== undefined ? 1 : 0);
      const best = matched.reduce((a, b) => (rank(b) > rank(a) ? b : a));
      return [best];
    }
    const free = pages.flatMap((page, index) => (page.follows ? [] : [index]));
    return free.length ? free : null;
  }
}

/** What a page's rule says, for the editor and warnings: problems with it, or none. */
export function followProblem(rule: PageFollow, states: Readonly<Record<string, LayerState>>): string | undefined {
  const state = states[rule.layer];
  if (!state) return `follows '${rule.layer}', which is not on this table`;
  if (rule.step === undefined) return undefined;
  const count = isSlideshow(state) ? state.step?.count : undefined;
  if (count !== undefined && count > 0 && rule.step > count) return `follows step ${rule.step} of '${rule.layer}', which has ${count}`;
  return undefined;
}
