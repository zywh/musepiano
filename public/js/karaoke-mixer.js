// The karaoke mixing desk: added instruments, microphones, and the settings of every channel.
import { TIMBRES, evenGain, panFor } from './audio.js';
import { DRUM_TIMBRES } from './drums.js';
import { instrumentNames } from './instruments.js';
import { PLAYS, buildPart, findChords } from './backing.js';
import { melodyLine } from './hum.js';
import { AutoBalance, MAX_ADDED, MAX_MICS, NEUTRAL_STRIP, clamp, refuseSecondSound, stripChanges } from './mixer.js';
import { partTitle, shownParts } from './parts.js';
import { t } from './i18n.js';
import { centsOff, detectPitch, listMicrophones, openMicrophone } from './mic.js';

const STORE_KEY = 'piano.mixer.v1';
const TICK_MS = 50;
const MIC_WAIT_MS = 5000; // Shorter than the room's own limit for a command
const TRAIL_LENGTH = 400;
export const IN_TUNE_CENTS = 50;
const NOTE_NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
export const noteName = (midi) => `${NOTE_NAMES[((Math.round(midi) % 12) + 12) % 12]}${Math.floor(Math.round(midi) / 12) - 1}`;

export const melodicInstruments = () => Object.keys(TIMBRES).filter((id) => !DRUM_TIMBRES[id]);
const isMelodic = (id) => !!TIMBRES[id] && !DRUM_TIMBRES[id];
const plain = (name) => String(name ?? '').toLowerCase().replace(/[\s　·_-]/g, '');
const ALL_NAMES = ['all', '全部', '所有'];
const DRUM_NAMES = ['drum', 'drums', '鼓'];
const percent = (v) => clamp(Math.round(Number(v)), 0, 100);
const given = (v) => v != null && Number.isFinite(Number(v));

/** What a new instrument is, so that pressing + again and again builds up a band. */
const BAND = [['strings', 'chords'], ['bass', 'bass'], ['guitar', 'arpeggio'], ['flute', 'melody'], ['epiano', 'rhythm'], ['violin', 'harmony'], ['pad', 'chords'], ['cello', 'bass']];

function checkInstrument(id) {
  if (!isMelodic(id)) throw new Error(`Unknown instrument "${id}". Available: ${melodicInstruments().join(', ')}.`);
}
function checkPlays(id) {
  if (!PLAYS.includes(id)) throw new Error(`Unknown part "${id}" for an added instrument. Available: ${PLAYS.join(', ')}.`);
}

export class KaraokeMixer {
  constructor(player) {
    this.player = player;
    this.audio = player.audio;
    this.added = [];
    this.mics = [];
    this.solos = new Set();
    this.strips = { drums: { ...NEUTRAL_STRIP }, guide: { ...NEUTRAL_STRIP } };
    this.autoBalance = true;
    this.pitchGuide = true;
    this.microphones = [];
    this.balance = new AutoBalance();
    this.melody = [];
    this.lastGuide = 'female';
    this.timer = null;
    this.lastId = 0;
    this.micSession = 0; // Goes up when all microphones are closed, also for those still being opened
    this.restore();
  }

