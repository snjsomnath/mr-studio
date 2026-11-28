/**
 * The opening's music (#784): one swelling, warm reveal that blooms as the dark lifts off the
 * table, timed to the build (#697). It is made here with Web Audio, not loaded, so it costs no
 * file and follows the build's length. Three takes, so a table can pick its character:
 *
 * - `bloom`: a startup-style strike. One warm chord rings at once and settles while the place builds.
 * - `reveal`: the grand reveal. A low swell and a rising harp run under the streets, then a full
 *   chord, a soft low boom and falling bells at the moment the dark lifts.
 * - `sunrise`: two chords. A hushed one swells under the build and opens into the home chord at the lift.
 *
 * Everything is in D flat major, voiced wide, through one generated hall, so the takes sound
 * like the same instrument. The chord is our own: no borrowed jingle.
 */

export type OpeningSound = 'bloom' | 'reveal' | 'sunrise';
export const OPENING_SOUNDS: readonly OpeningSound[] = ['bloom', 'reveal', 'sunrise'];
export const DEFAULT_OPENING_SOUND: OpeningSound = 'reveal';

/** When the dark starts to lift, as a part of the build (matches PHASES.lift in opening.ts). */
const LIFT = 0.72;

/** Note frequencies, from a MIDI number. */
const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

// D flat major, add nine, voiced from the bass up: Db1 Db2 Ab2 Db3 F3 Ab3 Eb4 F4 Ab4 Db5.
const HOME = [37, 49, 56, 61, 65, 68, 75, 77, 80, 85];
// G flat add nine (the four chord), for the sunrise's first breath: Gb1 Gb2 Db3 Gb3 Bb3 Db4 Ab4 Bb4.
const FOUR = [42, 54, 61, 66, 70, 73, 80, 82];
// The harp's rising run: the major pentatonic of D flat over two and a half octaves.
const RUN = [61, 63, 65, 68, 70, 73, 75, 77, 80, 82, 85, 87, 89, 92];

export function soundLength(kind: OpeningSound, buildMs: number): number {
  const lift = (buildMs / 1000) * LIFT;
  return kind === 'bloom' ? Math.max(7, buildMs / 1000 + 2) : lift + 5.5;
}

/** A hall: stereo noise falling away, darker as it falls, so the tail is soft. */
function hall(ctx: BaseAudioContext, seconds: number): ConvolverNode {
  const rate = ctx.sampleRate;
  const length = Math.floor(rate * seconds);
  const buffer = ctx.createBuffer(2, length, rate);
  let seed = 7;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  for (let c = 0; c < 2; c++) {
    const data = buffer.getChannelData(c);
    let low = 0;
    for (let i = 0; i < length; i++) {
      const t = i / length;
      // A one-pole low pass that closes over the tail.
      const k = 0.6 - 0.5 * t;
      low += k * (random() - low);
      const early = i < rate * 0.012 ? 0 : 1;
      data[i] = low * (1 - t) ** 2.6 * early;
    }
  }
  const node = ctx.createConvolver();
  node.buffer = buffer;
  return node;
}

interface Bus {
  ctx: BaseAudioContext;
  dry: AudioNode;
  wet: AudioNode;
}

/** A warm pad: per note two saws a hair apart and a triangle under them, through a low pass that opens. */
function pad(bus: Bus, notes: number[], at: number, o: { attack: number; hold: number; release: number; from: number; to: number; settle?: number; level: number; wet?: number }): void {
  const { ctx } = bus;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.Q.value = 0.8;
  filter.frequency.setValueAtTime(o.from, at);
  filter.frequency.exponentialRampToValueAtTime(o.to, at + o.attack + 0.001);
  if (o.settle) filter.frequency.exponentialRampToValueAtTime(o.settle, at + o.attack + o.hold + o.release * 0.5);
  const gain = ctx.createGain();
  const peak = o.level / Math.sqrt(notes.length);
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(peak, at + o.attack);
  gain.gain.setValueAtTime(peak, at + o.attack + o.hold);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + o.attack + o.hold + o.release);
  filter.connect(gain);
  const wet = ctx.createGain();
  wet.gain.value = o.wet ?? 0.6;
  gain.connect(bus.dry);
  gain.connect(wet).connect(bus.wet);
  const end = at + o.attack + o.hold + o.release + 0.1;
  notes.forEach((midi, i) => {
    const pan = ctx.createStereoPanner();
    pan.pan.value = notes.length > 1 ? (i / (notes.length - 1)) * 1.2 - 0.6 : 0;
    pan.connect(filter);
    const low = midi < 50;
    for (const [type, cents, level] of [
      ['sawtooth', -7, 0.5],
      ['sawtooth', 7, 0.5],
      ['triangle', 0, low ? 1.4 : 0.8],
    ] as const) {
      if (low && type === 'sawtooth') continue;
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = hz(midi);
      osc.detune.value = cents;
      const g = ctx.createGain();
      g.gain.value = level;
      osc.connect(g).connect(pan);
      osc.start(at);
      osc.stop(end);
    }
  });
}

