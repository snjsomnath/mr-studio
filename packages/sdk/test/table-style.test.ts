// The table style (Design › Table styles) and the looks by kind of data (look-presets.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LOOK_PRESETS, MOTION_DEFAULTS, PALETTE_SETS, STYLE_DEFAULTS, carriesMeaning, guessDataKind, keepAuthored, lookPreset, paintScale, lightness, looksFor, presetProps, resolvePalette, startingLook, styleLook, styleMotion } from '../src/index.ts';

test('a style is a palette set with its variants; the table can change each within limits', () => {
  assert.deepEqual(resolvePalette().style, STYLE_DEFAULTS);
  const quiet = resolvePalette({ set: 'quiet' });
  assert.equal(quiet.set.id, 'quiet');
  assert.ok(quiet.style.lines < 1 && quiet.style.pace < 1 && quiet.style.backdrop > 0);
  assert.equal(resolvePalette({ set: 'quiet', lines: 1.4 }).style.lines, 1.4);
  assert.equal(resolvePalette({ glow: 9 }).style.glow, 2, 'clamped to its limit');
});

test('every style colour can be seen on the projected table', () => {
  for (const set of PALETTE_SETS) for (const [slot, hex] of Object.entries(set.slots)) assert.ok(lightness(hex) >= 45, `${set.id}.${slot} ${hex}`);
});

test('a look that follows the style takes its lines and glow; one changed by hand does not', () => {
  const style = { lines: 2, glow: 0.5, backdrop: 0, pace: 1 };
  const line = { id: 'l', block: 'lines', props: { width_mm: 2, glow: 0.8 } };
  assert.deepEqual(styleLook(line, style).props, { width_mm: 4, glow: 0.4 });
  assert.equal(styleLook({ ...line, props: { ...line.props, own_style: true } }, style).props!.width_mm, 2);
  const sized = styleLook({ id: 'p', block: 'points', props: { radius_mm: { by: 'pop', range: [2, 6] } } }, style).props!;
  assert.deepEqual(sized.radius_mm, { by: 'pop', range: [4, 12] });
  assert.equal(styleLook(line, STYLE_DEFAULTS), line, 'nothing to change gives the block back');
});

test('the pace speeds motion up or slows it, defaults included', () => {
  const style = { lines: 1, glow: 1, backdrop: 0, pace: 2 };
  assert.equal(styleMotion('pulse', {}, style).period_s, MOTION_DEFAULTS.pulse.period_s / 2);
  assert.equal(styleMotion('flow', { speed_mm: 10 }, style).speed_mm, 20);
  assert.equal(styleMotion('draw-in', { duration_s: 2 }, style).duration_s, 1);
});

test('colours that carry meaning are told apart from palette colours', () => {
  assert.ok(carriesMeaning({ by: 'value', kind: 'number', ramp: 'signal' }));
  assert.ok(carriesMeaning({ by: 'class', kind: 'category', scheme: 'epc' }));
  assert.ok(!carriesMeaning({ by: 'value', kind: 'number', ramp: 'sun' }));
  assert.ok(!carriesMeaning('@accent'));
});

test('the kind of data is guessed from its name, unit and columns, in English and Swedish', () => {
  assert.equal(guessDataKind({ name: 'rsrp_2027', block: 'raster' }), 'signal');
  assert.equal(guessDataKind({ name: 'grid', block: 'raster', unit: 'dBm' }), 'signal');
  assert.equal(guessDataKind({ name: 'signal change', block: 'raster' }), 'signal-change');
  assert.equal(guessDataKind({ name: 'diff', block: 'raster', unit: 'dB', range: [-12, 9] }), 'signal-change');
  assert.equal(guessDataKind({ name: 'jorddjup', block: 'raster' }), 'soil-depth');
  assert.equal(guessDataKind({ name: 'Grundvatten nivå', block: 'raster' }), 'groundwater');
  assert.equal(guessDataKind({ name: 'jordarter', block: 'fill' }), 'geology');
  assert.equal(guessDataKind({ name: 'sgu_faults', block: 'lines' }), 'faults');
  assert.equal(guessDataKind({ name: 'brunnar', block: 'points' }), 'wells');
  assert.equal(guessDataKind({ name: 'antennas', block: 'points' }), 'antennas');
  assert.equal(guessDataKind({ name: 'export_3', block: 'points', columns: [{ name: 'mast_id', kind: 'category' }] }), 'antennas');
  assert.equal(guessDataKind({ name: 'export_3', block: 'points' }), 'any');
  assert.equal(guessDataKind({ name: 'export_3', block: 'raster' }), 'measure');
});

