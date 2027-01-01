import { updateAudioSession } from './audio-session.js';
import { DrumSynth, DRUM_KITS, DRUM_TIMBRES } from './drums.js';
import { HumVoice } from './hum.js';
import { SampledInstrument, SoundBank, isRecorded, spacingFor } from './sampler.js';
import { NEUTRAL_STRIP } from './mixer.js';
import { GM_NUMBERS, INSTRUMENTS, LEVEL_DB, SUSTAINED } from './instruments.js';
import { every } from './steady-timer.js';

// Bluetooth takes 0.1 to 0.3 seconds. Browsers sometimes report far more for it, which is wrong.
const MAX_LATENCY_SEC = 0.4;
const RESUME_MS = 1000;

export const TIMBRES = {};
export const GM_PROGRAMS = {};
Object.entries(INSTRUMENTS).forEach(([id, [label, gm]]) => {
  TIMBRES[id] = label;
  if (gm) GM_PROGRAMS[id] = gm;
});

/** Evens out the instruments for a channel of its own, so that equal faders sound about equally loud. */
export const evenGain = (timbre) => Math.max(0.3, Math.min(3, Math.pow(10, (-28 - (LEVEL_DB[timbre] ?? -30)) / 20)));

/** Brings quiet instruments up towards the choir, so that a violin part is not lost under the piano. */
export const partGain = (timbre) => {
  const level = LEVEL_DB[timbre] ?? -30;
  return Math.max(0.5, Math.min(3, Math.pow(10, (Math.max(-30, Math.min(-24, level)) - level) / 20)));
};

export const MIXES = {
  choir: { label: 'Choir + piano', voices: ['choir'], piano: 'grand-piano' },
  strings: { label: 'String ensemble', voices: ['violin', 'viola', 'cello'], piano: 'grand-piano' },
  orchestra: { label: 'Orchestra', voices: ['flute', 'oboe', 'clarinet', 'horn'], piano: 'harp' },
  band: { label: 'Soft band', voices: ['sax', 'clarinet'], piano: 'epiano' },
  eastern: { label: 'East Asian', voices: ['shakuhachi', 'violin'], piano: 'koto' },
  dreamy: { label: 'Dreamy', voices: ['oohs'], piano: 'musicbox' },
};

