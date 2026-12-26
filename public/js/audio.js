import { DrumSynth, DRUM_KITS, DRUM_TIMBRES } from './drums.js';
import { HumVoice } from './hum.js';

export const INSTRUMENTS = {
  'grand-piano': ['Grand Piano', '', 'Keys'],
  epiano: ['Electric Piano', 'electric_piano_1', 'Keys'],
  organ: ['Church Organ', 'church_organ', 'Keys'],
  accordion: ['Accordion', 'accordion', 'Keys'],
  musicbox: ['Music Box', 'music_box', 'Keys'],
  vibraphone: ['Vibraphone', 'vibraphone', 'Keys'],
  choir: ['Choir Aahs', 'choir_aahs', 'Voices'],
  oohs: ['Voice Oohs', 'voice_oohs', 'Voices'],
  strings: ['Strings', 'string_ensemble_1', 'Strings'],
  violin: ['Violin', 'violin', 'Strings'],
  viola: ['Viola', 'viola', 'Strings'],
  cello: ['Cello', 'cello', 'Strings'],
  pizzicato: ['Pizzicato', 'pizzicato_strings', 'Strings'],
  harp: ['Harp', 'orchestral_harp', 'Strings'],
  guitar: ['Nylon Guitar', 'acoustic_guitar_nylon', 'Strings'],
  bass: ['Acoustic Bass', 'acoustic_bass', 'Strings'],
  flute: ['Flute', 'flute', 'Winds'],
  clarinet: ['Clarinet', 'clarinet', 'Winds'],
  oboe: ['Oboe', 'oboe', 'Winds'],
  sax: ['Alto Sax', 'alto_sax', 'Winds'],
  trumpet: ['Trumpet', 'trumpet', 'Winds'],
  horn: ['French Horn', 'french_horn', 'Winds'],
  shakuhachi: ['Bamboo Flute (shakuhachi)', 'shakuhachi', 'East Asian'],
  koto: ['Zither (koto)', 'koto', 'East Asian'],
  dulcimer: ['Dulcimer', 'dulcimer', 'East Asian'],
  pad: ['Warm Pad', 'pad_2_warm', 'Synth'],
  'drum-kit': ['Acoustic Drum Kit', '', 'Percussion'],
  'electronic-drums': ['Electronic Drum Kit', '', 'Percussion'],
};

export const TIMBRES = {};
export const GM_PROGRAMS = {};
Object.entries(INSTRUMENTS).forEach(([id, [label, gm]]) => {
  TIMBRES[id] = label;
  if (gm) GM_PROGRAMS[id] = gm;
});

// Loudness of each instrument's samples (dB RMS over the first second, averaged
// over notes 48-76 at velocity 90). They differ by up to 20 dB, so an added layer
// is levelled against its part's main instrument; otherwise e.g. violin is
// inaudible under grand piano.
const LEVEL_DB = {
  'grand-piano': -24.1, epiano: -26.1, organ: -25.1, accordion: -34.5, musicbox: -35.8, vibraphone: -32.7,
  choir: -30.1, oohs: -28.9, strings: -25, violin: -36, viola: -33.4, cello: -30.2, pizzicato: -39.6,
  harp: -33.6, guitar: -35.2, bass: -31.7, flute: -29.8, clarinet: -27, oboe: -30.5, sax: -25.9,
  trumpet: -31.5, horn: -30.2, shakuhachi: -22.9, koto: -30.4, dulcimer: -42.7, pad: -24.2,
};
const LAYER_BLEND = 0.8; // layer sits just under the main instrument

export function layerGain(timbre, layer) {
  const diff = (LEVEL_DB[timbre] ?? -30) - (LEVEL_DB[layer] ?? -30);
  return Math.max(0.15, Math.min(5, LAYER_BLEND * Math.pow(10, diff / 20)));
}

