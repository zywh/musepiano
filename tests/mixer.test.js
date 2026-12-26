import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPart, findChords, PLAYS } from '../public/js/backing.js';
import { AutoBalance } from '../public/js/mixer.js';
import { centsOff, detectPitch } from '../public/js/mic.js';
import { parseScoreBuffer } from '../public/js/parser.js';
import { ChoirPlayer } from '../public/js/player.js';

/** Four bars of 4/4 in C: C, F, G7, C, as block chords under a tune. */
const ABC = 'X:1\nT:Test\nM:4/4\nL:1/4\nQ:1/4=120\nK:C\nV:1\nG2 E2|A2 F2|B2 d2|c4|\nV:2\n[CEG]4|[F,A,C]4|[G,B,DF]4|[C,E,G,]4|\n';
const score = () => parseScoreBuffer(new TextEncoder().encode(ABC).buffer, 'test.abc');

test('chords are recognised', async () => {
  const { played } = await score();
  assert.deepEqual(findChords(played).filter((c) => c.tick === c.bar.startTick).map((c) => [c.root, c.tones.join()]), [[0, '0,4,7'], [5, '0,4,7'], [7, '0,4,7,10'], [0, '0,4,7']]);
});

test('added instruments stay on the chords and inside the song', async () => {
  const { played } = await score();
  const chords = findChords(played);
  for (const plays of PLAYS) {
    const notes = buildPart(played, plays);
    assert.ok(notes.length >= 4, plays);
    for (const n of notes) {
      assert.ok(n.tick >= 0 && n.tick < played.totalTicks && n.d > 0, plays);
      if (plays === 'melody') continue;
      const c = chords.find((x) => n.tick >= x.tick && n.tick < x.end);
      assert.ok(c.tones.some((x) => (c.root + x - n.pitch) % 12 === 0), `${plays}: ${n.pitch} at ${n.tick}`);
    }
  }
  assert.deepEqual(buildPart(played, 'bass').map((n) => n.pitch % 12), [0, 7, 5, 0, 7, 2, 0, 7]);
  assert.equal(buildPart(played, 'bass', 1)[0].pitch - buildPart(played, 'bass')[0].pitch, 12);
});

/** The player in karaoke with a pretend clock and MIDI device; returns the messages that were sent. */
async function karaoke(t, change) {
  let now = 1000;
  t.mock.method(performance, 'now', () => now);
  t.mock.method(globalThis, 'setInterval', () => 1);
  t.mock.method(globalThis, 'clearInterval', () => {});
  const player = new ChoirPlayer();
  t.after(() => player.stop(true));
  player.audio.usingSynth = () => false;
  player.audio.ensureOutput = async () => {};
  const sent = [];
  player.audio.midiOut = { id: 'test', name: 'test', send: ([status, a, b]) => sent.push({ kind: status & 0xf0, ch: status & 15, a, b }) };
  player.setView('karaoke');
  await player.load(new TextEncoder().encode(ABC).buffer, 'test.abc');
  await change(player);
  await player.play();
  for (let step = 0; player.playing && step < 2000; step++) { now += 25; player.schedule(); }
  return { player, sent, on: (ch) => sent.filter((m) => m.kind === 0x90 && m.ch === ch) };
}

test('an added instrument plays on a free MIDI channel with its own sound', async (t) => {
  const { player, sent, on } = await karaoke(t, (p) => p.mixer.change({ add: [{ instrument: 'bass', plays: 'bass', pan: -50 }] }));
  const [a] = player.mixer.added;
  assert.ok(!player.tracks.some((tr) => tr.channel === a.channel) && a.channel !== 9);
  assert.equal(on(a.channel).length, 8);
  assert.deepEqual(sent.find((m) => m.kind === 0xc0 && m.ch === a.channel).a, 32);
  assert.ok(sent.some((m) => m.kind === 0xb0 && m.ch === a.channel && m.a === 10 && m.b < 64));
});

