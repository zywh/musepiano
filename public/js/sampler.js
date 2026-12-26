// Plays the recorded instruments in public/sounds, and makes sustained recordings loop
// so that a note sounds for as long as the score holds it.

const SOUNDS = new URL('../sounds/', import.meta.url);

// timbre: recordings to use (with the notes each set covers), the gain that matches the
// level in audio.js LEVEL_DB, and the release in seconds. `ring` marks sounds that die away.
const RECORDED = {
  strings: { sets: [['cellos', 0, 54], ['violins', 55, 127]], gain: 1.32, release: 0.3 },
  viola: { sets: [['violas', 0, 127]], gain: 0.44, release: 0.3 },
  cello: { sets: [['cellos', 0, 127]], gain: 0.7, release: 0.3 },
  flute: { sets: [['flute', 0, 127]], gain: 0.65, release: 0.2 },
  oboe: { sets: [['oboe', 0, 127]], gain: 0.8, release: 0.2 },
  clarinet: { sets: [['clarinet', 0, 127]], gain: 0.88, release: 0.2 },
  horn: { sets: [['horn', 0, 127]], gain: 0.56, release: 0.25 },
  harp: { sets: [['harp', 0, 127]], gain: 0.46, release: 0.8, ring: true },
};

export const isRecorded = (timbre) => Object.hasOwn(RECORDED, timbre);

const outside = (value, low, high) => Math.max(low - value, value - high, 0);

/** The recording closest to a note and loudness; notes beyond the range use the nearest one. */
export function pickSample(samples, note, velocity) {
  let best = null, bestCost = Infinity;
  for (const s of samples) {
    const cost = outside(note, s.low, s.high) * 1000 + outside(velocity, s.softest, s.loudest);
    if (cost < bestCost) { best = s; bestCost = cost; }
  }
  return best;
}

export function samplesFor(timbre, catalogue) {
  return RECORDED[timbre].sets.flatMap(([set, from, to]) =>
    catalogue[set].filter((s) => s.pitch >= from && s.pitch <= to));
}

/**
 * Finds a loop in the steady part of a recording and blends its end into its start, in
 * place. Works on decoded audio because every browser pads MP3 files differently.
 * Returns { loopStart, loopEnd } in seconds, or null if the recording is too short.
 */
export function addLoop(buffer) {
  const rate = buffer.sampleRate;
  const data = buffer.getChannelData(0);
  const win = Math.floor(rate * 0.05);
  const levels = [];
  for (let i = 0; i + win <= data.length; i += win) {
    let sum = 0;
    for (let j = i; j < i + win; j += 4) sum += data[j] * data[j];
    levels.push(sum);
  }
  // The end of the steady part, without the silence some encoders add.
  const loud = Math.max(...levels) * 0.02;
  let last = levels.length - 1;
  while (last > 0 && levels[last] < loud) last--;
  const end = last * win;
  if (end < rate) return null;

  const length = Math.floor(Math.min(3 * rate, end / 2));
  const fade = Math.floor(Math.min(0.5 * rate, length / 3));
  // Line the two waveforms up, so that they do not cancel each other in the blend.
  const reach = Math.floor(rate / 50);
  let start = end - length, match = -1;
  for (let at = end - length - reach; at <= end - length + reach; at += 2) {
    if (at < fade) continue;
    let dot = 0, a = 0, b = 0;
    for (let k = 4; k < fade; k += 16) {
      const x = data[end - k], y = data[at - k];
      dot += x * y; a += x * x; b += y * y;
    }
    const fit = dot / Math.sqrt(a * b || 1);
    if (fit > match) { match = fit; start = at; }
  }
  const alike = Math.max(0, match);
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const ch = buffer.getChannelData(c);
    for (let i = 0; i < fade; i++) {
      const t = (i + 1) / fade, u = 1 - t;
      const level = Math.sqrt(u * u + t * t + 2 * u * t * alike);
      ch[end - fade + i] = (ch[end - fade + i] * u + ch[start - fade + i] * t) / level;
    }
  }
  return { loopStart: start / rate, loopEnd: end / rate };
}

let catalogue = null;
const recordings = new Map(); // file -> Promise<{ buffer, loop }>, shared by all parts

async function fetchSound(path) {
  const res = await fetch(new URL(path, SOUNDS));
  if (!res.ok) throw new Error(`${path}: ${res.status}`);
  return res;
}

function loadCatalogue() {
  catalogue ??= fetchSound('samples.json').then((r) => r.json()).catch((e) => { catalogue = null; throw e; });
  return catalogue;
}

function loadRecording(ctx, file, ring) {
  if (!recordings.has(file)) {
    const job = fetchSound(file)
      .then((r) => r.arrayBuffer())
      .then((bytes) => ctx.decodeAudioData(bytes))
      .then((buffer) => ({ buffer, loop: ring ? null : addLoop(buffer) }));
    job.catch(() => recordings.delete(file));
    recordings.set(file, job);
  }
  return recordings.get(file);
}

/** One recorded instrument, with the load / start / stop interface of a smplr instrument. */
export class RecordedInstrument {
  constructor(ctx, timbre, destination) {
    this.ctx = ctx;
    this.sound = RECORDED[timbre];
    this.destination = destination;
    this.samples = [];
    this.loaded = new Map();
    this.voices = new Set();
    this.load = this.loadAll(timbre);
  }

  async loadAll(timbre) {
    const samples = samplesFor(timbre, await loadCatalogue());
    await Promise.all(samples.map(async (s) => {
      this.loaded.set(s.file, await loadRecording(this.ctx, s.file, this.sound.ring));
    }));
    this.samples = samples;
    return this;
  }

  /** Starts a note and returns the function that ends it at a given time. */
  start({ note, velocity = 100, time = this.ctx.currentTime }) {
    const sample = pickSample(this.samples, note, velocity);
    if (!sample) return () => {}; // Still loading
    const { buffer, loop } = this.loaded.get(sample.file);
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = 2 ** ((note - sample.pitch + sample.cents / 100) / 12);
    if (loop) Object.assign(source, { loop: true, ...loop });
    const level = this.ctx.createGain();
    level.gain.value = this.sound.gain * (velocity / 127) ** 2;
    source.connect(level);
    level.connect(this.destination);

    const startAt = Math.max(time, this.ctx.currentTime);
    let endAt = Infinity;
    const stop = (when = this.ctx.currentTime) => {
      const at = Math.max(when, this.ctx.currentTime);
      if (at >= endAt) return;
      endAt = at;
      level.gain.cancelScheduledValues(0);
      if (at <= startAt) { source.stop(at); return; }
      level.gain.setTargetAtTime(0, at, this.sound.release / 4);
      source.stop(at + this.sound.release * 1.5);
    };
    this.voices.add(stop);
    source.onended = () => { this.voices.delete(stop); level.disconnect(); };
    source.start(startAt);
    return stop;
  }

  stop() {
    this.voices.forEach((stop) => stop());
  }
}
