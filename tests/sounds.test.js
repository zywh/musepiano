import test from 'node:test';
import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import { INSTRUMENTS } from '../public/js/audio.js';
import { addLoop, isRecorded, pickSample, samplesFor } from '../public/js/sampler.js';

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
