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
