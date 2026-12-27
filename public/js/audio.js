import { DrumSynth, DRUM_KITS, DRUM_TIMBRES } from './drums.js';
import { HumVoice } from './hum.js';
import { SampledInstrument, SoundBank } from './sampler.js';
import { NEUTRAL_STRIP } from './mixer.js';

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
// Sounds that last as long as the player holds the note.
const SUSTAINED = new Set(['organ', 'accordion', 'choir', 'oohs', 'strings', 'violin', 'viola', 'cello',
  'flute', 'clarinet', 'oboe', 'sax', 'trumpet', 'horn', 'shakuhachi', 'pad']);
const LAYER_BLEND = 0.8; // layer sits just under the main instrument

export function layerGain(timbre, layer) {
  const diff = (LEVEL_DB[timbre] ?? -30) - (LEVEL_DB[layer] ?? -30);
  return Math.max(0.15, Math.min(5, LAYER_BLEND * Math.pow(10, diff / 20)));
}

/** Evens out the instruments for a channel of its own, so that equal faders sound about equally loud. */
export const evenGain = (timbre) => Math.max(0.3, Math.min(3, Math.pow(10, (-28 - (LEVEL_DB[timbre] ?? -30)) / 20)));

// General MIDI program numbers (from 0), for instruments that the app adds itself on a MIDI device.
export const GM_NUMBERS = {
  'grand-piano': 0, epiano: 4, organ: 19, accordion: 21, musicbox: 10, vibraphone: 11, choir: 52, oohs: 53, strings: 48,
  violin: 40, viola: 41, cello: 42, pizzicato: 45, harp: 46, guitar: 24, bass: 32, flute: 73, clarinet: 71, oboe: 68,
  sax: 65, trumpet: 56, horn: 60, shakuhachi: 77, koto: 107, dulcimer: 15, pad: 89,
};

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

const TEST_NOTES = [60, 64, 67, 72].map((pitch) => [pitch, 90]);

const SUNG_LEVEL = 1.6; // The voice model sings softer than the instruments play

