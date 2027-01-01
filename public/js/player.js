import { parseScoreBuffer, keySignatureLabel, transposeFifths, joinSyllables } from './parser.js';
import { refuseSecondSound } from './mixer.js';
import { AudioEngine, TIMBRES, MIXES, isPianoName } from './audio.js';
import { isVocal } from './sheet-export.js';
import { instrumentFor } from './instruments.js';
import { createDemoScoreBuffer } from './sample-song.js';
import { DRUM_KITS, DRUM_STYLES, DRUM_TIMBRES, buildDrumEvents } from './drums.js';
import { GUIDE_VOICES, buildGuideEvents } from './hum.js';
import { planPhrases } from './sing-plan.js';
import { Singer } from './singer.js';
import { KaraokeMixer } from './karaoke-mixer.js';
import { distinctWords, groupOf, linesAt, presentVoices, sungLines } from './sung-lines.js';
import { MAX_COPIES, MAX_NAME, NOT_CUSTOMIZED, partTitle, savedParts, saveParts, shownParts } from './parts.js';
import { createTempoMap } from './tempo-map.js';
import { every } from './steady-timer.js';
import { getProfile, listProfiles, saveProfile, deleteProfile, getActiveProfileId, setActiveProfileId } from './profiles.js';

/** The entry whose name is, or contains, what the caller said. */
function findByName(list, wanted, nameOf) {
  const q = String(wanted).trim().toLowerCase();
  return list.find((x) => x.id === wanted || nameOf(x).toLowerCase() === q) || (q && list.find((x) => nameOf(x).toLowerCase().includes(q)));
}

const PART_KEYS = {
  soprano: ['soprano', '女高', 's'],
  alto: ['alto', '女低', '女中', 'a'],
  tenor: ['tenor', '男高', '男中', 't'],
  bass: ['bass', '男低', 'b'],
  piano: ['piano', '钢琴', 'p'],
};
const ALL_ALIASES = new Set(['all', '全部', '全声部', '所有']);
const VOICES_ALIASES = new Set(['voices', '人声', '仅人声', '合唱']);
const PIANO_ALIASES = new Set(['piano', '钢琴', '仅钢琴']);
const ROLE_ZH = { soprano: '女高', alto: '女低', tenor: '男高', bass: '男低', piano: '钢琴' };
const KARAOKE_KEY = 'piano.karaoke.v1';
const LEAD_SEC = 0.12;
const JOIN_SEC = 0.06; // Time to get ready when joining music that is already playing
const MAX_NUDGE_SEC = 0.08; // A larger difference from the main device is a jump, not drift
const MIN_NUDGE_SEC = 0.001;
const GUIDE_STYLES = ['hum', 'sing'];
const KARAOKE_DEFAULTS = { drum: true, drumKit: 'acoustic', drumStyle: 'auto', drumVol: 0.7, guide: 'off', guideStyle: 'hum', guideVol: 0.7, instrument: '' };
const isDrums = (tr) => tr.percussion || !!DRUM_TIMBRES[tr.timbre];
const kitTimbre = (kit) => Object.keys(DRUM_TIMBRES).find((id) => DRUM_TIMBRES[id] === kit);
const norm = (s) => String(s || '').toLowerCase().replace(/[\s　·_-]/g, '');

function detectInitialLang() {
  if (typeof location !== 'undefined') {
    const params = new URLSearchParams(location.search);
    const h = location.hash.slice(1);
    if (h) {
      h.split('&').forEach((kv) => {
        const eq = kv.indexOf('=');
        if (eq > 0 && kv.slice(0, eq) === 'lang') params.set('lang', kv.slice(eq + 1));
      });
    }
    const urlLang = (params.get('lang') || '').toLowerCase();
    if (urlLang === 'zh' || urlLang === 'en') return urlLang;
  }
  if (typeof localStorage !== 'undefined') {
    const saved = localStorage.getItem('piano.lang');
    if (saved === 'zh' || saved === 'en') return saved;
  }
  if (typeof navigator !== 'undefined' && (navigator.language || '').toLowerCase().startsWith('zh')) {
    return 'zh';
  }
  return 'en';
}

export class ChoirPlayer {
  constructor() {
    this.score = null;
    this.tracks = [];
    this.flatEvents = [];

    this.playing = false;
    this.paused = false;
    this.tempoPct = 100;
    this.transpose = 0;
    this.clickOn = false;
    this.fromMeasure = 1;
    this.fromPass = 1;
    this.pausedTick = null;

    this.loopEnabled = false;
    this.loopStart = 1;
    this.loopEnd = 4;

    this.view = 'score';
    this.scoreOnly = false; // A page opened for practising has no karaoke view
    this.notation = 'staff';
    this.lang = detectInitialLang();
    this.keyboardVisible = true;
    this.activeProfileId = getActiveProfileId();
    this.currentMix = '';
    this.alone = null; // The part that is practised alone: { index, timbre }, with its own sound while it plays as a piano
    this.statusText = 'Load a score file or try the Demo Choir Piece';

    this.startCtx = 0;
    this.startTickPos = 0;
    this.nextIdx = 0;
    this.lastBeatTick = -Infinity;
    this.lastMeasure = 0;
    this.stopSched = null; // Stops the scheduler while it runs
    this.tickRaf = 0;
    this.activeNotes = [];

    this.drumEvents = [];
    this.nextDrum = 0;
    this.guideEvents = [];
    this.nextGuide = 0;
    this.guideChannel = 15;
    this.singer = new Singer({ onChange: () => this.dispatch('piano:statechange') });
    this.sungPhrase = null; // The phrase that is sounding, or was last
    this.karaoke = this.restoreKaraoke();

    this.follow = null; // { karaoke } while this page plays along with the room's main device
    this.hereIds = null; // The mixer channels that sound on this device, or null for all
    this.leadSec = LEAD_SEC;

    this.audio = new AudioEngine({
      onNote: (ev) => this.handleAudioNote(ev),
      onSoundBack: () => this.singOn(),
      notesOf: (id) => this.notesOf(id),
      onTrackLoadState: (idx, st) => {
        const owner = this.tracks[idx] || this.mixer.added.find((a) => a.id === idx);
        if (owner) {
          owner.loadState = st;
          this.publishState();
        }
      },
    });

    this.mixer = new KaraokeMixer(this);
    this.audio.setDrumKit(this.karaoke.drumKit);
    this.restoreUiPrefs();
    this.readyPromise = Promise.resolve();
  }

  restoreUiPrefs() {
    if (typeof localStorage === 'undefined') return;
    const v = localStorage.getItem('piano.view');
    if (v === 'karaoke' || v === 'score') this.view = v;
  }

  // ===== Karaoke extras: drums, humming guide and accompaniment instruments =====
  // They sound in karaoke view only; choir practice stays exactly as written.
  restoreKaraoke() {
    if (typeof localStorage === 'undefined') return { ...KARAOKE_DEFAULTS };
    try {
      const { instrument2, ...saved } = JSON.parse(localStorage.getItem(KARAOKE_KEY) || '{}'); // From before 1.12.0
      return { ...KARAOKE_DEFAULTS, ...saved };
    } catch {
      return { ...KARAOKE_DEFAULTS };
    }
  }

  /** Whether the karaoke extras sound. A page that plays along sounds like the main device, whatever it shows. */
  get inKaraoke() {
    return this.follow ? this.follow.karaoke : this.view === 'karaoke';
  }

  /** Whether a mixer channel is this device's to play, when several devices share the parts. */
  playsHere(id) {
    return !this.hereIds || this.hereIds.has(id);
  }

  isDrumPart(i) {
    return isDrums(this.tracks[i]);
  }

  /** Whether a part of the song is to be heard now, on this device or another one of the room. */
  partSounds(i) {
    const tr = this.tracks[i];
    if (!tr || tr.mute || tr.removed || tr.jianpu) return false;
    return !this.inKaraoke || (this.mixer.heard(`part${i + 1}`) && (this.karaoke.drum || !isDrums(tr)));
  }

  scoreHasDrums() {
    return !!this.score && this.tracks.some(isDrums);
  }

  /** Somebody removed the song's own drums. Generated ones must not take their place. */
  drumsRemoved() {
    return this.scoreHasDrums() && this.tracks.every((tr) => !isDrums(tr) || tr.removed);
  }

  /** Tracks that the karaoke Instrument choice applies to: the piano part, or whatever accompanies. */
  accompanimentTracks() {
    const idx = (test) => this.tracks.map((_, i) => i).filter((i) => !isDrums(this.tracks[i]) && !this.tracks[i].jianpu && this.tracks[i].copyOf == null && test(this.tracks[i]));
    const piano = idx((t) => t.role === 'piano' || isPianoName(t.name));
    if (piano.length) return piano;
    const other = idx((t) => t.role === 'other');
    return other.length ? other : idx(() => true);
  }

  setKaraoke(changes = {}) {
    const k = this.karaoke;
    const vol = (v, old) => { const n = Number(v); return Number.isFinite(n) ? Math.max(0, Math.min(1, n > 1 ? n / 100 : n)) : old; };
    if (changes.drum != null) k.drum = !!changes.drum;
    if (changes.drum && this.drumsRemoved()) {
      this.tracks.forEach((tr) => { if (isDrums(tr)) tr.removed = false; });
      this.saveParts();
    }
    if (changes.drumKit in DRUM_KITS) k.drumKit = changes.drumKit;
    if (DRUM_STYLES.includes(changes.drumStyle)) k.drumStyle = changes.drumStyle;
    if (GUIDE_VOICES.includes(changes.guide)) k.guide = changes.guide;
    if (GUIDE_STYLES.includes(changes.guideStyle)) {
      k.guideStyle = changes.guideStyle;
      if (k.guideStyle === 'sing' && k.guide === 'off' && changes.guide == null) k.guide = 'female';
      if (this.singer.status === 'error') this.singer.set('off'); // Choosing it again is a new try
    }
    if (k.guide !== 'off') this.mixer.lastGuide = k.guide;
    if (changes.drumVol != null) k.drumVol = vol(changes.drumVol, k.drumVol);
    if (changes.guideVol != null) k.guideVol = vol(changes.guideVol, k.guideVol);
    const melodic = (id) => TIMBRES[id] && !DRUM_TIMBRES[id];
    if (melodic(changes.instrument)) k.instrument = changes.instrument;
    this.audio.setDrumKit(k.drumKit);
    this.saveKaraoke();
    if (changes.drumKit != null) this.applyDrumKit();
    if (changes.instrument != null) this.applyInstruments();
    if (['drum', 'drumStyle', 'guide', 'guideStyle'].some((f) => changes[f] != null)) {
      if (changes.guide != null) this.audio.hum?.silence();
      this.buildExtras();
    }
    this.dispatch('piano:statechange');
    return this.karaokeState();
  }

  saveKaraoke() {
    if (this.follow) return; // These are the room's settings, not this device's own
    if (typeof localStorage !== 'undefined') localStorage.setItem(KARAOKE_KEY, JSON.stringify(this.karaoke));
  }

  /** Songs with their own drum part play it on the kit chosen for karaoke. */
  applyDrumKit() {
    if (!this.score || !this.inKaraoke) return;
    this.tracks.forEach((tr, i) => { if (isDrums(tr)) this.setTimbre(i, kitTimbre(this.karaoke.drumKit)); });
  }

