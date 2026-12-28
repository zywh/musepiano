import test from 'node:test';
import assert from 'node:assert/strict';
import { ChoirPlayer } from '../public/js/player.js';
import { shownParts } from '../public/js/parts.js';
import { partColors } from '../public/js/part-colors.js';
import { trackDisplayName } from '../public/js/i18n.js';

const xml = (names) => new TextEncoder().encode(`<score-partwise><part-list>${names.map((n, i) => `<score-part id="P${i}"><part-name>${n}</part-name></score-part>`).join('')}</part-list>${
  names.map((_, i) => `<part id="P${i}">${[1, 2].map((m) => `<measure number="${m}"><attributes><divisions>1</divisions></attributes><note><pitch><step>${'CDEFG'[i]}</step><octave>4</octave></pitch><duration>4</duration></note></measure>`).join('')}</part>`).join('')}</score-partwise>`).buffer;
const CHOIR = ['Soprano', 'Alto', 'Bass', 'Piano'];

function withStore(t) {
  const saved = {};
  const old = globalThis.localStorage;
  globalThis.localStorage = { getItem: (k) => saved[k] ?? null, setItem: (k, v) => { saved[k] = v; }, removeItem: (k) => { delete saved[k]; } };
  t.after(() => { globalThis.localStorage = old; });
}
async function open({ names = CHOIR, view = 'score' } = {}) {
  const player = new ChoirPlayer();
  player.setView(view);
  await player.load(xml(names), 'test.musicxml');
  return player;
}
const shown = (player) => shownParts(player.state().tracks).map((tr) => tr.name).join(', ');
const heard = (player) => player.state().tracks.filter((tr) => tr.on).map((tr) => tr.name).join(', ');
const parts = (player, change) => player.applyCommand({ parts: change });

test('a removed part is gone from the list, the sound and the mixer, and comes back in its place', async () => {
  const player = await open({ view: 'karaoke' });
  await parts(player, { remove: ['Alto'] });
  assert.equal(shown(player), 'Soprano, Bass, Piano');
  assert.equal(heard(player), 'Soprano, Bass, Piano');
  await player.applyCommand({ part: 'all' });
  assert.equal(heard(player), 'Soprano, Bass, Piano');
  assert.ok(!player.mixer.channels().some((c) => c.name === 'Alto'));
  assert.equal(player.mixer.find('Bass').name, 'Bass');
  await assert.rejects(player.applyCommand({ on: ['alto'] }), /parts\.restore/);
  await parts(player, { restore: ['alto'] });
  assert.equal(shown(player), CHOIR.join(', '));
  assert.equal(player.score.tracks.length, 4);
});

test('a name does not reach a part that merely has the same letter', async () => {
  const player = await open();
  await parts(player, { remove: ['soprano'] });
  assert.equal(player.findTrack('soprano'), -1);
  assert.equal(player.solo('s'), false);
  assert.equal(heard(player), 'Alto, Bass, Piano');
});

test('removing the only part that is on, or one with solo, does not leave silence', async () => {
  const player = await open({ view: 'karaoke' });
  await player.applyCommand({ part: 'alto' });
  await parts(player, { remove: ['alto'] });
  assert.equal(heard(player), 'Soprano, Bass, Piano');
  await player.mixer.change({ channels: [{ channel: 'part1', solo: true }] });
  await parts(player, { remove: ['part1'] });
  assert.equal(heard(player), 'Bass, Piano');
});

test('a wrong request changes nothing', async () => {
  const player = await open();
  for (const [change, problem] of [
    [{ remove: ['alto', 'tuba'] }, /"tuba".*part2 \(Alto\)/],
    [{ remove: CHOIR }, /At least one/],
    [{ remove: ['alto'], change: [{ part: 'bass', color: 'red;x' }] }, /not a colour/],
    [{ remove: ['alto'], add: [{ copyOf: 'bass', timbre: 'kazoo' }] }, /Unknown instrument/],
    [{ restore: ['alto'] }, /no removed part/],
    [{ add: Array(9).fill({ copyOf: 'bass' }) }, /at most 8/],
  ]) await assert.rejects(parts(player, change), problem);
  assert.equal(shown(player), CHOIR.join(', '));
});