test('an added instrument without a free MIDI channel stays silent and says so', async (t) => {
  const { player, on } = await karaoke(t, async (p) => {
    await p.mixer.change({ add: [{ instrument: 'bass', plays: 'bass' }, { instrument: 'flute', plays: 'melody' }] });
    p.mixer.build(p.score.played, [12]);
  });
  const [bass, flute] = player.mixer.added;
  assert.deepEqual([bass.channel, flute.channel], [12, null]);
  assert.equal(on(12).length, 8);
  assert.deepEqual(player.mixer.channels().filter((c) => c.kind === 'added').map((c) => c.noMidiChannel), [false, true]);
});

test('a microphone that is allowed too late is not switched on', async (t) => {
  const { player } = await karaoke(t, async () => {});
  let allow, stopped = 0;
  const track = { label: 'USB Mic', stop: () => { stopped++; } };
  const old = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { mediaDevices: { enumerateDevices: async () => [], getUserMedia: () => new Promise((r) => { allow = r; }) } } });
  t.after(() => Object.defineProperty(globalThis, 'navigator', old));
  const adding = player.mixer.addMic({ microphone: true });
  while (!allow) await null;
  player.mixer.closeMics(); // Another device takes over the sound
  allow({ getAudioTracks: () => [track] });
  await adding;
  assert.equal(stopped, 1);
  assert.equal(player.mixer.mics.length, 0);
});

test('solo silences the other channels, and ends with the score view', async (t) => {
  const { player, on } = await karaoke(t, (p) => p.mixer.change({ add: [{ instrument: 'flute', plays: 'melody' }], channels: [{ channel: 'part1', solo: true }] }));
  assert.ok(on(player.tracks[0].channel).length > 0);
  assert.equal(on(player.tracks[1].channel).length + on(player.mixer.added[0].channel).length + on(9).length, 0);
  player.setView('score');
  assert.ok(player.partSounds(1));
});

test('the mixer refuses what does not exist, with a readable reason', async (t) => {
  const { player } = await karaoke(t, async () => {});
  await assert.rejects(player.mixer.change({ add: [{ instrument: 'kazoo' }] }), /Unknown instrument/);
  await assert.rejects(player.mixer.change({ channels: [{ channel: 'nobody' }] }), /No mixer channel/);
  await assert.rejects(player.mixer.change({ remove: ['part1'] }), /belongs to the song/);
});

const voice = (hz, rate) => Float32Array.from({ length: 4096 }, (_, i) => [1, 2, 3, 4, 5].reduce((a, h) => a + (0.2 / h) * Math.sin((2 * Math.PI * h * hz * i) / rate), 0));

test('sung pitch is measured to within a few cents', () => {
  for (const rate of [44100, 48000]) {
    for (const midi of [43, 50, 57, 64.3, 71, 79]) {
      const heard = detectPitch(voice(440 * 2 ** ((midi - 69) / 12), rate), rate);
      assert.ok(Math.abs(heard - midi) < 0.12, `${midi} at ${rate}: ${heard}`);
    }
  }
  assert.equal(detectPitch(new Float32Array(4096), 48000), null);
  assert.equal(detectPitch(Float32Array.from({ length: 4096 }, () => Math.random() - 0.5), 48000), null);
});

test('any octave counts as the same note', () => {
  assert.equal(centsOff(57, 69), 0);
  assert.equal(centsOff(57.4, 69), 40);
  assert.equal(centsOff(68, 57), -100);
});

test('automatic balance lifts quiet channels, lowers loud ones and stays within its limits', () => {
  const b = new AutoBalance();
  let trims;
  const level = { quiet: -36, loud: -15, faint: -50 };
  for (let i = 0; i < 400; i++) trims = b.update(Object.entries(level).map(([id, db]) => ({ id, kind: 'voice', db })), 0.05);
  assert.ok(Math.abs(level.quiet + trims.get('quiet') - (level.loud + trims.get('loud'))) < 2);
  assert.ok(trims.get('faint') <= 10);
  const before = trims.get('quiet');
  for (let i = 0; i < 400; i++) trims = b.update([{ id: 'quiet', kind: 'voice', db: -36 }, { id: 'm', kind: 'mic', db: -20 }], 0.05);
  assert.ok(trims.get('quiet') < before, 'the music makes room for a singer');
});
