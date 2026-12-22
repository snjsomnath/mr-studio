import assert from 'node:assert/strict';
import { test } from 'node:test';

import { resolvePalette } from '../src/draw/palette.ts';
import { contourLines, cutStrokes, rasterPicture, rasterProps } from '../src/draw/raster-look.ts';
import type { FieldFrame } from '../src/types.ts';

/** A 10 by 1 field of 0 to 9 m, with one cell of no data. */
const field = (): FieldFrame => {
  const data = new Float32Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  data[4] = NaN;
  return { stream: 0, field: 0, width: 10, height: 1, revision: 1, min: 0, max: 9, progress: 1, data };
};

test('a raster is coloured by value, with no data left empty', () => {
  const picture = rasterPicture(field(), rasterProps({ unit: 'm' }), resolvePalette());
  assert.deepEqual(picture.range, [0, 9]);
  const levels = [...picture.frame.data];
  assert.equal(levels[4], 0, 'no data is hidden');
  assert.equal(levels[0], 1, 'the lowest value is the first level');
  assert.equal(levels[9], 255, 'the highest value is the last level');
  assert.ok(levels[1]! < levels[2]!, 'levels follow the values');
  assert.equal(picture.colormap.stops[0]![4], 0, 'level 0 is transparent');
  assert.deepEqual(picture.cut, [], 'nothing is cut, so nothing glows');
  assert.ok(picture.legend.length > 0 && picture.legend.every((row) => row.label.endsWith(' m')));
});

test('Dig hides what is below the cut and the cut can glow', () => {
  const picture = rasterPicture(field(), rasterProps({ hide_below: 0, edge_glow: 0.8 }, { hide_below: 6 }), resolvePalette());
  const levels = [...picture.frame.data];
  assert.deepEqual(levels.slice(0, 6), [0, 0, 0, 0, 0, 0]);
  assert.ok(levels.slice(6).every((v) => v > 0));
  // A one-row field has no squares to trace; the cut itself is tested on a slope below.
  assert.equal(picture.cutGlow, 0.8);
  assert.match(picture.cutColour, /^#[0-9a-f]{6}$/);
});

/** A slope rising 1 m per cell to the right, `w` by `h` cells. */
const slope = (w: number, h: number): FieldFrame => {
  const data = new Float32Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) data[j * w + i] = i;
  return { stream: 0, field: 0, width: w, height: h, revision: 1, min: 0, max: w - 1, progress: 1, data };
};

test('the cut glows as one line traced along the exact cut value (#1019)', () => {
  const lines = contourLines(slope(10, 6), 4.5, 0);
  assert.equal(lines.length, 1, 'one unbroken line');
  const line = lines[0]!;
  assert.equal(line.length, 6, 'one point per row of squares, both ends included');
  // Cell centres sit at +0.5, so 4.5 m falls halfway between the cells at x 4.5 and 5.5.
  for (const [x] of line) assert.ok(Math.abs(x - 5) < 1e-6);
  const ys = line.map(([, y]) => y).sort((a, b) => a - b);
  assert.deepEqual([ys[0], ys[ys.length - 1]], [0.5, 5.5], 'it runs from the top row to the bottom row');
});

test('the cut moves with Dig, and a hollow is a closed ring', () => {
  const at = (dig: number) => rasterPicture(slope(10, 4), rasterProps({ hide_below: 0, edge_glow: 1 }, { hide_below: dig }), resolvePalette()).cut[0]![0]![0];
  assert.ok(at(2.5) < at(6.5), 'digging deeper moves the line along the slope');
  // A pit: 9 m everywhere but 0 m in the middle cell, cut at 4.5 m, gives a ring around it.
  const data = new Float32Array(25).fill(9);
  data[12] = 0;
  const ring = contourLines({ width: 5, height: 5, data }, 4.5, 0);
  assert.equal(ring.length, 1);
  assert.deepEqual(ring[0]![0], ring[0]![ring[0]!.length - 1], 'closed');
  assert.equal(ring[0]!.length, 5);
});

