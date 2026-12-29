import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.window ??= new EventTarget();
globalThis.document ??= new EventTarget();
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
const { PlayAlong } = await import('../public/js/play-along.js');

test('a song that could not be opened is tried again, also while the main device is paused', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const tries = [];
  const mcp = { roomState: { isStage: false }, remoteState: { loaded: true, tracks: [], sync: { song: 's1', playing: false, tick: 0, ticks: 1 } } };
  const player = { playing: false, follow: null, score: null, timeline: () => ({ ticks: 0 }) };
  const along = new PlayAlong({ player, mcp, openSong: async (id) => { tries.push(id); if (tries.length === 1) throw new Error('offline'); return true; } });
  along.active = true;
  await along.update();
  assert.deepEqual(tries, ['s1']);
  t.mock.timers.tick(5000);
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(tries, ['s1', 's1']);
  assert.equal(along.song, 's1');
});

test('the volume of a device is a percentage', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const asked = [];
  const audio = { outputMode: 'audio', usingSynth: () => false, midiDevice: null };
  const player = { playing: false, follow: null, audio, mixer: { apply() {} }, loadSounds() {}, state: () => ({}), applyCommand: async (cmd) => asked.push(cmd.masterVol) };
  const along = new PlayAlong({ player, mcp: { roomState: null, request: async () => {} }, openSong: async () => true });
  await along.change({ volume: 1 });
  await along.change({ volume: 80 });
  assert.deepEqual(asked, [0.01, 0.8]);
});

/** A page that plays along, and has just had news. `pass` lets time go by without more. */
function playing(t, roomState) {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  let now = 1000;
  t.mock.method(performance, 'now', () => now);
  const player = { playing: true, follow: {}, stop() { this.playing = false; } };
  const mcp = { roomState, remoteState: null };
  const along = new PlayAlong({ player, mcp, openSong: async () => true });
  along.active = true;
  along.news();
  return { player, mcp, pass(sec) { for (let i = 0; i < sec; i++) { now += 1000; t.mock.timers.tick(1000); } } };
}

test('a main device that reports only once a minute does not stop the others', (t) => {
  const { player, pass } = playing(t, { isStage: false, hasStage: true, members: [] });
  pass(62);
  assert.equal(player.playing, true);
  pass(20);
  assert.equal(player.playing, false, 'a main device that has vanished does');
});

test('a page that has lost the room stops after a few seconds', (t) => {
  const { player, mcp, pass } = playing(t, { isStage: false, hasStage: true, members: [] });
  pass(5);
  assert.equal(player.playing, true);
  mcp.roomState = null;
  pass(8);
  assert.equal(player.playing, false);
});

test('all devices but practice pages auto-play along in a room and respect explicit opt-out', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const make = (flags = {}) => {
    const audio = { outputMode: 'audio', usingSynth: () => false, midiDevice: null, ensureContext() {} };
    const player = { playing: false, follow: null, audio, mixer: { apply() {} }, loadSounds() {}, state: () => ({}), applyCommand: async () => {}, takeLead() {}, unfollow() {}, stop() {} };
    const mcp = { roomState: null, remoteState: null, isPractice: false, isPhone: false, getRoom: () => 'ROOM', request: async () => {}, _send() {}, sendState() {}, ...flags };
    const along = new PlayAlong({ player, mcp, openSong: async () => true });
    along.clock = { start() {}, stop() {}, ready: false };
    return { along, mcp };
  };

  const { along, mcp } = make();
  const follower = { isStage: false, hasStage: true, you: 'd2', members: [{ id: 'd1', stage: true, plays: false }, { id: 'd2', stage: false, plays: false }] };
  mcp.roomState = follower;
  along.roomChanged(follower);
  assert.equal(along.active, true);

  await along.change({ play: false });
  assert.equal(along.active, false);
  along.roomChanged(follower);
  assert.equal(along.active, false);

  await along.change({ play: true });
  assert.equal(along.active, true);

  // Moving stage here calls leave() without opting out, so moving away resumes auto play-along.
  const stage = { ...follower, isStage: true };
  mcp.roomState = stage;
  along.roomChanged(stage);
  assert.equal(along.active, false);
  mcp.roomState = follower;
  along.roomChanged(follower);
  assert.equal(along.active, true);

  // A practice page plays only for itself; a phone is part of the band.
  const practice = make({ isPractice: true });
  practice.along.roomChanged(follower);
  assert.equal(practice.along.active, false);
  const phone = make({ isPhone: true });
  phone.along.roomChanged(follower);
  assert.equal(phone.along.active, true);

  // Silence holds for the room in which it was asked for.
  await phone.along.change({ play: false });
  phone.along.roomChanged(follower);
  assert.equal(phone.along.active, false);
  phone.mcp.getRoom = () => 'OTHER';
  phone.along.roomChanged(follower);
  assert.equal(phone.along.active, true);
});
