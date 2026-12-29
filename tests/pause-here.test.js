import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.window ??= new EventTarget();
globalThis.document ??= new EventTarget();
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
const { PlayAlong } = await import('../public/js/play-along.js');
const { roomStatus } = await import('../public/js/room-status.js');

/** A device in a room with one other that plays along. `answer` is what the room says to play or pause. */
function device(t, { main = false, answer }) {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const did = [];
  const player = {
    playing: true, paused: false, follow: main ? null : {}, audio: { usingSynth: () => false }, loadSounds() {},
    pause() { did.push('pause'); this.playing = false; this.paused = true; }, restAt(tick) { did.push(`restAt ${tick}`); },
  };
  const members = [{ id: 'd1', stage: main, plays: !main }, { id: 'd2', stage: !main, plays: main }];
  const mcp = {
    roomState: { you: 'd1', isStage: main, hasStage: true, members }, remoteState: main ? null : { tick: 960, tempoPct: 100 }, loadedSong: () => 's1',
    request: async (msg) => { did.push(msg.op); return answer && { do: answer }; },
  };
  const along = new PlayAlong({ player, mcp, openSong: async () => true });
  along.active = !main;
  along.song = 's1';
  return { along, did };
}

test('pause silences only this device while the others play on', async (t) => {
  for (const main of [false, true]) {
    await t.test(main ? 'main device' : 'other device', async (t) => {
      const { along, did } = device(t, { main, answer: 'rest' });
      assert.equal(await along.pressed('pause'), true);
      assert.deepEqual(did, ['pause', 'pause']);
      assert.equal(along.resting, true);
    });
  }
});

test('play joins the others, or starts where the room stood', async (t) => {
  await t.test('join', async (t) => {
    const { along } = device(t, { answer: 'join' });
    along.resting = true;
    assert.equal(await along.pressed('play'), true);
    assert.equal(along.resting, false);
  });
  await t.test('start', async (t) => {
    const { along, did } = device(t, { answer: 'start' });
    assert.equal(await along.pressed('play'), false, 'the player starts it');
    assert.deepEqual(did, ['play', 'restAt 960']);
  });
});

test('a main device with nobody else asks nobody', async (t) => {
  const { along, did } = device(t, { main: true, answer: 'pause' });
  along.mcp.roomState.members.pop();
  assert.equal(await along.pressed('pause'), false);
  assert.deepEqual(did, []);
});

test('the status line tells the connection, the devices and the music', () => {
  const room = { members: [{}, {}, {}] };
  const st = { loaded: true, playing: true, measure: 12, totalMeasures: 34 };
  const line = (o) => roomStatus({ status: 'connected', code: '1230', room, st, resting: false, lang: 'en', ...o });
  assert.deepEqual(line({}), { status: 'connected', link: 'Room 1230 · 3 devices online', music: '▶ Playing · Bar 12 / 34', here: '' });
  assert.equal(line({ resting: true }).here, 'Paused on this device');
  assert.match(line({ st: { ...st, playing: false } }).music, /Stopped/);
  assert.match(line({ st: null }).music, /Waiting/);
  assert.equal(line({ status: 'offline', room: null }).status, 'offline');
});
