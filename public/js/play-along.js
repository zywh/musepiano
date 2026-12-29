// Several devices of a room playing one song together. The main device leads: the others open the same song,
// follow its position on the room's clock, and take over its mix. Each device plays the parts that it chose.
import { MAX_SHIFT_MS, heardHere, keysNamed, partKeys } from './device-parts.js';
import { RoomClock } from './room-clock.js';

const STORE_KEY = 'piano.along.v1';
const LEAD_SEC = 0.6; // The main device starts this much later, so that the others can start with it
const LOST_MS = 10_000; // Without a connection to the room for this long, the music stops here too
// In the room, late news alone is no reason to stop: a browser may let a hidden main device send only once a
// minute, and the room tells when it leaves. After this long it has most likely vanished without a word.
const SILENT_MS = 75_000;
const RETRY_MS = 5000;
const LATENCY_STEP_SEC = 0.004;
const REPORT_MS = 250;
const MAX_PARTS = 40;

export class PlayAlong {
  /** `openSong(id, wanted)` loads one of the room's songs into the player, and returns whether it did. */
  constructor({ player, mcp, openSong }) {
    Object.assign(this, { player, mcp, openSong });
    this.active = false; // Every device in the room plays along by itself, until somebody stops it there
    this.silentIn = ''; // The room in which this device was told to stay silent
    this.parts = null; // The parts chosen for this device, or null for those that no other device chose
    this.shiftMs = 0;
    this.resting = false; // Paused on this device alone, as the room knows it
    this.blocked = false; // The browser waits for a tap before it lets this page make sound
    this.problem = '';
    this.off = null; // The last difference from the main device, in ms
    this.song = '';
    this.loading = '';
    this.failed = '';
    this.latency = 0;
    this.lastNews = 0;
    this.carriedOn = ''; // The song that this page went on playing when it became the main device
    this.shown = '';
    this.clock = new RoomClock((t) => mcp._send({ type: 'time', t }));
    this.restore();
    window.addEventListener('piano:loaded', () => { if (!this.loading) this.song = ''; this.shareParts(); });
    window.addEventListener('piano:statechange', () => this.shareParts());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden || !this.active) return;
      this.stayAwake();
      this.clock.restart();
      this.update();
    });
    // A phone call takes the sound away, and it may take a tap to get it back.
    window.addEventListener('piano:sound', () => { if (this.active) this.unblock(); });
    // The tap that the browser waits for can be anywhere on the page.
    document.addEventListener('click', () => { if (this.active && this.blocked) this.unblock(); }, true);
    setInterval(() => {
      const limit = mcp.roomState ? SILENT_MS : LOST_MS;
      if (this.active && player.playing && performance.now() - this.lastNews > limit) player.stop();
    }, 1000);
  }

  restore() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORE_KEY) || '{}');
      if (Array.isArray(saved.parts)) this.parts = saved.parts.map(String);
      this.shiftMs = Number(saved.shiftMs) || 0;
      this.silentIn = String(saved.silentIn || '');
    } catch {}
  }

  save() {
    localStorage.setItem(STORE_KEY, JSON.stringify({ parts: this.parts, shiftMs: this.shiftMs, silentIn: this.silentIn }));
  }

  get isMain() {
    return !!this.mcp.roomState?.isStage;
  }

  /** Whether this page follows the main device now. */
  get following() {
    return this.active && !!this.player.follow && !this.isMain;
  }

  /**
   * Somebody pressed play or pause on this device. The room knows what the others do, and tells what that means
   * here. Returns whether it is done; otherwise the player does as it would alone.
   */
  async pressed(action) {
    const { mcp, player } = this;
    const room = mcp.roomState;
    if (!room || mcp.isPractice || (action !== 'play' && action !== 'pause')) return false;
    const others = room.members.some((m) => m.id !== room.you && m.plays);
    if (!this.following && !(this.isMain && (others || this.resting))) return false;
    if (this.isMain && !this.mcp.loadedSong()) return false; // A file of its own, which the others do not have
    if (action === 'play' && player.audio.usingSynth()) player.audio.ensureContext(); // Within the tap, or the browser stays silent
    const st = this.following ? mcp.remoteState : null;
    const answer = await mcp.request({ type: 'transport', op: action, ready: !!this.song });
    if (answer?.do === 'rest') {
      this.resting = true;
      player.pause();
      return true;
    }
    if (answer?.do === 'join') {
      this.resting = false;
      await this.unblock();
      return true;
    }
    if (answer?.do === 'start' && st) player.restAt(st.tick, st.tempoPct); // Where the room stood, not where this device was paused
    return false;
  }

  /** What the room gets to know about this device. */
  report() {
    const { audio } = this.player;
    return {
      plays: this.active, parts: this.parts, shiftMs: this.shiftMs, blocked: this.active && this.blocked,
      output: audio.usingSynth() ? 'speakers' : 'midi', midiDevice: audio.usingSynth() ? '' : audio.midiDevice?.name || '',
    };
  }

  sendReport() {
    clearTimeout(this.reportTimer);
    this.reportTimer = setTimeout(() => {
      const report = JSON.stringify(this.report());
      if (!this.mcp.roomState || report === this.reported) return;
      this.reported = report;
      this.mcp.request({ type: 'along', ...this.report() }).catch(() => { this.reported = ''; });
    }, REPORT_MS);
  }

  // ===== Settings of this device =====
  /**
   * Change this device: { play, parts, shiftMs, output, midiDevice, volume }. `parts` are keys, or names as the
   * mixer knows them; null or 'rest' leaves the choice to the other devices.
   */
  async change({ play, parts, shiftMs, output, midiDevice, volume } = {}) {
    if (this.mcp.isPractice) throw new Error('A practice page plays only for itself.');
    const wanted = parts === undefined ? this.parts : this.partsNamed(parts);
    if (play && !this.isMain && !this.active) {
      this.silentIn = '';
      this.active = true;
      this.failed = '';
      if (output !== 'midi') this.player.audio.ensureContext(); // Within the tap that asked for it, or the browser stays silent
      this.stayAwake();
    } else if (play) {
      this.silentIn = '';
    } else if (play === false) {
      this.silentIn = this.mcp.getRoom();
      if (this.active) this.leave();
    }
    if (shiftMs != null && Number.isFinite(Number(shiftMs))) this.shiftMs = Math.max(-MAX_SHIFT_MS, Math.min(MAX_SHIFT_MS, Math.round(Number(shiftMs))));
    this.parts = wanted;
    this.save();
    const own = { ...(output && { output: output === 'speakers' ? 'audio' : output }), ...(midiDevice && { midiDevice, output: 'midi' }), ...(volume != null && { masterVol: Number(volume) / 100 }) };
    if (Object.keys(own).length) await this.player.applyCommand({ action: 'status', ...own }, 'ui');
    if (this.active && this.player.audio.outputMode !== 'audio') await this.player.audio.initMidi();
    this.shareParts();
    await this.unblock();
    if (this.isMain) this.mcp.sendState();
    this.sendReport();
    window.dispatchEvent(new CustomEvent('piano:along'));
    return this.report();
  }

  /** The state of the device that leads. */
  sharedState() {
    return (!this.isMain && this.mcp.remoteState) || this.player.state();
  }

  channels() {
    return partKeys(this.sharedState());
  }

  partsNamed(parts) {
    const list = parts == null ? null : [parts].flat().map(String);
    if (!list || list.some((p) => /^(rest|auto)$/i.test(p))) return null;
    const channels = this.channels();
    const roleNamed = (q) => this.player.roleNamed(q);
    return [...new Set(list.flatMap((name) => keysNamed(channels, name, roleNamed)))].slice(0, MAX_PARTS);
  }

  /** Work out what sounds on this device, from what all of them chose. */
  shareParts() {
    const room = this.mcp.roomState;
    const plays = this.isMain || this.following;
    const others = plays && room ? room.members.filter((m) => m.id !== room.you && (m.stage || m.plays)).map((m) => m.parts) : [];
    const here = plays ? heardHere(this.channels(), this.parts, others) : null;
    const sig = here ? [...here].sort().join() : 'all';
    if (sig === this.shown) return;
    this.shown = sig;
    this.player.hereIds = here;
    this.player.mixer.apply();
    this.player.loadSounds();
  }

  // ===== Following the main device =====
  leave() {
    this.active = false;
    this.blocked = false;
    this.problem = '';
    this.off = null;
    this.wake?.release().catch(() => {});
    this.wake = null;
    if (this.player.follow) {
      if (!this.isMain) this.player.stop();
      this.player.unfollow();
    }
    this.sendReport();
  }

  /** The room has changed, or this page has lost it (null). */
  roomChanged(room) {
    if (!room) { this.reported = ''; return; }
    const together = room.members.some((m) => m.plays && !m.stage);
    const woken = this.resting;
    this.resting = !!(room.members.find((m) => m.id === room.you) ?? this).resting;
    this.player.leadSec = room.isStage && together ? LEAD_SEC : 0.12;
    if (this.active && room.isStage) { // The lead has moved here, and the music goes on
      const { player } = this;
      this.carriedOn = player.follow && (player.playing || this.resting || woken || !player.follow.state.playing) ? this.song : '';
      if (player.follow) player.takeLead();
      this.leave();
    }
    if (!room.isStage && room.hasStage && !this.mcp.isPractice && !this.active && this.silentIn !== this.mcp.getRoom()) {
      this.active = true;
      this.failed = '';
      this.stayAwake();
      if (this.player.audio?.outputMode !== 'audio' && this.player.audio?.initMidi) {
        this.player.audio.initMidi().catch(() => {}).finally(() => { if (this.active) this.unblock(); });
      } else this.unblock();
    }
    if (together || this.active) this.clock.start();
    else this.clock.stop();
    this.shareParts();
    this.sendReport();
    if (room.isStage && together) this.mcp.sendState();
    if (!room.hasStage && this.player.follow && this.player.playing) this.player.stop();
    if (woken && !this.resting) this.update();
  }

  connected() {
    this.reported = '';
    this.clock.restart();
  }

  tick(sent, serverMs) {
    const was = this.clock.ready;
    this.clock.answer(sent, serverMs);
    if (was || !this.clock.ready) return;
    if (this.isMain) this.mcp.sendState();
    else this.update();
  }

  /** Seconds between scheduling a note and hearing it on this device. */
  delaySec() {
    const now = this.player.audio.getLatencySec();
    if (Math.abs(now - this.latency) > LATENCY_STEP_SEC) this.latency = now;
    return this.latency - this.shiftMs / 1000;
  }

  /** On the main device: what the others need to play the same thing at the same time. */
  lead(song) {
    if (!this.clock.ready) return null;
    const { startMs, ...line } = this.player.timeline();
    return { ...line, song, at: this.clock.toServer(startMs + this.delaySec() * 1000) };
  }

  news() {
    this.lastNews = performance.now();
    this.update();
  }

  /** Bring this page in line with the last state of the main device. */
  async update() {
    const st = this.mcp.remoteState;
    const sync = st?.sync;
    if (!this.active || this.isMain || !sync) return;
    this.setProblem(sync.song || !st.loaded ? '' : 'alongNoFile');
    if (!sync.song) {
      if (this.player.follow && this.player.playing) this.player.stop();
      return;
    }
    if (this.loading === sync.song) return;
    if (this.song !== sync.song) {
      if (this.failed !== sync.song) await this.open(sync.song);
      return;
    }
    const { player } = this;
    // While the main device opens another song, its state still shows the last one.
    if (st.tracks.filter((tr) => tr.copyOf == null).length !== player.score?.tracks.length || sync.ticks !== player.timeline().ticks) {
      if (player.playing) player.stop();
      return;
    }
    const first = !player.follow;
    player.mirror(st);
    if (first) this.shareParts();
    if (this.resting) {
      if (player.playing) player.restAt(player.currentTickPos(), st.tempoPct);
      else if (first || !player.paused) player.restAt(st.tick, st.tempoPct);
      return;
    }
    if (!sync.playing) { player.restAt(sync.tick, st.tempoPct); return; }
    if (!this.clock.ready || this.blocked) return;
    const startMs = this.clock.toLocal(sync.at) - this.delaySec() * 1000;
    this.off = player.alignTo({ tick: sync.tick, startMs, tempoPct: st.tempoPct });
  }

  async open(id) {
    this.loading = id;
    this.song = '';
    if (this.player.playing) this.player.stop();
    const wanted = () => this.active && this.loading === id && !this.isMain;
    try {
      if (!(await this.openSong(id, wanted)) || !wanted()) return;
      this.song = id;
      this.failed = '';
    } catch {
      this.failed = id;
      setTimeout(() => {
        if (this.failed !== id) return;
        this.failed = '';
        this.update(); // A main device that is paused sends no news that would cause another try
      }, RETRY_MS);
    } finally {
      if (this.loading === id) this.loading = '';
    }
    await this.update();
  }

  setProblem(key) {
    if (key === this.problem) return;
    this.problem = key;
    window.dispatchEvent(new CustomEvent('piano:along'));
  }

  /** Get the browser to let this page sound. Without a tap on the page it may refuse. */
  async unblock() {
    const { audio } = this.player;
    if (!this.active) return;
    let blocked = false;
    if (audio.usingSynth()) {
      const ctx = audio.ensureContext();
      if (ctx && ctx.state !== 'running') await Promise.race([ctx.resume().catch(() => {}), new Promise((r) => setTimeout(r, 400))]);
      blocked = !!ctx && ctx.state !== 'running';
    }
    if (blocked !== this.blocked) {
      this.blocked = blocked;
      this.sendReport();
      window.dispatchEvent(new CustomEvent('piano:along'));
    }
    if (!blocked) this.player.loadSounds();
    await this.update();
  }

  /** A phone that turns its screen off also stops playing. */
  async stayAwake() {
    try {
      const wake = await navigator.wakeLock?.request('screen');
      if (this.active) this.wake = wake;
      else wake?.release();
    } catch {}
  }
}