  applyInstruments() {
    if (!this.score || !this.inKaraoke || this.follow) return;
    this.applyDrumKit();
    if (this.karaoke.instrument) this.accompanimentTracks().forEach((i) => this.setTimbre(i, this.karaoke.instrument));
  }

  karaokeState() {
    const first = this.score ? this.tracks[this.accompanimentTracks()[0]] : null;
    return {
      ...this.karaoke,
      instrument: first?.timbre || this.karaoke.instrument || 'grand-piano',
      drum: this.karaoke.drum && !this.drumsRemoved(),
      songHasDrums: this.scoreHasDrums(),
      singing: this.singer.state(),
    };
  }

  buildExtras() {
    const on = this.score && this.inKaraoke;
    const k = this.karaoke;
    this.drumEvents = on && k.drum && !this.scoreHasDrums() ? buildDrumEvents(this.score.played, k.drumStyle) : [];
    this.guideEvents = on && k.guide !== 'off' ? buildGuideEvents(this.score.played, k.guide) : [];
    this.planSinging();
    const used = new Set(this.tracks.map((t) => t.channel));
    const free = [15, 14, 13, 12, 11, 10, 8, 7, 6, 5, 4, 3, 2, 1, 0].filter((c) => !used.has(c));
    this.guideChannel = free[0] ?? 15;
    this.mixer.build(on ? this.score.played : null, free.slice(1));
    // Pick up after what has already been scheduled, so a change mid-song never doubles a hit.
    this.seekExtras(this.playing ? this.tickAt(performance.now() / 1000 + 0.15) : 0);
  }

  get singing() {
    return !!this.score && this.inKaraoke && this.karaoke.guide !== 'off' && this.karaoke.guideStyle === 'sing' && this.audio.usingSynth();
  }

  /** Works out what the singing voice has to sing, at the tempo and in the key of now. */
  planSinging() {
    for (const e of this.guideEvents) delete e.phrase;
    if (!this.singing) {
      if (this.karaoke.guideStyle !== 'sing' || this.karaoke.guide === 'off') this.singer.stop();
      else this.singer.plan([], this.karaoke.guide, () => 0);
      return;
    }
    if (this.singer.status !== 'error') this.singer.start();
    const { lyricLines, tpb } = this.score.played;
    const secAt = (tick) => (this.tempoMap.secAt(tick) * 100) / this.tempoPct;
    const phrases = this.singer.plan(planPhrases(this.guideEvents, lyricLines, tpb, secAt), this.karaoke.guide, () => this.currentTickPos());
    let i = 0;
    for (const e of this.guideEvents) {
      while (i < phrases.length && phrases[i].endTick <= e.tick) i++;
      e.phrase = i < phrases.length && phrases[i].startTick <= e.tick ? phrases[i] : null;
    }
  }

  /** Starts a phrase that is ready, or joins it in the middle after a jump. */
  startPhrase(phrase, now) {
    const sound = this.singer.get(phrase);
    if (!sound) return false;
    const from = this.whenOf(phrase.startTick) - sound.pad;
    const at = Math.max(from + sound.pad - sound.lead - 0.02, now);
    const stop = this.loopEnabled ? this.whenOf(this.loopRange().end) * 1000 : Infinity;
    this.audio.playSung(sound, at * 1000, at - from, this.karaoke.guideVol, stop);
    this.sungPhrase = phrase;
    return true;
  }

  /**
   * Joins the phrase of now again: after an interruption of the sound, or under new loop bounds, because a phrase
   * that is sounding was started to end with the old loop.
   */
  singOn() {
    if (!this.sungPhrase) return;
    this.audio.stopSung();
    this.sungPhrase = null;
    this.joinSinging = true;
  }

  seekExtras(tick) {
    this.audio.stopSung();
    this.sungPhrase = null;
    this.joinSinging = true;
    const from = (list) => { const i = list.findIndex((e) => e.tick >= tick); return i < 0 ? list.length : i; };
    this.nextDrum = from(this.drumEvents);
    this.nextGuide = from(this.guideEvents);
    this.mixer.seek(tick);
  }

  scheduleExtras(ahead) {
    const whenOf = (e) => this.whenOf(e.tick);
    for (; this.nextDrum < this.drumEvents.length; this.nextDrum++) {
      const e = this.drumEvents[this.nextDrum];
      if (whenOf(e) > ahead) break;
      if (this.mixer.heard('drums') && this.playsHere('drums') && !this.missed(whenOf(e))) this.audio.playDrum(e.pitch, e.vel, whenOf(e) * 1000, 80, this.karaoke.drumVol);
    }
    const now = performance.now() / 1000;
    if (this.joinSinging && this.playing) {
      this.joinSinging = false;
      const last = this.guideEvents[this.nextGuide - 1];
      if (last?.phrase && last.phrase.endTick > this.tickAt(now)) this.startPhrase(last.phrase, Math.max(now, this.startCtx));
    }
    for (; this.nextGuide < this.guideEvents.length; this.nextGuide++) {
      const e = this.guideEvents[this.nextGuide];
      if (e.phrase && e.phrase === this.sungPhrase) continue;
      // Consonants come before the beat, so a phrase starts a little early.
      const sound = e.phrase?.startTick === e.tick ? this.singer.get(e.phrase) : null;
      if (whenOf(e) - (sound ? sound.lead + 0.02 : 0) > ahead) break;
      if (sound && this.startPhrase(e.phrase, now)) continue;
      if (e.phrase === null) continue; // An instrumental passage in a song with lyrics
      if (this.mixer.heard('guide')) this.audio.playHum(this.karaoke.guide, e.pitch, whenOf(e) * 1000, this.whenOf(e.tick + e.d) - whenOf(e), this.karaoke.guideVol, this.guideChannel);
    }
    this.mixer.schedule(ahead);
  }

  /** The notes that a part (by its index) or an added instrument (by its id) plays, as [pitch, velocity]. */
  notesOf(id) {
    if (!this.playsHere(Number.isInteger(Number(id)) ? `part${Number(id) + 1}` : id)) return []; // Another device needs its recordings
    const events = Number.isInteger(Number(id)) ? this.flatEvents.filter((e) => e.track === Number(id)) : this.mixer.added.find((a) => a.id === id)?.events || [];
    const velocity = (e) => Math.max(1, Math.min(127, Math.round(e.vel)));
    return [...new Map(events.map((e) => [e.pitch * 128 + velocity(e), [e.pitch, velocity(e)]])).values()];
  }

  /** Loads the recordings that the notes of now need and that are not here yet. */
  loadSounds() {
    if (!this.audio.ctx || !this.audio.usingSynth()) return;
    this.audio.preloadAll(this.tracks).catch(() => {});
    this.mixer.preload();
  }

  handleAudioNote(ev) {
    if (ev.type === 'allOff') {
      this.activeNotes = [];
      return;
    }
    if (ev.ch === 9 || typeof ev.trackIdx === 'string') return; // The keyboard shows the song's own parts
    if (ev.type === 'on') {
      if (ev.trackIdx != null && this.tracks[ev.trackIdx]) {
        this.tracks[ev.trackIdx].lastOn = performance.now();
      }
      if (this.activeNotes.length > 400) {
        const now = performance.now();
        this.activeNotes = this.activeNotes.filter((n) => n.offMs > now);
      }
      this.activeNotes.push({
        id: ev.noteId,
        pitch: ev.pitch,
        trackIdx: ev.trackIdx,
        onMs: ev.whenMs,
        offMs: Infinity,
      });
    } else if (ev.type === 'off') {
      for (let i = this.activeNotes.length - 1; i >= 0; i--) {
        const a = this.activeNotes[i];
        if (a.pitch === ev.pitch && a.trackIdx === ev.trackIdx && a.offMs === Infinity) {
          a.offMs = Math.max(ev.whenMs, a.onMs + 80);
          break;
        }
      }
    }
  }

  setStatus(text) {
    this.statusText = text;
    this.publishState();
  }

  // ===== Playing along with the room's main device =====
  /** Take over how the main device sounds, given its state, as far as it differs. */
  mirror(st) {
    const karaoke = st.view === 'karaoke';
    if (!this.follow) this.follow = { karaoke: null };
    const viewChanged = this.follow.karaoke !== karaoke;
    Object.assign(this.follow, { karaoke, state: st });
    // The guide voice, the metronome and the microphones stay with the main device.
    const want = { ...Object.fromEntries(['drum', 'drumKit', 'drumStyle', 'drumVol'].map((k) => [k, st.karaoke[k]])), guide: 'off' };
    const changes = Object.fromEntries(Object.entries(want).filter(([k, v]) => this.karaoke[k] !== v));
    if (Object.keys(changes).length) this.setKaraoke(changes);
    const otherParts = this.mirrorParts(st.tracks);
    st.tracks.forEach((from, i) => {
      const tr = this.tracks[i];
      if (tr.mute !== from.mute) this.setMute(i, from.mute);
      if (Math.abs(tr.vol - from.vol) > 0.001) this.setVolume(i, from.vol);
      if (tr.timbre !== from.timbre) this.setTimbre(i, from.timbre);
    });
    const alone = st.tracks.find((tr) => tr.ownTimbre);
    this.alone = alone ? { index: alone.index, timbre: alone.ownTimbre } : null;
    this.clickOn = false;
    const rebuilt = this.mixer.mirror(st.mixer);
    if (viewChanged || rebuilt || otherParts) {
      this.buildExtras();
      this.mixer.preload();
      this.dispatch('piano:statechange');
    }
    if (this.transpose !== st.transpose) this.setTranspose(st.transpose);
    const { enabled, start, end } = st.loop;
    if (this.loopEnabled !== enabled || this.loopStart !== start || this.loopEnd !== end) this.setLoop(start, end, enabled);
  }

  /** Take over which parts there are. Returns whether they differ from before. */
  mirrorParts(parts) {
    const val = (t, k) => (k === 'hidden' || k === 'jianpu' ? !!t[k] : t[k]);
    const same = (keys) => parts.length === this.tracks.length && parts.every((from, i) => keys.every((k) => val(from, k) === val(this.tracks[i], k)));
    const looks = ['label', 'color', 'order', 'removed', 'hidden'];
    if (same([...looks, 'copyOf', 'copyNo', 'jianpu'])) return false;
    // A copy that was removed has lost its notes.
    const back = parts.some((from, i) => from.copyOf != null && !from.removed && this.tracks[i]?.removed);
    if (back || !same(['copyOf', 'copyNo', 'jianpu'])) {
      this.dropCopies();
      for (const from of parts) if (from.copyOf != null) this.addCopy({ source: from.copyOf, timbre: from.timbre, copyNo: from.copyNo, jianpu: !!from.jianpu });
    }
    parts.forEach((from, i) => {
      if (from.removed && !this.tracks[i].removed) this.dropPart(i);
      for (const k of looks) this.tracks[i][k] = val(from, k);
    });
    return true;
  }

  dropCopies() {
    while (this.tracks.at(-1)?.copyOf != null) {
      this.dropPart(this.tracks.length - 1);
      this.audio.dropChannel(this.tracks.pop().index);
    }
  }

