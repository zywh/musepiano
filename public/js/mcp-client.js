import { t } from './i18n.js';

const ROOM_STORAGE_KEY = 'piano.mcp.room';
const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const PROD_ORIGIN = 'https://piano.onswitch.ca';
const MAX_LOG = 25;

function sanitizeRoom(raw) {
  return String(raw || '').toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 24);
}

function randomRoom() {
  let out = '';
  for (let i = 0; i < 4; i++) {
    out += ROOM_ALPHABET[Math.floor(Math.random() * ROOM_ALPHABET.length)];
  }
  return out;
}

function readUrlRoom() {
  const qs = new URLSearchParams(location.search);
  const fromQuery = sanitizeRoom(qs.get('room'));
  if (fromQuery) return fromQuery;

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
  return '';
}

function formatCommandSummary(method, params, state) {
  const lang = state?.lang === 'zh' ? 'zh' : 'en';
  if (method === 'loadDemo') {
    return t('mcpLoadedDemo', lang, { title: state?.title || (lang === 'zh' ? '示例曲目' : 'Demo') });
  }
  if (method === 'loadUrl') {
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
    this.log = [];
    this.room = this._resolveInitialRoom();

    this._onStatePush = () => this.sendState();
    this._onHashChange = () => {
      const urlRoom = readUrlRoom();
      if (urlRoom && urlRoom !== this.room) this.setRoom(urlRoom);
    };

    for (const ev of ['piano:statechange', 'piano:loaded', 'piano:playing', 'piano:stopped']) {
      window.addEventListener(ev, this._onStatePush);
    }
    window.addEventListener('hashchange', this._onHashChange);

    this.registerWebMcpTools();
    this.connect();
  }

  _resolveInitialRoom() {
    const fromUrl = readUrlRoom();
    if (fromUrl) {
      localStorage.setItem(ROOM_STORAGE_KEY, fromUrl);
      return fromUrl;
    }
    const saved = sanitizeRoom(localStorage.getItem(ROOM_STORAGE_KEY));
    if (saved) return saved;
    const fresh = randomRoom();
    localStorage.setItem(ROOM_STORAGE_KEY, fresh);
    return fresh;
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
    return `${PROD_ORIGIN}/mcp?room=${encodeURIComponent(this.room)}`;
  }

  getConfigSnippet() {
    return JSON.stringify({
      mcpServers: {
        'piano-onswitch': {
          url: this.getEndpointUrl()
        }
      }
    }, null, 2);
  }

  setRoom(code) {
    const clean = sanitizeRoom(code);
    if (!clean) return this.room;
    this.room = clean;
    localStorage.setItem(ROOM_STORAGE_KEY, clean);
    this.retryMs = 1000;
    this.connect();
    return this.room;
  }

  generateRoom() {
    return this.setRoom(randomRoom());
  }

  connect() {
    if (this.closed) return;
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

    ws.onopen = () => {
      if (this.ws !== ws) return;
      this.retryMs = 1000;
      this._setStatus('connected');
      this._send({ type: 'hello', room: this.room, state: this._getState() });
    };

    ws.onmessage = async (event) => {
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
      if (msg.type === 'rpc') {
        await this._handleRpc(msg);
      }
    };

    ws.onerror = () => {
      if (this.ws === ws) this._setStatus('offline');
    };

    ws.onclose = () => {
      if (this.ws !== ws || this.closed) return;
      this.ws = null;
      this._setStatus('offline');
      this.retryTimer = setTimeout(() => {
        this.retryMs = Math.min(15000, this.retryMs * 2);
        this.connect();
      }, this.retryMs);
    };
  }

  _send(payload) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  sendState() {
    this._send({ type: 'state', state: this._getState() });
  }

  async _dispatchRpcMethod(method, params) {
    const api = this.player || window.PlayerAPI;
    if (!api) throw new Error('PlayerAPI not ready');

    if (method === 'applyCommand' || method === 'setView') {
      const cmd = { ...(params || {}) };
      let sawCommandEvent = false;
      const listener = () => { sawCommandEvent = true; };
      window.addEventListener('piano:command', listener);
      let result;
      try {
        result = await api.applyCommand(cmd, 'mcp');
      } finally {
        window.removeEventListener('piano:command', listener);
      }
      const summary = formatCommandSummary(method, cmd, result);
      if (!sawCommandEvent) {
        window.dispatchEvent(new CustomEvent('piano:command', {
          detail: { cmd, summary, source: 'mcp' }
        }));
      }
      return { result, summary };
    }

    if (method === 'getState') {
      const result = api.state();
      return { result, summary: formatCommandSummary(method, params, result) };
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
      const { result, summary } = await this._dispatchRpcMethod(method, params);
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
        name: 'piano_control',
        description: 'Control choir practice playback: play, pause, stop, next/prev part, solo/all part (SATB/女高/女低/男高/男低/钢琴), jump to measure, tempoPct, transpose, click, output, timbre, masterVol, view (karaoke/score), lang (zh/en), profile, loopStart/loopEnd.',
        inputSchema: {
          type: 'object',
          properties: {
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
            profile: { type: 'string' },
            loopStart: { type: 'number' },
            loopEnd: { type: 'number' },
            clearLoop: { type: 'boolean' }
          }
        },
        execute: async (params) => (await this._dispatchRpcMethod('applyCommand', params)).result
      },
      {
        name: 'piano_get_state',
        description: 'Get live choir player state including loaded song, measure, tempo, key, tracks, view, lang, and lyrics.',
        inputSchema: { type: 'object', properties: {} },
        execute: async () => (await this._dispatchRpcMethod('getState', {})).result
      },
      {
        name: 'piano_set_view',
        description: 'Switch view (karaoke/score), language (zh/en), or apply a profile.',
        inputSchema: {
          type: 'object',
          properties: {
            view: { type: 'string', enum: ['karaoke', 'score'] },
            lang: { type: 'string', enum: ['zh', 'en'] },
            profile: { type: 'string' }
          }
        },
        execute: async (params) => (await this._dispatchRpcMethod('applyCommand', { action: 'status', ...params })).result
      },
      {
        name: 'piano_list_tracks',
        description: 'List all tracks/voice parts with mute, solo, volume, and timbre.',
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
        description: 'Load the built-in choir demo song (demo: true, optional lang: "zh"|"en") or a MIDI/MuseScore/MusicXML URL.',
        inputSchema: {
          type: 'object',
          properties: {
            demo: { type: 'boolean' },
            lang: { type: 'string', enum: ['zh', 'en'] },
            url: { type: 'string' }
          }
        },
        execute: async (params) => {
          if (params?.demo) return (await this._dispatchRpcMethod('loadDemo', { lang: params.lang })).result;
          if (params?.url) return (await this._dispatchRpcMethod('loadUrl', { url: params.url })).result;
          throw new Error('Provide demo: true or url');
        }
      }
    ];

    for (const tool of tools) {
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
