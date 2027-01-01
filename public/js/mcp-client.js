import { PLAYS } from './backing.js';
import { melodicInstruments } from './karaoke-mixer.js';
import { t } from './i18n.js';
import { patientFetch } from './patient-fetch.js';
import { every } from './steady-timer.js';

const ROOM_STORAGE_KEY = 'piano.mcp.room';
const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
// Agents run in the cloud, so a page served from this computer names the public site.
const PUBLIC_ORIGIN = ['localhost', '127.0.0.1'].includes(location.hostname) ? 'https://musepiano.ca' : location.origin;
const MAX_LOG = 25;
const REQUEST_TIMEOUT_MS = 12000;
// A connection can break without a word, for example when a phone changes from Wi-Fi to mobile data.
const PING_MS = 5000;
const NO_ANSWER_MS = 8000;
// Safari can leave a new connection hanging without an error, so one that takes this long is given up.
const CONNECT_MS = 8000;
const JUST_STARTED_MS = 2000;
const secretsKey = (room) => `piano.room.${room}`;

/** Not crypto.randomUUID: browsers have that only on https pages. */
const randomId = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');

/** This tab's identity, kept over a reload so the playing page gets its role back. */
function tabId() {
  let id = sessionStorage.getItem('piano.tabId');
  if (!id) {
    id = randomId();
    sessionStorage.setItem('piano.tabId', id);
  }
  return id;
}

export function sanitizeRoom(raw) {
  return String(raw || '').toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 24);
}

function destination(code) {
  if (typeof code !== 'string' || !/^[a-zA-Z0-9_-]{1,24}$/.test(code)) throw new Error('Provide a valid destination room code.');
  return sanitizeRoom(code);
}

const scoreOptions = {
  browseScore: { type: 'string', enum: ['next', 'previous', 'playhead'], description: 'Browse one bar or wrapped line on the display without seeking, or return to the playhead. Returns scoreStartMeasure.' },
  focusMode: { type: 'boolean', description: 'Hide the toolbars on a loaded score, or restore them without interrupting playback.' },
  scoreHighlights: { type: 'boolean', description: 'Highlight the current measure, sounding notes and sung words in the score.' },
};

function randomRoom() {
  let out = '';
  for (let i = 0; i < 4; i++) {
    out += ROOM_ALPHABET[Math.floor(Math.random() * ROOM_ALPHABET.length)];
  }
  return out;
}

function readUrlRoom() {
  // The "#" part first: a link can change it on an open page, whose address already names its room.
  const hash = location.hash.slice(1);
  if (hash) {
    for (const part of hash.split('&')) {
      const eq = part.indexOf('=');
      const key = eq < 0 ? part : part.slice(0, eq);
      if (key === 'room' && eq >= 0) {
        const val = sanitizeRoom(decodeURIComponent(part.slice(eq + 1)));
        if (val) return val;
      }
    }
  }
  return sanitizeRoom(new URLSearchParams(location.search).get('room'));
}

/** Keep the address in step with the room, so that a reload or a copied address does not lead to an earlier one. */
function updateAddress(room) {
  const url = new URL(location.href);
  const hash = url.hash.slice(1).split('&').filter((part) => part && !/^(room|host)=/.test(part)).join('&');
  if (!readUrlRoom() && hash === url.hash.slice(1)) return;
  url.searchParams.set('room', room);
  url.hash = hash;
  if (url.href !== location.href) history.replaceState(history.state, '', url);
}

/** The organiser's key in the link of a room that an agent created. It follows the "#", which browsers never send. */
const readUrlHostKey = () => new URLSearchParams(location.hash.slice(1)).get('host') || '';

