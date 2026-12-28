import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { ChoirPlayer } from '../public/js/player.js';

async function choir() {
  const player = new ChoirPlayer();
  const file = await readFile(new URL('../samples/bach-chorale-bwv-269.mid', import.meta.url));
  await player.load(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength), 'bach.mid');
  return player;
}

test('a command that asks for a second sound fails and changes nothing', async () => {
  const player = await choir();
  const before = player.tracks[0].timbre;
  for (const cmd of [{ layer: '1:violin' }, { instrument2: 'violin' }, { tracks: [{ index: 0, timbre: 'flute', layer: 'violin' }] }]) {
    await assert.rejects(player.applyCommand(cmd), /one sound/);
  }
  await assert.rejects(player.mixer.change({ channels: [{ channel: 'part1', instrument: 'flute', second: 'violin' }] }), /one sound/);
  assert.equal(player.tracks[0].timbre, before);
});

test('asking for no second sound still works', async () => {
  const player = await choir();
  await player.applyCommand({ instrument2: 'none', tracks: [{ index: 0, timbre: 'flute', layer: '' }] });
  await player.mixer.change({ channels: [{ channel: 'part2', instrument: 'oboe', second: '' }] });
  assert.deepEqual(player.tracks.slice(0, 2).map((tr) => tr.timbre), ['flute', 'oboe']);
});

test('a second instrument saved by an older version is forgotten', (t) => {
  const saved = { 'piano.karaoke.v1': JSON.stringify({ instrument: 'organ', instrument2: 'violin' }) };
  const old = globalThis.localStorage;
  globalThis.localStorage = { getItem: (k) => saved[k] ?? null, setItem: (k, v) => { saved[k] = v; }, removeItem: (k) => { delete saved[k]; } };
  t.after(() => { globalThis.localStorage = old; });
  const { karaoke } = new ChoirPlayer();
  assert.equal(karaoke.instrument, 'organ');
  assert.ok(!('instrument2' in karaoke));
});

test('solo by position does not pick a part with that number in its name', async () => {
  const player = await choir();
  player.tracks[1].name = 'Violin 1';
  await player.applyCommand({ part: 'part1' });
  assert.deepEqual(player.tracks.map((tr) => tr.mute), player.tracks.map((_, i) => i !== 0));
});
