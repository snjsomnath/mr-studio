// The game's music and sounds (#948), made live with Web Audio: no sound files, so nothing to
// license and nothing to download. One evolving piece that tightens while players plan, a beat
// of silence before each event lands, and a sound for every thing that happens on the table.

const NOTE = (n) => 440 * 2 ** ((n - 69) / 12);
// A minor: Am, F, C, G; the finale goes major: C, F, G, C.
const CALM = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]];
const BRIGHT = [[48, 52, 55, 60], [53, 57, 60, 65], [55, 59, 62, 67], [48, 52, 55, 64]];

export class Sound {
  constructor() {
    this.ctx = null;
    this.on = true;
    this.mood = 'silent';
    this.tension = 0;
    this.beat = 0;
    this.next = 0;
    this.timer = null;
    this.noise = null;
  }

  /** Starts the audio, once; quiet until a mood is set. */
  start() {
    if (this.ctx || typeof AudioContext === 'undefined') return;
    const ctx = new AudioContext();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.on ? 0.55 : 0;
    const comp = ctx.createDynamicsCompressor();
    this.master.connect(comp).connect(ctx.destination);
    this.music = ctx.createGain();
    this.music.gain.value = 0.5;
    this.music.connect(this.master);
    // Room: a short feedback echo makes it sound bigger than it is.
    const delay = ctx.createDelay(1);
    delay.delayTime.value = 0.28;
    const feedback = ctx.createGain();
    feedback.gain.value = 0.28;
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = 2600;
    this.room = ctx.createGain();
    this.room.gain.value = 0.35;
    this.room.connect(delay).connect(tone).connect(feedback).connect(delay);
    tone.connect(this.master);
    const length = ctx.sampleRate;
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    this.noise = buffer;
    this.next = ctx.currentTime + 0.1;
    this.timer = setInterval(() => this.schedule(), 90);
    void ctx.resume().catch(() => {});
  }

  stop() {
    clearInterval(this.timer);
    void this.ctx?.close().catch(() => {});
    this.ctx = null;
  }

  setOn(on) {
    this.on = on;
    if (this.master) this.master.gain.setTargetAtTime(on ? 0.55 : 0, this.ctx.currentTime, 0.2);
  }

  /** `calm`, `tense` (tension 0..1 rises as the plan runs out), `silent`, `bright` (the finale). */
  setMood(mood, tension = 0) {
    this.mood = mood;
    this.tension = tension;
    if (this.ctx && this.ctx.state === 'suspended') void this.ctx.resume().catch(() => {});
  }

  schedule() {
    const ctx = this.ctx;
    if (!ctx) return;
    const bpm = this.mood === 'tense' ? 96 + 24 * this.tension : 84;
    const step = 60 / bpm / 2;
    while (this.next < ctx.currentTime + 0.3) {
      this.play(this.beat, this.next, step);
      this.beat++;
      this.next += step;
    }
  }

  play(beat, at, step) {
    if (this.mood === 'silent') return;
    const bright = this.mood === 'bright';
    const chords = bright ? BRIGHT : CALM;
    const bar = Math.floor(beat / 8) % chords.length;
    const chord = chords[bar];
    const inBar = beat % 8;
    if (inBar === 0) for (const n of chord) this.pad(NOTE(n), at, step * 8);
    // Bass on the beat; doubled while tense.
    if (inBar % 2 === 0 || (this.mood === 'tense' && this.tension > 0.5)) this.pluck(NOTE(chord[0] - 12), at, 0.5, 'triangle', 0.22);
    // An arpeggio comes in as the clock runs down, and plays through the finale.
    if (bright || (this.mood === 'tense' && this.tension > 0.25)) {
      const n = chord[(beat * 3) % chord.length] + 12 + (inBar >= 4 ? 12 : 0);
      this.pluck(NOTE(n), at, 0.25, 'triangle', 0.09 + 0.06 * this.tension);
    }
    // Ticks in the last part of a plan.
    if (this.mood === 'tense' && this.tension > 0.7) this.hiss(at, 0.03, 7000, 0.05);
  }

