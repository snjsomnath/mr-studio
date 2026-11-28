import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { LayerState, TvPage } from '@mrstudio/sdk';

import { followMatches, followProblem, PageChooser } from '../src/page-follow.ts';

const layer = (active: boolean, extra: Partial<LayerState> = {}): LayerState => ({ layer: 'x', active, params: {}, ...extra }) as LayerState;
const pages: TvPage[] = [
  { id: 'welcome', panels: [] },
  { id: 'sun', panels: [], follows: { layer: 'sunlight' } },
  { id: 'tour-2', panels: [], follows: { layer: 'tour', step: 2 } },
  { id: 'facts', panels: [] },
];
const tour = (index: number) => layer(true, { steps: { sequence: [{ layer: 'a' }, { layer: 'b' }, { layer: 'c' }] }, step: { index, count: 3, playing: false } });

test('pages that follow the table (#677) match a layer while it is on, and a step by the number the controller shows', () => {
  assert.equal(followMatches({ layer: 'sunlight' }, { sunlight: layer(true) }), true);
  assert.equal(followMatches({ layer: 'sunlight' }, { sunlight: layer(false) }), false);
  assert.equal(followMatches({ layer: 'tour', step: 2 }, { tour: tour(1) }), true);
  assert.equal(followMatches({ layer: 'tour', step: 2 }, { tour: tour(0) }), false);
  // A layer that is not a sequence counts the sub-steps that are out.
  assert.equal(followMatches({ layer: 'story', step: 2 }, { story: layer(true, { step: { index: 2, count: 4, playing: false } }) }), true);
});

test('pages that follow the table (#677) let the pages without a rule take turns until a rule matches, then keep the latest', () => {
  const chooser = new PageChooser();
  assert.deepEqual(chooser.choose(pages, {}), [0, 3]);
  assert.deepEqual(chooser.choose(pages, { sunlight: layer(true) }), [1]);
  assert.deepEqual(chooser.choose(pages, { sunlight: layer(true), tour: tour(1) }), [2]);
  // The step page goes when the tour moves on; sunlight is still on.
  assert.deepEqual(chooser.choose(pages, { sunlight: layer(true), tour: tour(2) }), [1]);
  assert.deepEqual(chooser.choose(pages, { sunlight: layer(false) }), [0, 3]);
});

test('pages that follow the table (#677) give way to the page the guide pinned', () => {
  const chooser = new PageChooser();
  assert.deepEqual(chooser.choose(pages, { sunlight: layer(true) }, 'facts'), [3]);
  assert.deepEqual(chooser.choose(pages, { sunlight: layer(true) }, 'gone'), [1]);
});

test('pages that follow the table (#677) say when a rule cannot match on this table', () => {
  assert.match(followProblem({ layer: 'nowhere' }, {}) ?? '', /not on this table/);
  assert.match(followProblem({ layer: 'tour', step: 5 }, { tour: tour(0) }) ?? '', /has 3/);
  assert.equal(followProblem({ layer: 'tour', step: 3 }, { tour: tour(0) }), undefined);
});
