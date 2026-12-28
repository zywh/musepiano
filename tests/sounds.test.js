import test from 'node:test';
import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import { INSTRUMENTS } from '../public/js/instruments.js';
import { SoundBank, addLoop, isRecorded, parseSoundfont, pickSample, samplesFor } from '../public/js/sampler.js';

const sounds = new URL('../public/sounds/', import.meta.url);
const catalogue = JSON.parse(await readFile(new URL('samples.json', sounds), 'utf8'));

test('every listed recording exists', async () => {
  for (const s of Object.values(catalogue).flat()) await access(new URL(s.file, sounds));
});

test('recorded instruments play a nearby recording across their range', () => {
  const recorded = Object.keys(INSTRUMENTS).filter(isRecorded);
  assert.equal(recorded.length, 8);
  for (const timbre of recorded) {
    const samples = samplesFor(timbre, catalogue);
    const low = Math.min(...samples.map((s) => s.low)), high = Math.max(...samples.map((s) => s.high));
    for (let note = low; note <= high; note++) {
      for (const velocity of [1, 50, 90, 127]) {
        const s = pickSample(samples, note, velocity);
        assert.ok(Math.abs(note - s.pitch) <= 7, `${timbre} ${note}`);
      }
    }
    assert.ok(pickSample(samples, 21, 90) && pickSample(samples, 108, 90), timbre);
  }
});

test('soft and loud notes use different recordings', () => {
  const samples = samplesFor('cello', catalogue);
  assert.notEqual(pickSample(samples, 60, 30).file, pickSample(samples, 60, 100).file);
});

test('a looped note continues without a jump', () => {
  const rate = 8000;
  const wave = Float32Array.from({ length: rate * 3 }, (_, i) => Math.sin((2 * Math.PI * 220.5 * i) / rate));
  const { loopStart, loopEnd } = addLoop({ sampleRate: rate, numberOfChannels: 1, getChannelData: () => wave });
  const start = Math.round(loopStart * rate), end = Math.round(loopEnd * rate);
  assert.ok(loopEnd - loopStart > 1);
  const biggestStep = 2 * Math.PI * 220.5 / rate;
  assert.ok(Math.abs(wave[start] - wave[end - 1]) <= biggestStep * 1.01);
  assert.ok(Math.max(...wave.slice(start, end).map(Math.abs)) < 1.05);
});

test('a recording too short to loop is left alone', () => {
  const wave = new Float32Array(4000).fill(0.5);
  assert.equal(addLoop({ sampleRate: 8000, numberOfChannels: 1, getChannelData: () => wave }), null);
});

/** A bank with one recording for each octave; `log` gets every file that is decoded. */
function octaves(log = [], broken = []) {
  const samples = [36, 48, 60, 72].map((pitch) => ({ file: `n${pitch}`, pitch, low: pitch, high: pitch, softest: 0, loudest: 127, cents: 0 }));
  const source = { gain: 1, release: 0.2, samples: async () => samples, bytes: async (s) => { if (broken.includes(s.file)) throw new Error('gone'); return s.file; } };
  return { source, ctx: { decodeAudioData: async (file) => { log.push(file); return { file }; } } };
}

test('only the notes that a song needs are loaded, and once for all parts', async () => {
  const log = [];
  const { source, ctx } = octaves(log);
  const bank = new SoundBank(ctx, [source]);
  await Promise.all([bank.load([[60, 90], [61, 90]]), bank.load([[60, 40], [72, 90]])]);
  assert.deepEqual(log.sort(), ['n60', 'n72']);
  assert.ok(bank.has([[59, 90]]) && !bank.has([[36, 90]]));
  assert.equal(bank.find(36, 90), null); // Not with a recording two octaves away
  bank.keep([[72, 90]]);
  assert.deepEqual([...bank.ready.keys()].map((s) => s.pitch), [72]);
  await bank.load([[60, 90]]);
  assert.ok(bank.has([[60, 90]]));
});

test('when recordings are missing, the next source takes over for every part', async () => {
  const bad = octaves([], ['n60']), good = octaves();
  const bank = new SoundBank(good.ctx, [bad.source, good.source]);
  await Promise.all([bank.load([[60, 90]]), bank.load([[72, 90]])]);
  assert.equal(bank.source, good.source);
  assert.ok(bank.has([[60, 90], [72, 90]]));
  await assert.rejects(new SoundBank(bad.ctx, [bad.source]).load([[60, 90]]), /gone/);
});

test('a soft piano note uses a soft recording, even if a loud one is closer', () => {
  const samples = [{ pitch: 60, low: 60, high: 60, softest: 85, loudest: 127 }, { pitch: 62, low: 62, high: 62, softest: 1, loudest: 84 }];
  assert.equal(pickSample(samples, 60, 40, true).pitch, 62);
});

test('the notes of a web sound file are read', () => {
  const text = 'MIDI.Soundfont.x = {\n"A0": "data:audio/ogg;base64,AAAA",\n"Db4": "data:audio/ogg;base64,BBBB",\n}';
  assert.deepEqual(parseSoundfont(text).map((s) => [s.pitch, s.data]), [[21, 'AAAA'], [61, 'BBBB']]);
});
