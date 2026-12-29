import test from 'node:test';
import assert from 'node:assert/strict';
import { ScoreRenderer } from '../public/js/notation.js';
import { writeOutRepeats } from '../public/js/repeats.js';

const measures = [{ number: 1, startTick: 0, endTick: 1920 }];
const lyrics = ['a', 'b', 'c', 'd'].map((text, verse) => ({ verse, text, tick: 0, endTick: 480, measure: 1 }));
lyrics.push({ verse: 0, text: 'all', tick: 960, endTick: 1440, measure: 1 });
const notes = [0, 960].map((startTick, id) => ({ id, startTick, endTick: startTick + 480, pitch: 60, measure: 1 }));
const tracks = [{ index: 0, notes, lyrics }];
const played = writeOutRepeats({ measures, tracks, order: [0, 0, 0, 0], tempos: [{ tick: 0, usPerBeat: 500000 }] });

test('shared chorus pickup survives all four endings in the same bar', () => {
  assert.deepEqual(played.tracks[0].lyrics.map(l => l.text), ['a', 'all', 'b', 'all', 'c', 'all', 'd', 'all']);
});

test('staff and jianpu reserve four lyric rows and follow played ticks even after seeking', t => {
  const saved = globalThis.document;
  t.after(() => { if (saved) globalThis.document = saved; else delete globalThis.document; });
  globalThis.document = { createElement: () => ({ getContext: () => ({ measureText: s => ({ width: s.length * 12 }) }) }) };
  const renderer = new ScoreRenderer(null);
  renderer.score = { tpb: 480, measures, tracks, played };
  for (const jianpu of [true, false]) {
    const part = { ...tracks[0], jianpu };
    const strip = renderer._buildStrip([part]);
    const one = renderer._buildStrip([{ ...part, lyrics: lyrics.filter(l => !l.verse) }]);
    assert.ok(strip.height >= one.height + 48);
    assert.deepEqual(strip.events[0][0][0].words.map(w => w.text), ['a', 'b', 'c', 'd']);
  }
  const words = [1, 2, 3, 4].map(verse => ({ dataset: { verse }, classList: { toggle(key, on) { this.on = on; } } }));
  const svg = { querySelectorAll: () => [{ querySelectorAll: () => words }] };
  renderer._mounted.set(0, { svg });
  for (const pass of [1, 2, 3, 4, 2, 1]) {
    renderer.updatePlayhead({ tick: (pass - 1) * 1920 });
    assert.deepEqual(words.filter(w => w.classList.on).map(w => w.dataset.verse), [pass]);
  }
});