export const MIXES = {
  choir: { label: 'Choir + piano', voices: ['choir'], piano: 'grand-piano' },
  strings: { label: 'String ensemble', voices: ['violin', 'viola', 'cello'], piano: 'grand-piano', pianoLayer: 'strings' },
  orchestra: { label: 'Orchestra', voices: ['flute', 'oboe', 'clarinet', 'horn'], voiceLayer: 'strings', piano: 'harp', pianoLayer: 'strings' },
  band: { label: 'Soft band', voices: ['sax', 'clarinet'], piano: 'epiano', pianoLayer: 'guitar' },
  eastern: { label: 'East Asian', voices: ['shakuhachi', 'violin'], piano: 'koto', pianoLayer: 'dulcimer' },
  dreamy: { label: 'Dreamy', voices: ['oohs'], voiceLayer: 'pad', piano: 'musicbox', pianoLayer: 'pad' },
};

export function isPianoName(name) {
  return /piano|钢琴|grand/i.test(name || '');
}

export function defaultTimbreFor(name) {
  if (isPianoName(name)) return 'grand-piano';
  if (/soprano|alto|tenor|bass|女高|女低|男高|男低|男中|voice|choir|vocal|声部/i.test(name || '')) return 'choir';
  return 'strings';
}

export function panFor(name, i) {
  const n = (name || '').toLowerCase();
  if (/soprano|女高/.test(n)) return -0.35;
  if (/alto|女低|女中/.test(n)) return -0.15;
  if (/tenor|男高|男中/.test(n)) return 0.15;
  if (/bass|男低/.test(n)) return 0.35;
  if (isPianoName(name)) return 0;
  const spread = [-0.3, -0.1, 0.1, 0.3, 0];
  return spread[i % spread.length];
}

const midiFreq = (n) => 440 * Math.pow(2, (n - 69) / 12);

const SUNG_LEVEL = 1.6; // The voice model sings softer than the instruments play

