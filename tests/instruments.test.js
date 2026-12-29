import test from 'node:test';
import assert from 'node:assert/strict';
import { COMMON_INSTRUMENTS, GM_NUMBERS, INSTRUMENTS, LEVEL_DB, TIMBRE_ZH, instrumentFor } from '../public/js/instruments.js';
import { spacingFor } from '../public/js/sampler.js';
import { parseScoreBuffer } from '../public/js/parser.js';
import { ChoirPlayer } from '../public/js/player.js';

const bytes = (text) => new TextEncoder().encode(text).buffer;
const midi = (...tracks) => {
  const u32 = (n) => [n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255];
  const chunk = (id, data) => [...Buffer.from(id), ...u32(data.length), ...data];
  return Uint8Array.from([...chunk('MThd', [0, 1, 0, tracks.length, 0, 96]), ...tracks.flatMap((t) => chunk('MTrk', [...t, 0, 0xff, 0x2f, 0]))]).buffer;
};
const named = (name) => [0, 0xff, 3, name.length, ...Buffer.from(name)];
const note = (ch) => [0, 0x90 | ch, 60, 90, 96, 0x80 | ch, 60, 0];

test('all 128 instruments are there, with names and levels', () => {
  assert.deepEqual(Object.values(GM_NUMBERS).sort((a, b) => a - b), Array.from({ length: 128 }, (_, i) => i));
  for (const id of Object.keys(INSTRUMENTS)) assert.ok(TIMBRE_ZH[id], id);
  for (const id of Object.keys(GM_NUMBERS)) assert.ok(LEVEL_DB[id] < 0, id);
});

test('without a program, the name decides', () => {
  const names = {
    'Bass Clarinet': 'clarinet', 'Alto Sax': 'sax', Contrabassoon: 'bassoon', Contrabass: 'contrabass', 'Bass Guitar': 'electric-bass', 'Tenor Trombone': 'trombone',
    'English Horn': 'english-horn', 'Horn in F': 'horn', Harpsichord: 'harpsichord', Harp: 'harp', Violoncello: 'cello', 'Violin II': 'violin', Bass: 'choir', S: 'choir',
    女声: 'choir', 女中音: 'choir', 小提琴: 'violin', 中提琴: 'viola', 低音提琴: 'contrabass', 二胡: 'fiddle', 手风琴: 'accordion', 管风琴: 'organ', 次中音萨克斯: 'tenor-sax', 中音萨克斯: 'sax', 大号: 'tuba', 长笛: 'flute',
    'Track 3': 'strings',
  };
  for (const [name, id] of Object.entries(names)) assert.equal(instrumentFor({ name }), id, name);
  assert.equal(instrumentFor({ name: 'Soprano', program: 0 }), 'choir');
  assert.equal(instrumentFor({ name: 'Track 3', program: 0 }), 'grand-piano');
  assert.equal(instrumentFor({ name: 'Mélodie', sound: 'strings.viola' }), 'viola');
});

test('files say which instrument a part has', async () => {
  const xml = await parseScoreBuffer(bytes('<score-partwise><part-list><score-part id="P1"><part-name>Solo</part-name><midi-instrument id="I1"><midi-channel>1</midi-channel><midi-program>58</midi-program></midi-instrument></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>1</divisions></attributes><note><pitch><step>C</step><octave>3</octave></pitch><duration>4</duration></note></measure></part></score-partwise>'), 'a.musicxml');
  assert.equal(instrumentFor(xml.tracks[0]), 'trombone');
  const mscx = await parseScoreBuffer(bytes('<museScore version="4.60"><Score><Division>480</Division><Part id="1"><Staff id="1"/><Instrument><trackName>大提琴</trackName><Channel name="arco"><program value="42"/></Channel><Channel name="pizzicato"><program value="45"/></Channel></Instrument></Part><Staff id="1"><Measure><voice><Chord><durationType>whole</durationType><Note><pitch>48</pitch></Note></Chord></voice></Measure></Staff></Score></museScore>'), 'a.mscx');
  assert.equal(instrumentFor(mscx.tracks[0]), 'cello');
  // Two tracks on one channel, each with its own program; and one whose program is in the first track.
  const mid = await parseScoreBuffer(midi([0, 0xc2, 47], [...named('a'), 0, 0xc0, 56, ...note(0)], [...named('b'), 0, 0xc0, 58, ...note(0)], [...named('c'), ...note(2)]), 'a.mid');
  assert.deepEqual(mid.tracks.map(instrumentFor), ['trumpet', 'tuba', 'timpani']);
});

test('a MIDI device is told the instrument of each part', async (t) => {
  let now = 1000;
  t.mock.method(performance, 'now', () => now);
  t.mock.method(globalThis, 'setInterval', () => 1);
  t.mock.method(globalThis, 'clearInterval', () => {});
  const player = new ChoirPlayer();
  t.after(() => player.stop(true));
  player.audio.usingSynth = () => false;
  player.audio.ensureOutput = async () => {};
  const sent = [];
  player.audio.midiOut = { id: 'test', name: 'test', send: (m) => sent.push(m.map((x) => x.toString(16)).join(' ')) };
  player.setView('score');
  await player.load(midi([...named('Violin'), 0, 0xc1, 40, ...note(1)]), 'a.mid');
  await player.play();
  for (let i = 0; player.playing && i < 200; i++) { now += 25; player.schedule(); }
  const at = sent.indexOf('c1 28');
  assert.ok(at >= 0 && at < sent.findIndex((m) => m.startsWith('91 3c')));
  assert.equal((await player.applyCommand({ off: ['小提琴'] })).tracks[0].on, false);
});

test('an orchestra uses fewer recordings of each instrument', () => {
  const scale = Array.from({ length: 30 }, (_, i) => 50 + i);
  assert.equal(spacingFor(Array(4).fill(scale)), 1);
  assert.equal(spacingFor(Array(12).fill(scale)), 3);
  assert.equal(spacingFor(Array(60).fill(scale)), 6);
});

test('turning an instrument off finds it under any name', async () => {
  const player = new ChoirPlayer();
  player.setView('score');
  const names = ['Violin 1', 'Solo', 'Bass', 'Low'];
  await player.load(midi(...[40, 40, 52, 32].map((program, i) => [...named(names[i]), 0, 0xc0 | i, program, ...note(i)])), 'a.mid');
  const heard = async (cmd) => (await player.applyCommand(cmd)).tracks.filter((t) => t.on).map((t) => t.name).join(', ');
  assert.equal(await heard({ off: ['violin'] }), 'Bass, Low');
  assert.equal(await heard({ on: ['Violin 1'] }), 'Violin 1, Bass, Low');
  assert.equal(await heard({ off: ['bass'] }), 'Violin 1, Low');
});

test('instrument picker keeps only key common instruments across categories without Effects clutter', () => {
  const counts = {};
  for (const id of COMMON_INSTRUMENTS) {
    assert.ok(INSTRUMENTS[id], id);
    const group = INSTRUMENTS[id][2];
    assert.notEqual(group, 'Effects');
    counts[group] = (counts[group] || 0) + 1;
  }
  assert.ok(COMMON_INSTRUMENTS.size <= 45);
  assert.equal(counts.Percussion, 2);
  for (const [group, n] of Object.entries(counts)) assert.ok(n <= 6, `${group}: ${n}`);
});