export function isPianoName(name) {
  return /piano|钢琴|grand/i.test(name || '');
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
const VIRTUAL_MIDI = /\biac driver\b|\bmidi through\b/i; // Loopback ports skipped during auto-selection

export class AudioEngine {
  /** `notesOf` gives the notes that a channel is going to play, as [pitch, velocity]. */
  constructor({ onNote = null, onSoundBack = null, onTrackLoadState = null, notesOf = () => [] } = {}) {
    this.notesOf = notesOf;
    this.onNote = onNote;
    this.onSoundBack = onSoundBack; // The sound goes on after an interruption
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
    this.spacing = 1; // Semitones between the recordings in use, see SoundBank.thin
    this.instruments = new Map(); // `channel|timbre` to what plays it

    this.drums = null;
    this.drumKit = 'acoustic';
    this.hum = null;
    this.humName = '';
    this.sung = new Set();
    this.sentPrograms = new Map();
    this.sentControls = new Map();

    this.cutOff = false; // The browser took the sound away after it had been on: a phone call, Siri, a locked screen

    this.noteLog = [];
    this.restorePrefs();

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden && this.ctx && this.ctx.state !== 'running' && this.ctx.state !== 'closed') {
          this.ctx.resume()?.catch(() => {});
        }
      });
      // Some browsers give the sound back only within a tap.
      document.addEventListener('click', () => { if (this.cutOff) this.ctx.resume()?.catch(() => {}); }, true);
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
    if (!this.usingSynth() || !this.ctx) return 0;
    const { outputLatency, baseLatency } = this.ctx;
    return (outputLatency <= MAX_LATENCY_SEC && outputLatency) || baseLatency || 0;
  }

  /** Follow whether the browser lets this page sound, once it has done so. */
  watchContext() {
    const { state } = this.ctx;
    if (state === 'closed') return;
    if (state === 'running') this.hasSounded = true;
    const cutOff = !!this.hasSounded && state !== 'running';
    if (cutOff === this.cutOff) return;
    if (cutOff && this.usingSynth()) this.allNotesOff();
    this.cutOff = cutOff;
    this.stopRetry?.();
    this.stopRetry = null;
    if (cutOff) {
      const retry = () => this.ctx.resume()?.catch(() => {});
      this.stopRetry = every(RESUME_MS, retry);
      retry();
    } else this.onSoundBack?.();
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('piano:sound', { detail: { cutOff } }));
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
    if (this.outputMode === 'midi' && !this.midiOut) this.refreshMidiDevices();
    else if (this.outputMode === 'auto' && this.midiOut && VIRTUAL_MIDI.test(this.midiOut.name)) {
      this.midiOut = null;
      this.refreshMidiDevices();
    }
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
    updateAudioSession();
    if (!this.ctx) {
      const Ctx = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
      if (!Ctx) return null;
      this.ctx = new Ctx({ latencyHint: 'interactive' });
      this.ctx.addEventListener?.('statechange', () => this.watchContext());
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
    if (this.ctx.state !== 'running' && this.ctx.state !== 'closed') this.ctx.resume()?.catch(() => {});
    return this.ctx;
  }

  configureTracks(tracks) {
    if (!this.ctx) return;
    tracks.forEach((tr, i) => { if (!tr.jianpu) this.getTrackBus(i, tr.name, tr.vol); });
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
    if (this.cutOff) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (!this.drums) this.drums = new DrumSynth(ctx, this.masterGain);
    const at = Math.max(ctx.currentTime, ctx.currentTime + (whenMs - performance.now()) / 1000);
    this.drums.play(pitch, velocity, at, kit, this.getTrackBus(bus, '', vol).input);
  }

  /** One hummed note. Speakers get the synthesised singer; a MIDI device gets its "Voice Oohs". */
  playHum(voice, pitch, whenMs, durSec, vol, midiChannel) {
    if (this.usingSynth()) {
      if (this.cutOff) return;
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
    if (this.cutOff) return;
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
    const voice = { source, gain, stopAt: Infinity };
    source.onended = () => { gain.disconnect(); this.sung.delete(voice); };
    source.start(at, Math.max(0, offset));
    this.sung.add(voice);
    if (stopMs < Infinity) this.stopSung(at + (stopMs - whenMs) / 1000);
  }

  /** Ends the singing at a time. A phrase stays known until it is over, so that an earlier stop still reaches it. */
  stopSung(at = this.ctx?.currentTime ?? 0) {
    for (const voice of this.sung) {
      if (at >= (voice.stopAt ?? Infinity)) continue;
      voice.gain.gain.cancelScheduledValues(at);
      voice.gain.gain.setTargetAtTime(0, at, 0.015);
      voice.stopAt = at;
      try { voice.source.stop(at + 0.1); } catch {}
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
    if (!this.midiOut && list.length) {
      const pick = this.outputMode === 'auto' ? list.find((d) => !VIRTUAL_MIDI.test(d.name)) : list[0];
      this.midiOut = pick ? this.midiAccess.outputs.get(pick.id) || null : null;
    }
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
      this.banks.get(timbre).spacing = this.spacing;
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

  async preloadTrack(trackIdx, timbre, trackName = '', trackVol = 0.8) {
    if (DRUM_TIMBRES[timbre]) { // Synthesised, so there is nothing to download
      this.onTrackLoadState?.(trackIdx, 'ready');
      return true;
    }
    if (!this.ensureContext()) return false;
    const notes = this.neededNotes(trackIdx);
    if (!notes.length) { // Another device plays this part
      this.onTrackLoadState?.(trackIdx, 'ready');
      return true;
    }
    const { bank } = this.getInstrument(trackIdx, timbre, trackName, trackVol).inst;
    try {
      if (!bank.has(notes)) {
        this.onTrackLoadState?.(trackIdx, 'loading');
        await bank.load(notes);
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
    tracks.forEach((tr, i) => want(tr.timbre, i));
    this.instruments.forEach((rec, key) => {
      const [id, timbre] = key.split('|');
      const tr = tracks[id];
      if (/^\d+$/.test(id) && timbre !== tr?.timbre) {
        this.sendToInstrument(rec, [0xb0, 123, 0], performance.now());
        this.instruments.delete(key);
      } else if (!tr && id !== 'test') want(timbre, id);
    });
    // A song for a whole orchestra would fill the memory of a phone.
    const pitches = [...notes].filter(([timbre]) => !isRecorded(timbre) && GM_PROGRAMS[timbre]).map(([, list]) => list.map(([pitch]) => pitch));
    this.spacing = spacingFor(pitches);
    this.banks.forEach((bank, timbre) => {
      bank.spacing = this.spacing;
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
    const loaded = await Promise.all(tracks.map((tr, i) => this.preloadTrack(i, tr.timbre, tr.name, tr.vol)));
    return loaded.every(Boolean);
  }

  async ensureOutput(tracks = []) {
    if (this.outputMode !== 'midi' && !this.midiOut) this.ensureContext();
    if (this.outputMode === 'audio') {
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
    // The simple tones that stand in for a recording
    this.oscVoices.forEach((v, key) => {
      if (!key.startsWith(`${trackIdx}:`)) return;
      this.oscVoices.delete(key);
      this.releaseOscVoice(v, this.ctx.currentTime);
    });
  }

  /** Ends the notes that a MIDI device is holding on a channel. */
  silenceMidi(channel) {
    if (channel != null && this.midiOut && !this.usingSynth()) this.midiOut.send([0xb0 | channel, 123, 0]);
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

  emit(msg, whenMs, trackIdx = null, timbre = 'grand-piano', meta = null) {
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
      // The clock of the sound stands still now, so these notes would all be heard at once when it goes on.
      if (this.cutOff && cmd === 0x90 && velocity > 0) return;
      if (DRUM_TIMBRES[timbre] || (ch === 9 && timbre !== 'click')) {
        if (cmd === 0x90 && velocity > 0) this.drumSend(pitch, velocity, ts, trackIdx, 0.8, DRUM_TIMBRES[timbre]);
      } else if (timbre !== 'click') {
        const rec = this.instruments.get(`${trackIdx == null ? 'test' : trackIdx}|${timbre}`);
        if (rec) this.setInstrumentGain(rec, meta?.gain ?? partGain(timbre));
        // Until its recording is here, a note is played with a simple tone. Its end goes to both.
        const played = !!rec && this.sendToInstrument(rec, msg, ts);
        if (!played) this.oscSend(msg, ts, trackIdx);
      } else {
        this.oscSend(msg, ts, trackIdx);
      }
    } else if (this.midiOut) {
      if (cmd === 0x90 && DRUM_TIMBRES[timbre]) this.sendProgram(9, DRUM_KITS[DRUM_TIMBRES[timbre]], ts);
      else if (cmd === 0x90 && ch !== 9 && trackIdx != null && timbre in GM_NUMBERS) this.sendProgram(ch, GM_NUMBERS[timbre], ts);
      this.midiOut.send(msg, ts);
    }
  }

  allNotesOff() {
    this.stopPreview?.();
    this.stopPreview = null;
    const now = performance.now();
    for (let ch = 0; ch < 16; ch++) this.emit([0xb0 | ch, 123, 0], now);
  }

  // Audition a single score pitch locally, without changing a track or its MIDI program.
  previewPiano(pitch) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    this.stopPreview?.();
    const { inst } = this.getInstrument(null, 'grand-piano');
    const velocity = 86;
    const now = ctx.currentTime;
    const release = inst.start({ note: pitch, velocity, time: now });
    if (release) {
      release(now + 0.65);
      this.stopPreview = release;
      return;
    }

    // Play immediately on a cold cache or offline. The higher partials fade first.
    inst.bank.load([[pitch, velocity]]).catch(() => {});
    const level = ctx.createGain();
    level.connect(this.direct);
    for (const [ratio, peak, decay] of [[1, 0.12, 0.24], [2.001, 0.055, 0.12], [3.004, 0.025, 0.065]]) {
      const wave = ctx.createOscillator();
      const envelope = ctx.createGain();
      wave.frequency.value = midiFreq(pitch) * ratio;
      envelope.gain.setValueAtTime(0, now);
      envelope.gain.linearRampToValueAtTime(peak, now + 0.004);
      envelope.gain.setTargetAtTime(0, now + 0.004, decay);
      wave.connect(envelope).connect(level);
      wave.start(now);
      wave.stop(now + 1.4);
    }
    this.stopPreview = () => level.gain.setTargetAtTime(0, ctx.currentTime, 0.015);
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
