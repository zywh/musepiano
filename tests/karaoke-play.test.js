import test from 'node:test';
import assert from 'node:assert/strict';
import { AudioEngine } from '../public/js/audio.js';
import { createRoomApi } from '../public/js/room-api.js';

function fakeCtx(state) {
  let resumed = 0;
  return {
    get resumed() { return resumed; },
    state,
    currentTime: 1,
    resume() {
      resumed++;
      return Promise.resolve();
    },
    createBuffer: () => ({ copyToChannel() {} }),
    createBufferSource: () => ({ connect() {}, start() {}, stop() {} }),
    createGain: () => ({
      gain: { setValueAtTime() {}, linearRampToValueAtTime() {}, setTargetAtTime() {}, cancelScheduledValues() {} },
      connect() {},
      disconnect() {},
    }),
  };
}

test('ensureContext resumes interrupted (Safari) and suspended contexts, skips running and closed', () => {
  for (const [state, expected] of [['interrupted', 1], ['suspended', 1], ['running', 0], ['closed', 0]]) {
    const audio = new AudioEngine();
    const ctx = fakeCtx(state);
    audio.ctx = ctx;
    assert.equal(audio.ensureContext(), ctx);
    assert.equal(ctx.resumed, expected, `state=${state}`);
  }
});

test('ensureOutput calls ensureContext synchronously before awaiting initMidi or preloadAll', async () => {
  for (const mode of ['auto', 'audio']) {
    const calls = [];
    const audio = new AudioEngine();
    audio.outputMode = mode;
    audio.ctx = fakeCtx('interrupted');
    audio.ensureContext = () => {
      calls.push('ensureContext');
      return audio.ctx;
    };
    audio.initMidi = async () => {
      calls.push('initMidi:start');
      await Promise.resolve();
      calls.push('initMidi:end');
    };
    audio.preloadAll = async () => {
      calls.push('preloadAll:start');
      await Promise.resolve();
      calls.push('preloadAll:end');
      return true;
    };
    const pending = audio.ensureOutput([]);
    assert.equal(calls[0], 'ensureContext', `mode=${mode}`);
    const out = await pending;
    assert.equal(out, audio.ctx, `mode=${mode}`);
  }
});

test('refreshMidiDevices skips virtual loopback ports in auto mode but keeps them in midi mode', () => {
  const outputs = new Map([
    ['iac', { id: 'iac', name: 'IAC Driver Bus 1' }],
    ['kb', { id: 'kb', name: 'Yamaha P-125' }],
  ]);
  const audio = new AudioEngine();
  audio.midiAccess = { outputs };
  audio.outputMode = 'auto';
  audio.refreshMidiDevices();
  assert.equal(audio.midiOut?.id, 'kb');

  outputs.delete('kb');
  audio.refreshMidiDevices();
  assert.equal(audio.midiOut, null);

  audio.setOutputMode('midi');
  assert.equal(audio.midiOut?.id, 'iac');

  // Cycling midi -> audio -> auto clears virtual loopback instead of sticking on IAC Driver.
  audio.setOutputMode('audio');
  audio.setOutputMode('auto');
  assert.equal(audio.midiOut, null);

  // If a hardware device is present when returning to auto, it is picked instead of IAC Driver.
  audio.setOutputMode('midi');
  assert.equal(audio.midiOut?.id, 'iac');
  outputs.set('kb', { id: 'kb', name: 'Yamaha P-125' });
  audio.setOutputMode('auto');
  assert.equal(audio.midiOut?.id, 'kb');
});

test('configureTracks skips display-only jianpu rows', () => {
  const buses = [];
  const audio = new AudioEngine();
  audio.ctx = fakeCtx('running');
  audio.getTrackBus = (i) => { buses.push(i); };
  audio.configureTracks([
    { name: 'Soprano', vol: 0.8 },
    { name: 'Soprano · Jianpu', vol: 0.8, jianpu: true },
    { name: 'Piano', vol: 0.7 },
  ]);
  assert.deepEqual(buses, [0, 2]);
});