test('names, colours and places can be changed', async () => {
  const player = await open();
  await parts(player, { change: [{ part: 'bass', name: ' Tom ', color: '#FF0000', position: 1 }] });
  assert.equal(shown(player), 'Tom, Soprano, Alto, Piano');
  const { tracks } = player.state();
  const before = partColors(player.score.tracks);
  assert.deepEqual(partColors(tracks), [before[0], before[1], '#ff0000', before[3]]);
  assert.equal(trackDisplayName(tracks[2], 'zh'), 'Tom');
  assert.equal(player.findTrack('tom'), 2);
  assert.equal(player.findTrack('bass'), 2);
  await parts(player, { remove: ['alto'] });
  await parts(player, { change: [{ part: 'piano', position: 2 }] });
  assert.equal(shown(player), 'Tom, Piano, Soprano');
  await parts(player, { change: [{ part: 'tom', name: '', color: 'auto' }] });
  assert.equal(shown(player), 'Bass, Piano, Soprano');
  await parts(player, { reset: true });
  assert.equal(shown(player), CHOIR.join(', '));
});

test('a copy plays the same notes with its own sound, channel and volume, also in another key', async () => {
  const player = await open();
  await parts(player, { add: [{ copyOf: 'soprano', timbre: 'flute' }, { copyOf: 'soprano' }] });
  assert.equal(shown(player), 'Soprano, Soprano copy 2, Soprano copy, Alto, Bass, Piano');
  assert.equal(trackDisplayName(player.state().tracks[4], 'zh'), '女高音 副本');
  player.setTranspose(2);
  const notes = (i) => player.flatEvents.filter((e) => e.track === i).map((e) => [e.tick, e.pitch]);
  assert.deepEqual(notes(4), notes(0));
  assert.equal(new Set(player.tracks.map((tr) => tr.channel)).size, 6);
  player.setTimbre(0, 'oboe');
  assert.equal(player.tracks[4].timbre, 'flute');
  await parts(player, { remove: ['part5'] });
  assert.equal(notes(4).length, 0);
  await parts(player, { remove: ['part6'] });
  assert.equal(player.tracks.length, 4);
});

test('the karaoke instrument leaves a copy of the piano its own sound', async () => {
  const player = await open({ view: 'karaoke' });
  await parts(player, { add: [{ copyOf: 'piano', timbre: 'cello' }] });
  player.setKaraoke({ instrument: 'organ' });
  assert.deepEqual([player.tracks[3].timbre, player.tracks[4].timbre], ['organ', 'cello']);
});

test('adding and removing copies in the middle of the music repeats and skips nothing', async () => {
  const player = await open();
  player.nextIdx = player.flatEvents.findIndex((e) => e.tick > 0);
  const next = player.flatEvents[player.nextIdx].tick;
  const right = () => player.flatEvents.every((e, i) => (e.tick >= next) === (i >= player.nextIdx));
  await parts(player, { add: [{ copyOf: 'alto' }] });
  assert.ok(right());
  await parts(player, { remove: ['alto copy'] });
  assert.ok(right());
});