  /** Become the main device: the music goes on here with the mix that the room had. */
  takeLead() {
    const { karaoke, state } = this.follow;
    if (karaoke && this.view !== 'karaoke') this.setView('karaoke'); // Only this view has the karaoke extras
    // The guide comes along too, in this device's own style: a real voice is a large download.
    for (const k of ['guide', 'guideVol', 'instrument']) this.karaoke[k] = state.karaoke[k];
    if (this.karaoke.guide !== 'off') this.mixer.lastGuide = this.karaoke.guide;
    this.clickOn = !!state.clickOn;
    this.follow = null;
    this.soundAlone();
    this.buildExtras();
    this.mixer.preload();
    this.mixer.apply();
    this.dispatch('piano:statechange');
  }

  /** Stop playing along, and go back to this device's own karaoke settings. */
  unfollow() {
    if (!this.follow) return;
    this.follow = null;
    this.karaoke = this.restoreKaraoke();
    this.audio.setDrumKit(this.karaoke.drumKit);
    this.mixer.restoreOwn();
    this.dropCopies();
    this.tracks.forEach((tr, order) => Object.assign(tr, NOT_CUSTOMIZED, { order }));
    if (this.score) this.restoreParts();
    this.soundAlone();
    this.buildExtras();
    this.dispatch('piano:statechange');
  }

  /** Where the music is and when, for the devices that play along: a tick, and the clock time at which it is scheduled. */
  timeline() {
    return {
      playing: this.playing,
      tick: this.playing ? this.startTickPos : this.currentTickPos(),
      startMs: this.startCtx * 1000,
      ticks: this.score ? this.score.played.totalTicks : 0,
    };
  }

  /**
   * Be where the main device is. `tick` sounds there at `startMs` of this device's clock. A small difference is
   * made up without a gap; after a jump the music picks up at the new place. Returns the difference in ms, or null.
   */
  alignTo({ tick, startMs, tempoPct }) {
    const now = performance.now() / 1000;
    const rate = tempoPct / 100;
    const start = startMs / 1000;
    const { secAt, tickAt } = this.tempoMap;
    const loop = this.loopEnabled ? this.loopRange() : null;
    const round = loop && loop.end > loop.start ? secAt(loop.end) - secAt(loop.start) : 0;
    const wrap = (sec) => (round && sec >= secAt(loop.end) ? secAt(loop.start) + ((sec - secAt(loop.start)) % round) : sec);
    const theirs = secAt(tick) + (now - start) * rate;
    if (this.playing) {
      let off = theirs - (secAt(this.startTickPos) + ((now - this.startCtx) * this.tempoPct) / 100);
      if (round) off -= Math.round(off / round) * round;
      off /= rate;
      if (Math.abs(off) < MAX_NUDGE_SEC) {
        if (tempoPct !== this.tempoPct) {
          this.startCtx = Math.max(now, start);
          this.startTickPos = tickAt(Math.max(0, wrap(theirs + (this.startCtx - now) * rate)));
          this.tempoPct = tempoPct;
          this.dispatch('piano:statechange');
        } else if (Math.abs(off) > MIN_NUDGE_SEC) this.startCtx -= off;
        return off * 1000;
      }
    }
    this.tempoPct = tempoPct;
    if (start > now + 0.02) this.begin(tick, start);
    else {
      const from = tickAt(wrap(theirs + JOIN_SEC * rate));
      if (from < this.score.played.totalTicks) this.begin(from, now + JOIN_SEC, true);
    }
    return null;
  }

  /** Stand still where the main device does. */
  restAt(tick, tempoPct) {
    if (!this.playing && this.tempoPct === tempoPct && Math.round(this.currentTickPos()) === Math.round(tick)) return;
    const was = this.playing;
    this.stop(true);
    this.tempoPct = tempoPct;
    this.paused = true;
    this.pausedTick = tick;
    this.emitTick();
    this.dispatch(was ? 'piano:stopped' : 'piano:statechange');
  }

  // ===== Score loading =====
  async load(arrayBuffer, filename = '') {
    this.stop(true);
    const score = await parseScoreBuffer(arrayBuffer, filename);
    return this.loadParsed(score, { data: arrayBuffer, filename });
  }

  // IndexedDB preserves the shared notes and measures in the parsed score. Reopening
  // it does not need the network converters used by some import formats.
  loadParsed(score, source, transpose = 0) {
    this.score = score;
    this.source = source;
    this.tempoMap = createTempoMap(score.played.tempos, score.tpb);
    this.transpose = transpose;
    this.alone = null;
    const hasVocals = score.tracks.some(isVocal);
    this.tracks = score.tracks.map((t, order) => ({
      ...t,
      ...NOT_CUSTOMIZED,
      order,
      defaultHidden: hasVocals && !isVocal(t),
      mute: false,
      vol: 0.8,
      timbre: instrumentFor(t),
      loadState: '',
      lastOn: 0,
    }));
    this.flatEvents = [];
    score.played.tracks.forEach((tr, ti) => {
      tr.notes.forEach((n) => {
        this.flatEvents.push({
          id: n.id,
          tick: n.startTick,
          d: n.durationTicks,
          pitch: n.pitch,
          basePitch: n.basePitch ?? n.pitch,
          vel: n.velocity,
          ch: tr.channel,
          track: ti,
        });
      });
    });
    this.flatEvents.sort((a, b) => a.tick - b.tick);
    this.restoreParts();

    this.fromMeasure = 1;
    this.fromPass = 1;
    this.pausedTick = null;
    this.paused = false;
    this.loopEnabled = false;
    this.loopStart = 1;
    this.loopEnd = Math.min(4, score.measures.length);
    this.currentMix = '';
    this.soundAlone(); // All other parts may have been removed
    this.lastMeasure = 1;

    this.mixer.newSong();
    this.applyInstruments();
    this.buildExtras();
    this.audio.configureTracks(this.tracks);
    if (this.audio.outputMode === 'audio') {
      this.audio.preloadAll(this.tracks).catch(() => {});
      this.mixer.preload();
    }

    this.statusText = `Loaded: ${score.title} — ${this.tracks.length} parts, ${score.measures.length} measures`;
    this.dispatch('piano:loaded');
    this.emitTick();
    return this.state();
  }

  async loadUrl(url) {
    if (new URL(url, location.href).origin !== location.origin) {
      const { openLinks } = await import('./links.js');
      const { items } = await openLinks(url);
      if (!items.length) throw new Error('No score file was found at that link');
      return this.loadFile(await items[0].load());
    }
    const r = await fetch(url);
    if (!r.ok) throw new Error(`fetch ${r.status}: ${url}`);
    const buf = await r.arrayBuffer();
    const name = decodeURIComponent(url.split('/').pop().split('?')[0] || url);
    return this.load(buf, name);
  }

  async loadFile(file) {
    return this.load(await file.arrayBuffer(), file.name);
  }

  async loadDemo(variant) {
    const v = variant != null ? variant : this.lang;
    const { buffer, name } = createDemoScoreBuffer(v);
    return this.load(buffer, name);
  }

  /** The file that the open score came from. */
  getSource() {
    return this.source;
  }

  getScore() {
    return this.score;
  }

  // ===== Measure / Tempo math =====
  // Positions are ticks in the score as it is played, with repeats written out.
  /** Where a measure of the page is played; `pass` 2 is the second time through. */
  playedIndex(m, pass = 1, from = 0) {
    const list = this.score.played.measures;
    const n = Math.max(1, Math.min(this.score.measures.length, parseInt(m, 10) || 1));
    let found = -1;
    for (let i = from; i < list.length && pass > 0; i++) if (list[i].number === n) { found = i; pass--; }
    if (found >= 0) return found;
    // A measure that is never played, such as a skipped ending: take the next one that is.
    return Math.max(from, list.findIndex((x, i) => i >= from && x.number > n));
  }

  measureStartTick(m, pass = 1) {
    if (!this.score || !this.score.measures.length) return 0;
    return this.score.played.measures[this.playedIndex(m, pass)].startTick;
  }

