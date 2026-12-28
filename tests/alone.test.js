import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { ChoirPlayer } from '../public/js/player.js';

async function choir() {
  const player = new ChoirPlayer();
  const file = await readFile(new URL('../samples/ode-to-joy.mscx', import.meta.url));
  await player.load(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength), 'ode.mscx');
  player.setView('score');
  player.tracks.forEach((_, i) => player.setTimbre(i, 'choir'));
  return player;
}
const sounds = (player) => player.tracks.map((tr) => tr.timbre);

test('a part that is practised alone plays as a piano, and gets its sound back with others', async () => {
  const player = await choir();
  const own = sounds(player);
  player.solo('tenor');
  assert.deepEqual(sounds(player), own.map((id, i) => (i === 2 ? 'grand-piano' : id)));
  player.solo('bass');
  assert.deepEqual(sounds(player), own.map((id, i) => (i === 3 ? 'grand-piano' : id)));
  player.setMute(2, false);
  assert.deepEqual(sounds(player), own);
  player.setMute(3, true);
  assert.equal(player.tracks[2].timbre, 'grand-piano');
  player.all();
  assert.deepEqual(sounds(player), own);
});

test('a sound chosen for the part that is alone stays', async () => {
  const player = await choir();
  player.solo('tenor');
  player.setTimbre(2, 'flute');
  assert.equal(player.tracks[2].timbre, 'flute');
  player.all();
  assert.equal(player.tracks[2].timbre, 'flute');
  await player.applyCommand({ part: 'bass', timbre: 'bass:strings' });
  assert.equal(player.tracks[3].timbre, 'strings');
});

test('karaoke keeps every sound', async () => {
  const player = await choir();
  const own = sounds(player);
  player.solo('tenor');
  player.setView('karaoke');
  assert.equal(player.tracks[2].timbre, own[2]);
  player.setView('score');
  assert.equal(player.tracks[2].timbre, 'grand-piano');
});