test('the browser remembers the changes for each song', async (t) => {
  withStore(t);
  const player = await open();
  await parts(player, { remove: ['alto'], add: [{ copyOf: 'bass', timbre: 'cello', name: 'Low' }], change: [{ part: 'piano', position: 1 }] });
  const before = shown(player);
  const again = await open();
  assert.equal(shown(again), before);
  assert.equal(again.tracks[4].timbre, 'cello');
  assert.equal(shown(await open({ names: ['Soprano', 'Alto', 'Bass', 'Organ'] })), 'Soprano, Alto, Bass, Organ');
  // The same title, names and number of notes, but another tune
  const other = new ChoirPlayer();
  await other.load(new TextEncoder().encode(new TextDecoder().decode(xml(CHOIR)).replace('<step>C<', '<step>B<')).buffer, 'test.musicxml');
  assert.equal(shown(other), CHOIR.join(', '));
  again.setTranspose(3);
  await parts(again, { change: [{ part: 'Low', name: 'Lower' }] });
  assert.match(shown(await open()), /Lower/);
  await parts(again, { reset: true });
  assert.equal(shown(await open()), CHOIR.join(', '));
});

test("generated drums do not replace the song's own drums that were removed, and the button brings them back", async () => {
  const player = await open({ names: ['Soprano', 'Piano'], view: 'karaoke' });
  player.setTimbre(1, 'drum-kit');
  await parts(player, { remove: ['part2'] });
  assert.equal(player.drumEvents.length, 0);
  assert.equal(player.karaokeState().drum, false);
  player.setKaraoke({ drum: true });
  assert.equal(shown(player), 'Soprano, Piano');
});

test('over MIDI, a removed part falls silent at once, and a copy never shares a channel', async () => {
  const player = await open();
  const sent = [];
  player.audio.usingSynth = () => false;
  player.audio.midiOut = { send: (msg) => sent.push(msg) };
  const { channel } = player.tracks[1];
  await parts(player, { remove: ['alto'] });
  assert.ok(sent.some((m) => m[0] === (0xb0 | channel) && m[1] === 123));
  await parts(player, { restore: ['alto'] });
  player.tracks.push(...[4, 5, 6, 7, 8, 10, 11, 12, 13, 14, 15].map((c, i) => ({ ...player.tracks[0], index: 4 + i, order: 4 + i, channel: c, name: `P${c}` })));
  player.tracks.slice(0, 4).forEach((tr, i) => { tr.channel = i; });
  await parts(player, { add: [{ copyOf: 'alto', timbre: 'flute' }] });
  const copy = player.tracks.at(-1);
  assert.equal(copy.channel, null);
  assert.equal(player.state().tracks.at(-1).loadState, 'no-channel');
  sent.length = 0;
  player.emitScoreNote(player.flatEvents.find((e) => e.track === copy.index), copy, 0, 1);
  assert.equal(sent.length, 0);
});

test('a chosen colour leaves the usual colours of other instruments as they were', () => {
  const tracks = [0, 1, 2].map((index) => ({ index, role: 'other' }));
  const usual = partColors(tracks);
  tracks[0].color = '#ffffff';
  assert.deepEqual(partColors(tracks), ['#ffffff', usual[1], usual[2]]);
});

test('removing a part ends the simple tones that stand in for its recording, and no others', async () => {
  const player = await open();
  const ended = [];
  player.audio.ctx = { currentTime: 0 };
  player.audio.usingSynth = () => false; // Nothing to load here
  player.audio.releaseOscVoice = (v) => ended.push(v);
  player.audio.oscVoices = new Map([['0:0:60', 'soprano'], ['1:1:57', 'alto'], ['10:1:57', 'other']]);
  player.dropPart(1);
  assert.deepEqual(ended, ['alto']);
  assert.equal(player.audio.oscVoices.size, 2);
});

test('copies leave a MIDI channel for the guide voice', async () => {
  const player = await open({ view: 'karaoke' });
  player.tracks.push(...Array.from({ length: 9 }, (_, i) => ({ ...player.tracks[0], index: 4 + i, order: 4 + i, name: `P${i}` })));
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13].forEach((c, i) => { player.tracks[i].channel = c; });
  await parts(player, { add: [{ copyOf: 'alto' }, { copyOf: 'alto' }] });
  assert.deepEqual(player.tracks.slice(-2).map((tr) => tr.channel), [14, null]);
  assert.equal(player.guideChannel, 15);
});