/** A pad that grows steadily from almost nothing to full at `until`, then hands over to the chord. */
function swell(bus: Bus, notes: number[], at: number, until: number, o: { from: number; to: number; level: number }): void {
  const { ctx } = bus;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.Q.value = 1.1;
  filter.frequency.setValueAtTime(o.from, at);
  filter.frequency.exponentialRampToValueAtTime(o.to, until);
  filter.frequency.exponentialRampToValueAtTime(o.to * 2.5, until + 0.15);
  const gain = ctx.createGain();
  const peak = o.level / Math.sqrt(notes.length);
  // Heard from the start and growing evenly, rather than an exponential ramp that stays silent until the end.
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.linearRampToValueAtTime(peak * 0.1, at + 0.8);
  gain.gain.linearRampToValueAtTime(peak, until);
  gain.gain.exponentialRampToValueAtTime(0.0001, until + 1.4);
  filter.connect(gain);
  const wet = ctx.createGain();
  wet.gain.value = 0.5;
  gain.connect(bus.dry);
  gain.connect(wet).connect(bus.wet);
  notes.forEach((midi, i) => {
    const pan = ctx.createStereoPanner();
    pan.pan.value = notes.length > 1 ? (i / (notes.length - 1)) * 0.8 - 0.4 : 0;
    pan.connect(filter);
    for (const [type, cents] of [
      ['sawtooth', -6],
      ['sawtooth', 6],
      ['triangle', 0],
    ] as const) {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = hz(midi);
      osc.detune.value = cents;
      // A slow vibrato that widens as it grows, so the swell breathes.
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 4.6 + i * 0.3;
      const depth = ctx.createGain();
      depth.gain.setValueAtTime(0, at);
      depth.gain.linearRampToValueAtTime(5, until);
      lfo.connect(depth).connect(osc.detune);
      osc.connect(pan);
      osc.start(at);
      osc.stop(until + 1.5);
      lfo.start(at);
      lfo.stop(until + 1.5);
    }
  });
}

/** A glass bell: a few sine partials, the high ones dying first. */
function bell(bus: Bus, midi: number, at: number, level: number, decay = 2.4, pan = 0): void {
  const { ctx } = bus;
  const out = ctx.createStereoPanner();
  out.pan.value = pan;
  const wet = ctx.createGain();
  wet.gain.value = 0.9;
  out.connect(bus.dry);
  out.connect(wet).connect(bus.wet);
  for (const [ratio, share, life] of [
    [1, 1, 1],
    [2, 0.35, 0.6],
    [3.01, 0.18, 0.35],
    [4.2, 0.08, 0.2],
  ] as const) {
    const osc = ctx.createOscillator();
    osc.frequency.value = hz(midi) * ratio;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(level * share, at + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, at + decay * life);
    osc.connect(g).connect(out);
    osc.start(at);
    osc.stop(at + decay * life + 0.05);
  }
}

/** A harp string: a triangle that falls quickly, a little brighter at the start. */
function pluck(bus: Bus, midi: number, at: number, level: number, pan: number): void {
  const { ctx } = bus;
  const osc = ctx.createOscillator();
  osc.type = 'triangle';
  osc.frequency.value = hz(midi);
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(hz(midi) * 6, at);
  filter.frequency.exponentialRampToValueAtTime(hz(midi) * 1.5, at + 0.6);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(level, at + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0001, at + 1.6);
  const p = ctx.createStereoPanner();
  p.pan.value = pan;
  const wet = ctx.createGain();
  wet.gain.value = 1;
  osc.connect(filter).connect(g).connect(p);
  p.connect(bus.dry);
  p.connect(wet).connect(bus.wet);
  osc.start(at);
  osc.stop(at + 1.7);
}

/** A soft low boom under the reveal: a sine falling in pitch, felt more than heard. */
function boom(bus: Bus, at: number, level: number): void {
  const { ctx } = bus;
  const osc = ctx.createOscillator();
  osc.frequency.setValueAtTime(hz(37) * 1.6, at);
  osc.frequency.exponentialRampToValueAtTime(hz(25), at + 1.4);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(level, at + 0.03);
  g.gain.exponentialRampToValueAtTime(0.0001, at + 2.2);
  const wet = ctx.createGain();
  wet.gain.value = 0.3;
  osc.connect(g);
  g.connect(bus.dry);
  g.connect(wet).connect(bus.wet);
  osc.start(at);
  osc.stop(at + 2.3);
}