  restore() {
    if (typeof localStorage === 'undefined') return;
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(STORE_KEY)); } catch {}
    if (!saved) return;
    this.autoBalance = saved.autoBalance !== false;
    this.pitchGuide = saved.pitchGuide !== false;
    for (const id of ['drums', 'guide']) Object.assign(this.strips[id], stripChanges(saved.strips?.[id] || {}));
    for (const a of Array.isArray(saved.added) ? saved.added.slice(0, MAX_ADDED) : []) {
      if (isMelodic(a?.instrument) && PLAYS.includes(a.plays)) this.added.push(this.newInstrument(a));
    }
  }

  save() {
    if (typeof localStorage === 'undefined' || this.player.follow) return;
    const added = this.added.map(({ instrument, plays, octave, vol, mute, strip }) => ({ instrument, plays, octave, vol, mute, ...strip }));
    localStorage.setItem(STORE_KEY, JSON.stringify({ autoBalance: this.autoBalance, pitchGuide: this.pitchGuide, strips: this.strips, added }));
  }

  /** Forget what came from the main device, and go back to this device's own mixer. */
  restoreOwn() {
    this.setAdded([]);
    this.solos.clear();
    for (const id of ['drums', 'guide']) this.strips[id] = { ...NEUTRAL_STRIP };
    this.restore();
  }

  setAdded(list) {
    this.added.filter((a) => !list.includes(a)).forEach((a) => {
      this.audio.dropChannel(a.id);
      this.balance.forget((id) => id === a.id);
    });
    this.added = list;
  }

  /** Take over the main device's mixer from its state. Returns whether the added instruments have other notes to play. */
  mirror({ autoBalance, channels }) {
    this.autoBalance = autoBalance;
    this.solos = new Set(channels.filter((c) => c.solo).map((c) => c.id));
    const own = new Map(this.added.map((a) => [a.id, a]));
    const same = (a, c) => a && a.instrument === c.instrument && a.plays === c.plays && a.octave === c.octave;
    const wanted = channels.filter((c) => c.kind === 'added');
    const rebuild = wanted.length !== this.added.length || wanted.some((c, i) => c.id !== this.added[i].id || !same(own.get(c.id), c));
    if (rebuild) this.setAdded(wanted.map((c) => (same(own.get(c.id), c) ? own.get(c.id) : { ...this.newInstrument(c), id: c.id })));
    // Instruments that are added here later, as the main device, need ids of their own.
    this.lastId = Math.max(this.lastId, ...wanted.map((c) => Number(c.id.replace('added', '')) || 0));
    for (const c of channels) {
      const a = this.added.find((x) => x.id === c.id);
      const strip = a ? a.strip : c.index != null ? this.partStrip(c.index) : this.strips[c.id];
      if (strip) Object.assign(strip, stripChanges(c));
      if (a) Object.assign(a, { vol: c.vol, mute: c.mute });
    }
    this.apply();
    return rebuild;
  }

  newInstrument({ instrument, plays, octave, vol, mute, ...rest }) {
    return {
      id: `added${++this.lastId}`,
      instrument, plays,
      octave: given(octave) ? clamp(Math.round(octave), -2, 2) : 0,
      vol: given(vol) ? percent(vol) : 80,
      mute: !!mute,
      strip: { ...NEUTRAL_STRIP, ...stripChanges(rest) },
      events: [], next: 0, channel: 15, loadState: '',
    };
  }

  // ===== Following the song =====
  newSong() {
    this.solos.clear();
    this.balance.forget((id) => typeof id === 'number' || id.startsWith('added'));
    this.mics.forEach((m) => { m.trail = []; });
  }

  /** Write out the added instruments' notes. `channels` are the MIDI channels that the song leaves free. */
  build(score, channels) {
    const chords = score && this.added.length ? findChords(score) : [];
    this.melody = score ? melodyLine(score) : [];
    this.added.forEach((a, i) => {
      a.events = score ? buildPart(score, a.plays, a.octave, chords) : [];
      a.channel = channels[i] ?? null; // Two instruments on one channel would change each other's sound
    });
  }

  seek(tick) {
    for (const a of this.added) {
      const i = a.events.findIndex((e) => e.tick >= tick);
      a.next = i < 0 ? a.events.length : i;
    }
  }

  heard(id) {
    return !this.player.inKaraoke || !this.solos.size || this.solos.has(id);
  }

  sound(a, e, fromMs, untilMs) {
    if (a.mute || !this.heard(a.id) || !this.player.playsHere(a.id) || this.player.missed(fromMs / 1000)) return;
    const { audio } = this;
    const synth = audio.usingSynth();
    if (!synth && a.channel == null) return;
    const channel = a.channel ?? 15; // The built-in sound keeps instruments apart by itself
    const vel = clamp(Math.round(synth ? e.vel : (e.vel * a.vol) / 100), 1, 127);
    const meta = { gain: evenGain(a.instrument) };
    audio.emit([0x90 | channel, e.pitch, vel], fromMs, a.id, a.instrument, meta);
    audio.emit([0x80 | channel, e.pitch, 0], Math.max(fromMs + 50, untilMs - 15), a.id, a.instrument, meta);
  }

  schedule(ahead) {
    const { player } = this;
    for (const a of this.added) {
      for (; a.next < a.events.length; a.next++) {
        const e = a.events[a.next];
        const when = player.whenOf(e.tick);
        if (when > ahead) break;
        this.sound(a, e, when * 1000, player.whenOf(e.tick + e.d) * 1000);
      }
    }
  }

  /** Strike again what was sounding at a tick, after everything was silenced there. */
  resume(tick) {
    const { player } = this;
    for (const a of this.added) {
      for (const e of a.events) {
        if (e.tick >= tick) break;
        const until = player.whenOf(e.tick + e.d);
        if (until - player.startCtx > 0.08) this.sound(a, e, player.startCtx * 1000, until * 1000);
      }
    }
  }

  async preload() {
    if (!this.player.inKaraoke || !this.audio.usingSynth()) return;
    await Promise.all(this.added.map((a) => this.audio.preloadTrack(a.id, a.instrument, '', a.vol / 100).catch(() => {})));
  }

  // ===== Channels =====
  channels() {
    const { player } = this;
    const k = player.karaoke;
    const base = (id, kind, strip) => ({ id, kind, ...strip, solo: this.solos.has(id) });
    const list = shownParts(player.tracks).filter((tr) => !tr.jianpu).map((tr) => {
      const { index } = tr;
      const drums = player.isDrumPart(index);
      return {
        ...base(`part${index + 1}`, drums ? 'song-drums' : 'song', this.partStrip(index)),
        index, name: partTitle(tr), instrument: tr.timbre,
        vol: Math.round(tr.vol * 100), mute: tr.mute || (drums && !k.drum), loadState: tr.loadState || '',
      };
    });
    if (!player.scoreHasDrums()) {
      list.push({ ...base('drums', 'drums', this.strips.drums), name: 'Drums', instrument: k.drumKit, vol: Math.round(k.drumVol * 100), mute: !k.drum });
    }
    list.push({ ...base('guide', 'guide', this.strips.guide), name: 'Guide voice', instrument: k.guide, vol: Math.round(k.guideVol * 100), mute: k.guide === 'off' });
    for (const a of this.added) {
      list.push({ ...base(a.id, 'added', a.strip), name: TIMBRES[a.instrument], instrument: a.instrument, plays: a.plays, octave: a.octave, vol: a.vol, mute: a.mute, loadState: a.loadState, noMidiChannel: this.player.inKaraoke && player.tracks.length > 0 && a.channel == null && !this.audio.usingSynth() });
    }
    for (const m of this.mics) {
      list.push({ ...base(m.id, 'mic', m.strip), name: m.name, microphone: m.label, echo: m.echo, vol: m.vol, mute: m.mute, pitch: this.pitchOf(m) });
    }
    list.push({ id: 'master', kind: 'master', name: 'Master', vol: Math.round(this.audio.masterVol * 100) });
    return list;
  }

  state() {
    return { autoBalance: this.autoBalance, pitchGuide: this.pitchGuide, microphones: this.microphones.map((m) => m.label), channels: this.channels() };
  }

  partStrip(i) {
    const tr = this.player.tracks[i];
    if (!tr.strip) tr.strip = { ...NEUTRAL_STRIP, pan: Math.round(panFor(tr.name, i) * 100) };
    return tr.strip;
  }

  /** Bring the sound in line with the settings. Outside karaoke, only the parts' volumes count. */
  apply() {
    const { player, audio } = this;
    const on = player.inKaraoke;
    const k = player.karaoke;
    player.tracks.forEach((tr, i) => {
      const usualPan = panFor(tr.name, i) * 100;
      const silent = !player.playsHere(`part${i + 1}`) || (on && (tr.mute || tr.removed || !this.heard(`part${i + 1}`)));
      const strip = on ? this.partStrip(i) : { ...NEUTRAL_STRIP, pan: usualPan };
      audio.setStrip(i, { ...strip, usualPan: on ? Math.round(usualPan) : usualPan, gain: silent ? 0 : tr.vol, channel: player.isDrumPart(i) ? 9 : tr.channel });
    });
    if (on) {
      const set = (bus, id, strip, vol, mute, channel) => audio.setStrip(bus, { ...strip, usualPan: 0, gain: mute || !this.heard(id) || !player.playsHere(id) ? 0 : vol, channel });
      if (!player.scoreHasDrums()) set('drum', 'drums', this.strips.drums, k.drumVol, !k.drum, 9);
      audio.setStrip('guide', { ...this.strips.guide, usualPan: 0, gain: k.guide === 'off' || !this.heard('guide') ? 0 : k.guideVol, channel: player.guideChannel });
      this.added.forEach((a) => set(a.id, a.id, a.strip, a.vol / 100, a.mute, a.channel));
      this.mics.forEach((m) => audio.setStrip(m.id, { ...m.strip, usualPan: 0, gain: m.mute || !this.heard(m.id) ? 0 : m.vol / 100, channel: null }));
    }
    this.watch();
  }

  find(ref) {
    const list = this.channels();
    const q = String(ref ?? '').trim().toLowerCase();
    const found = list.find((c) => c.id === q) || list.find((c) => c.name.toLowerCase() === q);
    if (found) return found;
    const part = q ? this.player.findTrack(q) : -1;
    if (part >= 0) return list.find((c) => c.index === part);
    throw new Error(`No mixer channel "${ref}". Channels: ${list.map((c) => `${c.id} (${c.name})`).join(', ')}.`);
  }

  /**
   * Every channel that a name means, so that "violin" is all the violins: by id, name, voice part, a piece of the
   * name, sound, or the part's number from 1. "all" is all parts of the song, and also all added sounds with `extras`.
   */
  named(ref, extras = false) {
    const { player } = this;
    const q = plain(ref);
    // Outside karaoke only the song's own parts sound.
    const list = this.channels().filter((c) => c.kind !== 'master' && (player.inKaraoke || c.index != null));
    if (ALL_NAMES.includes(q)) return list.filter((c) => c.index != null || (extras && c.kind !== 'mic'));
    const role = player.roleNamed(q);
    const plays = (c) => instrumentNames(c.instrument).some((name) => plain(name) === q);
    const rules = [
      (c) => c.id === q || (DRUM_NAMES.includes(q) && /drums$/.test(c.kind)),
      // "violin" is Violin 1, Violin II and any other part that plays one. "bass" is the voice before the instrument.
      (c) => [plain(c.name), plain(c.name).replace(/(\d+|[ivx]+)$/, '')].includes(q) || (!role && plays(c)),
      (c) => role && c.index != null && player.tracks[c.index].role === role,
      (c) => plain(c.name).includes(q),
      plays,
      (c) => c.index != null && String(c.index + 1) === q,
    ];
    for (const rule of q ? rules : []) {
      const found = list.filter(rule);
      if (found.length) return found;
    }
    throw new Error(`Nothing here is called "${ref}". There is: ${list.map((c) => `${c.id} (${c.name})`).join(', ') || 'no song yet'}.${player.tracks.some((tr) => tr.removed && tr.copyOf == null) ? ' Some parts were removed; piano_control brings them back with parts.restore.' : ''}`);
  }

  /** Silence some channels, then let others be heard; the rest stay as they are. Changes nothing if a name is unknown. */
  async turn({ off, on }) {
    const names = (x) => (x == null ? [] : Array.isArray(x) ? x : [x]);
    const silence = names(off).flatMap((ref) => this.named(ref, true));
    const sound = names(on).flatMap((ref) => this.named(ref));
    await this.change({
      channels: [
        ...silence.map((c) => ({ channel: c.id, mute: true })),
        // While other channels have solo, one without it would stay silent.
        ...sound.map((c) => ({ channel: c.id, mute: false, ...(this.solos.size && { solo: true }) })),
      ],
    });
  }

  /**
   * Change the mixer: { add, remove, channels, autoBalance, pitchGuide, reset }. Volumes, reverb and pan are
   * in percent, tone in dB. Throws with a readable message when something does not exist.
   */
  async change({ add, remove, channels, autoBalance, pitchGuide, reset } = {}) {
    const { player } = this;
    const list = (x) => (x == null ? [] : Array.isArray(x) ? x : [x]);
    let rebuild = false;
    try {
      if (reset) this.resetStrips();
      if (autoBalance != null) this.autoBalance = !!autoBalance;
      if (pitchGuide != null) this.pitchGuide = !!pitchGuide;
      for (const ref of list(remove)) rebuild = this.remove(ref) || rebuild;
      for (const c of list(channels)) rebuild = (await this.changeChannel(this.find(c.channel ?? c.id), c)) || rebuild;
      for (const item of list(add)) {
        if (item.microphone) await this.addMic(item);
        else {
          this.addInstrument(item);
          rebuild = true;
        }
      }
    } finally {
      this.save();
      if (rebuild) {
        player.buildExtras();
        this.preload();
      }
      player.dispatch('piano:statechange');
    }
    return this.state();
  }

  addInstrument(item) {
    if (this.added.length >= MAX_ADDED) throw new Error(t('err_added_full'));
    const used = this.added.map((a) => a.plays + a.instrument);
    const [instrument, plays] = BAND.find(([i, p]) => (!item.instrument || i === item.instrument) && (!item.plays || p === item.plays) && !used.includes(p + i)) || [];
    const wanted = { ...item, instrument: item.instrument || instrument || 'strings', plays: item.plays || plays || 'chords' };
    checkInstrument(wanted.instrument);
    checkPlays(wanted.plays);
    const a = this.newInstrument(wanted);
    this.added.push(a);
    return a;
  }

  remove(ref) {
    const c = this.find(ref);
    this.solos.delete(c.id);
    if (c.kind === 'mic') this.closeMic(this.mics.find((m) => m.id === c.id));
    else if (c.kind === 'added') {
      this.added = this.added.filter((a) => a.id !== c.id);
      this.audio.dropChannel(c.id);
      this.balance.forget((id) => id === c.id);
      return true;
    } else throw new Error(`"${c.name}" belongs to the song, so the mixer only mutes it.${c.index != null ? ' To take the part away, use piano_control with parts.remove.' : ''}`);
    return false;
  }

  resetStrips() {
    this.solos.clear();
    this.player.tracks.forEach((tr) => { tr.strip = null; });
    [this.strips.drums, this.strips.guide, ...this.added.map((a) => a.strip), ...this.mics.map((m) => m.strip)].forEach((s) => Object.assign(s, NEUTRAL_STRIP));
  }

  /** Returns whether an added instrument now has other notes to play. */
  async changeChannel(c, to) {
    refuseSecondSound(to.second);
    const { player } = this;
    const strip = stripChanges(to);
    const vol = given(to.vol) ? percent(to.vol) : null;
    let mute = to.mute != null ? !!to.mute : null;
    if (c.kind !== 'master' && to.solo != null) {
      if (to.solo) this.solos.add(c.id);
      else this.solos.delete(c.id);
      if (to.solo && c.mute && mute == null) mute = false;
    }

    if (c.kind === 'master') {
      if (vol != null) this.audio.setMasterVolume(vol / 100);
    } else if (c.index != null) {
      Object.assign(this.partStrip(c.index), strip);
      if (vol != null) player.setVolume(c.index, vol / 100);
      if (mute != null) {
        if (c.kind === 'song-drums' && !mute) player.setKaraoke({ drum: true });
        player.setMute(c.index, mute);
      }
      if (to.instrument && !player.setTimbre(c.index, to.instrument)) throw new Error(`"${c.name}" cannot play as "${to.instrument}".`);
    } else if (c.id === 'drums') {
      Object.assign(this.strips.drums, strip);
      const drumKit = DRUM_TIMBRES[to.instrument] || to.instrument;
      player.setKaraoke({ ...(vol != null && { drumVol: vol / 100 }), ...(mute != null && { drum: !mute }), ...(drumKit && { drumKit }) });
    } else if (c.id === 'guide') {
      Object.assign(this.strips.guide, strip);
      const guide = to.instrument || (mute == null ? null : mute ? 'off' : c.instrument === 'off' ? this.lastGuide : c.instrument);
      player.setKaraoke({ ...(vol != null && { guideVol: vol / 100 }), ...(guide && { guide }) });
    } else if (c.kind === 'added') {
      const a = this.added.find((x) => x.id === c.id);
      if (to.instrument) checkInstrument(to.instrument);
      if (to.plays) checkPlays(to.plays);
      Object.assign(a.strip, strip);
      if (vol != null) a.vol = vol;
      if (mute != null) a.mute = mute;
      if (to.instrument && to.instrument !== a.instrument) {
        this.audio.stopTimbre(a.id, a.instrument);
        a.instrument = to.instrument;
        this.balance.forget((id) => id === a.id);
        this.preload();
      }
      const octave = given(to.octave) ? clamp(Math.round(to.octave), -2, 2) : a.octave;
      const other = (to.plays && to.plays !== a.plays) || octave !== a.octave;
      if (other) this.audio.stopTimbre(a.id, a.instrument);
      a.plays = to.plays || a.plays;
      a.octave = octave;
      return other;
    } else {
      const m = this.mics.find((x) => x.id === c.id);
      Object.assign(m.strip, strip);
      if (vol != null) m.vol = vol;
      if (mute != null) m.mute = mute;
      if (to.name) m.name = String(to.name).slice(0, 40);
      const other = to.microphone && to.microphone !== m.label;
      if (other || (to.echo != null && !!to.echo !== m.echo)) {
        const device = other ? this.microphoneNamed(to.microphone) : null;
        m.input.disconnect();
        m.track.stop();
        try {
          const opened = await openMicrophone({ deviceId: device?.id || m.deviceId, echo: to.echo ?? (other ? null : m.echo) });
          if (this.mics.includes(m)) this.plug(m, opened);
          else opened.track.stop(); // Removed in the meantime
        } catch (err) {
          if (this.mics.includes(m)) this.closeMic(m);
          throw err;
        }
      }
    }
    return false;
  }

  // ===== Microphones =====
  microphoneNamed(name) {
    const q = String(name).trim().toLowerCase();
    const found = this.microphones.find((d) => d.label.toLowerCase() === q) || this.microphones.find((d) => d.label.toLowerCase().includes(q));
    if (!found) throw new Error(`No microphone matches "${name}". Connected: ${this.microphones.map((d) => d.label).join(', ') || 'none seen yet'}.`);
    return found;
  }

  async addMic({ microphone, name, echo = null, vol, mute, ...rest }) {
    if (!this.player.inKaraoke) throw new Error('Microphones work in Karaoke. Switch to it first.');
    if (this.mics.length >= MAX_MICS) throw new Error(t('err_mic_full'));
    this.microphones = await listMicrophones();
    let deviceId = '';
    if (typeof microphone === 'string' && !/^(true|default)$/i.test(microphone)) deviceId = this.microphoneNamed(microphone).id;
    else if (this.mics.length) {
      const free = this.microphones.find((d) => !this.mics.some((m) => m.deviceId === d.id || m.label.endsWith(d.label)));
      if (!free) throw new Error(t('err_mic_no_other'));
      deviceId = free.id;
    }
    const session = this.micSession;
    const opening = openMicrophone({ deviceId, echo }).then(async (opened) => {
      if (session !== this.micSession || !this.player.inKaraoke || this.mics.length >= MAX_MICS) { opened.track.stop(); return; }
      const number = [1, 2, 3, 4].find((n) => !this.mics.some((m) => m.id === `mic${n}`));
      const m = {
        id: `mic${number}`, number, name: name ? String(name).slice(0, 40) : `Mic ${number}`,
        vol: given(vol) ? percent(vol) : 70, mute: !!mute, strip: { ...NEUTRAL_STRIP, ...stripChanges(rest) }, trail: [], recent: [], sung: null,
      };
      try {
        this.plug(m, opened);
      } catch (err) {
        opened.track.stop();
        throw new Error(`The microphone could not be connected: ${err.message}`);
      }
      this.mics.push(m);
      this.microphones = await listMicrophones();
      this.player.dispatch('piano:statechange');
    });
    // Somebody may have to press Allow first. The microphone joins whenever they do.
    let timer = 0;
    const waiting = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(t('err_mic_waiting'))), MIC_WAIT_MS);
    });
    opening.catch(() => {});
    await Promise.race([opening, waiting]).finally(() => clearTimeout(timer));
  }

  plug(m, { stream, track, label, deviceId, echo }) {
    Object.assign(m, { track, label: label.replace(/^Default - /, ''), deviceId, echo, input: this.audio.connectMic(m.id, stream) });
    track.onended = () => {
      if (m.track !== track) return;
      this.closeMic(m);
      this.player.dispatch('piano:statechange');
    };
  }

  closeMic(m) {
    m.track.onended = null;
    m.track.stop();
    m.input.disconnect();
    this.audio.dropChannel(m.id);
    this.balance.forget((id) => id === m.id);
    this.solos.delete(m.id);
    this.mics = this.mics.filter((x) => x !== m);
  }

  closeMics() {
    this.micSession++;
    if (!this.mics.length) return;
    [...this.mics].forEach((m) => this.closeMic(m));
    this.player.dispatch('piano:statechange');
  }

  // ===== Listening: automatic balance and pitch =====
  watch() {
    const needed = this.player.inKaraoke && !!this.audio.ctx && (this.player.playing || this.mics.length > 0);
    if (needed && !this.timer) this.timer = setInterval(() => this.listen(TICK_MS / 1000), TICK_MS);
    if (!needed && this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (!this.player.inKaraoke) this.audio.trackBuses.forEach((_, id) => this.audio.setTrim(id, 0));
  }

  listen(dt) {
    const { player, audio } = this;
    const melodic = new Set(player.accompanimentTracks());
    const kindOf = (id) => {
      if (typeof id === 'number') return !player.tracks[id] ? null : player.isDrumPart(id) ? 'drums' : melodic.has(id) ? 'accompaniment' : 'voice';
      if (id === 'drum') return 'drums';
      return id === 'guide' ? 'guide' : id.startsWith('mic') ? 'mic' : 'added';
    };
    const buses = [...audio.trackBuses.keys()].filter(kindOf);
    if (this.autoBalance) {
      const trims = this.balance.update(buses.map((id) => ({ id, kind: kindOf(id), db: audio.measure(id).db })), dt);
      trims.forEach((db, id) => audio.setTrim(id, db));
    } else {
      this.balance.forget();
      buses.forEach((id) => audio.setTrim(id, 0));
    }
    this.mics.forEach((m) => this.hearPitch(m));
  }

  /** The melody note at a tick, or null in a rest. */
  melodyAt(tick) {
    let lo = 0, hi = this.melody.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.melody[mid].tick <= tick) lo = mid;
      else hi = mid - 1;
    }
    const n = this.melody[lo];
    return n && n.tick <= tick && tick < n.tick + n.d ? n : null;
  }

  /** The tick that a singer hears now. */
  heardTick() {
    return this.player.tickAt(performance.now() / 1000 - this.audio.getLatencySec());
  }

  hearPitch(m) {
    if (!this.pitchGuide || m.mute) { m.sung = null; m.cents = null; return; }
    const { listen } = m.input;
    const x = (m.samples ||= new Float32Array(listen.fftSize));
    listen.getFloatTimeDomainData(x);
    const now = detectPitch(x, this.audio.ctx.sampleRate);
    // The middle one of three readings, so that a single wrong one does not show.
    m.recent = [...m.recent, now].slice(-3);
    const clear = m.recent.filter((p) => p != null).sort((a, b) => a - b);
    m.sung = clear.length < 2 ? null : clear[Math.floor(clear.length / 2)];
    m.cents = null;
    if (!this.player.playing || !this.player.score) return;
    // What the microphone gives is the middle of the last 85 ms, plus the time it takes to arrive.
    const tick = Math.max(this.player.startTickPos, this.player.tickAt(performance.now() / 1000 - this.audio.getLatencySec() - 0.07));
    const last = m.trail[m.trail.length - 1];
    if (last && tick < last.tick) m.trail = [];
    const note = this.melodyAt(tick);
    if (m.sung != null && note) m.cents = centsOff(m.sung, note.pitch);
    m.trail.push({ tick, cents: m.cents, pitch: m.cents == null ? null : note.pitch + m.cents / 100 });
    if (m.trail.length > TRAIL_LENGTH) m.trail.splice(0, m.trail.length - TRAIL_LENGTH);
  }

  /** What an agent or a remote control sees: the note being sung, and how it compares with the tune. */
  pitchOf(m) {
    if (m.sung == null) return null;
    const match = m.cents == null ? null : Math.abs(m.cents) <= IN_TUNE_CENTS ? 'in tune' : m.cents > 0 ? 'too high' : 'too low';
    return { note: noteName(m.sung), cents: m.cents, match };
  }
}