export class AudioEngine {
  constructor({ onNote = null, onStatus = null, onTrackLoadState = null } = {}) {
    this.onNote = onNote;
    this.onStatus = onStatus;
    this.onTrackLoadState = onTrackLoadState;

    this.midiAccess = null;
    this.midiOut = null;
    this.midiDevices = [];
    this.audioSinks = [];
    this.sinkId = '';
    this.sinkInit = false;

    this.outputMode = 'auto';
    this.masterVol = 0.9;

    this.ctx = null;
    this.masterGain = null;
    this.trackBuses = new Map();
    this.oscVoices = new Map();

    this.smplrMod = null;
    this.smplrLoading = null;
    this.smplrStorage = null;
    this.smplrInst = new Map();

    this.drums = null;
    this.drumKit = 'acoustic';
    this.hum = null;
    this.humName = '';
    this.sentPrograms = new Map();

    this.noteLog = [];
    this.restorePrefs();

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden && this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
      });
    }
  }

  restorePrefs() {
    if (typeof localStorage === 'undefined') return;
    const savedMode = localStorage.getItem('piano.outputMode');
    if (savedMode && ['auto', 'midi', 'audio', 'synth'].includes(savedMode)) {
      this.outputMode = savedMode === 'synth' ? 'audio' : savedMode;
    }
    const mv = parseFloat(localStorage.getItem('piano.masterVol'));
    if (!Number.isNaN(mv)) this.masterVol = Math.max(0, Math.min(1, mv > 1 ? mv / 100 : mv));
    this.sinkId = localStorage.getItem('piano.sinkId') || '';
  }

  get smplrLoaded() {
    return !!this.smplrMod;
  }

  get midiDevice() {
    return this.midiOut ? { id: this.midiOut.id || '', name: this.midiOut.name || '' } : null;
  }

  usingSynth() {
    const hasMidiApi = typeof navigator !== 'undefined' && !!navigator.requestMIDIAccess;
    return this.outputMode === 'audio' || (this.outputMode !== 'midi' && !this.midiOut) || !hasMidiApi;
  }

  getLatencySec() {
    return this.usingSynth() && this.ctx ? this.ctx.outputLatency || this.ctx.baseLatency || 0 : 0;
  }

  getOutputStatus() {
    if (this.outputMode === 'audio') {
      return `Built-in audio → speakers.${this.smplrMod ? ' Samples ready.' : ' Samples load on play.'}`;
    }
    if (this.outputMode === 'midi') {
      return this.midiOut ? `MIDI: ${this.midiOut.name}` : 'MIDI only — select a MIDI device in Setup.';
    }
    return this.midiOut
      ? `MIDI: ${this.midiOut.name} (auto)`
      : 'Auto: built-in audio active (no MIDI device connected).';
  }

  setOutputMode(mode) {
    const m = mode === 'synth' ? 'audio' : mode;
    this.outputMode = ['auto', 'midi', 'audio'].includes(m) ? m : 'auto';
    if (typeof localStorage !== 'undefined') localStorage.setItem('piano.outputMode', this.outputMode);
    return this.outputMode;
  }

  setMasterVolume(v) {
    let x = Number(v);
    if (Number.isNaN(x)) return false;
    if (x > 1) x /= 100;
    this.masterVol = Math.max(0, Math.min(1, x));
    if (typeof localStorage !== 'undefined') localStorage.setItem('piano.masterVol', String(this.masterVol));
    if (this.ctx && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(this.masterVol, this.ctx.currentTime, 0.03);
    }
    return true;
  }

  ensureContext() {
    if (!this.ctx) {
      const Ctx = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
      if (!Ctx) return null;
      this.ctx = new Ctx({ latencyHint: 'interactive' });
      this.trackBuses.clear();

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.masterVol;

      const hp = this.ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 30;

      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -20;
      comp.knee.value = 18;
      comp.ratio.value = 3;
      comp.attack.value = 0.004;
      comp.release.value = 0.24;

      const lim = this.ctx.createDynamicsCompressor();
      lim.threshold.value = -3;
      lim.knee.value = 0;
      lim.ratio.value = 20;
      lim.attack.value = 0.001;
      lim.release.value = 0.12;

      this.masterGain.connect(hp);
      hp.connect(comp);
      comp.connect(lim);
      lim.connect(this.ctx.destination);

      // Concert-hall convolution reverb send
      const rate = this.ctx.sampleRate;
      const len = Math.floor(rate * 2.2);
      const ir = this.ctx.createBuffer(2, len, rate);
      for (let c = 0; c < 2; c++) {
        const d = ir.getChannelData(c);
        for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6);
      }
      const conv = this.ctx.createConvolver();
      conv.buffer = ir;
      const wet = this.ctx.createGain();
      wet.gain.value = 0.16;
      this.masterGain.connect(conv);
      conv.connect(wet);
      wet.connect(comp);

      this.listAudioSinks();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    return this.ctx;
  }

  configureTracks(tracks) {
    if (!this.ctx) return;
    tracks.forEach((tr, i) => {
      const bus = this.getTrackBus(i, tr.name, tr.vol);
      if (bus && bus.pan) bus.pan.pan.value = panFor(tr.name, i);
      this.setTrackVolume(i, tr.vol);
    });
  }

  getTrackBus(i, name = '', vol = 0.8) {
    if (i == null || !this.ctx) return { input: this.masterGain, gain: this.masterGain, pan: null };
    if (this.trackBuses.has(i)) return this.trackBuses.get(i);
    const g = this.ctx.createGain();
    g.gain.value = vol != null ? vol : 0.8;
    let out = g;
    let pan = null;
    if (this.ctx.createStereoPanner) {
      pan = this.ctx.createStereoPanner();
      pan.pan.value = typeof i === 'number' ? panFor(name, i) : 0; // Drums and the guide voice sit in the middle
      g.connect(pan);
      out = pan;
    }
    out.connect(this.masterGain);
    const bus = { input: g, gain: g, pan };
    this.trackBuses.set(i, bus);
    return bus;
  }

  setTrackVolume(i, vol) {
    const bus = this.trackBuses.get(i);
    if (bus && this.ctx) {
      bus.gain.gain.setTargetAtTime(vol != null ? vol : 0.8, this.ctx.currentTime, 0.03);
    }
  }

  // ===== Karaoke drums and humming guide =====
  setDrumKit(kit) {
    this.drumKit = kit;
  }

  sendProgram(ch, program, whenMs) {
    const key = `${this.midiOut.id}:${ch}`;
    if (this.sentPrograms.get(key) === program) return;
    this.sentPrograms.set(key, program);
    this.midiOut.send([0xc0 | ch, program], whenMs);
  }

  playDrum(pitch, velocity, whenMs, durMs, vol) {
    if (this.usingSynth()) {
      this.drumSend(pitch, velocity, whenMs, 'drum', vol);
    } else if (this.midiOut) {
      const vel = Math.max(1, Math.min(127, Math.round(velocity * vol)));
      this.sendProgram(9, DRUM_KITS[this.drumKit], whenMs);
      this.midiOut.send([0x99, pitch, vel], whenMs);
      this.midiOut.send([0x89, pitch, 0], whenMs + durMs);
    }
  }

  drumSend(pitch, velocity, whenMs, bus, vol, kit = this.drumKit) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (!this.drums) this.drums = new DrumSynth(ctx, this.masterGain);
    const at = Math.max(ctx.currentTime, ctx.currentTime + (whenMs - performance.now()) / 1000);
    this.drums.play(pitch, velocity, at, kit, this.getTrackBus(bus, '', vol).input);
  }

  /** One hummed note. Speakers get the synthesised singer; a MIDI device gets its "Voice Oohs". */
  playHum(voice, pitch, whenMs, durSec, vol, midiChannel) {
    if (this.usingSynth()) {
      const ctx = this.ensureContext();
      if (!ctx) return;
      if (this.humName !== voice) {
        this.hum?.dispose();
        this.hum = new HumVoice(ctx, this.getTrackBus('guide', '', vol).input, voice);
        this.humName = voice;
      }
      this.hum.sing(pitch, 96, Math.max(ctx.currentTime, ctx.currentTime + (whenMs - performance.now()) / 1000), durSec);
    } else if (this.midiOut) {
      this.sendProgram(midiChannel, 53, whenMs);
      this.midiOut.send([0x90 | midiChannel, pitch, Math.max(1, Math.round(100 * vol))], whenMs);
      this.midiOut.send([0x80 | midiChannel, pitch, 0], whenMs + durSec * 1000);
    }
  }

  /** Plays a sung phrase from `offset` seconds into it. Only one phrase sounds at a time. */
  playSung({ samples, rate }, whenMs, offset, vol, stopMs = Infinity) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const at = Math.max(ctx.currentTime, ctx.currentTime + (whenMs - performance.now()) / 1000);
    this.stopSung(at);
    const buffer = ctx.createBuffer(1, samples.length, rate);
    buffer.copyToChannel(samples, 0);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(SUNG_LEVEL, at + 0.015);
    source.connect(gain);
    gain.connect(this.getTrackBus('guide', '', vol).input);
    source.onended = () => gain.disconnect();
    source.start(at, Math.max(0, offset));
    this.sung = { source, gain };
    if (stopMs < Infinity) this.stopSung(at + (stopMs - whenMs) / 1000);
  }

  stopSung(at = this.ctx?.currentTime ?? 0) {
    if (!this.sung) return;
    const { source, gain } = this.sung;
    gain.gain.setTargetAtTime(0, at, 0.015);
    source.stop(at + 0.1);
    this.sung = null;
  }

  async initMidi() {
    if (this.midiAccess) return this.midiAccess;
    if (typeof navigator === 'undefined' || !navigator.requestMIDIAccess) return null;
    try {
      this.midiAccess = await navigator.requestMIDIAccess();
      this.refreshMidiDevices();
      this.midiAccess.onstatechange = () => this.refreshMidiDevices();
      return this.midiAccess;
    } catch {
      return null;
    }
  }

  refreshMidiDevices() {
    if (!this.midiAccess) return [];
    const list = [];
    this.midiAccess.outputs.forEach((o, id) => list.push({ id, name: o.name || id }));
    this.midiDevices = list;
    if (this.midiOut && !this.midiAccess.outputs.has(this.midiOut.id)) this.midiOut = null;
    if (!this.midiOut && list.length) this.midiOut = this.midiAccess.outputs.get(list[0].id) || null;
    return list;
  }

  selectMidiDevice(id) {
    if (!this.midiAccess) return null;
    this.sentPrograms.clear();
    this.midiOut = id ? this.midiAccess.outputs.get(id) || null : null;
    return this.midiDevice;
  }

  async listAudioSinks() {
    if (this.sinkInit || !this.ctx || typeof this.ctx.setSinkId !== 'function') return this.audioSinks;
    if (typeof navigator === 'undefined' || !navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return [];
    this.sinkInit = true;
    try {
      const devs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audiooutput');
      this.audioSinks = devs.map((d, i) => ({ id: d.deviceId, label: d.label || `Speaker ${i + 1}` }));
      if (this.sinkId) await this.ctx.setSinkId(this.sinkId).catch(() => {});
    } catch {}
    return this.audioSinks;
  }

  async setAudioSink(deviceId) {
    this.sinkId = deviceId || '';
    if (typeof localStorage !== 'undefined') localStorage.setItem('piano.sinkId', this.sinkId);
    if (this.ctx && typeof this.ctx.setSinkId === 'function') {
      await this.ctx.setSinkId(this.sinkId);
    }
    return this.sinkId;
  }

  async loadSmplr() {
    if (this.smplrMod) return this.smplrMod;
    if (!this.smplrLoading) {
      this.smplrLoading = import('https://cdn.jsdelivr.net/npm/smplr@0.16.1/dist/index.mjs')
        .then((m) => { this.smplrMod = m; return m; })
        .catch((e) => { this.smplrLoading = null; throw e; });
    }
    return this.smplrLoading;
  }

  async getInstrument(trackIdx, timbre, trackName = '', trackVol = 0.8) {
    const key = `${trackIdx == null ? 'test' : trackIdx}|${timbre}`;
    if (this.smplrInst.has(key)) return this.smplrInst.get(key);
    const m = await this.loadSmplr();
    const ctx = this.ensureContext();
    if (!ctx) throw new Error('no AudioContext');
    if (!this.smplrStorage && m.CacheStorage) {
      try { this.smplrStorage = new m.CacheStorage(); } catch {}
    }
    const dest = trackIdx == null ? this.masterGain : this.getTrackBus(trackIdx, trackName, trackVol).input;
    const level = ctx.createGain();
    level.connect(dest);
    const base = { destination: level, volume: 105 };
    if (this.smplrStorage) base.storage = this.smplrStorage;
    const inst =
      timbre === 'grand-piano'
        ? new m.SplendidGrandPiano(ctx, base)
        : new m.Soundfont(ctx, Object.assign(base, { instrument: GM_PROGRAMS[timbre] || 'choir_aahs', kit: 'MusyngKite' }));
    const rec = { inst, stops: new Map(), timers: new Set(), timbre, level, gain: 1 };
    this.smplrInst.set(key, rec);
    return rec;
  }

  async preloadTrack(trackIdx, timbre, layer = '', trackName = '', trackVol = 0.8) {
    if (DRUM_TIMBRES[timbre]) { // Synthesised, so there is nothing to download
      this.onTrackLoadState?.(trackIdx, 'ready');
      return true;
    }
    this.onTrackLoadState?.(trackIdx, 'loading');
    try {
      const want = [timbre, layer].filter(Boolean);
      await Promise.all(
        want.map(async (t) => {
          const rec = await this.getInstrument(trackIdx, t, trackName, trackVol);
          await rec.inst.load;
        })
      );
      this.onTrackLoadState?.(trackIdx, 'ready');
      return true;
    } catch {
      this.onTrackLoadState?.(trackIdx, 'failed');
      return false;
    }
  }

  async preloadAll(tracks = []) {
    if (!this.ensureContext()) return false;
    this.configureTracks(tracks);
    try {
      await this.loadSmplr();
    } catch {
      tracks.forEach((_, i) => this.onTrackLoadState?.(i, 'failed'));
      return false;
    }
    await Promise.all(tracks.map((tr, i) => this.preloadTrack(i, tr.timbre, tr.layer, tr.name, tr.vol)));
    try {
      const rec = await this.getInstrument(null, 'grand-piano');
      await rec.inst.load;
    } catch {}
    return !!this.smplrMod;
  }

  async ensureOutput(tracks = []) {
    if (this.outputMode === 'audio') {
      this.ensureContext();
      this.onStatus?.('Loading built-in audio samples…');
      await Promise.race([this.preloadAll(tracks).catch(() => false), new Promise((r) => setTimeout(() => r(false), 3500))]);
      return this.ctx;
    }
    await this.initMidi();
    if (!this.midiOut && this.outputMode !== 'midi') {
      this.ensureContext();
      Promise.race([this.preloadAll(tracks).catch(() => false), new Promise((r) => setTimeout(() => r(false), 3000))]).catch(() => {});
    }
    return this.midiOut || this.ensureContext();
  }

  stopTimbre(trackIdx, timbre) {
    const rec = this.smplrInst.get(`${trackIdx}|${timbre}`);
    if (rec) this.smplrSend(rec, [0xb0, 123, 0], performance.now());
  }

  setInstrumentGain(rec, gain) {
    if (!rec.level || rec.gain === gain) return;
    rec.gain = gain;
    rec.level.gain.setTargetAtTime(gain, this.ctx.currentTime, 0.01);
  }

  smplrSend(rec, msg, whenMs) {
    const ctx = this.ctx;
    if (!ctx) return;
    const cmd = msg[0] & 0xf0;
    const ch = msg[0] & 15;
    const note = msg[1];
    const vel = msg[2] || 0;
    const at = Math.max(ctx.currentTime, ctx.currentTime + ((whenMs || performance.now()) - performance.now()) / 1000);
    const nk = `${ch}:${note}`;

    if (cmd === 0x90 && vel > 0) {
      const old = rec.stops.get(nk);
      if (old) old.stop(Math.min(old.off, at));
      const stop = rec.inst.start({ note, velocity: vel, time: at });
      if (stop) rec.stops.set(nk, { stop, off: Infinity });
    } else if (cmd === 0x80 || (cmd === 0x90 && vel === 0)) {
      const v = rec.stops.get(nk);
      if (!v) return;
      v.off = at;
      const release = () => {
        if (rec.stops.get(nk) === v) rec.stops.delete(nk);
        v.stop(at);
      };
      const ms = (at - ctx.currentTime) * 1000 - 60;
      if (ms <= 0) release();
      else {
        const id = setTimeout(() => { rec.timers.delete(id); release(); }, ms);
        rec.timers.add(id);
      }
    } else if (cmd === 0xb0 && note === 123) {
      rec.timers.forEach(clearTimeout);
      rec.timers.clear();
      rec.stops.forEach((v) => v.stop(at));
      rec.stops.clear();
      rec.inst.stop();
    }
  }

  releaseOscVoice(v, at) {
    v.g.gain.cancelScheduledValues(at);
    v.g.gain.setValueAtTime(Math.max(v.g.gain.value, 0.0001), at);
    v.g.gain.exponentialRampToValueAtTime(0.0001, at + 0.06);
    v.o.stop(at + 0.09);
  }

  oscSend(msg, whenMs, trackIdx) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const cmd = msg[0] & 0xf0;
    const ch = msg[0] & 15;
    const note = msg[1];
    const vel = msg[2] || 0;
    const at = Math.max(ctx.currentTime, ctx.currentTime + ((whenMs || performance.now()) - performance.now()) / 1000);
    const key = `${trackIdx == null ? 'x' : trackIdx}:${ch}:${note}`;

    if (ch === 9) {
      if (cmd === 0x90 && vel > 0) {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = 'sine';
        o.frequency.value = note === 76 ? 1800 : 1250;
        const peak = Math.max(0.05, vel / 127) * 0.4;
        g.gain.setValueAtTime(0.0001, at);
        g.gain.exponentialRampToValueAtTime(peak, at + 0.002);
        g.gain.exponentialRampToValueAtTime(0.0001, at + 0.055);
        o.connect(g);
        g.connect(this.masterGain);
        o.start(at);
        o.stop(at + 0.07);
      }
      return;
    }

    if (cmd === 0x90 && vel > 0) {
      const old = this.oscVoices.get(key);
      if (old) { this.oscVoices.delete(key); this.releaseOscVoice(old, at); }
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'triangle';
      o.frequency.value = midiFreq(note);
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(Math.max(0.02, vel / 127) * 0.6, at + 0.015);
      o.connect(g);
      g.connect(trackIdx == null ? this.masterGain : this.getTrackBus(trackIdx).input);
      o.start(at);
      this.oscVoices.set(key, { o, g });
    } else if (cmd === 0x80 || (cmd === 0x90 && vel === 0)) {
      const v = this.oscVoices.get(key);
      if (v) { this.oscVoices.delete(key); this.releaseOscVoice(v, at); }
    } else if (cmd === 0xb0 && note === 123) {
      [...this.oscVoices.values()].forEach((v) => this.releaseOscVoice(v, at));
      this.oscVoices.clear();
    }
  }

  emit(msg, whenMs, trackIdx = null, timbre = 'grand-piano', layer = '', meta = null) {
    const cmd = msg[0] & 0xf0;
    const ch = msg[0] & 15;
    const pitch = msg[1];
    const velocity = msg[2] || 0;
    const ts = whenMs || performance.now();

    if (cmd === 0x90 || cmd === 0x80) {
      const type = cmd === 0x90 && velocity > 0 ? 'on' : 'off';
      const ev = { type, ch, channel: ch, note: pitch, pitch, vel: velocity, velocity, when: Math.round(ts), whenMs: ts, trackIdx, noteId: meta?.noteId || null };
      this.noteLog.push(ev);
      if (this.noteLog.length > 500) this.noteLog.shift();
      this.onNote?.(ev);
    } else if (cmd === 0xb0 && pitch === 123) {
      this.onNote?.({ type: 'allOff', whenMs: ts });
    }

    if (this.usingSynth()) {
      if (cmd === 0xb0 && pitch === 123) {
        this.smplrInst.forEach((rec) => this.smplrSend(rec, msg, ts));
        this.oscSend(msg, ts, null);
        this.drums?.stopAll();
        this.hum?.silence();
        this.stopSung();
        return;
      }
      if (DRUM_TIMBRES[timbre] || (ch === 9 && timbre !== 'click')) {
        if (cmd === 0x90 && velocity > 0) this.drumSend(pitch, velocity, ts, trackIdx, 0.8, DRUM_TIMBRES[timbre]);
      } else if (timbre !== 'click') {
        const rec = this.smplrInst.get(`${trackIdx == null ? 'test' : trackIdx}|${timbre}`);
        if (rec) {
          this.setInstrumentGain(rec, 1);
          this.smplrSend(rec, msg, ts);
        } else this.oscSend(msg, ts, trackIdx);
        if (layer && layer !== timbre && trackIdx != null) {
          const layRec = this.smplrInst.get(`${trackIdx}|${layer}`);
          if (layRec) {
            this.setInstrumentGain(layRec, layerGain(timbre, layer));
            this.smplrSend(layRec, msg, ts);
          }
        }
      } else {
        this.oscSend(msg, ts, trackIdx);
      }
    } else if (this.midiOut) {
      if (cmd === 0x90 && DRUM_TIMBRES[timbre]) this.sendProgram(9, DRUM_KITS[DRUM_TIMBRES[timbre]], ts);
      this.midiOut.send(msg, ts);
    }
  }

  allNotesOff() {
    const now = performance.now();
    for (let ch = 0; ch < 16; ch++) this.emit([0xb0 | ch, 123, 0], now);
  }

  async playTestNotes() {
    await this.ensureOutput([]);
    const now = performance.now();
    [60, 64, 67, 72].forEach((n, i) => {
      this.emit([0x90, n, 90], now + i * 350, null, 'grand-piano');
      this.emit([0x80, n, 0], now + i * 350 + 300, null, 'grand-piano');
    });
  }
}