function formatCommandSummary(method, params, state) {
  const lang = state?.lang === 'zh' ? 'zh' : 'en';
  if (method === 'loadDemo') {
    return t('mcpLoadedDemo', lang, { title: state?.title || (lang === 'zh' ? '示例曲目' : 'Demo') });
  }
  if (method === 'loadUrl' || method === 'practise') {
    return t('mcpLoadedUrl', lang, { title: state?.title || params?.url || '' });
  }
  if (method === 'getState') return t('mcpReadState', lang);
  if (method === 'listTracks') return t('mcpListedTracks', lang);
  if (method === 'getMeasures') {
    return t('mcpReadMeasures', lang, { start: params?.start || 1, end: params?.end || '' });
  }

  const p = params || {};
  const bits = [];
  if (p.action === 'play') bits.push('▶');
  else if (p.action === 'pause') bits.push(lang === 'zh' ? '⏸ 暂停' : '⏸ Pause');
  else if (p.action === 'stop') bits.push(lang === 'zh' ? '■ 停止' : '■ Stop');
  else if (p.action === 'next') bits.push(lang === 'zh' ? '⏭ 下一声部' : '⏭ Next');
  else if (p.action === 'prev') bits.push(lang === 'zh' ? '⏮ 上一声部' : '⏮ Prev');

  if (p.part) bits.push(String(p.part).replace(/^./, c => c.toUpperCase()));
  if (p.measure != null) bits.push(lang === 'zh' ? `第${p.measure}小节` : `Bar ${p.measure}`);
  if (p.tempoPct != null) bits.push(`${p.tempoPct}%`);
  if (p.transpose != null) bits.push(`${lang === 'zh' ? '变调' : 'Key'} ${p.transpose > 0 ? '+' : ''}${p.transpose}`);
  if (p.view) bits.push(p.view === 'karaoke' ? (lang === 'zh' ? '卡拉OK' : 'Karaoke') : (lang === 'zh' ? '乐谱' : 'Score'));
  if (p.lang) bits.push(p.lang === 'zh' ? '中文' : 'English');
  if (p.profile) bits.push(`${lang === 'zh' ? '配置档' : 'Profile'}: ${p.profile}`);
  if (p.drum != null) bits.push(`${lang === 'zh' ? '鼓' : 'Drums'} ${p.drum ? (lang === 'zh' ? '开' : 'on') : (lang === 'zh' ? '关' : 'off')}`);
  if (p.off?.length) bits.push(`${lang === 'zh' ? '关' : 'Off'}: ${[p.off].flat().join(', ')}`);
  if (p.on?.length) bits.push(`${lang === 'zh' ? '开' : 'On'}: ${[p.on].flat().join(', ')}`);
  if (p.parts) bits.push(lang === 'zh' ? '声部' : 'Parts');
  if (p.focusMode != null) bits.push(lang === 'zh' ? '专注模式' : 'Focus mode');
  if (p.scoreHighlights != null) bits.push(lang === 'zh' ? '乐谱高亮' : 'Score highlights');
  if (p.mixer) bits.push(t('mixer', lang));
  if (p.output) bits.push(`${lang === 'zh' ? '输出' : 'Output'}: ${p.output}`);
  if (p.click != null) bits.push(p.click ? (lang === 'zh' ? '开节拍器' : 'Click On') : (lang === 'zh' ? '关节拍器' : 'Click Off'));
  return bits.length ? bits.join(' · ') : method;
}