  pad(f, at, length) {
    const ctx = this.ctx;
    const out = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = this.mood === 'tense' ? 900 + 1400 * this.tension : 900;
    out.gain.setValueAtTime(0, at);
    out.gain.linearRampToValueAtTime(0.06, at + length * 0.3);
    out.gain.linearRampToValueAtTime(0, at + length);
    for (const detune of [-7, 7]) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = f;
      osc.detune.value = detune;
      osc.connect(filter);
      osc.start(at);
      osc.stop(at + length + 0.1);
    }
    filter.connect(out).connect(this.music);
    out.connect(this.room);
  }

  pluck(f, at, length, type, level, to = this.music) {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = f;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(level, at);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    osc.connect(gain).connect(to);
    gain.connect(this.room);
    osc.start(at);
    osc.stop(at + length + 0.05);
  }

  hiss(at, length, freq, level, type = 'highpass', to = this.master) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = freq;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(level, at + Math.min(0.02, length / 4));
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    src.connect(filter).connect(gain).connect(to);
    src.start(at, Math.random() * 0.5);
    src.stop(at + length + 0.05);
    return { filter, gain };
  }

  now() {
    return this.ctx ? this.ctx.currentTime : 0;
  }

  // ---- Effects ----------------------------------------------------------------

  /** A card lands: a soft "pok" pitched by the card. */
  pop(kind) {
    if (!this.ctx) return;
    const at = this.now();
    const f = { tree: 520, garden: 420, solar: 760, renovate: 330 }[kind] ?? 500;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(f * 1.8, at);
    osc.frequency.exponentialRampToValueAtTime(f, at + 0.08);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.35, at);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.25);
    osc.connect(gain).connect(this.master);
    gain.connect(this.room);
    osc.start(at);
    osc.stop(at + 0.3);
  }

  /** A card the game refused: a short low buzz. */
  nope() {
    if (!this.ctx) return;
    this.pluck(140, this.now(), 0.18, 'square', 0.06, this.master);
  }

  /** Coins: a rising chime, one note per coin up to a few. */
  coins(count = 3, pitch = 0) {
    if (!this.ctx) return;
    const at = this.now();
    const scale = [76, 79, 83, 86, 88, 91];
    for (let i = 0; i < Math.min(count, 6); i++) this.pluck(NOTE(scale[i] + pitch), at + i * 0.07, 0.35, 'sine', 0.12, this.master);
  }

  /** Thunder: a crack and a long roll. */
  thunder() {
    if (!this.ctx) return;
    const at = this.now();
    this.hiss(at, 0.25, 1800, 0.5, 'highpass');
    const roll = this.hiss(at + 0.05, 3.2, 220, 0.8, 'lowpass');
    roll.filter.frequency.setValueAtTime(400, at);
    roll.filter.frequency.exponentialRampToValueAtTime(90, at + 3);
  }

  /** Rain for `seconds`: filtered noise that swells and fades. */
  rain(seconds, strength = 1) {
    if (!this.ctx) return;
    const at = this.now();
    const { gain } = this.hiss(at, seconds, 1200, 0.18 * strength, 'bandpass');
    gain.gain.cancelScheduledValues(at);
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.2 * strength, at + 1.2);
    gain.gain.setValueAtTime(0.2 * strength, at + seconds - 1.5);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + seconds);
  }

  /** Heat: a high cicada drone that rises. */
  heat(seconds) {
    if (!this.ctx) return;
    const at = this.now();
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(4200, at);
    const lfo = this.ctx.createOscillator();
    lfo.frequency.value = 38;
    const depth = this.ctx.createGain();
    depth.gain.value = 0.5;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.03, at + 1.5);
    gain.gain.setValueAtTime(0.03, at + seconds - 1);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + seconds);
    const am = this.ctx.createGain();
    am.gain.value = 0.5;
    lfo.connect(depth).connect(am.gain);
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 4500;
    osc.connect(am).connect(filter).connect(gain).connect(this.master);
    osc.start(at);
    lfo.start(at);
    osc.stop(at + seconds + 0.1);
    lfo.stop(at + seconds + 0.1);
  }

  /** The energy price spike: crackling sparks and a falling cash register. */
  crackle(seconds) {
    if (!this.ctx) return;
    const at = this.now();
    for (let i = 0; i < seconds * 6; i++) this.hiss(at + Math.random() * seconds, 0.04, 3000, 0.25, 'highpass');
    for (let i = 0; i < 4; i++) this.pluck(NOTE(84 - i * 3), at + 0.6 + i * 0.12, 0.2, 'square', 0.05, this.master);
  }

  /** The sun: a rising chord of chimes. */
  sunrise() {
    if (!this.ctx) return;
    const at = this.now();
    [72, 76, 79, 84, 88].forEach((n, i) => this.pluck(NOTE(n), at + i * 0.18, 1.6, 'sine', 0.1, this.master));
  }

  /** One solar roof pays: a bright ping, higher for a sunnier roof. */
  ping(roof) {
    if (!this.ctx) return;
    this.pluck(NOTE(84 + Math.round(roof * 7)), this.now(), 0.5, 'sine', 0.1, this.master);
  }

  /** A building takes damage: a low thud. */
  thud() {
    if (!this.ctx) return;
    const at = this.now();
    const osc = this.ctx.createOscillator();
    osc.frequency.setValueAtTime(120, at);
    osc.frequency.exponentialRampToValueAtTime(50, at + 0.2);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.3, at);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.3);
    osc.connect(gain).connect(this.master);
    osc.start(at);
    osc.stop(at + 0.35);
  }

  /** A bird sings: two or three quick whistles. */
  chirp() {
    if (!this.ctx) return;
    const at = this.now();
    const base = 2400 + Math.random() * 1800;
    for (let i = 0; i < 2 + Math.floor(Math.random() * 2); i++) {
      const t = at + i * 0.12;
      const osc = this.ctx.createOscillator();
      osc.frequency.setValueAtTime(base, t);
      osc.frequency.exponentialRampToValueAtTime(base * (1.3 + Math.random() * 0.4), t + 0.06);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.05, t + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
      osc.connect(gain).connect(this.master);
      gain.connect(this.room);
      osc.start(t);
      osc.stop(t + 0.1);
    }
  }

  /** The game opens: a swelling chord. */
  open() {
    if (!this.ctx) return;
    const at = this.now();
    for (const n of [45, 57, 60, 64, 69]) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = NOTE(n);
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(200, at);
      filter.frequency.exponentialRampToValueAtTime(2400, at + 3);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(0.05, at + 2.5);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 4.5);
      osc.connect(filter).connect(gain).connect(this.master);
      gain.connect(this.room);
      osc.start(at);
      osc.stop(at + 4.6);
    }
  }

  /** The winner: a short fanfare. */
  fanfare() {
    if (!this.ctx) return;
    const at = this.now();
    [[60, 0], [64, 0.15], [67, 0.3], [72, 0.45], [67, 0.75], [72, 0.9]].forEach(([n, t]) => {
      this.pluck(NOTE(n), at + t, 0.6, 'square', 0.06, this.master);
      this.pluck(NOTE(n + 12), at + t, 0.5, 'triangle', 0.05, this.master);
    });
  }

  /** The last seconds of planning: a tick. */
  tick(last) {
    if (!this.ctx) return;
    this.pluck(last ? 1320 : 990, this.now(), 0.06, 'square', 0.05, this.master);
  }
}
