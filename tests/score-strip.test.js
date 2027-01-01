import test from 'node:test';
import assert from 'node:assert/strict';
import { breakLines, fitPage, layoutStrip, pageStart, pageTick, pageTop, playheadX, readingStops, slidePosition, xInBar } from '../public/js/score-strip.js';

test('short swipes advance one bar, longer swipes cross several and neither can pass the ends', () => {
  const bars = [{ x: 0, width: 100 }, { x: 100, width: 130 }, { x: 230, width: 80 }, { x: 310, width: 170 }];
  const stops = readingStops(bars, 1.5, 300, 420);
  assert.deepEqual(stops, [0, 150, 345, 420]);
  assert.equal(slidePosition(stops, 0, 10), 0);
  assert.equal(slidePosition(stops, 0, 40), 150);
  assert.equal(slidePosition(stops, 150, 40), 345);
  assert.equal(slidePosition(stops, 345, -40), 150);
  assert.equal(slidePosition(stops, 0, 300), 345);
  assert.equal(slidePosition(stops, 420, -300), 150);
  assert.equal(slidePosition(stops, 150, -800), 0);
  assert.equal(slidePosition(stops, 345, 900), 420);
  assert.equal(slidePosition([0], 0, 100), 0);
});

test('a singer can read the middle of an extra-wide bar and move through wrapped lines', () => {
  const stops = readingStops([{ x: 0, width: 900 }], 1, 200, 700);
  assert.equal(stops.at(-1), 700);
  assert.ok(stops.every((x, i) => i === 0 || x - stops[i - 1] <= 200));
  assert.equal(slidePosition([0, 320, 640], 0, 80), 320);
  assert.equal(slidePosition([0, 320, 640], 640, -80), 320);
});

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

test('lines hold every bar once, fill the width, and the playhead still meets every note', () => {
  const bars = Array.from({ length: 11 }, (_, i) => bar(i * 4, 4, [[note(0), note(1), note(2.5)]], i === 5 ? 40 : 0));
  const strip = layoutStrip(bars, TPB, width);
  const room = strip.bars[0].width * 3.4;
  const lines = breakLines(strip, room);
  assert.deepEqual(lines.flatMap((l) => l.bars.map((b) => b.startTick)), bars.map((b) => b.startTick));
  lines.slice(0, -1).forEach((l) => assert.ok(Math.abs(l.width - room) < 1e-6));
  assert.ok(lines.at(-1).width <= room + 1e-6);
  for (const l of lines) for (const b of l.bars) assert.ok(Math.abs(playheadX(l, b.startTick + TPB) - b.x - xInBar(b, b.startTick + TPB)) < 1e-6);
});

test('a bar that is wider than the page is made to fit its line', () => {
  const strip = layoutStrip([bar(0, 4, [Array.from({ length: 32 }, (_, i) => note(i / 8))])], TPB, width);
  for (const room of [strip.width * 0.8, strip.width * 0.4]) {
    const [line] = breakLines(strip, room);
    assert.ok(line.width * line.shrink <= room + 1e-6);
  }
});

test('the page of lines stands still until the playhead comes to its last line', () => {
  assert.equal(pageTop(0, 0, 3, 8), 0);
  assert.equal(pageTop(1, 0, 3, 8), 0);
  assert.equal(pageTop(2, 0, 3, 8), 2); // One line is always left to read ahead
  assert.equal(pageTop(6, 4, 3, 8), 5); // The song ends at the bottom of the last page
  assert.equal(pageTop(7, 5, 3, 8), 5);
  assert.equal(pageTop(0, 5, 3, 8), 0); // A repeat goes back
  assert.equal(pageTop(1, 0, 2, 2), 0);
});

test('each wrapped system reserves the same space for collapsed parts at every zoom', () => {
  const fixedHeight = 3 * 44;
  for (const zoom of [0.7, 1, 1.5]) {
    const { scale, rowsShown } = fitPage({ viewW: 1440, viewH: 750, height: 120, zoom, fixedHeight });
    assert.ok(rowsShown * Math.ceil(scale * 120 + fixedHeight) <= 768);
  }
});

test('the music fills the page: more lines where they fit, one larger line otherwise', () => {
  const large = { viewW: 1400, viewH: 740 };
  assert.ok(fitPage({ ...large, height: 240 }).rowsShown >= 2);
  const one = fitPage({ ...large, height: 450 });
  assert.equal(one.rowsShown, 1);
  assert.ok(one.scale > 1.35 && one.scale * 450 <= 740);
  // Many parts stay readable, and the page scrolls down to the others.
  assert.deepEqual(fitPage({ viewW: 970, viewH: 440, height: 800 }), { scale: 0.8, rowsShown: 1 });
  assert.ok(fitPage({ ...large, height: 450, zoom: 1.5 }).scale > one.scale);
  for (const viewH of [300, 500, 740, 1200]) {
    const { scale, rowsShown } = fitPage({ viewW: 1000, viewH, height: 240 });
    assert.ok(Math.ceil(240 * scale) * rowsShown <= viewH + 18);
  }
});
