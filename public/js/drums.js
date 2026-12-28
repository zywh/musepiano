// Karaoke drum track: builds a drum part from the score's bars, and plays General MIDI
// drum notes through Web Audio when no MIDI device is in use.

export const DRUM_KITS = { acoustic: 0, electronic: 24 }; // General MIDI program on channel 10
/** The kits as instrument choices for a part. */
export const DRUM_TIMBRES = { 'drum-kit': 'acoustic', 'electronic-drums': 'electronic' };
export const DRUM_STYLES = ['auto', 'ballad', 'pop', 'rock', 'disco', 'bossa', 'swing'];

const KICK = 36, RIM = 37, SNARE = 38, CLAP = 39, HAT = 42, PEDAL = 44, OPEN = 46;
const TOM_LO = 45, TOM_MID = 47, TOM_HI = 50, CRASH = 49, RIDE = 51, SHAKER = 70;

// One bar of 4/4 as sixteenth-note steps: x = normal, X = accent, o = soft.
const PATTERNS = {
  ballad: { [KICK]: 'X.........x.....', [RIM]: '....x.......x...', [HAT]: 'x.o.x.o.x.o.x.o.' },
  pop: { [KICK]: 'X.......x.x.....', [SNARE]: '....X.......X...', [HAT]: 'x.o.x.o.x.o.x.o.' },
  rock: { [KICK]: 'X.....x.X.x.....', [SNARE]: '....X.......X...', [HAT]: 'X.x.X.x.X.x.X.x.' },
  disco: { [KICK]: 'X...X...X...X...', [SNARE]: '....x.......x...', [CLAP]: '....x.......x...', [HAT]: 'o.....o.o.....o.', [OPEN]: '..x...x...x...x.' },
  bossa: { [KICK]: 'X.....xoX.....xo', [RIM]: 'x..x..x...x..x..', [SHAKER]: 'xoooxoooxoooxooo' },
};
// Swing uses triplet eighths: twelve steps to the bar.
const SWING = { [KICK]: 'x.....x.....', [PEDAL]: '...x.....x..', [RIDE]: 'X..x.xX..x.x', [SNARE]: '........o...' };
// Three-beat bars (3/4, 3/8) and compound bars (6/8, 9/8, 12/8), stepped per eighth note.
const WALTZ = { [KICK]: 'X.....', [RIM]: '..x.x.', [HAT]: 'x.x.x.' };
const COMPOUND = { [HAT]: 'xooxoo' };
const LEVEL = { X: 112, x: 88, o: 52 };

export function pickDrumStyle(score) {
  const first = score.measures[0] || { bpm: 100 };
  const bpm = first.bpm || 100;
  if (bpm < 84) return 'ballad';
  return bpm < 118 ? 'pop' : 'rock';
}

/**
 * Drum notes for a whole score: a light groove before the singing starts, a fill and
 * crash every eight bars, and a closing hit on the last bar.
 */