test('every look is one of a kind of data, and every kind the guess gives has a look of its geometry', () => {
  const ids = new Set<string>();
  for (const look of LOOK_PRESETS) {
    assert.ok(!ids.has(look.id), `${look.id} is unique`);
    ids.add(look.id);
    assert.ok(look.fits.length > 0 && look.about.length > 10, look.id);
    assert.ok(!/6g|mimo/i.test(`${look.id} ${look.name} ${look.about}`), 'looks are general, not one project’s');
  }
  for (const block of ['points', 'lines', 'fill', 'raster'] as const) assert.ok(looksFor(block).fits.length >= 2, `${block} has looks for any data`);
  assert.equal(startingLook({ name: 'jorddjup', block: 'raster' }).id, 'soil-depth');
  assert.equal(startingLook({ name: 'rsrp', block: 'raster' }).id, 'signal');
  assert.equal(startingLook({ name: 'antennas', block: 'points' }).id, 'antennas', 'a look written only for the kind comes first');
  assert.equal(startingLook({ name: 'nothing known', block: 'lines' }).id, 'bright-route');
});

test('a look fills its columns from the data and says which look it is', () => {
  const geology = LOOK_PRESETS.find((p) => p.id === 'geology')!;
  const made = presetProps(geology, [{ name: 'objectid', kind: 'number' }, { name: 'jordart', kind: 'category' }]);
  assert.deepEqual(made.props.color, { by: 'jordart', kind: 'category', scheme: 'palette' });
  assert.equal(made.props.preset, 'geology');
  const antennas = presetProps(LOOK_PRESETS.find((p) => p.id === 'antennas')!, [{ name: 'azimuth', kind: 'number' }]);
  assert.equal(antennas.props.direction, 'azimuth');
  assert.equal(presetProps(LOOK_PRESETS.find((p) => p.id === 'waves')!).motion?.block, 'pulse');
});

test('another look keeps the author\'s unit, legend, cuts and, for a look of any data, the ramp (#1210)', () => {
  const before = { color: { by: 'value', kind: 'number', ramp: 'diverging', classes: 'continuous', mid: 55 }, unit: 'dB', legend: 'Road noise', hide_below: 50, opacity: 0.8 };
  const bands = lookPreset('bands')!;
  const kept = keepAuthored(bands, before, presetProps(bands).props);
  assert.deepEqual(kept.color, { by: 'value', kind: 'number', ramp: 'diverging', classes: 'natural', count: 5, mid: 55 });
  assert.equal(kept.unit, 'dB');
  assert.equal(kept.legend, 'Road noise');
  assert.equal(kept.hide_below, 50);
  assert.equal(kept.preset, 'bands');
  // A look for one kind of data brings its own scale, and keeps the author's words.
  const signal = lookPreset('signal')!;
  const own = keepAuthored(signal, before, presetProps(signal).props);
  assert.equal((own.color as { ramp: string }).ramp, 'signal');
  assert.equal(own.unit, 'dB');
});

test('own class edges survive a look of any data; a noise raster gets the noise scale (#1207, #1216)', () => {
  const own = { color: { by: 'value', kind: 'number', ramp: 'diverging', classes: 'custom', stops: [45, 50, 55, 60, 65, 70], mid: 55 }, unit: 'dB' };
  const bands = keepAuthored(lookPreset('bands')!, own, presetProps(lookPreset('bands')!).props);
  assert.deepEqual(bands.color, { by: 'value', kind: 'number', ramp: 'diverging', classes: 'custom', count: 5, mid: 55, stops: [45, 50, 55, 60, 65, 70] });
  const smooth = keepAuthored(lookPreset('smooth-ramp')!, own, presetProps(lookPreset('smooth-ramp')!).props);
  assert.equal((smooth.color as { classes: string }).classes, 'continuous');
  assert.deepEqual((smooth.color as { stops: number[] }).stops, [45, 50, 55, 60, 65, 70], 'kept aside for going back to bands');
  assert.equal(guessDataKind({ name: 'noise-laeq24h', block: 'raster' }), 'noise');
  assert.equal(looksFor('raster', 'noise').fits[0]!.id, 'road-noise');
  // Each 5 dB band takes one of the noise scale's eleven colours exactly.
  const palette = resolvePalette();
  const scale = paintScale(presetProps(lookPreset('road-noise')!).props.color as never, [{ value: 30 }, { value: 85 }], palette);
  assert.deepEqual(scale.legend.map((row) => row.color), [...palette.ramps.noise!]);
  assert.equal(scale.legend[0]!.label, '< 35');
  assert.equal(scale.legend.at(-1)!.label, '≥ 80');
  assert.ok(carriesMeaning({ by: 'value', kind: 'number', ramp: 'noise' }));
});
