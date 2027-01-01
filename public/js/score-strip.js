// The geometry of the score as one strip from left to right, in staff units (a staff is 40 high).
// Notes stand where their time puts them, so all parts line up and the playhead meets every note.

export const PAD_L = 18;
export const SWIPE_DISTANCE = 28; // CSS pixels
const PAD_R = 14;
const NOTE_GAP = 22;
const BEAT_W = 36;
const MAX_W = 520; // A bar of very short notes does not grow without end; notes there may stand closer.
const MAX_WORDS_W = 900;

/**
 * `bars` lists { startTick, endTick, lead, rows }: `lead` is the room for a new key or time signature
 * at the start, and `rows` has the events of each part. `textWidth` measures a lyric.
 */
export function layoutStrip(bars, tpb, textWidth) {
  let x = 0;
  const out = bars.map(({ startTick, endTick, lead: signs, rows }) => {
    const dur = Math.max(1, endTick - startTick);
    let room = Math.max(60, (dur / tpb) * BEAT_W);
    let count = 0;
    let last = 0; // The last note or rest that starts in this bar, as a fraction of it
    for (const evs of rows) {
      count = Math.max(count, evs.length);
      evs.forEach((ev, i) => {
        if (ev.wholeMeasure) return;
        const next = evs[i + 1];
        const at = (ev.startTick - startTick) / dur;
        const share = Math.max(0.001, (next ? next.startTick - startTick : dur) / dur - at);
        const words = ev.lyric ? textWidth(ev.lyric) / 2 : 0;
        const nextWords = next?.lyric ? textWidth(next.lyric) / 2 : 0;
        const wordsNeed = next ? (words && nextWords ? words + nextWords + 5 : 0) : words - PAD_R + 2;
        room = Math.max(room, Math.min(Math.max(MAX_W, count * 16), (next ? NOTE_GAP : 8) / share), Math.min(MAX_WORDS_W, wordsNeed / share));
        last = Math.max(last, at);
      });
    }
    // A long word is centred under its note, so the first one may need more room on its left.
    let lead = signs;
    for (const evs of rows) {
      for (const ev of evs) if (ev.lyric) lead = Math.max(lead, textWidth(ev.lyric) / 2 + 4 - PAD_L - (room * (ev.startTick - startTick)) / dur);
    }
    const bar = { startTick, endTick, x, lead, room, last, width: lead + PAD_L + room + PAD_R };
    x += bar.width;
    return bar;
  });
  return { bars: out, width: x };
}