test('no data stops the line, and the glow is three strokes in table millimetres', () => {
  const field = slope(6, 6);
  for (let i = 0; i < 6; i++) field.data[3 * 6 + i] = NaN;
  assert.equal(contourLines(field, 2.5, 0).length, 2, 'a row of no data breaks it in two');
  const picture = rasterPicture(slope(10, 4), rasterProps({ hide_below: 0, edge_glow: 0.5, edge_color: '#ff8800' }, { hide_below: 4 }), resolvePalette());
  const strokes = cutStrokes(picture, [10, 4], [100, 40], 2);
  assert.equal(strokes.length, 3);
  assert.deepEqual(strokes.map((s) => s.width), [20, 9, 3.2], 'halo, inner glow and core, 10, 4.5 and 1.6 mm wide');
  assert.equal(strokes[0]!.colour, '#ff8800');
  // Cells to metres: 10 cells over 100 m, so x = 5 cells is 50 m.
  const xs = strokes[2]!.points.map(([x]) => x);
  assert.ok(xs.every((x) => x > 40 && x < 60));
  assert.deepEqual(cutStrokes({ ...picture, cutGlow: 0 }, [10, 4], [100, 40], 2), [], 'no glow, no strokes');
});

test('the stone ramp has no hue, so it never reads as part of a coloured scale (#1019)', () => {
  const stone = resolvePalette().ramps.stone!;
  assert.ok(stone.length >= 5);
  for (const hex of stone) {
    const [r, g, b] = [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16));
    assert.ok(Math.max(r!, g!, b!) - Math.min(r!, g!, b!) <= 8, `${hex} is grey`);
  }
});

test('cut-offs read from controls as numbers, and an empty one hides nothing', () => {
  const props = rasterProps({ hide_above: '' }, { hide_below: '3' });
  assert.equal(props.hide_below, 3);
  assert.equal(props.hide_above, null);
  const picture = rasterPicture(field(), rasterProps({}, { hide_above: 2 }), resolvePalette());
  assert.deepEqual([...picture.frame.data].slice(3).filter((v) => v > 0), []);
});

test('two scales in one layer read as two legends, each under its heading (#622)', async () => {
  const { lookLegend } = await import('../src/recipe/recipe.ts');
  const palette = resolvePalette();
  const depth = rasterPicture(field(), rasterProps({ unit: 'm of soil', legend: 'Soil depth' }), palette).legend;
  const rock = rasterPicture(field(), rasterProps({ unit: 'm above sea', color: { by: 'value', kind: 'number', ramp: 'ice', classes: 'continuous' } }), palette).legend;
  const rows = lookLegend([
    { block: { id: 'depth', block: 'raster', props: { legend: 'Soil depth' } }, rows: depth },
    { block: { id: 'rock-surface', block: 'raster' }, rows: rock },
    { block: { id: 'wells', block: 'points', props: { legend: 'Energy well' } }, rows: [{ id: 'wells', label: 'Energy well', color: '#ff7a45', shape: 'point' }] },
  ]);
  assert.deepEqual(
    rows.map((row) => row.group ?? null),
    [null, ...depth.map(() => 'Soil depth'), ...rock.map(() => 'Rock surface')],
    'the legend prop names a scale, else the look id in words; a single swatch needs no heading and comes first',
  );
  assert.ok(depth.length > 1 && rows.length === depth.length + rock.length + 1);
  // One scale alone needs no heading.
  assert.ok(lookLegend([{ block: { id: 'depth', block: 'raster' }, rows: depth }]).every((row) => row.group === undefined));
  // Unless its author named it: the Legend name heads it (#1223).
  assert.ok(lookLegend([{ block: { id: 'depth', block: 'raster', props: { legend: 'Soil depth' } }, rows: depth }]).every((row) => row.group === 'Soil depth'));
});