export class McpClient {
  constructor(player) {
    this.player = player;
    this.ws = null;
    this.status = 'connecting';
    this.retryMs = 1000;
    this.retryTimer = null;
    this.closed = false;
    this.expired = false;
    this.log = [];
    // Opened to learn the room's songs: this page plays only for itself, and leaves the room's music alone.
    const params = new URLSearchParams(location.search);
    this.localOnly = params.get('library') === '1' || (navigator.onLine === false && !readUrlRoom());
    this.isPractice = this.localOnly || params.get('practice') === '1';
    if (this.localOnly) {
      this.closed = true;
      this.status = 'offline';
    }
    this.room = this.localOnly ? '' : this._resolveInitialRoom();
    if (!this.localOnly) this._takeUrlHostKey();
    this.tabId = tabId();
    this.singer = localStorage.getItem('piano.singer') || '';
    this.roomState = null; // The shared room as the server last sent it; null while offline or locked out.
    this.remoteState = null; // Player state of the page that makes the sound, when that is not this one.
    this.isHost = false;
    this.locked = false;
    // A phone that joined through the QR code controls the room, and leaves the sound to the main display.
    this.isPhone = new URLSearchParams(location.search).get('remote') === '1';
    this.requests = new Map();
    this.songTitles = () => []; // The songs that this page can switch to, once it has set them up
    this.along = null; // Playing together with other devices, once the page has set it up
    this.loadedSong = () => ''; // The room song that is open on this page

    if (this.localOnly) {
      this.registerWebMcpTools();
      return;
    }

    this._onStatePush = () => this.sendState();
    this._onHashChange = () => {
      const urlRoom = readUrlRoom();
      if (urlRoom && (urlRoom !== this.room || readUrlHostKey())) this.setRoom(urlRoom);
    };

    for (const ev of ['piano:statechange', 'piano:loaded', 'piano:playing', 'piano:stopped']) {
      window.addEventListener(ev, this._onStatePush);
    }
    window.addEventListener('hashchange', this._onHashChange);

    every(1000, () => {
      if (this.roomState?.members.length > 1 && this._getState().playing) this.sendState();
    });

    every(PING_MS, () => this._checkConnection());
    window.addEventListener('online', () => this._reconnectNow());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) return;
      if (this.ws) this._checkConnection();
      else this._reconnectNow();
    });

    this.registerWebMcpTools();
    this.connect();
  }

  _resolveInitialRoom() {
    const fromUrl = readUrlRoom();
    if (fromUrl) {
      // Someone who only practised must not later open the plain site as this room's main display.
      if (this.isPractice) return fromUrl;
      localStorage.setItem(ROOM_STORAGE_KEY, fromUrl);
      return fromUrl;
    }
    const saved = sanitizeRoom(localStorage.getItem(ROOM_STORAGE_KEY));
    if (saved) return saved;
    const fresh = randomRoom();
    localStorage.setItem(ROOM_STORAGE_KEY, fresh);
    return fresh;
  }

  /** Keep the organiser's key from the address, and take it out of sight. */
  _takeUrlHostKey() {
    const hostKey = readUrlRoom() === this.room && readUrlHostKey();
    if (hostKey) this._saveSecrets({ hostKey });
    updateAddress(this.room);
  }

  _getState() {
    return this.player && typeof this.player.state === 'function' ? this.player.state() : {};
  }

  _emitStatus() {
    window.dispatchEvent(new CustomEvent('piano:mcp-status', {
      detail: { status: this.status, room: this.room, webMcp: this.hasWebMcp() }
    }));
  }

  _recordLog(method, summary, ok, error) {
    const now = new Date();
    const time = now.toTimeString().slice(0, 8);
    this.log.unshift({ time, method, summary, ok, error: error || '' });
    if (this.log.length > MAX_LOG) this.log.length = MAX_LOG;
    window.dispatchEvent(new CustomEvent('piano:mcp-log', { detail: { log: this.log } }));
  }

  _setStatus(next) {
    this.status = next;
    this._emitStatus();
  }

  getRoom() {
    return this.room;
  }

  getStatus() {
    return this.status;
  }

  getLog() {
    return this.log;
  }

  hasWebMcp() {
    return !!(navigator.modelContext && typeof navigator.modelContext.registerTool === 'function');
  }

  getEndpointUrl() {
    const q = new URLSearchParams({ room: this.room });
    if (this._secrets().key) q.set('key', this._secrets().key);
    if (this.singer) q.set('name', this.singer);
    return `${PUBLIC_ORIGIN}/mcp?${q}`;
  }

  setRoom(code) {
    const clean = sanitizeRoom(code);
    if (!clean) return this.room;
    this.expired = false;
    if (clean !== this.room) {
      this.along?.leave();
      this._setRoomState(null);
    }
    this.room = clean;
    this.locked = false;
    localStorage.setItem(ROOM_STORAGE_KEY, clean);
    this._takeUrlHostKey();
    this.retryMs = 1000;
    this.connect();
    return this.room;
  }

  generateRoom() {
    return this.setRoom(randomRoom());
  }

  // ===== Shared room =====
  _secrets() {
    try {
      return JSON.parse(localStorage.getItem(secretsKey(this.room)) || '{}');
    } catch {
      return {};
    }
  }

  _saveSecrets(changes) {
    localStorage.setItem(secretsKey(this.room), JSON.stringify({ ...this._secrets(), ...changes }));
    this._emitStatus();
  }

  /** The organiser's page keeps the password it set, to show it in the invitation. */
  rememberPassword(password) {
    this._saveSecrets({ password, passwordKey: this._secrets().key });
  }

  /** The room's password, if this page set it and it has not been changed elsewhere. */
  get roomPassword() {
    const { password, passwordKey, key } = this._secrets();
    return this.isHost && key && key === passwordKey ? password : '';
  }

  _setRoomState(next) {
    this.roomState = next;
    if (!next || next.isStage) this.remoteState = null;
    this.along?.roomChanged(next);
    window.dispatchEvent(new CustomEvent('piano:room', { detail: next }));
  }

  /** Whether this page is in the room, after waiting a moment for a connection that is still being made. */
  whenInRoom(timeoutMs) {
    if (this.roomState || this.locked || this.expired) return Promise.resolve(!!this.roomState);
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        window.removeEventListener('piano:room', check);
        resolve(!!this.roomState);
      };
      const check = () => { if (this.roomState || this.locked || this.expired) done(); };
      const timer = setTimeout(done, timeoutMs);
      window.addEventListener('piano:room', check);
    });
  }

  /** True when another device plays the music and this page acts as its remote control. */
  isRemote() {
    return !!this.roomState && !this.roomState.isStage;
  }

  getInviteUrl() {
    return `${location.origin}/join?room=${encodeURIComponent(this.room)}`;
  }

  /** The address for learning this room's songs at home. */
  getPracticeUrl() {
    return `${location.origin}/practice/${encodeURIComponent(this.room)}`;
  }

  /** Invitation for the organiser's own phone: whoever holds it can change the room settings. */
  getOrganiserUrl() {
    return `${this.getInviteUrl()}#host=${this._secrets().hostKey}`;
  }

  setSinger(name) {
    this.singer = String(name || '').trim().slice(0, 24);
    localStorage.setItem('piano.singer', this.singer);
    this._emitStatus();
    if (this.roomState) this.request({ type: 'rename', name: this.singer }).catch(() => {});
  }

  /** Ask the room to do something; rejects with its error (and `code`) when it refuses. */
  request(payload) {
    return new Promise((resolve, reject) => {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
        reject(Object.assign(new Error('offline'), { code: 'offline' }));
        return;
      }
      const reqId = randomId();
      const timer = setTimeout(() => {
        this.requests.delete(reqId);
        reject(Object.assign(new Error('timeout'), { code: 'offline' }));
      }, REQUEST_TIMEOUT_MS);
      this.requests.set(reqId, { resolve, reject, timer });
      this._send({ ...payload, reqId });
    });
  }

  async uploadSong(data, { filename, title, duration, play = false }) {
    const q = new URLSearchParams({ name: filename, title, duration: String(duration || 0), singer: this.singer });
    if (play) q.set('play', '1');
    const res = await patientFetch(`/api/rooms/${encodeURIComponent(this.room)}/songs?${q}`, {
      method: 'POST',
      headers: { 'X-Room-Key': this._secrets().key || '', 'Content-Type': 'application/octet-stream' },
      body: data,
    });
    const out = await res.json();
    if (!out.ok) throw Object.assign(new Error(out.error), { code: out.code });
    return out.id;
  }

  async downloadSong(id) {
    const res = await patientFetch(`/api/rooms/${encodeURIComponent(this.room)}/songs/${id}`, {
      headers: { 'X-Room-Key': this._secrets().key || '' },
    });
    if (!res.ok) throw new Error((await res.json()).error);
    return res.arrayBuffer();
  }

  _handleRoomMessage(msg) {
    switch (msg.type) {
      case 'time':
        this.along?.tick(msg.t, msg.now);
        return true;
      case 'welcome':
        this.locked = false;
        this.isHost = !!msg.isHost;
        this.remoteState = msg.state || null;
        this.along?.connected();
        this._saveSecrets(msg.hostKey ? { key: msg.key, hostKey: msg.hostKey } : { key: msg.key });
        window.dispatchEvent(new CustomEvent('piano:room-locked', { detail: { locked: false } }));
        return true;
      case 'locked':
        this.locked = true;
        this.along?.leave();
        this._setRoomState(null);
        window.dispatchEvent(new CustomEvent('piano:room-locked', { detail: { locked: true, room: msg.room } }));
        return true;
      case 'key':
        this._saveSecrets({ key: msg.key });
        return true;
      case 'room': {
        const wasStage = this.roomState?.isStage;
        this._setRoomState(msg);
        if (msg.isStage && !wasStage) this.sendState();
        return true;
      }
      case 'now':
        this.remoteState = msg.state;
        this.along?.news();
        window.dispatchEvent(new CustomEvent('piano:remote-state'));
        return true;
      case 'closed':
        window.dispatchEvent(new CustomEvent('piano:room-closed', { detail: { by: msg.by } }));
        return true;
      case 'notice':
        window.dispatchEvent(new CustomEvent('piano:room-notice', { detail: msg }));
        return true;
      case 'sync':
        this.sendState();
        return true;
      case 'result': {
        const req = this.requests.get(msg.reqId);
        if (!req) return true;
        clearTimeout(req.timer);
        this.requests.delete(msg.reqId);
        if (msg.ok) req.resolve(msg.result);
        else req.reject(Object.assign(new Error(msg.error), { code: msg.code }));
        return true;
      }
      default:
        return false;
    }
  }

  connect() {
    if (this.closed || this.expired) return;
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    if (this.ws) {
      this.ws.onopen = this.ws.onmessage = this.ws.onclose = this.ws.onerror = null;
      this.ws.close();
      this.ws = null;
    }

    this._setStatus('connecting');
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${location.host}/ws?room=${encodeURIComponent(this.room)}`;
    const ws = new WebSocket(url);
    this.ws = ws;
    this.pingAt = this.heardAt = 0;
    this.connectAt = performance.now();

    ws.onopen = () => {
      if (this.ws !== ws) return;
      this.retryMs = 1000;
      this._setStatus('connected');
      const { key, hostKey } = this._secrets();
      this._send({ type: 'hello', room: this.room, clientId: this.tabId, name: this.singer, key, hostKey, remote: this.isPhone, practice: this.isPractice, along: this.along?.report(), resting: !!this.along?.resting, state: this._sharedState() });
      this._checkConnection(); // At once, because the room only misses a page that has pinged before
    };

    ws.onmessage = async (event) => {
      this.heardAt = performance.now();
      let msg;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'ping') {
        this._send({ type: 'pong' });
        return;
      }
      if (this._handleRoomMessage(msg)) return;
      if (msg.type === 'rpc') {
        await this._handleRpc(msg);
      }
    };

    ws.onerror = () => {
      if (this.ws === ws) this._setStatus('offline');
    };

    ws.onclose = (event) => {
      if (this.ws !== ws || this.closed) return;
      this.ws = null;
      if (event.code === 4001) {
        // Do not immediately recreate a provisional room after the server deleted it.
        this.expired = true;
        this.isHost = this.locked = false;
        this.along?.leave();
        this._setStatus('expired');
        this._setRoomState(null);
        window.dispatchEvent(new CustomEvent('piano:room-locked', { detail: { locked: false } }));
        return;
      }
      this._setStatus('offline');
      this._setRoomState(null);
      this.retryTimer = setTimeout(() => {
        this.retryMs = Math.min(15000, this.retryMs * 2);
        this.connect();
      }, this.retryMs);
    };
  }

  /** Ask the server for a sign of life, and connect again when the last question got none. */
  _checkConnection() {
    if (this.ws?.readyState === WebSocket.CONNECTING) {
      if (performance.now() - this.connectAt > CONNECT_MS) this._reconnectNow();
      return;
    }
    if (this.ws?.readyState !== WebSocket.OPEN) return;
    const now = performance.now();
    if (this.pingAt && this.heardAt < this.pingAt) {
      if (now - this.pingAt > NO_ANSWER_MS) this._reconnectNow();
      return;
    }
    this.pingAt = now;
    this.ws.send('ping'); // Answered without waking the room
  }

  _reconnectNow() {
    if (this.closed || this.expired) return;
    if (this.ws?.readyState === WebSocket.CONNECTING && performance.now() - this.connectAt < JUST_STARTED_MS) return;
    this.retryMs = 1000;
    if (this.ws) this._setRoomState(null);
    this.connect();
  }

  _send(payload) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  sendState() {
    if (!this.roomState?.isStage) return;
    this._send({ type: 'state', state: this._sharedState() });
  }

  /** The player's state for the rest of the room, with what other devices need to play along. */
  _sharedState() {
    const { timbres, ...state } = this._getState();
    const sync = this.along?.lead(this.loadedSong());
    return sync ? { ...state, sync } : state;
  }

  async _dispatchRpcMethod(method, params) {
    const api = this.player || window.PlayerAPI;
    if (!api) throw new Error('PlayerAPI not ready');

    if (method === 'applyCommand' || method === 'setView') {
      const { by, ...cmd } = params || {};
      if (cmd.previewPitch != null) {
        if (!Number.isInteger(cmd.previewPitch) || cmd.previewPitch < 21 || cmd.previewPitch > 108) {
          throw new Error('previewPitch must be a MIDI key number from 21 to 108.');
        }
        if (cmd.previewNoteId != null) throw new Error('Choose either previewPitch or previewNoteId.');
      }
      for (const [key, spec] of Object.entries(scoreOptions)) {
        if (!(key in cmd)) continue;
        if (spec.type === 'boolean' && typeof cmd[key] !== 'boolean') throw new Error(`${key} must be true or false.`);
        if (spec.enum && !spec.enum.includes(cmd[key])) throw new Error(`${key} must be one of ${spec.enum.join(', ')}.`);
      }
      let sawCommandEvent = false;
      const listener = () => { sawCommandEvent = true; };
      window.addEventListener('piano:command', listener);
      let result;
      try {
        result = await api.applyCommand(cmd, by ? `member:${by}` : 'mcp');
      } finally {
        window.removeEventListener('piano:command', listener);
      }
      const summary = formatCommandSummary(method, cmd, result);
      if (!sawCommandEvent) {
        window.dispatchEvent(new CustomEvent('piano:command', {
          detail: { cmd, summary, source: by ? `member:${by}` : 'mcp' }
        }));
      }
      const display = this.scoreDisplay?.(cmd);
      if (cmd.focusMode && !display?.focusMode) throw new Error('Load a score, open score view and close Setup before entering focus mode.');
      return { result: { ...result, ...display, room: this.room, connectionStatus: this.status }, summary };
    }

    if (method === 'device') {
      const { by, ...change } = params || {};
      const result = await this.along.change(change);
      const { lang } = api.state();
      const summary = t(result.plays ? result.blocked ? 'alongBlocked' : 'alongOn' : this.along.isMain ? 'alongChanged' : 'alongOff', lang);
      window.dispatchEvent(new CustomEvent('piano:command', { detail: { cmd: change, summary, source: by ? `member:${by}` : 'mcp' } }));
      return { result, summary };
    }

    if (method === 'getState') {
      const result = { ...api.state(), ...this.scoreDisplay?.(), room: this.room, connectionStatus: this.status, songs: this.songTitles() };
      return { result, summary: formatCommandSummary(method, params, result) };
    }

    if (method === 'mixer') {
      const { by, ...mixer } = params || {};
      const changes = Object.keys(mixer).length > 0;
      const st = changes ? await api.applyCommand({ action: 'status', mixer }, 'mcp') : api.state();
      const result = { ...st.mixer, view: st.view, instruments: melodicInstruments(), plays: PLAYS };
      return { result, summary: t(changes ? 'mixer' : 'mcpReadState', st.lang) };
    }

    if (method === 'listTracks') {
      const st = api.state();
      const result = (st && st.tracks) || [];
      return { result, summary: formatCommandSummary(method, params, st) };
    }

    if (method === 'getMeasures') {
      const result = api.getMeasures(params?.start, params?.end);
      return { result, summary: formatCommandSummary(method, params, api.state()) };
    }

    if (method === 'loadDemo') {
      const result = await api.loadDemo(params?.lang);
      const summary = formatCommandSummary(method, params, result);
      window.dispatchEvent(new CustomEvent('piano:command', {
        detail: { cmd: { loadDemo: true, lang: params?.lang }, summary, source: 'mcp' }
      }));
      return { result, summary };
    }

    if (method === 'practise') {
      const result = await this.onPractise(params?.song);
      const summary = formatCommandSummary(method, params, result);
      window.dispatchEvent(new CustomEvent('piano:command', {
        detail: { cmd: { song: params?.song }, summary, source: 'mcp' }
      }));
      return { result, summary };
    }

    if (method === 'loadUrl') {
      const result = await api.loadUrl(params?.url);
      const summary = formatCommandSummary(method, params, result);
      window.dispatchEvent(new CustomEvent('piano:command', {
        detail: { cmd: { fileUrl: params?.url }, summary, source: 'mcp' }
      }));
      return { result, summary };
    }

    throw new Error(`Unknown RPC method: ${method}`);
  }

  async _handleRpc(msg) {
    const { id, method, params } = msg;
    try {
      if (method === 'switchRoom') {
        const room = destination(params.toRoom);
        const switching = room !== this.room;
        // Acknowledge on the old socket before setRoom closes it. Joining can require a password.
        this._send({ type: 'response', id, ok: true, result: { fromRoom: this.room, room, switching } });
        if (switching) this.setRoom(room);
        return;
      }
      const { result, summary } = await this._dispatchRpcMethod(method, params);
      delete result?.timbres; // Long, and karaoke_mixer lists them for whoever needs them
      this._recordLog(method, summary, true);
      this._send({ type: 'response', id, ok: true, result });
    } catch (err) {
      const error = err && err.message ? err.message : String(err);
      this._recordLog(method, error, false, error);
      this._send({ type: 'response', id, ok: false, error });
    }
  }

  registerWebMcpTools() {
    if (!this.hasWebMcp()) return;
    const mc = navigator.modelContext;
    const tools = [
      {
        name: 'piano_offline_scores',
        description: 'Show the offline library or save the current score on this device. In the local reader, list scores or open one by ID.',
        inputSchema: {
          type: 'object', required: ['action'],
          properties: {
            action: { type: 'string', enum: this.localOnly ? ['show', 'save', 'list', 'open'] : ['show', 'save'] },
            id: { type: 'string', description: 'ID returned by list, required for open.' },
          },
        },
        execute: params => this.offlineScores(params)
      },
      {
        name: 'piano_control',
        description: 'Control choir practice playback: play, pause, stop, next/prev part, solo/all part (SATB/女高/女低/男高/男低/钢琴), jump to measure, tempoPct, transpose, click, output, timbre, masterVol, view (karaoke/score), lang (zh/en), profile, loopStart/loopEnd.',
        inputSchema: {
          type: 'object',
          properties: {
            ...scoreOptions,
            previewNoteId: { type: 'string', description: 'Focus a displayed score note by ID (from highlightedNoteIds) and hear it on piano without seeking.' },
            previewPitch: { type: 'integer', minimum: 21, maximum: 108, description: 'Play a piano key by MIDI number (60 = middle C) and highlight all matching score notes without seeking. Use separately from previewNoteId.' },
            action: { type: 'string', enum: ['play', 'pause', 'stop', 'next', 'prev', 'status'] },
            part: { type: 'string' },
            measure: { type: 'number' },
            tempoPct: { type: 'number' },
            transpose: { type: 'number', description: 'Semitones from the original key, -12 to 12 (0 = original).' },
            click: { type: 'boolean' },
            output: { type: 'string', enum: ['auto', 'midi', 'audio'] },
            timbre: { type: 'string' },
            masterVol: { type: 'number' },
            view: { type: 'string', enum: ['karaoke', 'score'] },
            lang: { type: 'string', enum: ['zh', 'en'] },
            theme: { type: 'string', enum: ['dark', 'light'] },
            profile: { type: 'string' },
            loopStart: { type: 'number' },
            loopEnd: { type: 'number' },
            clearLoop: { type: 'boolean' },
            off: { type: 'array', items: { type: 'string' }, description: "Instruments or voices to turn off, by name; 'all' for everything." },
            on: { type: 'array', items: { type: 'string' }, description: 'Instruments or voices to turn on, by name. Applied after off.' },
            parts: {
              type: 'object', description: 'Edit parts without changing the song file. Use hidden to collapse or expand without muting.',
              properties: {
                change: { type: 'array', items: { type: 'object', required: ['part'], properties: {
                  part: { type: 'string' }, hidden: { type: 'boolean' }, position: { type: 'integer' }, name: { type: 'string' }, color: { type: 'string' }
                } } },
                add: { type: 'array', items: { type: 'object', description: '{ copyOf, jianpu, hidden, timbre, name, color }' } },
                remove: { type: 'array', items: { type: 'string' } },
                restore: { type: 'array', items: { type: 'string' } }, reset: { type: 'boolean' }
              }
            },
            drum: { type: 'boolean', description: 'Karaoke drum track on or off.' },
            drumKit: { type: 'string', enum: ['acoustic', 'electronic'] },
            drumStyle: { type: 'string', enum: ['auto', 'ballad', 'pop', 'rock', 'disco', 'bossa', 'swing'] },
            guide: { type: 'string', enum: ['off', 'female', 'male'], description: 'Karaoke guide voice.' },
            guideStyle: { type: 'string', enum: ['hum', 'sing'], description: "'sing' is a realistic voice that sings the lyrics; the first use downloads about 450 MB." },
            instrument: { type: 'string', description: 'Karaoke main accompaniment instrument.' }
          }
        },
        execute: async (params) => (await this._dispatchRpcMethod('applyCommand', params)).result
      },
      {
        name: 'karaoke_mixer',
        description: 'Karaoke mixing desk. No arguments: list the channels, instruments and microphones. add: [{ instrument, plays }] or [{ microphone: true }]; remove: [channel ids]; channels: [{ channel, vol, pan, low, mid, high, reverb, mute, solo, instrument, plays, octave }]; autoBalance; pitchGuide; reset.',
        inputSchema: {
          type: 'object',
          properties: {
            add: { type: 'array', items: { type: 'object' } },
            remove: { type: 'array', items: { type: 'string' } },
            channels: { type: 'array', items: { type: 'object' } },
            autoBalance: { type: 'boolean' },
            pitchGuide: { type: 'boolean' },
            reset: { type: 'boolean' }
          }
        },
        execute: async (params) => (await this._dispatchRpcMethod('mixer', params)).result
      },
      {
        name: 'piano_get_state',
        description: 'Read room, connectionStatus, song, measure, scoreStartMeasure, tempo, key, tracks, view, language, lyrics, focusMode, scoreHighlights, focusedNote, previewPitch, matchingNoteIds, highlightedMeasure, highlightedNoteIds and highlightedLyrics.',
        inputSchema: { type: 'object', properties: {} },
        execute: async () => (await this._dispatchRpcMethod('getState', {})).result
      },
      {
        name: 'piano_switch_room',
        description: 'Switch this tab to a different room. A private room may ask for its password on this page.',
        inputSchema: { type: 'object', required: ['toRoom'], properties: { toRoom: { type: 'string', pattern: '^[A-Za-z0-9_-]{1,24}$' } } },
        execute: async ({ toRoom }) => {
          const room = destination(toRoom);
          const fromRoom = this.room;
          if (room !== fromRoom) this.setRoom(room);
          const joined = await this.whenInRoom(6000);
          return { fromRoom, room, joined: joined && this.room === room };
        }
      },
      {
        name: 'piano_set_view',
        description: 'Switch view, focus mode, score highlights, language, colour theme or profile.',
        inputSchema: {
          type: 'object',
          properties: {
            ...scoreOptions,
            view: { type: 'string', enum: ['karaoke', 'score'] },
            lang: { type: 'string', enum: ['zh', 'en'] },
            theme: { type: 'string', enum: ['dark', 'light'] },
            profile: { type: 'string' }
          }
        },
        execute: async (params) => (await this._dispatchRpcMethod('applyCommand', { action: 'status', ...params })).result
      },
      {
        name: 'piano_list_tracks',
        description: 'List parts with order, hidden (collapsed in the score), jianpu, on (heard now), mute, solo, volume and timbre.',
        inputSchema: { type: 'object', properties: {} },
        execute: async () => (await this._dispatchRpcMethod('listTracks', {})).result
      },
      {
        name: 'piano_get_measures',
        description: 'Get measure metadata (bar number, key, time signature, tempo, lyrics) for an optional range.',
        inputSchema: {
          type: 'object',
          properties: {
            start: { type: 'number' },
            end: { type: 'number' }
          }
        },
        execute: async (params) => (await this._dispatchRpcMethod('getMeasures', params)).result
      },
      {
        name: 'piano_load_song',
        description: 'Load the built-in choir demo song (demo: true, optional lang: "zh"|"en") a MIDI/MuseScore/MusicXML URL, or a song that is already open on this page or in the room (song: its title).',
        inputSchema: {
          type: 'object',
          properties: {
            demo: { type: 'boolean' },
            lang: { type: 'string', enum: ['zh', 'en'] },
            url: { type: 'string' },
            song: { type: 'string' }
          }
        },
        execute: async (params) => {
          if (params?.demo) return (await this._dispatchRpcMethod('loadDemo', { lang: params.lang })).result;
          if (params?.url) return (await this._dispatchRpcMethod('loadUrl', { url: params.url })).result;
          if (params?.song) return (await this._dispatchRpcMethod('practise', { song: params.song })).result;
          throw new Error('Provide demo: true, url or song');
        }
      }
    ];

    for (const tool of tools) {
      if (this.localOnly && tool.name === 'piano_switch_room') continue;
      try {
        mc.registerTool(tool);
      } catch {
        // Ignore if already registered
      }
    }
  }

  destroy() {
    this.closed = true;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    if (this.ws) this.ws.close();
    for (const ev of ['piano:statechange', 'piano:loaded', 'piano:playing', 'piano:stopped']) {
      window.removeEventListener(ev, this._onStatePush);
    }
    window.removeEventListener('hashchange', this._onHashChange);
  }
}

export function createMcpClient(player) {
  return new McpClient(player);
}
