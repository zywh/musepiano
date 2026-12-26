// Humming guide voice: finds the tune in a score, and sings it with a synthesised hum.

const VOICES = {
  // Centre of the range (MIDI), and the hum's resonances as [Hz, Q, gain].
  female: { centre: 67, formants: [[330, 3, 1], [1150, 7, 0.16], [2700, 9, 0.05]], vibratoHz: 5.6, breath: 0.012 },
  male: { centre: 55, formants: [[240, 2.6, 1], [980, 7, 0.2], [2250, 9, 0.06]], vibratoHz: 5.1, breath: 0.009 },
};
export const GUIDE_VOICES = ['off', 'female', 'male'];

const average = (notes) => notes.reduce((a, n) => a + n.pitch, 0) / Math.max(1, notes.length);

/** The track that carries the tune: the sung one if there are lyrics, else the highest melodic part. */
export function findMelodyTrack(score) {
  const melodic = score.tracks.filter((t) => t.notes.length && !(t.percussion && t.role === 'other'));
  const loose = score.lyricLines.length && !melodic.some((t) => t.lyrics.length);
  if (loose) {
    // Karaoke MIDI keeps the words apart from the tune: match the part whose notes start with the syllables.
    const starts = score.lyricLines.flatMap((l) => l.syllables.map((s) => s.tick));
    const near = score.tpb / 8;
    let best = null, bestScore = 0;
    for (const t of melodic) {
      const onsets = [...new Set(t.notes.map((n) => n.startTick))];
      const hits = starts.filter((s) => onsets.some((o) => Math.abs(o - s) <= near)).length;
      const fit = (2 * hits) / (starts.length + onsets.length);
      if (fit > bestScore) { bestScore = fit; best = t; }
    }
    if (bestScore > 0.4) return best;
  }
  const sung = melodic.filter((t) => t.lyrics.length);
  return (
    sung.find((t) => t.role === 'soprano') ||
    sung.find((t) => t.role !== 'piano') ||
    sung[0] ||
    melodic.find((t) => /melod|vocal|voice|lead|主旋律|旋律|人声|唱/i.test(t.name)) ||
    melodic.find((t) => t.role === 'soprano') ||
    melodic.filter((t) => t.role !== 'piano').sort((a, b) => average(b.notes) - average(a.notes))[0] ||
    melodic[0] ||
    null
  );
}

/** The tune, one note at a time: the top note of every chord, cut where the next one starts. */
export function melodyLine(score) {
  const track = findMelodyTrack(score);
  if (!track) return [];
  const byTick = new Map();
  for (const n of track.notes) {
    const cur = byTick.get(n.startTick);
    if (!cur || n.pitch > cur.pitch) byTick.set(n.startTick, n);
  }
  const line = [];
  for (const n of [...byTick.values()].sort((a, b) => a.startTick - b.startTick)) {
    const prev = line[line.length - 1];
    // An inner note under a held melody note is accompaniment, not tune.
    if (prev && n.startTick < prev.tick + prev.d - score.tpb / 16 && n.pitch < prev.pitch - 4) continue;
    if (prev) prev.d = Math.min(prev.d, n.startTick - prev.tick);
    line.push({ tick: n.startTick, d: n.durationTicks, pitch: n.pitch });
  }
  return line;
}

export function buildGuideEvents(score, voice) {
  const cfg = VOICES[voice];
  const line = cfg ? melodyLine(score) : [];
  const octave = 12 * Math.round((cfg.centre - average(line)) / 12);
  return line.map((n) => ({ ...n, pitch: Math.max(24, Math.min(96, n.pitch + octave)) }));
}

/** A single humming singer. Notes that touch are sung legato, with a short slide between them. */
export class HumVoice {
  constructor(ctx, output, voice) {
    const cfg = VOICES[voice];
    this.ctx = ctx;
    this.lastOff = 0;
    this.gain = ctx.createGain();
    this.gain.gain.value = 0;
    this.gain.connect(output);

    // Closed-mouth tone: a voice-like spectrum with the upper harmonics falling off fast.
    const harmonics = 24;
    const imag = new Float32Array(harmonics + 1);
    for (let h = 1; h <= harmonics; h++) imag[h] = 1 / Math.pow(h, 1.35);
    this.osc = ctx.createOscillator();
    this.osc.setPeriodicWave(ctx.createPeriodicWave(new Float32Array(harmonics + 1), imag));
    this.breath = ctx.createBufferSource();
    const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.breath.buffer = noise;
    this.breath.loop = true;
    const breathGain = ctx.createGain();
    breathGain.gain.value = cfg.breath;
    this.breath.connect(breathGain);

    const body = ctx.createBiquadFilter();
    body.type = 'lowpass';
    body.frequency.value = 520;
    body.Q.value = 0.5;
    this.osc.connect(body);
    const bodyGain = ctx.createGain();
    bodyGain.gain.value = 0.55;
    body.connect(bodyGain);
    bodyGain.connect(this.gain);
    for (const [freq, q, level] of cfg.formants) {
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = freq;
      f.Q.value = q;
      const g = ctx.createGain();
      g.gain.value = level;
      this.osc.connect(f);
      breathGain.connect(f);
      f.connect(g);
      g.connect(this.gain);
    }

    this.lfo = ctx.createOscillator();
    this.lfo.frequency.value = cfg.vibratoHz;
    this.vibrato = ctx.createGain();
    this.vibrato.gain.value = 0;
    this.lfo.connect(this.vibrato);
    this.vibrato.connect(this.osc.detune);
    this.osc.start();
    this.lfo.start();
    this.breath.start();
  }

  sing(pitch, velocity, at, duration) {
    const hz = 440 * Math.pow(2, (pitch - 69) / 12);
    const level = 0.5 * Math.pow(velocity / 127, 0.8);
    const legato = at - this.lastOff < 0.06;
    const f = this.osc.frequency;
    const g = this.gain.gain;
    if (legato) f.setTargetAtTime(hz, at, 0.022);
    else {
      // Scoop up into the first note of a phrase, as singers do.
      f.setValueAtTime(hz * 0.965, at);
      f.setTargetAtTime(hz, at, 0.035);
    }
    g.setTargetAtTime(level, at, legato ? 0.03 : 0.045);
    this.vibrato.gain.setTargetAtTime(0, at, 0.02);
    if (duration > 0.45) this.vibrato.gain.setTargetAtTime(22, at + 0.3, 0.2);
    this.lastOff = at + duration;
    g.setTargetAtTime(0, Math.max(at + 0.04, this.lastOff - 0.03), 0.05);
  }

  silence() {
    const now = this.ctx.currentTime;
    for (const p of [this.gain.gain, this.osc.frequency, this.vibrato.gain]) p.cancelScheduledValues(now);
    this.gain.gain.setTargetAtTime(0, now, 0.02);
    this.lastOff = 0;
  }

  dispose() {
    this.silence();
    const end = this.ctx.currentTime + 0.2;
    this.osc.onended = () => this.gain.disconnect();
    [this.osc, this.lfo, this.breath].forEach((n) => n.stop(end));
  }
}
