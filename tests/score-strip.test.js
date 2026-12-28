import test from 'node:test';
import assert from 'node:assert/strict';
import { layoutStrip, pageTick, playheadX, xInBar } from '../public/js/score-strip.js';

const TPB = 480;
const width = (s) => s.length * 13;
const note = (beat, lyric = '') => ({ startTick: beat * TPB, lyric });
const bar = (from, beats, rows, lead = 0) => ({
  startTick: from * TPB, endTick: (from + beats) * TPB, lead,
  rows: rows.map((r) => r.map((e) => ({ ...e, startTick: e.startTick + from * TPB }))),
});

test('the playhead meets every note, and never stops, jumps or goes back', () => {
  const quarters = [0, 1, 2, 3].map((b) => note(b));
  const bars = [bar(0, 4, [quarters]), bar(4, 3, [[note(0), note(2.5)], [note(0), note(1)]], 40), bar(7, 4, [[{ ...note(0), wholeMeasure: true }]])];
  const strip = layoutStrip(bars, TPB, width);
  bars.forEach((b, i) => b.rows.flat().forEach((e) => {
    assert.ok(Math.abs(playheadX(strip, e.startTick) - strip.bars[i].x - xInBar(strip.bars[i], e.startTick)) < 1e-6);
  }));
  let before = playheadX(strip, 0);
  for (let t = 1; t <= 11 * TPB; t++) {
    const x = playheadX(strip, t);
    assert.ok(x > before && x - before < 1.5, `${t}: ${before} ${x}`);
    before = x;
  }
});

test('a bar grows for short notes and long words, but not without end', () => {
  const plain = layoutStrip([bar(0, 4, [[note(0), note(2)]])], TPB, width).width;
  const words = layoutStrip([bar(0, 4, [[note(0, 'extraordinary'), note(1, 'wonderful'), note(2)]])], TPB, width);
  const b = words.bars[0];
  assert.ok(xInBar(b, TPB) - xInBar(b, 0) >= (13 * 13 + 9 * 13) / 2);
  assert.ok(words.width > plain);
  assert.ok(layoutStrip([bar(0, 4, [[note(0), note(0.01), note(0.02)]])], TPB, width).width < 600);
});

test('a long word stays inside its bar on both sides', () => {
  const [b] = layoutStrip([bar(0, 4, [[note(0, 'strengthening'), note(3, 'unbelievable')]])], TPB, width).bars;
  assert.ok(xInBar(b, 0) >= (13 * 13) / 2);
  assert.ok(b.width - xInBar(b, 3 * TPB) >= (12 * 13) / 2);
});

test('a repeat takes the playhead back to the same bars on the page', () => {
  const measures = [1, 2, 3].map((number) => ({ number, startTick: (number - 1) * 1920, endTick: number * 1920 }));
  const played = [1, 2, 1, 2, 3].map((number, i) => ({ number, startTick: i * 1920, endTick: (i + 1) * 1920 }));
  const score = { measures, played: { straight: false, measures: played } };
  assert.equal(pageTick(score, 2 * 1920 + 100), 100);
  assert.equal(pageTick(score, 4 * 1920 + 7), 2 * 1920 + 7);
  assert.equal(pageTick({ measures, played: { straight: true } }, 555), 555);
});
