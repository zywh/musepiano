// The geometry of the score as one strip from left to right, in staff units (a staff is 40 high).
// Notes stand where their time puts them, so all parts line up and the playhead meets every note.

export const PAD_L = 18;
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