export function buildDrumEvents(score, styleName = 'auto') {
  if (!score || !score.measures.length) return [];
  const style = PATTERNS[styleName] || styleName === 'swing' ? styleName : pickDrumStyle(score);
  const tpb = score.tpb;
  const measures = score.measures;
  const firstWord = Math.min(...(score.voices || []).map((v) => v.lines[0]?.startTick ?? Infinity)); // Whoever sings first
  const singFrom = firstWord < Infinity ? Math.max(0, measures.findIndex((m) => m.endTick > firstWord)) : 0;
  const events = [];
  const hit = (tick, pitch, vel) => events.push({ tick: Math.round(tick), pitch, vel: Math.round(vel) });

  measures.forEach((m, i) => {
    const len = m.endTick - m.startTick;
    const full = (m.num * 4 * tpb) / m.den;
    // A pickup bar is the tail of a full bar, so the groove still lands on the beat.
    const lead = i === 0 && len < full ? full - len : 0;
    if (i === measures.length - 1 && i > 0) {
      hit(m.startTick, KICK, 112);
      hit(m.startTick, CRASH, 100);
      return;
    }

    const intro = i < singFrom;
    const since = i - singFrom;
    const sectionStart = since >= 0 && since % 8 === 0;
    const fill = (since >= 0 && since % 8 === 7) || i === singFrom - 1;
    const compound = m.den === 8 && m.num % 3 === 0 && m.num > 3;
    const three = !compound && m.num === 3;

    let pattern, step, cycle;
    if (compound) { pattern = COMPOUND; step = tpb / 2; cycle = 6; }
    else if (three) { pattern = WALTZ; step = full / 6; cycle = 6; }
    else if (style === 'swing') { pattern = SWING; step = tpb / 3; cycle = 12; }
    else { pattern = PATTERNS[style]; step = tpb / 4; cycle = 16; }

    const fillFrom = fill ? full - Math.min(full / 2, compound ? tpb * 1.5 : tpb) : Infinity;
    const place = (offset, pitch, vel) => {
      if (offset >= lead - 1 && offset - lead < len - 1) hit(m.startTick + offset - lead, pitch, vel);
    };
    for (const [p, steps] of Object.entries(pattern)) {
      const pitch = Number(p);
      if (intro && [SNARE, CLAP, RIDE, OPEN].includes(pitch)) continue;
      for (let s = 0; s * step < full - 1; s++) {
        const level = LEVEL[steps[s % cycle]];
        if (!level || s * step >= fillFrom - 1) continue;
        place(s * step, pitch, intro ? level * 0.7 : level);
      }
    }
    if (compound) {
      const groups = m.num / 3;
      for (let g = 0; g < groups; g++) {
        const at = g * tpb * 1.5;
        if (at < fillFrom - 1 && !(intro && g % 2)) place(at, g % 2 ? SNARE : KICK, g ? 92 : 108);
      }
    }
    if (fill) {
      const swung = compound || style === 'swing';
      const sub = compound ? tpb / 2 : swung ? tpb / 3 : tpb / 4;
      const toms = [SNARE, TOM_HI, TOM_MID, TOM_LO];
      const count = Math.round((full - fillFrom) / sub);
      for (let k = 0; k < count; k++) {
        place(fillFrom + k * sub, toms[Math.floor((k * toms.length) / count)], (intro ? 60 : 76) + (k * 30) / count);
      }
    }
    if (sectionStart && i > 0) place(lead, CRASH, 96);
  });

  return events.sort((a, b) => a.tick - b.tick);
}

/** Synthesised drum kits. Every voice is built from oscillators and noise, so nothing is downloaded. */
export class DrumSynth {
  constructor(ctx, output) {
    this.ctx = ctx;
    this.output = output;
    this.voices = new Set();
    this.openHat = null;
    const len = ctx.sampleRate * 2;
    this.noiseBuffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }

  envelope(at, peak, decay) {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), at + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, at + decay);
    return g;
  }

  start(source, gain, at, decay, output) {
    gain.connect(output);
    const voice = { source, gain };
    this.voices.add(voice);
    source.onended = () => { this.voices.delete(voice); gain.disconnect(); };
    source.start(at);
    source.stop(at + decay + 0.02);
    return voice;
  }

  tone(at, output, { from, to, sweep = 0.05, decay, peak, type = 'sine' }) {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(from, at);
    o.frequency.exponentialRampToValueAtTime(to, at + sweep);
    const g = this.envelope(at, peak, decay);
    o.connect(g);
    return this.start(o, g, at, decay, output);
  }

  noise(at, output, { type = 'highpass', freq, q = 0.7, decay, peak }) {
    const n = this.ctx.createBufferSource();
    n.buffer = this.noiseBuffer;
    n.loop = true;
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = this.envelope(at, peak, decay);
    n.connect(f);
    f.connect(g);
    return this.start(n, g, at, decay, output);
  }

  choke(at) {
    if (!this.openHat) return;
    this.openHat.gain.gain.cancelScheduledValues(at);
    this.openHat.gain.gain.setTargetAtTime(0.0001, at, 0.012);
    this.openHat = null;
  }

  play(note, velocity, at, kit = 'acoustic', output = this.output) {
    const v = Math.pow(velocity / 127, 1.4);
    const el = kit === 'electronic';
    switch (note) {
      case 35:
      case 36:
        if (el) this.tone(at, output, { from: 130, to: 44, sweep: 0.09, decay: 0.55, peak: v });
        else {
          this.tone(at, output, { from: 150, to: 52, sweep: 0.045, decay: 0.26, peak: v });
          this.noise(at, output, { type: 'lowpass', freq: 2600, decay: 0.018, peak: v * 0.35 });
        }
        break;
      case 38:
      case 40:
        this.tone(at, output, { from: el ? 230 : 250, to: el ? 175 : 185, decay: el ? 0.11 : 0.13, peak: v * 0.5, type: 'triangle' });
        this.noise(at, output, { freq: el ? 2400 : 1500, decay: el ? 0.14 : 0.2, peak: v * 0.55 });
        break;
      case 37:
        this.tone(at, output, { from: el ? 1750 : 820, to: el ? 1650 : 760, decay: 0.045, peak: v * 0.45, type: 'triangle' });
        this.noise(at, output, { type: 'bandpass', freq: 2400, q: 2, decay: 0.03, peak: v * 0.4 });
        break;
      case 39:
        for (const d of [0, 0.011, 0.022]) this.noise(at + d, output, { type: 'bandpass', freq: 1300, q: 1.4, decay: d === 0.022 ? 0.16 : 0.02, peak: v * 0.6 });
        break;
      case 42:
      case 44:
        this.choke(at);
        this.noise(at, output, { freq: el ? 8600 : 7000, decay: note === 44 ? 0.035 : el ? 0.045 : 0.06, peak: v * 0.3 });
        break;
      case 46:
        this.choke(at);
        this.openHat = this.noise(at, output, { freq: el ? 8200 : 6600, decay: 0.32, peak: v * 0.28 });
        break;
      case 41: case 43: case 45: case 47: case 48: case 50: {
        const f = { 41: 82, 43: 96, 45: 112, 47: 135, 48: 160, 50: 190 }[note];
        this.tone(at, output, { from: f * 1.5, to: f, sweep: 0.06, decay: el ? 0.42 : 0.3, peak: v * 0.8 });
        break;
      }
      case 49: case 52: case 55: case 57:
        this.noise(at, output, { freq: 4800, decay: el ? 1.0 : 1.5, peak: v * 0.32 });
        this.noise(at, output, { type: 'bandpass', freq: 3200, q: 0.8, decay: 0.35, peak: v * 0.18 });
        break;
      case 51: case 53: case 59:
        this.tone(at, output, { from: 3150, to: 3100, decay: 0.12, peak: v * 0.07, type: 'square' });
        this.noise(at, output, { freq: 7600, decay: 0.45, peak: v * 0.15 });
        break;
      case 54: case 69: case 70: case 82:
        this.noise(at, output, { type: 'bandpass', freq: 7200, q: 1.2, decay: note === 54 ? 0.12 : 0.05, peak: v * 0.35 });
        break;
      case 56:
        this.tone(at, output, { from: 800, to: 790, decay: 0.16, peak: v * 0.22, type: 'square' });
        break;
      case 60: case 61: case 62: case 63: case 64: case 65: case 66: {
        const f = { 60: 400, 61: 300, 62: 330, 63: 320, 64: 210, 65: 260, 66: 200 }[note];
        this.tone(at, output, { from: f * 1.15, to: f, sweep: 0.02, decay: note === 62 ? 0.07 : 0.2, peak: v * 0.6 });
        break;
      }
      default: // Blocks, claves, triangle and the rest: a short pitched tick.
        this.tone(at, output, { from: 600 + (note % 12) * 110, to: 580 + (note % 12) * 110, decay: 0.08, peak: v * 0.35, type: 'triangle' });
    }
  }

  stopAll() {
    const now = this.ctx.currentTime;
    for (const { source, gain } of this.voices) {
      gain.gain.cancelScheduledValues(now);
      gain.gain.setTargetAtTime(0.0001, now, 0.01);
      source.stop(now + 0.06);
    }
    this.openHat = null;
  }
}