/** Air rising into the reveal: noise through a band that climbs, swelling and then gone. */
function rise(bus: Bus, at: number, until: number, level: number): void {
  const { ctx } = bus;
  const seconds = until - at + 0.3;
  const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let seed = 11;
  for (let i = 0; i < data.length; i++) data[i] = ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  const noise = ctx.createBufferSource();
  noise.buffer = buffer;
  const band = ctx.createBiquadFilter();
  band.type = 'bandpass';
  band.Q.value = 1.2;
  band.frequency.setValueAtTime(300, at);
  band.frequency.exponentialRampToValueAtTime(5000, until);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(level, until - 0.05);
  g.gain.exponentialRampToValueAtTime(0.0001, until + 0.25);
  noise.connect(band).connect(g);
  const wet = ctx.createGain();
  wet.gain.value = 0.8;
  g.connect(bus.dry);
  g.connect(wet).connect(bus.wet);
  noise.start(at);
  noise.stop(until + 0.3);
}

/**
 * Plays the opening's music on `ctx`, starting at `at` (seconds of the context's clock), for a
 * build `buildMs` long, at `volume` (0 to 1). Returns when it will have finished, in the same clock.
 */
export function playOpeningSound(ctx: BaseAudioContext, kind: OpeningSound, at: number, buildMs: number, volume: number, out: AudioNode = ctx.destination): number {
  const master = ctx.createGain();
  master.gain.value = volume;
  const squash = ctx.createDynamicsCompressor();
  squash.threshold.value = -14;
  squash.ratio.value = 3;
  squash.attack.value = 0.01;
  squash.release.value = 0.3;
  master.connect(squash).connect(out);
  const reverb = hall(ctx, 4.5);
  const wetLevel = ctx.createGain();
  wetLevel.gain.value = 0.55;
  reverb.connect(wetLevel).connect(master);
  const bus: Bus = { ctx, dry: master, wet: reverb };
  const lift = at + (buildMs / 1000) * LIFT;

  if (kind === 'bloom') {
    // One chord, struck: bright at once, mellowing as it rings, long and warm.
    pad(bus, HOME, at, { attack: 0.05, hold: 0.4, release: 5.5, from: 900, to: 5200, settle: 1100, level: 0.42 });
    for (const [i, midi] of [77, 80, 85, 89].entries()) bell(bus, midi, at + 0.02 + i * 0.012, 0.05, 3.2, i * 0.3 - 0.45);
    // A breath of shimmer as the dark lifts.
    for (const [i, midi] of [92, 89, 85].entries()) bell(bus, midi, lift + i * 0.16, 0.025, 2.6, 0.4 - i * 0.4);
  } else if (kind === 'reveal') {
    // A long swell under the streets (Sanjay: let it rise longer before the chord): the low
    // strings come in at once and grow all the way to the reveal, opening as the place fills,
    // with the upper voices joining halfway.
    swell(bus, [37, 49, 56], at, lift, { from: 140, to: 1100, level: 0.2 });
    swell(bus, [61, 65, 68], at + (lift - at) * 0.45, lift, { from: 300, to: 1800, level: 0.11 });
    rise(bus, lift - Math.min(3.5, (lift - at) * 0.7), lift, 0.12);
    // The harp climbs, quicker as it nears the reveal.
    RUN.forEach((midi, i) => {
      const f = i / (RUN.length - 1);
      const when = at + 1.2 + (lift - at - 1.32) * (1 - (1 - f) ** 1.7);
      pluck(bus, midi, when, 0.09 + 0.05 * f, f * 1.2 - 0.6);
    });
    // The reveal: the full chord, a soft boom, and bells falling through the hall.
    pad(bus, HOME, lift, { attack: 0.07, hold: 0.6, release: 4.6, from: 1200, to: 6000, settle: 1300, level: 0.5 });
    boom(bus, lift, 0.4);
    [97, 92, 89, 85, 80, 77].forEach((midi, i) => bell(bus, midi, lift + 0.05 + i * 0.11, 0.05 - i * 0.004, 3, i % 2 ? -0.5 : 0.5));
  } else {
    // A hushed four chord breathes in under the build, then opens into home as the dark lifts.
    pad(bus, FOUR, at, { attack: lift - at - 0.3, hold: 0.25, release: 0.9, from: 250, to: 2200, level: 0.32 });
    [80, 82, 85].forEach((midi, i) => bell(bus, midi, at + 1.2 + i * 1, 0.02, 2.6, i - 1));
    pad(bus, HOME, lift - 0.12, { attack: 0.5, hold: 0.6, release: 4.2, from: 800, to: 5000, settle: 1600, level: 0.48 });
    [85, 89, 92].forEach((midi, i) => bell(bus, midi, lift + 0.25 + i * 0.22, 0.04, 3.2, (i - 1) * 0.5));
  }
  return at + soundLength(kind, buildMs);
}

export function isOpeningSound(v: unknown): v is OpeningSound {
  return typeof v === 'string' && (OPENING_SOUNDS as readonly string[]).includes(v);
}