test('stopSung ignores repeated calls and catches Safari InvalidStateError on already-stopped sources', () => {
  let stopCalls = 0;
  const param = { setValueAtTime() {}, linearRampToValueAtTime() {}, setTargetAtTime() {}, cancelScheduledValues() {} };
  const ctx = fakeCtx('running');
  const audio = new AudioEngine();
  audio.ctx = ctx;
  audio.sung.add({
    source: { stop() { stopCalls++; } },
    gain: { gain: param },
    stopAt: Infinity,
  });
  audio.stopSung(2);
  audio.stopSung(2);
  audio.stopSung(3);
  assert.equal(stopCalls, 1);

  audio.sung.add({
    source: { stop() { throw new Error('InvalidStateError'); } },
    gain: { gain: param },
    stopAt: Infinity,
  });
  assert.doesNotThrow(() => audio.stopSung(1));
});

test('room-api plays locally in score mode and notifies on karaoke remote play (paired vs missing stage)', async () => {
  const oldWindow = globalThis.window;
  const events = [];
  const win = new EventTarget();
  win.addEventListener('piano:remote-play', (e) => events.push(e.detail));
  globalThis.window = win;

  try {
    const localCalls = [];
    const requests = [];
    const errors = [];
    const player = {
      player: { view: 'score' },
      state: () => ({ view: player.player.view, lang: 'en', profile: 'default', playing: false }),
      applyCommand: async (cmd) => {
        localCalls.push(cmd);
        return player.state();
      },
    };
    const mcp = {
      roomState: { isStage: false, hasStage: true, members: [{ name: 'Alex', stage: true }] },
      remoteState: { loaded: true, playing: false, title: 'Song' },
      isRemote: () => true,
      request: async (req) => { requests.push(req); },
    };
    const api = createRoomApi(player, mcp, (err) => errors.push(err));

    // Score mode stays local even when another device is stage.
    await api.applyCommand({ action: 'play' }, 'ui');
    assert.equal(localCalls.length, 1);
    assert.equal(requests.length, 0);
    assert.equal(events.length, 0);

    // Karaoke mode with paired stage forwards play and emits feedback event.
    player.player.view = 'karaoke';
    await api.applyCommand({ action: 'play' }, 'ui');
    assert.equal(localCalls.length, 1);
    assert.deepEqual(requests, [{ type: 'control', cmd: { action: 'play' } }]);
    assert.deepEqual(events, [{ stageName: 'Alex', hasStage: true }]);
    assert.equal(errors.length, 0);

    // Karaoke mode with no stage reports no_player immediately without calling request.
    mcp.roomState = { isStage: false, hasStage: false, members: [{ name: 'Me', stage: false }] };
    await api.applyCommand({ action: 'play' }, 'ui');
    assert.equal(requests.length, 1);
    assert.equal(errors.length, 1);
    assert.equal(errors[0].code, 'no_player');

    // Individual output and master volume stay local even when not yet following.
    const masterCalls = [];
    player.setMasterVolume = (v) => masterCalls.push(v);
    player.state = () => ({ view: player.player.view, lang: 'en', profile: 'default', playing: false, output: 'midi', masterVol: 0.4 });
    mcp.remoteState = { loaded: true, playing: false, title: 'Song', output: 'audio', masterVol: 0.9 };
    const beforeReq = requests.length;
    await api.applyCommand({ action: 'status', output: 'midi', masterVol: 0.4 }, 'ui');
    api.setMasterVolume(0.4);
    assert.equal(requests.length, beforeReq);
    assert.deepEqual(masterCalls, [0.4]);
    assert.equal(api.state().output, 'midi');
    assert.equal(api.state().masterVol, 0.4);

    // An active-but-still-loading follower unlocks audio on play and skips the remote-only toast.
    let unblocked = 0;
    mcp.roomState = { isStage: false, hasStage: true, members: [{ name: 'Alex', stage: true }] };
    mcp.along = { active: true, following: false, unblock: () => { unblocked++; } };
    const beforeEvents = events.length;
    await api.applyCommand({ action: 'play' }, 'ui');
    assert.equal(unblocked, 1);
    assert.equal(events.length, beforeEvents);
  } finally {
    globalThis.window = oldWindow;
  }
});
