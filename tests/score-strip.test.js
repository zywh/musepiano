import test from 'node:test';
import assert from 'node:assert/strict';
import { layoutStrip, pageStart, pageTick, playheadX, xInBar } from '../public/js/score-strip.js';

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

/** Follows a performance and returns the places where the page turned. */
function turns(strip, ticks, view) {
  let scroll = 0;
  const out = [];
  for (const t of ticks) {
    const x = playheadX(strip, t);
    const to = pageStart(strip, t, x, scroll, view);
    if (Math.abs(to - scroll) > 0.5) out.push(to);
    scroll = to;
    assert.ok(x >= scroll && x <= scroll + view * 0.9, `playhead in view at ${t}`);
  }
  return out;
}
const range = (from, to) => Array.from({ length: (to - from) / 10 }, (_, i) => from + i * 10);
const long = layoutStrip(Array.from({ length: 40 }, (_, i) => bar(i * 4, 4, [[0, 1, 2, 3].map((b) => note(b))])), TPB, width);

test('the music stands still, and turns to a page that begins with the bar being played', () => {
  const w = long.bars[1].width;
  const pages = turns(long, range(0, 160 * TPB), w * 6.5);
  assert.ok(pages.length <= 8, `${pages.length} turns`);
  pages.forEach((x) => assert.ok(long.bars.some((b) => b.x === x)));
});

test('the page turns back for a repeat, and inside a bar that is wider than the page', () => {
  const w = long.bars[1].width;
  assert.ok(turns(long, [...range(0, 40 * TPB), ...range(8 * TPB, 40 * TPB)], w * 6.5).includes(long.bars[2].x));
  assert.ok(turns(long, range(0, 40 * TPB), w * 0.6).length <= 30);
  assert.ok(turns(long, range(0, 40 * TPB), w * 2.2).length <= 10);
});