/** The last item whose `key` is not after `value`. */
export function lastAt(list, key, value) {
  let lo = 0, hi = list.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (list[mid][key] <= value) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** Resting places for a horizontal score, in pixels. Leave overlap within unusually wide bars. */
export function readingStops(bars, scale, room, limit) {
  const stops = [0];
  for (const bar of bars) {
    if (bar.x * scale >= limit) break;
    const width = bar.width * scale;
    const pieces = width <= room ? 1 : Math.ceil(width / Math.max(1, room * 0.8));
    for (let i = 0; i < pieces; i++) {
      const x = Math.round(bar.x * scale + i * width / pieces);
      if (x >= limit) break;
      if (x > stops.at(-1)) stops.push(x);
    }
  }
  if (limit > stops.at(-1)) stops.push(limit);
  return stops;
}

/** A deliberate short swipe moves at least one stop. A longer drag lands near the finger. */
export function slidePosition(stops, start, distance) {
  if (Math.abs(distance) < SWIPE_DISTANCE) return start;
  const end = start + distance;
  if (distance > 0) {
    const next = stops.findIndex((x) => x > start + 1);
    if (next < 0) return stops.at(-1);
    let i = next;
    while (i + 1 < stops.length && (stops[i] + stops[i + 1]) / 2 < end) i++;
    return stops[i];
  }
  let i = stops.length - 1;
  while (i > 0 && stops[i] >= start - 1) i--;
  while (i > 0 && (stops[i] + stops[i - 1]) / 2 > end) i--;
  return stops[i];
}

/** Where a moment of a bar stands, from the left edge of that bar. */
export const xInBar = (bar, tick) => bar.lead + PAD_L + bar.room * Math.max(0, Math.min(1, (tick - bar.startTick) / Math.max(1, bar.endTick - bar.startTick)));

/** Where the playhead stands. After the last note of a bar it runs on to the first of the next one, without a jump. */
export function playheadX({ bars }, tick) {
  const i = lastAt(bars, 'startTick', tick);
  const bar = bars[i], next = bars[i + 1];
  const frac = Math.max(0, Math.min(1, (tick - bar.startTick) / Math.max(1, bar.endTick - bar.startTick)));
  if (!next || frac <= bar.last) return bar.x + xInBar(bar, tick);
  const from = bar.x + bar.lead + PAD_L + bar.room * bar.last;
  const to = next.x + next.lead + PAD_L;
  return from + ((to - from) * (frac - bar.last)) / (1 - bar.last);
}

/** The place on the page of a moment in the performance, which may repeat bars. */
export function pageTick(score, tick) {
  const played = score.played;
  if (!played || played.straight) return tick;
  const from = played.measures[lastAt(played.measures, 'startTick', tick)];
  const page = score.measures[lastAt(score.measures, 'number', from.number)];
  return Math.min(page.endTick - 1, page.startTick + Math.max(0, tick - from.startTick));
}

/**
 * Where the page of music should begin. The music stands still while the playhead crosses it, and turns
 * to a new page that begins with the bar being played. All values are in staff units; `view` is the
 * visible width and `scroll` the place where the page begins now.
 */
export function pageStart({ bars }, tick, playhead, scroll, view) {
  const i = lastAt(bars, 'startTick', tick);
  const bar = bars[i], next = bars[i + 1];
  const right = (b) => b.x + b.width;
  const at = (playhead - scroll) / view;
  // Turn one bar early where a page holds three or more, so that the singer can always read ahead.
  const roomy = next && bars[i + 2] && right(bars[i + 2]) - bar.x <= view;
  const last = roomy ? next : bar;
  const begun = scroll >= bar.x - 2 && scroll < right(bar); // This page already begins with this bar, or inside it
  if (at >= 0 && at <= 0.88 && (begun || (bar.x >= scroll - 2 && right(last) <= scroll + view + 2))) return scroll;
  // A bar that is wider than the page is turned in the middle.
  return playhead - bar.x <= view * 0.8 ? bar.x : playhead - view * 0.08;
}

const MIN_SHRINK = 0.65; // A bar that is still too wide at this size gets its notes closer together instead

/**
 * The bars in lines below each other, as on paper. `room` is the width for the bars of one line. Each line is
 * { from, bars, width, shrink }: the bars again, now counted from the left edge of the line and stretched to fill
 * it, and how much smaller the line has to be drawn because its only bar is too wide.
 */
export function breakLines({ bars }, room) {
  const lines = [];
  let at = 0;
  while (at < bars.length) {
    let to = at + 1;
    let width = bars[at].width;
    while (to < bars.length && width + bars[to].width <= room) width += bars[to++].width;
    const shrink = Math.min(1, Math.max(MIN_SHRINK, room / width));
    const own = bars.slice(at, to);
    // The end of a song is not pulled apart to fill its line.
    const fill = to === bars.length && width < room * 0.75 ? width : room / shrink;
    const notes = own.reduce((sum, bar) => sum + bar.room, 0);
    const stretch = Math.max(0.2, (notes + fill - width) / notes);
    let x = 0;
    const placed = own.map((bar) => {
      const out = { ...bar, x, room: bar.room * stretch, width: bar.width + bar.room * (stretch - 1) };
      x += out.width;
      return out;
    });
    lines.push({ from: at, bars: placed, width: x, shrink });
    at = to;
  }
  return lines;
}

/**
 * The line at the top of the page, when `top` is there now and a page holds `rows` lines. The music stands still
 * until the playhead comes to the last line of the page; then that line moves to the top, so that the singer can
 * always read ahead.
 */
export function pageTop(line, top, rows, count) {
  const last = top + rows >= count ? line + 1 <= top + rows + 0.05 : line + 2 <= top + rows + 0.05;
  return line >= top - 0.05 && last ? top : Math.max(0, Math.min(count - rows, line));
}

/**
 * The size of the music, and how many lines of it fill the page. `height` is that of one line with all its parts,
 * in staff units; `viewW` and `viewH` are the room in pixels.
 */
export function fitPage({ viewW, viewH, height, zoom = 1, fixedHeight = 0 }) {
  // As large as the width suggests, but small enough to show all parts at once if that stays readable.
  // Collapsed parts keep their touch targets even when the score is scaled down.
  const fits = Math.max(0.8, (viewH - fixedHeight) / height);
  let scale = zoom * Math.min(Math.max(1, Math.min(1.35, viewW / 1040)), fits);
  // Music that leaves room below goes on in more lines. A little smaller is fine when one more line fits then.
  const linesH = viewH + 18; // Lines have no scrollbar below them
  const more = Math.ceil(linesH / (height * scale + fixedHeight));
  const smaller = (linesH / more - fixedHeight - 1) / height;
  if (more > 1 && smaller >= scale * 0.85) scale = Math.min(scale, smaller);
  const rowsShown = Math.max(1, Math.floor(linesH / Math.ceil(height * scale + fixedHeight)));
  // A single line may grow into the room that is left.
  if (rowsShown === 1) scale = Math.max(scale, zoom * Math.min(Math.max(1, Math.min(1.8, viewW / 860)), fits));
  return { scale, rowsShown };
}
