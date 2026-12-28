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
  player.solo('tenor');
  player.play = async () => {};
  await player.applyCommand({ action: 'next', timbre: 'bass:flute' });
  assert.equal(player.tracks[3].timbre, 'flute');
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

function withStore(t) {
  const saved = {};
  const old = globalThis.localStorage;
  globalThis.localStorage = { getItem: (k) => saved[k] ?? null, setItem: (k, v) => { saved[k] = v; }, removeItem: (k) => { delete saved[k]; } };
  t.after(() => { globalThis.localStorage = old; });
  return () => JSON.parse(saved['piano.parts.v1'])[0][1];
}
const parts = (player, change) => player.applyCommand({ parts: change });

test('a part that is left after the others were removed is alone too', async () => {
  const player = await choir();
  const rest = player.tracks.filter((tr) => tr.index !== 2).map((tr) => `part${tr.index + 1}`);
  await parts(player, { remove: rest });
  assert.equal(player.tracks[2].timbre, 'grand-piano');
  await parts(player, { restore: rest });
  assert.deepEqual(new Set(sounds(player)), new Set(['choir']));
});

test('a removed part does not count, and comes back with its own sound', async () => {
  const player = await choir();
  player.solo('tenor');
  await parts(player, { remove: ['part3'] });
  assert.equal(player.tracks[2].timbre, 'choir');
  player.solo('bass');
  assert.equal(player.tracks[3].timbre, 'grand-piano');
});

test('a copy that is practised alone is remembered with its own sound', async (t) => {
  const store = withStore(t);
  const player = await choir();
  await parts(player, { add: [{ copyOf: 'part3', timbre: 'flute' }] });
  const copy = player.tracks.length - 1;
  player.solo(`part${copy + 1}`);
  assert.equal(player.tracks[copy].timbre, 'grand-piano');
  assert.equal(store().copies[0].timbre, 'flute');
  await parts(player, { change: [{ part: `part${copy + 1}`, name: 'High' }] });
  assert.equal(store().copies[0].timbre, 'flute');
  player.all();
  assert.equal(player.tracks[copy].timbre, 'flute');
  assert.equal(store().copies[0].timbre, 'flute');
});