  measureAtTick(tick) {
    if (!this.score || !this.score.measures.length) return null;
    const ms = this.score.played.measures;
    let lo = 0, hi = ms.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (ms[mid].startTick <= tick) lo = mid;
      else hi = mid - 1;
    }
    return ms[lo];
  }

  /** Clock time, in seconds, at which a tick sounds, given where and when playing last started. */
  whenOf(tick) {
    return this.startCtx + ((this.tempoMap.secAt(tick) - this.tempoMap.secAt(this.startTickPos)) * 100) / this.tempoPct;
  }

  /** The tick that sounds at a clock time; the inverse of whenOf. */
  tickAt(when) {
    const elapsed = Math.max(0, when - this.startCtx);
    return this.tempoMap.tickAt(this.tempoMap.secAt(this.startTickPos) + (elapsed * this.tempoPct) / 100);
  }

  currentTickPos() {
    if (!this.score) return 0;
    if (this.playing) return Math.max(0, Math.min(this.score.played.totalTicks, this.tickAt(performance.now() / 1000)));
    if (this.paused && this.pausedTick != null) return this.pausedTick;
    return this.measureStartTick(this.fromMeasure, this.fromPass);
  }

  currentMeasure() {
    if (!this.score) return 0;
    const m = this.measureAtTick(this.currentTickPos());
    return m ? m.number : 1;
  }

  currentBeat(tick) {
    const m = this.measureAtTick(tick);
    if (!m || !this.score) return 1;
    const beatTicks = (this.score.tpb * 4) / (m.den || 4);
    return Math.round((1 + Math.max(0, tick - m.startTick) / beatTicks) * 100) / 100;
  }

  /** The lyrics of all sung parts that are there, worked out again when a part is removed, copied or renamed. */
  lyricLines() {
    if (!this.score) return [];
    const key = this.tracks.map((tr) => [tr.removed, tr.copyOf, tr.label].join()).join('|');
    if (this.sung?.score !== this.score || this.sung.key !== key) {
      const lines = sungLines(this.score, this.tracks);
      const singers = presentVoices(this.score.voices, this.tracks).map((v) => v.track);
      for (const l of lines) l.group = groupOf(l.parts, singers, this.tracks);
      this.sung = { score: this.score, key, lines };
    }
    return this.sung.lines;
  }

  /** The lines to show at a moment: { prev, cur: [one for each part that sings its own words], next }. */
  lyricsAt(tick) {
    return linesAt(this.lyricLines(), tick, this.score?.tpb);
  }

  getMeasures(start, end) {
    if (!this.score) return { title: '', totalMeasures: 0, start: 0, end: 0, measures: [] };
    const total = this.score.measures.length;
    const s = Math.max(1, parseInt(start, 10) || 1);
    const e = Math.min(total, parseInt(end, 10) || total);
    const byBar = presentVoices(this.score.voices, this.tracks).filter((v) => v.track != null).map((v) => {
      const bars = new Map();
      for (const l of this.tracks[v.track].lyrics) {
        if ((l.verse || 0) !== 0) continue;
        if (!bars.has(l.measure)) bars.set(l.measure, []);
        bars.get(l.measure).push(l);
      }
      return bars;
    });

    const list = [];
    for (let i = s - 1; i < e; i++) {
      const m = this.score.measures[i];
      const ks = keySignatureLabel(m.fifths, m.mode);
      // Parts that sing other words in this bar follow after a slash.
      const lyrics = distinctWords(byBar.map((bars) => bars.get(m.number) || [])).map(joinSyllables).join(' / ');
      list.push({
        number: m.number,
        timeSig: `${m.num}/${m.den}`,
        key: ks.name,
        keyName: ks.name,
        bpm: m.bpm,
        lyrics,
      });
    }
    return { title: this.score.title, totalMeasures: total, start: s, end: e, measures: list };
  }

  // ===== Transport & Scheduler =====
  async play() {
    await this.audio.ensureOutput(this.tracks);
    if (this.audio.outputMode === 'midi' && !this.audio.midiOut && typeof navigator !== 'undefined' && navigator.requestMIDIAccess) {
      this.setStatus('No MIDI device connected — switch output to Audio or Auto to use laptop speakers');
      if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('piano:notice', { detail: { code: 'no-midi' } }));
      return this.state();
    }
    if (!this.score) {
      this.setStatus('Load a score file or Demo first');
      if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('piano:notice', { detail: { code: 'no-song' } }));
      return this.state();
    }

    // Samples that are not here in time are replaced by a simple tone until they are.
    await Promise.race([this.mixer.preload(), new Promise((r) => setTimeout(r, 2000))]);
    const resumeTick = this.paused && this.pausedTick != null ? this.pausedTick : this.measureStartTick(this.fromMeasure, this.fromPass);
    this.begin(resumeTick, performance.now() / 1000 + this.leadSec);
    return this.state();
  }

  /** Play from a tick that sounds at a clock time, in seconds. `held`: also strike the notes that began before it. */
  begin(tick, startCtx, held = false) {
    this.stop(true);
    this.startTickPos = tick;
    this.paused = false;
    this.pausedTick = null;
    this.startCtx = startCtx;
    this.pickUpAt(tick, held);
    this.playing = true;
    this.lastBeatTick = -Infinity;
    this.lastMeasure = this.currentMeasure();

    this.stopSched = every(25, () => this.schedule());
    this.schedule();
    this.startTickLoop();

    this.statusText = this.audio.usingSynth() ? 'Playing (built-in audio)' : `Playing (MIDI: ${this.audio.midiOut?.name || 'device'})`;
    this.dispatch('piano:playing');
  }

  /** Point everything that is still to be played at a tick, and with `held`, strike what is sounding there. */
  pickUpAt(pos, held) {
    this.seekExtras(pos);
    this.nextIdx = 0;
    while (this.nextIdx < this.flatEvents.length && this.flatEvents[this.nextIdx].tick < pos) {
      const ev = this.flatEvents[this.nextIdx++];
      if (!held) continue;
      const left = this.whenOf(ev.tick + ev.d) - this.startCtx;
      if (left > 0.08 && this.soundsHere(ev.track)) this.emitScoreNote(ev, this.tracks[ev.track], this.startCtx * 1000, left);
    }
    if (held) this.mixer.resume(pos);
  }

  soundsHere(i) {
    return this.partSounds(i) && this.playsHere(`part${i + 1}`);
  }

  /** A page that plays along and was held up leaves out what is long past, instead of playing it all at once. */
  missed(when) {
    return !!this.follow && when < performance.now() / 1000 - 0.1;
  }

  emitScoreNote(ev, tr, onMs, durSec) {
    const vel = this.audio.usingSynth()
      ? Math.max(1, Math.min(127, Math.round(ev.vel)))
      : Math.max(1, Math.min(127, Math.round(ev.vel * tr.vol)));
    const drums = isDrums(tr);
    const ch = drums ? 9 : ev.ch;
    if (ch == null && !this.audio.usingSynth()) return; // The built-in sound keeps parts apart by itself
    // Drum notes name a sound, so changing the key must not move them.
    const pitch = drums ? ev.basePitch : ev.pitch;
    const offMs = onMs + Math.max(0.05, durSec) * 1000;
    this.audio.emit([0x90 | ch, pitch, vel], onMs, ev.track, tr.timbre, { noteId: ev.id });
    this.audio.emit([0x80 | ch, pitch, 0], offMs, ev.track, tr.timbre, { noteId: ev.id });
  }

  /** The ticks between which the A–B loop plays. */
  loopRange() {
    const first = this.playedIndex(Math.min(this.loopStart, this.loopEnd));
    const ms = this.score.played.measures;
    return { start: ms[first].startTick, end: ms[this.playedIndex(Math.max(this.loopStart, this.loopEnd), 1, first)].endTick };
  }

  schedule() {
    if (!this.playing || !this.score) return;
    const now = performance.now() / 1000;
    let ahead = now + 0.15;
    let loop = null;
    if (this.loopEnabled) {
      loop = this.loopRange();
      ahead = Math.min(ahead, this.whenOf(loop.end) - 0.001); // Nothing after the loop is heard
    }

    while (this.nextIdx < this.flatEvents.length) {
      const ev = this.flatEvents[this.nextIdx];
      const when = this.whenOf(ev.tick);
      if (when > ahead) break;
      const tr = this.tracks[ev.track];
      if (this.soundsHere(ev.track) && !this.missed(when)) this.emitScoreNote(ev, tr, when * 1000, this.whenOf(ev.tick + ev.d) - when);
      this.nextIdx++;
    }
    this.scheduleExtras(ahead);

    if (this.clickOn) {
      const curM = this.measureAtTick(this.tickAt(now));
      const beatStep = Math.max(1, Math.round((this.score.tpb * 4) / (curM?.den || 4)));
      if (this.lastBeatTick < this.startTickPos - beatStep) {
        this.lastBeatTick = Math.floor(this.startTickPos / beatStep) * beatStep - beatStep;
      }
      for (let bt = this.lastBeatTick + beatStep; ; bt += beatStep) {
        const when = this.whenOf(bt);
        if (when > ahead) break;
        if (when >= now - 0.05) {
          const m = this.measureAtTick(bt);
          const down = m && Math.abs(bt - m.startTick) < 2;
          const nn = down ? 76 : 77;
          this.audio.emit([0x99, nn, down ? 110 : 75], when * 1000, null, 'click');
          this.audio.emit([0x89, nn, 0], when * 1000 + 60, null, 'click');
        }
        this.lastBeatTick = bt;
      }
    }

    if (loop) {
      if (loop.end > loop.start && now >= this.whenOf(loop.end)) {
        this.startCtx = this.whenOf(loop.end);
        this.startTickPos = loop.start;
        this.nextIdx = 0;
        while (this.nextIdx < this.flatEvents.length && this.flatEvents[this.nextIdx].tick < this.startTickPos) {
          this.nextIdx++;
        }
        this.seekExtras(this.startTickPos);
        this.lastBeatTick = -Infinity;
      }
    } else if (this.nextIdx >= this.flatEvents.length && now >= this.whenOf(this.score.played.totalTicks) + 0.25) {
      this.stop(false, 'Playback finished');
      if (!this.follow) this.dispatch('piano:ended');
    }
  }

  startTickLoop() {
    this.stopTickLoop();
    const raf = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (fn) => setTimeout(fn, 50);
    const step = () => {
      if (!this.playing) return;
      this.emitTick();
      const m = this.currentMeasure();
      if (m !== this.lastMeasure) {
        this.lastMeasure = m;
        this.publishState();
      }
      this.tickRaf = raf(step);
    };
    this.tickRaf = raf(step);
  }

  stopTickLoop() {
    if (!this.tickRaf) return;
    if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(this.tickRaf);
    else clearTimeout(this.tickRaf);
    this.tickRaf = 0;
  }

  emitTick() {
    if (typeof window === 'undefined') return;
    const lagSec = this.audio.getLatencySec();
    const minTick = this.playing ? Math.round(this.startTickPos) : 0;
    const tick = Math.max(minTick, Math.round(this.playing ? Math.min(this.score.played.totalTicks, this.tickAt(performance.now() / 1000 - lagSec)) : this.currentTickPos()));
    const measure = this.score ? this.currentMeasure() : 0;
    const beat = this.score ? this.currentBeat(tick) : 1;
    const progress = this.score ? Math.max(0, Math.min(1, tick / this.score.played.totalTicks)) : 0;

    const nowMs = performance.now() - lagSec * 1000;
    this.activeNotes = this.activeNotes.filter((n) => n.offMs > nowMs);
    const activeNoteIds = [];
    const activePitches = [];
    const pitchSeen = new Set();
    for (const a of this.activeNotes) {
      if (a.onMs > nowMs) continue;
      if (a.id) activeNoteIds.push(a.id);
      if (!pitchSeen.has(a.pitch)) {
        pitchSeen.add(a.pitch);
        activePitches.push(a.pitch);
      }
    }
    window.dispatchEvent(
      new CustomEvent('piano:tick', {
        detail: { tick, measure, beat, progress, activeNoteIds, activePitches, playing: this.playing },
      })
    );
  }

  pause() {
    if (!this.score) return this.state();
    const tick = this.currentTickPos();
    const m = this.currentMeasure();
    this.stop(true);
    this.paused = true;
    this.pausedTick = tick;
    this.fromMeasure = m;
    this.fromPass = this.measureAtTick(tick).pass || 1;
    this.setStatus(`Paused at measure ${m}`);
    this.dispatch('piano:stopped');
    return this.state();
  }

  stop(silent = false, reason = 'Stopped') {
    const was = this.playing;
    this.stopSched?.();
    this.stopSched = null;
    this.stopTickLoop();
    this.playing = false;
    this.lastBeatTick = -Infinity;
    this.activeNotes = [];
    if (!silent) {
      this.paused = false;
      this.pausedTick = null;
    }
    this.audio.allNotesOff();
    this.emitTick();
    if (!silent) this.setStatus(reason);
    else this.publishState();
    if (was && !silent) this.dispatch('piano:stopped');
    return this.state();
  }

  // ===== Track & Mixer controls =====
  /** The position of the part that a name means, or -1. A part that was removed is not found, unless `among` allows it. */
  findTrack(q, among = (tr) => !tr.removed) {
    const s = String(q ?? '');
    const find = (test) => this.tracks.findIndex((tr) => among(tr) && test(tr));
    const id = /^part(\d+)$/.exec(s); // As in the mixer. A bare number can also be in a name, such as "Violin 1"
    if (id && this.tracks[id[1] - 1]) return among(this.tracks[id[1] - 1]) ? id[1] - 1 : -1;
    const nq = norm(s);
    const num = parseInt(s, 10);
    for (const test of [(tr) => norm(partTitle(tr)) === nq, (tr) => norm(tr.name) === nq, (tr) => tr.role === nq]) {
      if (find(test) >= 0) return find(test);
    }
    for (const role in PART_KEYS) {
      if (PART_KEYS[role].some((a) => norm(a) === nq)) {
        // One letter, such as the "s" for soprano, is in too many other names.
        const idx = find((t) => t.role === role || PART_KEYS[role].some((a) => a.length > 1 && norm(t.name).includes(norm(a))));
        if (idx >= 0) return idx;
      }
    }
    const partly = nq && !/^[a-z]$/.test(nq) ? find((tr) => norm(partTitle(tr)).includes(nq) || norm(tr.name).includes(nq)) : -1;
    if (partly >= 0) return partly;
    return String(num) === s.trim() && this.tracks[num - 1] && among(this.tracks[num - 1]) ? num - 1 : -1;
  }

  // ===== Adding, removing and customizing parts =====
  /**
   * Change which parts there are and how they look: { reset, remove, restore, add, change }. The song file stays as
   * it is, and this browser remembers the changes for the song. Throws, and changes nothing, when a request is wrong.
   */
  changeParts({ reset, remove, restore, add, change } = {}) {
    if (!this.score) throw new Error('No song is open.');
    const list = (x) => (x == null ? [] : [x].flat());
    const named = (ref, among, problem) => {
      const i = this.findTrack(ref, among);
      if (i < 0) throw new Error(`${problem} "${ref}". ${this.partsText()}`);
      return i;
    };
    const present = (tr) => reset ? tr.copyOf == null : !tr.removed;
    const look = ({ name, color, hidden }) => {
      if (color && color !== 'auto' && !/^#[0-9a-f]{6}$/i.test(color)) throw new Error(`"${color}" is not a colour. Use one such as #38bdf8, or "auto".`);
      return {
        ...(name != null && { label: String(name).trim().slice(0, MAX_NAME) }),
        ...(color != null && { color: color === 'auto' ? '' : String(color).toLowerCase() }),
        ...(hidden != null && { hidden: !!hidden }),
      };
    };
    const gone = list(remove).map((ref) => named(ref, present, 'There is no part'));
    const back = list(restore).map((ref) => named(ref, (tr) => tr.removed && tr.copyOf == null, 'There is no removed part'));
    const changes = list(change).map((c) => ({ index: named(c.part, (tr) => present(tr) || back.includes(tr.index), 'There is no part'), look: look(c), position: c.position }));
    const copies = list(add).map((c) => {
      const source = named(c.copyOf, (tr) => tr.copyOf == null, 'There is no part to copy');
      if (this.tracks[source].percussion) throw new Error('Drum parts cannot be copied.');
      if (!c.jianpu && c.timbre && (!TIMBRES[c.timbre] || DRUM_TIMBRES[c.timbre])) throw new Error(`Unknown instrument "${c.timbre}".`);
      return { source, timbre: c.jianpu ? '' : c.timbre, jianpu: !!c.jianpu, ...look(c) };
    });
    const stays = this.tracks.filter((tr) => (present(tr) || back.includes(tr.index)) && !gone.includes(tr.index));
    if (stays.filter((tr) => !tr.jianpu).length + copies.filter((c) => !c.jianpu).length === 0) throw new Error('At least one part has to stay.');
    if (stays.filter((tr) => tr.copyOf != null).length + copies.length > MAX_COPIES) throw new Error(`A song can have at most ${MAX_COPIES} copied parts.`);

    const heard = shownParts(this.tracks).some((tr) => !tr.jianpu && !tr.mute);
    if (reset) {
      this.tracks.forEach((tr, i) => {
        if (tr.copyOf == null) Object.assign(tr, NOT_CUSTOMIZED, { order: i });
        else this.dropPart(i);
      });
    }
    gone.forEach((i) => this.dropPart(i));
    back.forEach((i) => { this.tracks[i].removed = false; });
    copies.forEach((c) => this.addCopy(c));
    for (const c of changes) {
      Object.assign(this.tracks[c.index], c.look);
      if (c.position != null) this.movePart(c.index, c.position);
    }
    // Copies that were removed leave no gap at the end.
    while (this.tracks.at(-1).copyOf != null && this.tracks.at(-1).removed) this.audio.dropChannel(this.tracks.pop().index);
    // Removing the only part that is on would leave silence.
    if (heard && shownParts(this.tracks).every((tr) => tr.jianpu || tr.mute)) shownParts(this.tracks).forEach((tr) => { if (!tr.jianpu) tr.mute = false; });

    this.saveParts();
    if (copies.some((c) => !c.jianpu) || reset) this.buildExtras(); // Audio copies take MIDI channels
    this.partsSwitched();
    return this.state().tracks;
  }

  /** Remember the parts. The piano that a part plays as while it is alone is not its own sound. */
  saveParts() {
    if (this.follow) return; // These are the room's parts, not this device's own
    saveParts(this.score, this.tracks.map((tr) => ({ ...tr, timbre: this.ownTimbre(tr) })));
  }

  ownTimbre(tr) {
    return (this.alone?.index === tr.index && this.alone.timbre) || tr.timbre;
  }

  /** The parts there are, for a message to somebody who named another one. */
  partsText() {
    const names = (list) => list.map((tr) => `part${tr.index + 1} (${partTitle(tr)})`).join(', ');
    const removed = this.tracks.filter((tr) => tr.removed && tr.copyOf == null);
    return `Parts: ${names(shownParts(this.tracks))}.${removed.length ? ` Removed: ${names(removed)}.` : ''}`;
  }

  dropPart(i) {
    const tr = this.tracks[i];
    tr.removed = true;
    this.mixer.solos.delete(`part${i + 1}`);
    if (tr.jianpu) return;
    this.audio.stopTimbre(i, tr.timbre);
    if (this.alone?.index === i) {
      tr.timbre = this.ownTimbre(tr);
      this.alone = null;
    }
    const channelOf = (t) => (isDrums(t) ? 9 : t.channel);
    const channel = channelOf(tr);
    if (channel != null && !shownParts(this.tracks).some((t) => !t.jianpu && channelOf(t) === channel)) this.audio.silenceMidi(channel);
    if (tr.copyOf != null) this.replaceEvents(this.flatEvents.filter((e) => e.track !== i));
  }

  /** Other notes to play, going on from the same moment if the music is playing. */
  replaceEvents(events) {
    const next = this.flatEvents[this.nextIdx]?.tick ?? Infinity;
    this.flatEvents = events.sort((a, b) => a.tick - b.tick);
    const from = this.flatEvents.findIndex((e) => e.tick >= next);
    this.nextIdx = from < 0 ? this.flatEvents.length : from;
  }

  /** A second part with the same notes, to play them with another sound or show them as Jianpu. */
  addCopy({ source, timbre, label = '', color = '', copyNo, jianpu = false, hidden = false }) {
    const src = this.tracks[source];
    const free = this.tracks.findIndex((tr) => tr.copyOf != null && tr.removed);
    const index = free < 0 ? this.tracks.length : free;
    const others = this.tracks.filter((tr) => tr.index !== index);
    const numbers = others.filter((tr) => tr.copyOf === source && !tr.removed && !!tr.jianpu === !!jianpu).map((tr) => tr.copyNo);
    const used = new Set(others.filter((tr) => (!tr.removed || tr.copyOf == null) && tr.channel != null).map((tr) => tr.channel));
    const freeChannels = [0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 14, 15].filter((c) => !used.has(c));
    // Two sounds on one channel would change each other. The last free one is for the guide voice.
    const channel = jianpu ? null : (freeChannels.length > 1 ? freeChannels[0] : null);
    if (free >= 0) this.audio.dropChannel(index);
    this.tracks[index] = {
      ...src, ...NOT_CUSTOMIZED, index, channel, label, color,
      hidden: !!hidden,
      jianpu: !!jianpu,
      copyOf: source,
      copyNo: copyNo || [1, 2, 3, 4, 5, 6, 7, 8].find((n) => !numbers.includes(n)),
      timbre: jianpu ? '' : (timbre || (this.ownTimbre(src) === 'grand-piano' ? 'strings' : 'grand-piano')),
      mute: false, vol: 0.8, strip: null, loadState: '', lastOn: 0,
    };
    // Beside the part that it was made from.
    const order = [...others].sort((a, b) => a.order - b.order);
    order.splice(order.indexOf(src) + 1, 0, this.tracks[index]);
    order.forEach((tr, i) => { tr.order = i; });

    if (!jianpu) {
      this.replaceEvents([...this.flatEvents, ...this.flatEvents.filter((e) => e.track === source).map((e) => ({ ...e, ch: channel, track: index }))]);
      if (this.audio.ctx && this.audio.usingSynth()) this.audio.preloadTrack(index, this.tracks[index].timbre, src.name, 0.8).catch(() => {});
    }
    return index;
  }

  /** Puts a part at a place, from 1, among those shown. Removed parts keep theirs for when they come back. */
  movePart(i, position) {
    const all = [...this.tracks].sort((a, b) => a.order - b.order);
    const shown = all.filter((tr) => !tr.removed && tr.index !== i);
    shown.splice(Math.max(0, Math.round(Number(position)) - 1 || 0), 0, this.tracks[i]);
    all.forEach((tr, order) => { (tr.removed ? tr : shown.shift()).order = order; });
  }

  /** Brings back what this browser remembers about the parts of the song that was just opened. */
  restoreParts() {
    const saved = savedParts(this.score);
    if (saved?.parts?.length !== this.tracks.length) {
      for (const tr of this.tracks) tr.hidden = !!tr.defaultHidden;
      return;
    }
    saved.parts.forEach(({ label, color, removed, hidden }, i) => Object.assign(this.tracks[i], { label, color, removed, hidden: !!hidden }));
    for (const { copyOf, ...copy } of saved.copies) {
      if (this.tracks[copyOf]) this.addCopy({ ...copy, source: copyOf, jianpu: !!copy.jianpu, hidden: !!copy.hidden, timbre: !copy.jianpu && TIMBRES[copy.timbre] ? copy.timbre : '' });
    }
    if (saved.order.length === this.tracks.length) saved.order.forEach((i, order) => { if (this.tracks[i]) this.tracks[i].order = order; });
  }

  /** The voice part that a name such as "tenor" or "男高" stands for, or undefined. */
  roleNamed(q) {
    return Object.keys(PART_KEYS).find((role) => PART_KEYS[role].some((a) => norm(a) === norm(q)));
  }

  /** After parts were turned on or off. */
  partsSwitched() {
    this.soundAlone();
    this.dispatch('piano:statechange');
  }

  /** In practice, a part that plays alone sounds as a piano, which is easy to pitch from. With other parts it has its own sound. */
  soundAlone() {
    if (this.follow) return; // The main device's sounds count
    const on = this.inKaraoke ? [] : shownParts(this.tracks).filter((tr) => !tr.jianpu && !tr.mute);
    const index = on.length === 1 && this.tracks.filter((tr) => !tr.jianpu).length > 1 && !isDrums(on[0]) ? on[0].index : -1;
    if (index === (this.alone?.index ?? -1)) return;
    const mix = this.currentMix;
    const last = this.alone;
    this.alone = null;
    if (last?.timbre) this.setTimbre(last.index, last.timbre);
    if (index >= 0) {
      const { timbre } = this.tracks[index];
      this.setTimbre(index, 'grand-piano');
      this.alone = { index, timbre };
      if (this.tracks[index].copyOf != null) this.saveParts();
    }
    this.currentMix = mix;
  }

  solo(q) {
    const i = this.findTrack(q);
    if (i < 0 || this.tracks[i].jianpu) { this.setStatus(`Part not found: ${q}`); return false; }
    this.mixer.solos.clear();
    this.tracks.forEach((tr, j) => { if (!tr.jianpu) tr.mute = j !== i; });
    this.setStatus(`Solo: ${partTitle(this.tracks[i])}`);
    this.partsSwitched();
    return true;
  }

  all() {
    this.mixer.solos.clear();
    this.tracks.forEach((tr) => { if (!tr.jianpu) tr.mute = false; });
    this.setStatus('All parts on');
    this.partsSwitched();
    return true;
  }

  toggleMute(i) {
    const idx = typeof i === 'number' ? i : this.findTrack(i);
    const tr = this.tracks[idx];
    if (!tr || tr.jianpu) return false;
    tr.mute = !tr.mute;
    this.setStatus(`${partTitle(tr)} ${tr.mute ? 'muted' : 'unmuted'}`);
    this.partsSwitched();
    return true;
  }

  setMute(q, on) {
    const i = typeof q === 'number' ? q : this.findTrack(q);
    if (i < 0 || !this.tracks[i] || this.tracks[i].jianpu) return false;
    this.tracks[i].mute = !!on;
    this.setStatus(`${partTitle(this.tracks[i])} ${this.tracks[i].mute ? 'muted' : 'unmuted'}`);
    this.partsSwitched();
    return true;
  }

  setVolume(q, val) {
    const i = typeof q === 'number' ? q : this.findTrack(q);
    if (i < 0 || !this.tracks[i] || this.tracks[i].jianpu) return false;
    let v = Number(val);
    if (Number.isNaN(v)) return false;
    if (v > 1) v /= 100;
    v = Math.max(0, Math.min(1, v));
    this.tracks[i].vol = v;
    this.mixer.apply();
    this.publishState();
    return true;
  }

  setTimbre(q, timbre) {
    if (!TIMBRES[timbre]) return false;
    const i = typeof q === 'number' ? q : this.findTrack(q);
    if (i < 0 || !this.tracks[i]) return false;
    const tr = this.tracks[i];
    if (tr.jianpu) return false;
    const kit = DRUM_TIMBRES[timbre];
    if (tr.percussion && !kit) return false; // Its notes are drum sounds, not pitches
    if (tr.timbre && tr.timbre !== timbre) this.audio.stopTimbre(i, tr.timbre);
    const wasDrums = isDrums(tr);
    tr.timbre = timbre;
    if (this.alone?.index === i) this.alone.timbre = null; // Someone chose this sound, so it stays
    if (kit && this.inKaraoke && this.karaoke.drumKit !== kit) {
      this.karaoke.drumKit = kit;
      this.audio.setDrumKit(kit);
      this.saveKaraoke();
    }
    if (tr.copyOf != null) this.saveParts();
    if (isDrums(tr) !== wasDrums) { // The generated drums give way to the song's own
      this.buildExtras();
      this.dispatch('piano:statechange');
    }
    this.currentMix = '';
    this.publishState();
    if (this.audio.outputMode === 'audio' || this.audio.usingSynth()) {
      this.audio.preloadTrack(i, tr.timbre, tr.name, tr.vol).catch(() => {});
    }
    return true;
  }

  setMix(id) {
    const m = MIXES[id];
    if (!m || !this.tracks.length) return false;
    const avg = (t) => t.notes.reduce((a, x) => a + x.pitch, 0) / Math.max(1, t.notes.length);
    const v = this.tracks.map((_, i) => i).filter((i) => !this.tracks[i].jianpu && !isPianoName(this.tracks[i].name) && !this.tracks[i].percussion).sort((a, b) => avg(this.tracks[b]) - avg(this.tracks[a]));
    this.tracks.forEach((tr, i) => {
      if (tr.jianpu) return;
      const k = v.indexOf(i);
      this.setTimbre(i, k < 0 ? m.piano : m.voices[Math.min(m.voices.length - 1, Math.floor((k * m.voices.length) / Math.max(1, v.length)))]);
    });
    this.currentMix = id;
    this.setStatus(`Instrument mix: ${m.label}`);
    return true;
  }

  preset(name) {
    if (!this.tracks.length) return false;
    const k = String(name || '').trim().toLowerCase();
    if (ALL_ALIASES.has(k)) return this.all();
    const wantPiano = PIANO_ALIASES.has(k);
    this.mixer.solos.clear();
    this.tracks.forEach((tr) => {
      if (tr.jianpu) return;
      const isP = tr.role === 'piano' || isPianoName(tr.name);
      tr.mute = wantPiano ? !isP : isP;
    });
    this.setStatus(wantPiano ? 'Piano only' : 'Voices only');
    this.partsSwitched();
    return true;
  }

  karaokeLevels() {
    if (!this.tracks.length) return false;
    this.tracks.forEach((t, i) => {
      if (t.jianpu) return;
      t.mute = false;
      this.setVolume(i, t.role === 'piano' || isPianoName(t.name) ? 85 : 25);
    });
    this.setStatus('Karaoke levels: quiet voice guide');
    this.partsSwitched();
    return true;
  }

  nextPart(step = 1) {
    const shown = shownParts(this.tracks).filter((t) => !t.jianpu);
    if (!shown.length) return false;
    const cur = shown.findIndex((t) => !t.mute && shown.every((o) => o === t || o.mute));
    const next = shown[((cur < 0 ? (step > 0 ? -1 : 0) : cur) + step + shown.length) % shown.length].index;
    this.mixer.solos.clear();
    this.tracks.forEach((tr, j) => { if (!tr.jianpu) tr.mute = j !== next; });
    this.setStatus(`Solo: ${partTitle(this.tracks[next])}`);
    this.partsSwitched();
    return true;
  }

  // ===== Transport / Settings setters =====
  setTempo(pct) {
    const now = performance.now() / 1000;
    const tick = this.playing && this.score ? this.tickAt(now) : null;
    this.tempoPct = Math.max(40, Math.min(160, Math.round(Number(pct) || 100)));
    if (tick != null) {
      this.startTickPos = tick;
      this.startCtx = now + 0.04;
    }
    if (this.singing) this.buildExtras();
    this.dispatch('piano:statechange');
    return this.tempoPct;
  }

  // Moves the whole score by semitones from its original key: notes, key signatures and sound.
  setTranspose(semitones) {
    const next = Math.max(-12, Math.min(12, Math.round(Number(semitones) || 0)));
    if (!this.score || next === this.transpose) return this.transpose;
    this.transpose = next;

    const byId = new Map();
    this.score.tracks.forEach((tr) => {
      tr.notes.forEach((n) => {
        if (n.basePitch == null) n.basePitch = n.pitch;
        n.pitch = tr.percussion ? n.basePitch : Math.max(0, Math.min(127, n.basePitch + next));
        byId.set(n.id, n.pitch);
      });
    });
    this.flatEvents.forEach((ev) => { ev.pitch = byId.get(ev.id); });
    if (!this.score.played.straight) this.score.played.tracks.forEach((tr) => tr.notes.forEach((n) => { n.pitch = byId.get(n.id); }));
    [...new Set([...this.score.measures, ...this.score.played.measures]), ...this.score.keySignatures].forEach((k) => {
      if (k.baseFifths == null) k.baseFifths = k.fifths;
      k.fifths = transposeFifths(k.baseFifths, next);
    });

    this.buildExtras();
    this.loadSounds();
    if (this.playing) this.resoundFromHere();
    this.dispatch('piano:transposed');
    this.dispatch('piano:statechange');
    return this.transpose;
  }

  // Silence what is sounding and pick up from the same spot, so held notes change pitch at once.
  resoundFromHere() {
    const now = performance.now() / 1000;
    const pos = this.tickAt(now);
    this.audio.allNotesOff();
    this.startTickPos = pos;
    this.startCtx = Math.max(now, this.startCtx);
    this.pickUpAt(pos, true);
    this.schedule();
  }

  setClick(on) {
    this.clickOn = !!on;
    this.dispatch('piano:statechange');
    return this.clickOn;
  }

  setFrom(m, pass = 1) {
    const max = this.score ? this.score.measures.length : 999;
    this.fromMeasure = Math.max(1, Math.min(max, parseInt(m, 10) || 1));
    this.fromPass = Math.max(1, parseInt(pass, 10) || 1);
    this.pausedTick = null;
    this.paused = false;
    this.emitTick();
    this.dispatch('piano:statechange');
    return this.fromMeasure;
  }

  jump(m, pass = 1) {
    this.setFrom(m, pass);
    if (this.playing) {
      this.stop(true);
      this.play();
    } else {
      this.setStatus(`Measure ${this.fromMeasure}`);
    }
    return this.fromMeasure;
  }

  seekProgress(fraction) {
    if (!this.score) return 0;
    const f = Math.max(0, Math.min(1, Number(fraction) || 0));
    const m = this.measureAtTick(Math.round(f * this.score.played.totalTicks));
    return this.jump(m ? m.number : 1, m?.pass);
  }

  setLoop(a, b, enabled = true) {
    const max = this.score ? this.score.measures.length : 999;
    if (a != null) this.loopStart = Math.max(1, Math.min(max, parseInt(a, 10) || 1));
    if (b != null) this.loopEnd = Math.max(1, Math.min(max, parseInt(b, 10) || this.loopStart));
    if (enabled != null) this.loopEnabled = !!enabled;
    this.singOn();
    this.dispatch('piano:statechange');
  }

  clearLoop() {
    this.loopEnabled = false;
    this.singOn();
    this.dispatch('piano:statechange');
  }

  setOutputMode(mode) {
    const was = this.playing;
    if (was) this.stop(true);
    this.audio.setOutputMode(mode);
    if (this.audio.outputMode === 'audio') this.audio.preloadAll(this.tracks).catch(() => {});
    if (this.karaoke.guideStyle === 'sing') this.buildExtras();
    this.dispatch('piano:statechange');
    return this.audio.outputMode;
  }

  setMasterVolume(v) {
    const ok = this.audio.setMasterVolume(v);
    if (ok) this.dispatch('piano:statechange');
    return ok;
  }

  setView(view) {
    if (view !== 'karaoke' && view !== 'score') return false;
    if (this.scoreOnly && view === 'karaoke') return false;
    const changed = this.view !== view;
    this.view = view;
    if (changed) this.viewChanged();
    if (typeof localStorage !== 'undefined') localStorage.setItem('piano.view', view);
    this.dispatch('piano:statechange');
    return true;
  }

  viewChanged() {
    this.audio.hum?.silence();
    this.audio.stopSung();
    if (!this.inKaraoke) this.mixer.closeMics();
    if (this.follow) return;
    this.soundAlone();
    this.applyInstruments();
    this.buildExtras();
    this.mixer.preload();
  }

  setNotation() {
    this.notation = 'staff';
    return true;
  }

  setLang(lang) {
    const l = String(lang || '').toLowerCase().startsWith('zh') ? 'zh' : String(lang || '').toLowerCase().startsWith('en') ? 'en' : '';
    if (!l) return false;
    this.lang = l;
    if (typeof localStorage !== 'undefined') localStorage.setItem('piano.lang', l);
    this.dispatch('piano:statechange');
    return true;
  }

  setKeyboard() {
    this.keyboardVisible = true;
    return true;
  }

  applyProfile(id) {
    const p = getProfile(id);
    if (!p) return null;
    this.activeProfileId = setActiveProfileId(p.id);
    const viewChanged = this.view !== p.view;
    this.view = this.scoreOnly ? 'score' : p.view;
    if (viewChanged) this.viewChanged();
    this.notation = 'staff';
    this.clickOn = !!p.click;
    this.keyboardVisible = true;
    this.audio.setOutputMode(p.output);
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem('piano.view', this.view);
    }
    if (p.output === 'audio') this.audio.preloadAll(this.tracks).catch(() => {});
    if (this.karaoke.guideStyle === 'sing') this.buildExtras();
    this.setStatus(`Profile: ${p.name}`);
    this.dispatch('piano:statechange');
    return p;
  }

  saveCurrentProfile(name) {
    const saved = saveProfile({
      name,
      view: this.view,
      notation: 'staff',
      output: this.audio.outputMode,
      click: this.clickOn,
      keyboard: true,
    });
    this.activeProfileId = setActiveProfileId(saved.id);
    this.dispatch('piano:statechange');
    return saved;
  }

  // ===== Unified Command API (Voice / MCP / Hash) =====
  async applyCommand(cmd = {}, source = 'api') {
    refuseSecondSound(cmd.layer, cmd.instrument2, ...(Array.isArray(cmd.tracks) ? cmd.tracks.map((tr) => tr.layer) : []));
    const parts = [];
    if (cmd.lang) {
      if (this.setLang(cmd.lang)) parts.push(this.lang === 'zh' ? '中文' : 'English');
    }
    const zh = this.lang === 'zh';
    if (cmd.loadDemo) {
      const variant = typeof cmd.loadDemo === 'string' ? cmd.loadDemo : (cmd.lang || this.lang);
      await this.loadDemo(variant);
      parts.push(zh ? '示例曲' : 'Demo');
    }
    const url = cmd.fileUrl || cmd.url || cmd.file;
    if (url) {
      await this.loadUrl(String(url));
      parts.push(this.score?.title || (zh ? '已加载' : 'Loaded'));
    }
    if (cmd.profile) {
      const p = this.applyProfile(String(cmd.profile));
      if (p) parts.push(zh && p.nameZh ? p.nameZh : p.name);
    }
    if (cmd.view) {
      this.setView(String(cmd.view));
      parts.push(this.view === 'karaoke' ? (zh ? '卡拉OK' : 'Karaoke') : (zh ? '乐谱' : 'Score'));
    }
    if (cmd.tempoPct != null) {
      this.setTempo(Number(cmd.tempoPct));
      parts.push(`${this.tempoPct}%`);
    }
    if (cmd.transpose != null) {
      this.setTranspose(Number(cmd.transpose));
      const n = this.transpose;
      parts.push(`${zh ? '变调' : 'Key'} ${n > 0 ? '+' : ''}${n}`);
    }
    if (cmd.click != null) this.setClick(!!cmd.click);
    if (cmd.output != null) this.setOutputMode(String(cmd.output));
    if (cmd.midiDevice != null) {
      const devices = await this.audio.initMidi().then(() => this.audio.midiDevices);
      const found = findByName(devices, cmd.midiDevice, (d) => d.name);
      if (!found) throw new Error(`No MIDI device matches "${cmd.midiDevice}". Available: ${devices.map((d) => d.name).join(', ') || 'none'}.`);
      this.audio.selectMidiDevice(found.id);
      parts.push(found.name);
    }
    if (cmd.speaker != null) {
      const sinks = this.audio.audioSinks;
      const found = /^(default)?$/i.test(cmd.speaker) ? { id: '', label: zh ? '默认扬声器' : 'Default speaker' } : findByName(sinks, cmd.speaker, (s) => s.label);
      if (!found) throw new Error(`No speaker matches "${cmd.speaker}". Available: ${sinks.map((s) => s.label).join(', ') || 'only the default'}.`);
      await this.audio.setAudioSink(found.id);
      parts.push(found.label);
    }
    if (cmd.testSound) this.audio.playTestNotes();
    if (cmd.lyricSize != null && typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('piano:lyric-size', { detail: cmd.lyricSize }));
    if (cmd.theme != null && typeof window !== 'undefined') window.PianoTheme?.set(cmd.theme);
    if (cmd.saveProfile) parts.push(this.saveCurrentProfile(String(cmd.saveProfile)).name);
    if (cmd.deleteProfile) deleteProfile(String(cmd.deleteProfile));
    if (cmd.masterVol != null) this.setMasterVolume(Number(cmd.masterVol));
    if (cmd.karaoke != null) {
      this.setView(cmd.karaoke ? 'karaoke' : 'score');
      if (cmd.karaoke) this.karaokeLevels();
    }
    const extras = Object.keys(KARAOKE_DEFAULTS).filter((k) => cmd[k] != null);
    if (extras.length) {
      const k = this.setKaraoke(cmd);
      if (cmd.drum != null) parts.push(`${zh ? '鼓' : 'Drums'} ${k.drum ? (zh ? '开' : 'on') : (zh ? '关' : 'off')}`);
      if (cmd.guide != null) parts.push(`${zh ? '导唱' : 'Guide'}: ${zh ? { off: '关', female: '女声', male: '男声' }[k.guide] : k.guide}`);
      if (cmd.guideStyle != null) parts.push(zh ? { hum: '哼唱', sing: '真人声演唱' }[k.guideStyle] : { hum: 'Humming', sing: 'Singing voice' }[k.guideStyle]);
      if (!this.inKaraoke) parts.push(zh ? '（卡拉OK 模式生效）' : '(takes effect in Karaoke)');
    }
    if (cmd.mixer != null) {
      await this.mixer.change(cmd.mixer);
      parts.push(zh ? '调音台' : 'Mixer');
      if (!this.inKaraoke) parts.push(zh ? '（卡拉OK 模式生效）' : '(takes effect in Karaoke)');
    }
    if (cmd.clearLoop) this.clearLoop();
    else if (cmd.loopStart != null || cmd.loopEnd != null) {
      this.setLoop(cmd.loopStart ?? this.loopStart, cmd.loopEnd ?? this.loopEnd, true);
      parts.push(zh ? `循环 ${this.loopStart}-${this.loopEnd}` : `Loop ${this.loopStart}-${this.loopEnd}`);
    }
    if (cmd.parts != null) {
      this.changeParts(cmd.parts);
      parts.push(zh ? '声部' : 'Parts');
    }
    for (const tr of Array.isArray(cmd.tracks) ? cmd.tracks : []) {
      if (!this.tracks[tr.index]) throw new Error(`There is no track ${tr.index}. The song has ${this.tracks.length}, counted from 0.`);
      if (tr.mute != null) this.setMute(tr.index, !!tr.mute);
      if (tr.vol != null) this.setVolume(tr.index, tr.vol);
    }
    if (cmd.vol != null) {
      const [p, v] = String(cmd.vol).split(':');
      if (p && v != null) this.setVolume(p, Number(v));
    }
    if (cmd.part != null && cmd.part !== '') {
      const rawP = String(cmd.part).trim();
      const p = rawP.toLowerCase();
      if (ALL_ALIASES.has(p)) { this.all(); parts.push(zh ? '全部' : 'All'); }
      else if (VOICES_ALIASES.has(p)) { this.preset('voices'); parts.push(zh ? '人声' : 'voices'); }
      else if (PIANO_ALIASES.has(p)) { this.preset('piano'); parts.push(zh ? '钢琴' : 'piano'); }
      else if (this.solo(rawP)) {
        const idx = this.findTrack(rawP);
        const tr = idx >= 0 ? this.tracks[idx] : null;
        parts.push(tr ? (zh && ROLE_ZH[tr.role] && !tr.label && !tr.copyNo ? ROLE_ZH[tr.role] : partTitle(tr)) : rawP);
      }
    }

    if (cmd.off != null || cmd.on != null) {
      await this.mixer.turn(cmd);
      for (const [names, word] of [[cmd.off, zh ? '关' : 'Off'], [cmd.on, zh ? '开' : 'On']]) {
        if (names?.length) parts.push(`${word}: ${[names].flat().join(', ')}`);
      }
    }

    const a = cmd.action || 'status';
    if (a === 'next') { this.nextPart(1); parts.push(zh ? '下一声部' : 'Next'); }
    else if (a === 'prev') { this.nextPart(-1); parts.push(zh ? '上一声部' : 'Prev'); }

    // After the parts, because a part that is left alone changes to the piano, and a sound that was asked for wins.
    if (cmd.timbre != null) {
      const t = String(cmd.timbre);
      const ci = t.indexOf(':');
      if (ci > 0) this.setTimbre(t.slice(0, ci), t.slice(ci + 1));
      else if (DRUM_TIMBRES[t]) this.tracks.forEach((tr, i) => { if (tr.percussion) this.setTimbre(i, t); });
      else this.tracks.forEach((tr, i) => { if (tr.role !== 'piano' && !isPianoName(tr.name)) this.setTimbre(i, t); });
    }
    if (cmd.mix != null) this.setMix(String(cmd.mix));
    for (const tr of Array.isArray(cmd.tracks) ? cmd.tracks : []) if (tr.timbre) this.setTimbre(tr.index, tr.timbre);

    if (cmd.measure != null) {
      this.setFrom(Number(cmd.measure), cmd.pass);
      parts.push(zh ? `第${this.fromMeasure}小节` : `Bar ${this.fromMeasure}`);
    }

    if (a === 'stop') { this.stop(); parts.unshift('■'); }
    else if (a === 'pause') { this.pause(); parts.unshift('⏸'); }
    else if (a === 'play') {
      if (this.playing) this.stop(true);
      await this.play();
      parts.unshift('▶');
    } else if (a === 'next' || a === 'prev') {
      if (cmd.measure != null) { if (this.playing) this.stop(true); await this.play(); }
      else if (!this.playing) await this.play();
    } else if (cmd.measure != null && this.playing) {
      this.stop(true);
      await this.play();
    }

    const summary = parts.join(' · ') || (zh ? '已更新' : 'Updated');
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('piano:command', { detail: { cmd, summary, source } }));
    }
    this.dispatch('piano:statechange');
    return this.state();
  }

  async handleHash() {
    if (typeof location === 'undefined') return;
    const params = new URLSearchParams(location.search);
    const h = location.hash.slice(1);
    if (h) {
      h.split('&').forEach((kv) => {
        if (!kv) return;
        const eq = kv.indexOf('=');
        params.set(eq < 0 ? kv : kv.slice(0, eq), eq < 0 ? '' : kv.slice(eq + 1));
      });
    }
    const keys = [...params.keys()].filter((k) => k !== 'room');
    if (!keys.length) return;
    const get = (k) => {
      try { return decodeURIComponent(params.get(k) || ''); } catch { return params.get(k) || ''; }
    };

    const cmd = {};
    if (params.has('lang')) cmd.lang = get('lang');
    if (params.get('demo') === '1' || params.has('demo')) cmd.loadDemo = get('demo') === 'zh' || get('demo') === 'en' ? get('demo') : true;
    if (params.get('file')) cmd.fileUrl = get('file');
    if (params.has('profile')) cmd.profile = get('profile');
    if (params.has('view')) cmd.view = get('view');
    if (params.has('tempo')) cmd.tempoPct = parseInt(get('tempo'), 10);
    if (params.has('transpose')) cmd.transpose = parseInt(get('transpose').trim(), 10);
    if (params.has('from')) cmd.measure = parseInt(get('from'), 10);
    if (params.has('click')) cmd.click = get('click') === '1' || get('click') === 'true';
    if (params.has('output')) cmd.output = get('output');
    if (params.has('mvol')) cmd.masterVol = parseInt(get('mvol'), 10);
    if (params.has('timbre')) cmd.timbre = get('timbre');
    if (params.has('mix')) cmd.mix = get('mix');
    if (params.has('karaoke')) cmd.karaoke = get('karaoke') !== '0';
    if (params.has('preset')) cmd.part = get('preset');
    if (params.has('solo')) cmd.part = get('solo');
    if (params.has('all')) cmd.part = 'all';
    if (params.has('vol')) cmd.vol = get('vol');
    if (params.has('loop')) {
      const [a, b] = get('loop').split(':');
      cmd.loopStart = parseInt(a, 10) || 1;
      cmd.loopEnd = parseInt(b, 10) || cmd.loopStart;
    }
    if (params.has('mute') && get('mute') !== '') this.toggleMute(parseInt(get('mute'), 10) - 1);

    if (params.has('next')) cmd.action = 'next';
    else if (params.has('prev')) cmd.action = 'prev';
    else if (params.has('jump')) { cmd.measure = parseInt(get('jump'), 10); cmd.action = 'play'; }
    else if (params.has('play')) cmd.action = 'play';
    else if (params.has('pause')) cmd.action = 'pause';
    else if (params.has('stop')) cmd.action = 'stop';

    if (Object.keys(cmd).length) await this.applyCommand(cmd, 'hash');
  }

  // ===== State snapshot & events =====
  /** The page's measures in playing order, as [first, last] runs. Null when it is simply front to back. */
  playOrder() {
    const played = this.score?.played;
    if (!played || played.straight) return null;
    if (!played.runs) {
      played.runs = [];
      for (const { number } of played.measures) {
        const run = played.runs[played.runs.length - 1];
        if (run && run[1] === number - 1) run[1] = number;
        else played.runs.push([number, number]);
      }
    }
    return played.runs;
  }

  state() {
    const tick = Math.round(this.currentTickPos());
    const measure = this.currentMeasure();
    const totalMeasures = this.score ? this.score.measures.length : 0;
    const progress = this.score ? Math.round((tick / this.score.played.totalTicks) * 10000) / 10000 : 0;
    const curM = this.score ? this.measureAtTick(tick) : null;
    const baseBpm = curM ? Math.round(60e7 / this.tempoMap.usPerBeatAt(tick)) / 10 : 120;
    const bpm = Math.round(baseBpm * (this.tempoPct / 100) * 10) / 10;
    const ks = curM ? keySignatureLabel(curM.fifths, curM.mode) : keySignatureLabel(0, 'major');
    const timeSig = curM ? `${curM.num}/${curM.den}` : '4/4';
    const { cur: curLy, next: nextLy } = this.lyricsAt(tick);
    const shown = shownParts(this.tracks);
    const unmuted = shown.filter((t) => !t.jianpu && !t.mute);
    const soloIdx = unmuted.length === 1 && shown.filter((t) => !t.jianpu).length > 1 ? unmuted[0].index : -1;
    const now = performance.now();

    return {
      ready: true,
      version: 4,
      loaded: !!this.score,
      title: this.score ? this.score.title : '',
      label: this.score ? this.score.title : '',
      playing: this.playing,
      paused: this.paused,
      measure,
      totalMeasures,
      pass: curM?.pass || 1,
      playOrder: this.playOrder(),
      tick,
      progress,
      tempoPct: this.tempoPct,
      transpose: this.transpose,
      bpm,
      baseBpm,
      click: this.clickOn,
      clickOn: this.clickOn,
      output: this.audio.outputMode,
      outputMode: this.audio.outputMode,
      usingSynth: this.audio.usingSynth(),
      smplrLoaded: this.audio.samplesLoaded,
      midiDevice: this.audio.midiDevice,
      device: this.audio.midiDevice,
      midiDevices: this.audio.midiDevices,
      audioSinks: this.audio.audioSinks,
      sinkId: this.audio.sinkId,
      outputStatus: this.audio.getOutputStatus(),
      masterVol: Math.round(this.audio.masterVol * 100) / 100,
      tracks: this.tracks.map((t) => ({
        index: t.index,
        name: partTitle(t),
        scoreName: t.name,
        label: t.label,
        color: t.color,
        removed: t.removed,
        hidden: !!t.hidden,
        defaultHidden: !!t.defaultHidden,
        order: t.order,
        copyOf: t.copyOf,
        copyNo: t.copyNo,
        jianpu: !!t.jianpu,
        guessed: t.guessed,
        role: t.role,
        mute: t.mute,
        on: this.partSounds(t.index),
        solo: t.index === soloIdx,
        vol: t.vol,
        timbre: t.timbre,
        ...(this.ownTimbre(t) !== t.timbre && { ownTimbre: this.ownTimbre(t) }), // While it plays as a piano, alone
        percussion: isDrums(t),
        percussionPart: t.percussion,
        loadState: t.jianpu ? '' : (t.channel == null && !this.audio.usingSynth() ? 'no-channel' : t.loadState || ''),
        notes: t.notes.length,
        lyrics: t.lyrics.length,
        active: this.playing && t.lastOn > 0 && now - t.lastOn < 350,
      })),
      view: this.view,
      notation: 'staff',
      lang: this.lang,
      profile: this.activeProfileId,
      keyboard: true,
      loop: {
        enabled: this.loopEnabled,
        start: this.loopStart,
        end: this.loopEnd,
        from: this.loopStart,
        to: this.loopEnd,
      },
      keyLabel: ks.name,
      keyName: ks.name,
      timeSig,
      currentLyric: curLy.map((l) => l.text).join(' / '),
      nextLyric: nextLy ? nextLy.text : '',
      currentLyricLines: curLy,
      nextLyricLine: nextLy,
      position: { measure, tick },
      from: this.fromMeasure,
      mix: this.currentMix,
      karaoke: this.karaokeState(),
      mixer: this.mixer.state(),
      status: this.statusText,
      timbres: Object.keys(TIMBRES).map((id) => ({ id, label: TIMBRES[id] })),
    };
  }

  publishState() {
    const s = this.state();
    if (typeof document !== 'undefined') {
      const mirror = document.getElementById('piano-state-json');
      if (mirror) mirror.textContent = JSON.stringify(s);
      if (document.body) {
        document.body.dataset.playing = String(this.playing);
        document.body.dataset.loaded = String(!!this.score);
        document.body.dataset.measure = String(s.measure);
      }
    }
    return s;
  }

  dispatch(type) {
    this.mixer.apply();
    const s = this.publishState();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(type, { detail: s }));
    }
    return s;
  }

  toPlayerAPI() {
    const api = {
      version: 4,
      ready: this.readyPromise,
      noteLog: this.audio.noteLog,
      player: this,
      audio: this.audio,

      play: () => this.play(),
      stop: () => this.stop(),
      pause: () => this.pause(),
      jump: (m) => this.jump(m),
      seek: (m) => this.jump(m),
      seekProgress: (f) => this.seekProgress(f),
      setFrom: (m) => this.setFrom(m),
      setTempo: (p) => this.setTempo(p),
      setTranspose: (n) => this.setTranspose(n),
      setClick: (on) => this.setClick(on),
      setLoop: (a, b, on) => this.setLoop(a, b, on),
      clearLoop: () => this.clearLoop(),

      toggleMute: (i) => this.toggleMute(i),
      setMute: (q, on) => this.setMute(q, on),
      solo: (q) => this.solo(q),
      all: () => this.all(),
      preset: (name) => this.preset(name),
      nextPart: (step) => this.nextPart(step),
      findTrack: (q) => this.findTrack(q),
      setVolume: (q, v) => this.setVolume(q, v),
      setTimbre: (q, t) => this.setTimbre(q, t),
      setMix: (id) => this.setMix(id),
      setParts: async (changes) => this.changeParts(changes),
      setKaraoke: (changes) => this.setKaraoke(changes),
      setMixer: (changes) => this.mixer.change(changes),
      karaokeLevels: () => this.karaokeLevels(),
      karaokeView: (on) => this.setView(on ? 'karaoke' : 'score'),

      setOutputMode: (m) => this.setOutputMode(m),
      setMasterVolume: (v) => this.setMasterVolume(v),
      selectMidiDevice: (id) => { const d = this.audio.selectMidiDevice(id); this.dispatch('piano:statechange'); return d; },
      initMidi: async () => { await this.audio.initMidi(); this.dispatch('piano:statechange'); return this.audio.midiDevices; },
      setAudioSink: async (id) => { await this.audio.setAudioSink(id); this.dispatch('piano:statechange'); },
      playTestNotes: () => this.audio.playTestNotes(),

      setView: (v) => this.setView(v),
      setNotation: (n) => this.setNotation(n),
      setLang: (l) => this.setLang(l),
      setKeyboard: (on) => this.setKeyboard(on),

      listProfiles,
      getProfile,
      applyProfile: (id) => this.applyProfile(id),
      saveCurrentProfile: (name) => this.saveCurrentProfile(name),
      saveProfile: (p) => { const s = saveProfile(p); this.dispatch('piano:statechange'); return s; },
      deleteProfile: (id) => { const ok = deleteProfile(id); this.dispatch('piano:statechange'); return ok; },

      load: (buf, name) => this.load(buf, name),
      getSource: () => this.getSource(),
      loadUrl: (url) => this.loadUrl(url),
      loadFile: (file) => this.loadFile(file),
      loadDemo: (variant) => this.loadDemo(variant),
      getScore: () => this.getScore(),
      lyricsAt: (tick) => this.lyricsAt(tick),
      getMeasures: (start, end) => this.getMeasures(start, end),
      listTracks: () => this.state().tracks,
      currentMeasure: () => this.currentMeasure(),
      state: () => this.state(),
      getState: () => this.state(),
      applyCommand: (cmd, src) => this.applyCommand(cmd, src),
      help: () => ({
        version: 4,
        methods: Object.keys(api).filter((k) => typeof api[k] === 'function'),
        voice: 'PlayerAPI.applyCommand({action:"play|stop|pause|next|prev|status", part, measure, tempoPct, transpose, click, output, timbre, view:"score|karaoke", lang:"zh|en", profile, loopStart, loopEnd, clearLoop, on:[names], off:[names], parts:{remove, restore, add, change, reset}, loadDemo, fileUrl})',
        timbres: Object.keys(TIMBRES),
        events: ['piano:loaded', 'piano:playing', 'piano:stopped', 'piano:statechange', 'piano:transposed', 'piano:tick', 'piano:command'],
      }),
    };
    return api;
  }
}

let singleton = null;

export function createPlayer() {
  if (singleton) return singleton;
  singleton = new ChoirPlayer();
  if (typeof window !== 'undefined') {
    window.PlayerAPI = singleton.toPlayerAPI();
    window.__PIANO_READY__ = true;
    window.addEventListener('hashchange', () => singleton.handleHash());
    singleton.publishState();
    setTimeout(() => singleton.handleHash(), 0);
  }
  return singleton;
}

export const player = typeof window !== 'undefined' ? createPlayer() : null;