export class AudioEngine {
  /** `notesOf` gives the notes that a channel is going to play, as [pitch, velocity]. */
  constructor({ onNote = null, onTrackLoadState = null, notesOf = () => [] } = {}) {
    this.notesOf = notesOf;
    this.onNote = onNote;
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
    this.reverbIn = null;
    this.direct = null; // Sounds that belong to no channel: metronome and test notes
    this.trackBuses = new Map();
    this.strips = new Map(); // Mixer settings by channel, kept for channels that make no sound yet
    this.oscVoices = new Map();

    this.banks = new Map(); // Timbre to its recordings, shared by all channels
    this.instruments = new Map(); // `channel|timbre` to what plays it

    this.drums = null;
    this.drumKit = 'acoustic';
    this.hum = null;
    this.humName = '';
    this.sung = new Set();
    this.sentPrograms = new Map();
    this.sentControls = new Map();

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

  get samplesLoaded() {
    return [...this.banks.values()].some((b) => b.ready.size > 0);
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
      return `Built-in audio → speakers.${this.samplesLoaded ? ' Samples ready.' : ' Samples load on play.'}`;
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
      this.reverbIn.gain.setTargetAtTime(this.masterVol, this.ctx.currentTime, 0.03);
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
      this.reverbIn = this.ctx.createGain();
      this.reverbIn.gain.value = this.masterVol;
      this.reverbIn.connect(conv);
      conv.connect(wet);
      wet.connect(comp);
      this.direct = this.ctx.createGain();
      this.direct.connect(this.masterGain);
      this.direct.connect(this.reverbIn);
      this.masterMeter = this.ctx.createAnalyser();
      lim.connect(this.masterMeter);

      this.listAudioSinks();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    return this.ctx;
  }

  configureTracks(tracks) {
    if (!this.ctx) return;
    tracks.forEach((tr, i) => this.getTrackBus(i, tr.name, tr.vol));
  }

  getTrackBus(i, name = '', vol = 0.8) {
    if (i == null || !this.ctx) return { input: this.direct };
    if (this.trackBuses.has(i)) return this.trackBuses.get(i);
    // Input, tone controls, automatic balance, fader, pan; then to the master and, in part, to the reverb.
    const ctx = this.ctx;
    const filter = (type, hz) => { const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = hz; f.gain.value = 0; return f; };
    const bus = {
      input: ctx.createGain(),
      low: filter('lowshelf', 200),
      mid: filter('peaking', 1200),
      high: filter('highshelf', 5000),
      tap: ctx.createAnalyser(),
      trim: ctx.createGain(),
      gain: ctx.createGain(),
      pan: ctx.createStereoPanner ? ctx.createStereoPanner() : null,
      reverb: ctx.createGain(),
    };
    bus.mid.Q.value = 0.8;
    bus.tap.fftSize = 2048;
    bus.input.connect(bus.low).connect(bus.mid).connect(bus.high).connect(bus.trim).connect(bus.gain);
    bus.high.connect(bus.tap);
    const out = bus.pan ? bus.gain.connect(bus.pan) : bus.gain;
    out.connect(this.masterGain);
    out.connect(bus.reverb).connect(this.reverbIn);
    this.trackBuses.set(i, bus);
    const strip = this.strips.get(i) || { ...NEUTRAL_STRIP, gain: vol ?? 0.8, pan: typeof i === 'number' ? panFor(name, i) * 100 : 0 };
    this.applyStrip(bus, strip, (param, value) => { param.value = value; });
    return bus;
  }

  applyStrip(bus, s, set = (param, value) => param.setTargetAtTime(value, this.ctx.currentTime, 0.03)) {
    set(bus.gain.gain, s.gain);
    if (bus.pan) set(bus.pan.pan, s.pan / 100);
    for (const band of ['low', 'mid', 'high']) set(bus[band].gain, s[band]);
    set(bus.reverb.gain, s.reverb / NEUTRAL_STRIP.reverb);
  }

  /**
   * Set a channel's fader (`gain`), pan, tone and reverb. A MIDI device gets the pan and the reverb, once
   * they differ from `usualPan` and the normal reverb; its volume is in the notes.
   */
  setStrip(id, s) {
    const old = this.strips.get(id);
    this.strips.set(id, s);
    const bus = this.trackBuses.get(id);
    if (bus && (!old || Object.keys(s).some((k) => s[k] !== old[k]))) this.applyStrip(bus, s);
    if (s.channel != null && this.midiOut && !this.usingSynth()) {
      this.sendControl(s.channel, 10, s.pan === s.usualPan ? 64 : 64 + Math.round(s.pan * 0.63), 64);
      this.sendControl(s.channel, 91, s.reverb === NEUTRAL_STRIP.reverb ? 40 : Math.round(s.reverb * 1.27), 40);
    }
  }

  dropChannel(id) {
    this.instruments.forEach((rec, key) => {
      if (!key.startsWith(`${id}|`)) return;
      this.sendToInstrument(rec, [0xb0, 123, 0], performance.now());
      this.instruments.delete(key);
    });
    const bus = this.trackBuses.get(id);
    if (bus) Object.values(bus).forEach((node) => node?.disconnect());
    this.trackBuses.delete(id);
    this.strips.delete(id);
  }

  /** A microphone feeds its channel's input through a rumble filter and a gentle compressor. */
  connectMic(id, stream) {
    const ctx = this.ensureContext();
    const source = ctx.createMediaStreamSource(stream);
    const rumble = ctx.createBiquadFilter();
    rumble.type = 'highpass';
    rumble.frequency.value = 85;
    const listen = ctx.createAnalyser(); // For the pitch, whatever the fader and the tone controls do
    listen.fftSize = 4096;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -24;
    comp.ratio.value = 3;
    comp.attack.value = 0.005;
    comp.release.value = 0.2;
    source.connect(rumble).connect(comp).connect(this.getTrackBus(id).input);
    rumble.connect(listen);
    return { listen, disconnect: () => [source, rumble, comp].forEach((n) => n.disconnect()) };
  }

  /** How loud a channel is before its fader: { peak, db }, with the bass weighted down as the ear does. */
  measure(id) {
    const tap = this.trackBuses.get(id)?.tap;
    if (!tap) return { peak: 0, db: -100 };
    if (!this.meterData) this.meterData = new Float32Array(2048);
    const x = this.meterData;
    tap.getFloatTimeDomainData(x);
    const k = Math.exp((-2 * Math.PI * 150) / this.ctx.sampleRate);
    let peak = 0, sum = 0, low = x[0];
    for (const v of x) {
      peak = Math.max(peak, Math.abs(v));
      low = v + (low - v) * k;
      sum += (v - low) * (v - low);
    }
    return { peak, db: 10 * Math.log10(sum / x.length + 1e-10) };
  }

  /** The level that leaves a channel, or the whole mixer for 'master', as a peak from 0 to 1. */
  meter(id) {
    if (!this.ctx) return 0;
    if (id === 'master') {
      const x = new Float32Array(this.masterMeter.fftSize);
      this.masterMeter.getFloatTimeDomainData(x);
      return x.reduce((a, v) => Math.max(a, Math.abs(v)), 0);
    }
    const bus = this.trackBuses.get(id);
    return bus ? this.measure(id).peak * bus.trim.gain.value * bus.gain.gain.value : 0;
  }

  setTrim(id, db) {
    const bus = this.trackBuses.get(id);
    if (bus) bus.trim.gain.setTargetAtTime(Math.pow(10, db / 20), this.ctx.currentTime, 0.08);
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

  /** `usual` is what the device has if nothing was ever sent, so there is no need to send it. */
  sendControl(ch, control, value, usual) {
    const key = `${this.midiOut.id}:${ch}:${control}`;
    if ((this.sentControls.get(key) ?? usual) === value) return;
    this.sentControls.set(key, value);
    this.midiOut.send([0xb0 | ch, control, value]);
  }

  /** Give a channel back to the song after an added instrument used it. */
  resetProgram(ch) {
    if (this.midiOut && this.sentPrograms.get(`${this.midiOut.id}:${ch}`)) this.sendProgram(ch, 0);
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
    const voice = { source, gain };
    source.onended = () => { gain.disconnect(); this.sung.delete(voice); };
    source.start(at, Math.max(0, offset));
    this.sung.add(voice);
    if (stopMs < Infinity) this.stopSung(at + (stopMs - whenMs) / 1000);
  }

  /** Ends the singing at a time. A phrase stays known until it is over, so that an earlier stop still reaches it. */
  stopSung(at = this.ctx?.currentTime ?? 0) {
    for (const { source, gain } of this.sung) {
      gain.gain.cancelScheduledValues(at);
      gain.gain.setTargetAtTime(0, at, 0.015);
      source.stop(at + 0.1);
    }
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
    this.sentControls.clear();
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

  bank(timbre) {
    if (!this.banks.has(timbre)) {
      this.banks.set(timbre, SoundBank.for(this.ctx, timbre, GM_PROGRAMS[timbre] || 'choir_aahs', SUSTAINED.has(timbre)));
    }
    return this.banks.get(timbre);
  }

  getInstrument(trackIdx, timbre, trackName = '', trackVol = 0.8) {
    const key = `${trackIdx == null ? 'test' : trackIdx}|${timbre}`;
    if (!this.instruments.has(key)) {
      const level = this.ctx.createGain();
      level.connect(this.getTrackBus(trackIdx, trackName, trackVol).input);
      const inst = new SampledInstrument(this.ctx, this.bank(timbre), level);
      this.instruments.set(key, { inst, stops: new Map(), timers: new Set(), level, gain: 1 });
    }
    return this.instruments.get(key);
  }

  neededNotes(trackIdx) {
    return trackIdx == null ? TEST_NOTES : this.notesOf(trackIdx);
  }

  async preloadTrack(trackIdx, timbre, layer = '', trackName = '', trackVol = 0.8) {
    if (DRUM_TIMBRES[timbre]) { // Synthesised, so there is nothing to download
      this.onTrackLoadState?.(trackIdx, 'ready');
      return true;
    }
    if (!this.ensureContext()) return false;
    const notes = this.neededNotes(trackIdx);
    const banks = [timbre, layer].filter(Boolean).map((t) => this.getInstrument(trackIdx, t, trackName, trackVol).inst.bank);
    try {
      if (!banks.every((b) => b.has(notes))) {
        this.onTrackLoadState?.(trackIdx, 'loading');
        await Promise.all(banks.map((b) => b.load(notes)));
      }
      this.onTrackLoadState?.(trackIdx, 'ready');
      return true;
    } catch {
      this.onTrackLoadState?.(trackIdx, 'failed');
      return false;
    }
  }

  /** Lets go of the recordings that neither these parts nor the added instruments use. */
  freeUnused(tracks) {
    const notes = new Map(); // Timbre to the notes it has to play
    const want = (timbre, id) => {
      if (!notes.has(timbre)) notes.set(timbre, []);
      for (const n of this.neededNotes(id)) notes.get(timbre).push(n);
    };
    tracks.forEach((tr, i) => [tr.timbre, tr.layer].filter(Boolean).forEach((t) => want(t, i)));
    this.instruments.forEach((rec, key) => {
      const [id, timbre] = key.split('|');
      const tr = tracks[id];
      if (/^\d+$/.test(id) && timbre !== tr?.timbre && timbre !== tr?.layer) {
        this.sendToInstrument(rec, [0xb0, 123, 0], performance.now());
        this.instruments.delete(key);
      } else if (!tr && id !== 'test') want(timbre, id);
    });
    this.banks.forEach((bank, timbre) => {
      if (notes.has(timbre)) bank.keep(notes.get(timbre));
      else this.banks.delete(timbre);
    });
    // The test notes load their piano again when somebody asks for them.
    this.instruments.delete('test|grand-piano');
  }

  async preloadAll(tracks = []) {
    if (!this.ensureContext()) return false;
    this.configureTracks(tracks);
    this.freeUnused(tracks);
    const loaded = await Promise.all(tracks.map((tr, i) => this.preloadTrack(i, tr.timbre, tr.layer, tr.name, tr.vol)));
    return loaded.every(Boolean);
  }

  async ensureOutput(tracks = []) {
    if (this.outputMode === 'audio') {
      this.ensureContext();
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
    const rec = this.instruments.get(`${trackIdx}|${timbre}`);
    if (rec) this.sendToInstrument(rec, [0xb0, 123, 0], performance.now());
  }

  setInstrumentGain(rec, gain) {
    if (!rec.level || rec.gain === gain) return;
    rec.gain = gain;
    rec.level.gain.setTargetAtTime(gain, this.ctx.currentTime, 0.01);
  }

  /** Passes a MIDI message to a sampled instrument. Returns whether it started a note. */
  sendToInstrument(rec, msg, whenMs) {
    const ctx = this.ctx;
    if (!ctx) return false;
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
      if (!stop) return false;
      rec.stops.set(nk, { stop, off: Infinity });
      return true;
    } else if (cmd === 0x80 || (cmd === 0x90 && vel === 0)) {
      const v = rec.stops.get(nk);
      if (!v) return false;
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
    return false;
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
        g.connect(this.direct);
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
      g.connect(this.getTrackBus(trackIdx).input);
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
        this.instruments.forEach((rec) => this.sendToInstrument(rec, msg, ts));
        this.oscSend(msg, ts, null);
        this.drums?.stopAll();
        this.hum?.silence();
        this.stopSung();
        return;
      }
      if (DRUM_TIMBRES[timbre] || (ch === 9 && timbre !== 'click')) {
        if (cmd === 0x90 && velocity > 0) this.drumSend(pitch, velocity, ts, trackIdx, 0.8, DRUM_TIMBRES[timbre]);
      } else if (timbre !== 'click') {
        const rec = this.instruments.get(`${trackIdx == null ? 'test' : trackIdx}|${timbre}`);
        if (rec) this.setInstrumentGain(rec, meta?.gain ?? 1);
        // Until its recording is here, a note is played with a simple tone. Its end goes to both.
        const played = !!rec && this.sendToInstrument(rec, msg, ts);
        if (!played) this.oscSend(msg, ts, trackIdx);
        if (layer && layer !== timbre && trackIdx != null) {
          const layRec = this.instruments.get(`${trackIdx}|${layer}`);
          if (layRec) {
            this.setInstrumentGain(layRec, layerGain(timbre, layer));
            this.sendToInstrument(layRec, msg, ts);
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
    if (this.outputMode !== 'audio') await this.initMidi();
    if (this.usingSynth()) await Promise.race([this.preloadTrack(null, 'grand-piano'), new Promise((r) => setTimeout(r, 3500))]);
    const now = performance.now();
    TEST_NOTES.forEach(([n, velocity], i) => {
      this.emit([0x90, n, velocity], now + i * 350, null, 'grand-piano');
      this.emit([0x80, n, 0], now + i * 350 + 300, null, 'grand-piano');
    });
  }
}
