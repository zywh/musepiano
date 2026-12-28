// Plays every sampled instrument: the recordings in public/sounds, the grand piano and the General
// MIDI sounds from the web. Decoded audio is large (a whole piano is over 500 MB), so the parts of a
// song share their recordings, and only those that the song needs are loaded. Sustained recordings
// loop, so that a note sounds for as long as the score holds it.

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

/**
 * The recording closest to a note and loudness; notes beyond the range use the nearest one.
 * With `loudnessFirst`, a soft recording of another note is preferred to a loud one of this note.
 */
export function pickSample(samples, note, velocity, loudnessFirst = false) {
  let best = null, bestCost = Infinity;
  for (const s of samples) {
    const far = outside(note, s.low, s.high), off = outside(velocity, s.softest, s.loudest);
    const cost = loudnessFirst ? off * 1000 + far : far * 1000 + off;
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

async function fetchSound(path) {
  const res = await fetch(new URL(path, SOUNDS));
  if (!res.ok) throw new Error(`${path}: ${res.status}`);
  return res;
}

/** Fetches a sound from the web, and keeps it in the browser for the next visit. */
async function fetchFromWeb(url) {
  const cache = await globalThis.caches?.open('smplr').catch(() => null);
  const kept = await cache?.match(url).catch(() => null);
  if (kept) return kept;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  await cache?.put(url, res.clone()).catch(() => {});
  return res;
}

const playsOgg = () => !!document.createElement('audio').canPlayType('audio/ogg');
const bytesOf = async (response) => (await response).arrayBuffer();
const WEB_GAIN = 0.68;

// A source has: samples(), the recordings there are; bytes(sample), one of them, still encoded; and how it plays.
const recordedSource = (timbre) => ({
  ...RECORDED[timbre],
  loops: !RECORDED[timbre].ring,
  samples: async () => samplesFor(timbre, await (await fetchSound('samples.json')).json()),
  bytes: (s) => bytesOf(fetchSound(s.file)),
});

const PIANO_URL = 'https://danigb.github.io/samples/splendid-grand-piano/';
const pianoSource = () => ({
  gain: WEB_GAIN, release: 0.5, linear: true, loudnessFirst: true,
  samples: async () => (await (await fetchSound('piano.json')).json()).flatMap(({ softest, loudest, files }) =>
    // Halfway between two recordings, the higher one is meant to be used: hence the 0.1.
    Object.entries(files).map(([note, file]) => ({ file, pitch: +note, low: note - 0.1, high: +note, softest, loudest, cents: 0 }))),
  bytes: (s) => bytesOf(fetchFromWeb(`${PIANO_URL}${s.file.replace('#', '%23')}.${playsOgg() ? 'ogg' : 'm4a'}`)),
});

const SEMITONES = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
/** The notes in a MIDI.js sound file, as { file, data, pitch, ... } with `data` in base 64. */
export function parseSoundfont(text) {
  return [...text.matchAll(/"([A-G])(b?)(\d)":\s*"data:[^,"]*,([^"]*)"/g)].map(([, letter, flat, octave, data]) => {
    const pitch = 12 * (Number(octave) + 1) + SEMITONES[letter] - flat.length;
    return { file: letter + flat + octave, data, pitch, low: pitch, high: pitch, softest: 0, loudest: 127, cents: 0 };
  });
}
const soundfontSource = (name, loops) => ({
  gain: 5 * WEB_GAIN, release: 0.2, linear: true, loops, chromatic: true, // These recordings are quiet, and last 3 seconds
  samples: async () => {
    const url = `https://gleitz.github.io/midi-js-soundfonts/MusyngKite/${name}-${playsOgg() ? 'ogg' : 'mp3'}.js`;
    const samples = parseSoundfont(await (await fetchFromWeb(url)).text());
    if (!samples.length) throw new Error(`${name}: no sounds`);
    return samples;
  },
  bytes: async (s) => Uint8Array.from(atob(s.data), (c) => c.charCodeAt(0)).buffer,
});

const MAX_RECORDINGS = 130; // About 1.2 MB each once decoded

/** How far apart the recordings have to be so that all instruments together, given their pitches, fit in memory. */
export function spacingFor(pitches) {
  const count = (gap) => pitches.reduce((sum, list) => sum + new Set(list.map((p) => Math.round(p / gap))).size, 0);
  return [1, 2, 3, 4, 5].find((gap) => count(gap) <= MAX_RECORDINGS) ?? 6;
}

/** The recordings of one instrument, shared by all the parts that play it. */
export class SoundBank {
  constructor(ctx, sources) {
    this.ctx = ctx;
    this.sources = sources; // The first one that works is used
    this.spacing = 1;
    this.reset();
  }

  static for(ctx, timbre, soundfont, sustained) {
    if (timbre === 'grand-piano') return new SoundBank(ctx, [pianoSource()]);
    const web = soundfontSource(soundfont, sustained);
    return new SoundBank(ctx, isRecorded(timbre) ? [recordedSource(timbre), web] : [web]);
  }

  get source() { return this.sources[0]; }

  reset() {
    this.samples = null;
    this.listing = null;
    this.jobs = new Map(); // file -> Promise of a decoded recording
    this.ready = new Map(); // sample -> { buffer, loop }
  }

  /** With a spacing of 3, a source that has every semitone uses each third one, and plays its neighbours with it. */
  get usable() {
    if (!this.source.chromatic || this.spacing === 1) return this.samples;
    return this.samples.filter((s) => s.pitch % this.spacing === 0);
  }

  /** The recordings that some notes, given as [pitch, velocity], are played with. */
  needed(notes) {
    const { usable } = this;
    return new Set(notes.map(([note, velocity]) => pickSample(usable, note, velocity, this.source.loudnessFirst)));
  }

  /** What to play a note with now: its own recording, or a close one while that is loading. */
  find(note, velocity) {
    if (!this.samples) return null;
    const pick = (list) => pickSample(list, note, velocity, this.source.loudnessFirst);
    const best = pick(this.usable);
    if (this.ready.has(best)) return best;
    const near = pick(this.ready.keys());
    return near && Math.abs(near.pitch - best.pitch) <= 4 ? near : null;
  }

  has(notes) {
    return !!this.samples && [...this.needed(notes)].every((s) => this.ready.has(s));
  }

  async load(notes) {
    const { source } = this;
    try {
      this.listing ??= source.samples();
      this.samples = await this.listing;
      const wanted = [...this.needed(notes)];
      const done = await Promise.allSettled(wanted.map((s) => this.decode(s)));
      const failed = done.find((d) => d.status === 'rejected');
      // A few missing notes are played with their neighbours, unless there is another source.
      if (failed && (this.sources.length > 1 || !this.ready.size)) throw failed.reason;
      if (source !== this.source) throw new Error('Another part has moved on to the next source');
    } catch (err) {
      if (source === this.source) {
        this.reset();
        if (this.sources.length === 1) throw err;
        this.sources.shift();
      }
      await this.load(notes);
    }
  }

  decode(sample) {
    const { jobs, ready } = this;
    if (!jobs.has(sample.file)) {
      const job = Promise.resolve(this.source.bytes(sample))
        .then((bytes) => this.ctx.decodeAudioData(bytes))
        .then((buffer) => {
          if (jobs.get(sample.file) === job) ready.set(sample, { buffer, loop: this.source.loops ? addLoop(buffer) : null });
        });
      jobs.set(sample.file, job);
      job.catch(() => jobs.delete(sample.file));
    }
    return jobs.get(sample.file);
  }

  /** Frees the memory of all recordings but those that these notes need. */
  keep(notes) {
    if (!this.samples) return;
    const wanted = new Set([...this.needed(notes)].map((s) => s.file));
    for (const s of this.ready.keys()) if (!wanted.has(s.file)) this.ready.delete(s);
    for (const file of this.jobs.keys()) if (!wanted.has(file)) this.jobs.delete(file);
  }
}

/** One part playing an instrument. */
export class SampledInstrument {
  constructor(ctx, bank, destination) {
    this.ctx = ctx;
    this.bank = bank;
    this.destination = destination;
    this.voices = new Set();
  }

  /** Starts a note and returns the function that ends it at a given time, or null if its recording is not loaded yet. */
  start({ note, velocity = 100, time = this.ctx.currentTime }) {
    const sound = this.bank.source;
    const sample = this.bank.find(note, velocity);
    if (!sample) return null;
    const { buffer, loop } = this.bank.ready.get(sample);
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = 2 ** ((note - sample.pitch + sample.cents / 100) / 12);
    if (loop) Object.assign(source, { loop: true, ...loop });
    const level = this.ctx.createGain();
    level.gain.value = sound.gain * (velocity / 127) ** 2;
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
      if (sound.linear) {
        level.gain.setValueAtTime(level.gain.value, at);
        level.gain.linearRampToValueAtTime(0, at + sound.release);
        source.stop(at + sound.release);
      } else {
        level.gain.setTargetAtTime(0, at, sound.release / 4);
        source.stop(at + sound.release * 1.5);
      }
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
